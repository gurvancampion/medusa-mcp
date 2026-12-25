// What MEDUSA_TOOLSETS leaves reachable besides the tools: resources and prompt completions.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startMockMedusa, MOCK_KEY } from "./mock-medusa.mjs";

let mock;

async function connect(t, toolsets) {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["dist/index.js", "stdio"],
      env: { ...process.env, MEDUSA_BACKEND_URL: mock.url, MEDUSA_API_KEY: MOCK_KEY, MEDUSA_TOOLSETS: toolsets },
      stderr: "ignore",
    }),
  );
  t.after(() => c.close());
  return c;
}

const templates = async (c) => (await c.listResourceTemplates()).resourceTemplates.map((t) => t.name).sort();
const completions = async (c, name, argument) =>
  (await c.complete({ ref: { type: "ref/prompt", name }, argument: { name: argument, value: "" } })).completion.values;
const read = (p) => mock.log.filter((e) => e.p.startsWith(p)).length;

before(async () => {
  mock = await startMockMedusa();
});
after(() => mock?.server.close());

test("orders and customers cannot be read when only products is on", async (t) => {
  const c = await connect(t, "products");
  const before = [read("/admin/orders"), read("/admin/customers")];
  assert.deepEqual(await templates(c), ["product"]);
  assert.ok(!(await c.listResources()).resources.some((r) => r.uri.startsWith("medusa://orders/")));
  await assert.rejects(c.readResource({ uri: "medusa://orders/1001" }), /not found/);
  await assert.rejects(c.readResource({ uri: "medusa://customers/jan%40example.com" }), /not found/);
  assert.deepEqual(await completions(c, "handle_return", "order"), []);
  assert.deepEqual(await completions(c, "customer_overview", "customer"), []);
  assert.deepEqual([read("/admin/orders"), read("/admin/customers")], before, "Medusa was not asked");
});

test("each group brings its own resource and completion", async (t) => {
  const orders = await connect(t, "orders");
  assert.deepEqual(await templates(orders), ["order"]);
  assert.ok((await completions(orders, "handle_return", "order")).includes("1001"));
  assert.deepEqual(await completions(orders, "customer_overview", "customer"), []);

  const customers = await connect(t, "customers");
  assert.deepEqual(await templates(customers), ["customer"]);
  assert.ok((await completions(customers, "customer_overview", "customer")).includes("jan@example.com"));
  assert.deepEqual(await completions(customers, "handle_return", "order"), []);
});
