// MEDUSA_TOOLS: single tools switched on by name, besides the groups.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startMockMedusa, MOCK_KEY } from "./mock-medusa.mjs";

let mock;

const settings = (env) => ({ ...process.env, MEDUSA_BACKEND_URL: mock.url, MEDUSA_API_KEY: MOCK_KEY, ...env });

async function connect(t, env = {}) {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(
    new StdioClientTransport({ command: process.execPath, args: ["dist/index.js", "stdio"], env: settings(env), stderr: "ignore" }),
  );
  t.after(() => c.close());
  return c;
}

const names = async (c) => (await c.listTools()).tools.map((t) => t.name).sort();

before(async () => {
  mock = await startMockMedusa();
});
after(() => mock?.server.close());

test("MEDUSA_TOOLS alone registers only the named tools, and no prompts", async (t) => {
  const c = await connect(t, { MEDUSA_TOOLS: "get_product, set_stock_level" });
  assert.deepEqual(await names(c), ["get_product", "get_store_info", "set_stock_level"]);
  await assert.rejects(c.listPrompts(), /Method not found/);
  const refused = await c.callTool({ name: "delete_product", arguments: { product_id: "prod_1", confirm_title: "Roundnet ball" } });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /not found/);
  const ok = await c.callTool({ name: "get_product", arguments: { product_id: "prod_1" } });
  assert.ok(!ok.isError, ok.content[0].text);
});

test("MEDUSA_TOOLS adds single tools to MEDUSA_TOOLSETS", async (t) => {
  const group = await names(await connect(t, { MEDUSA_TOOLSETS: "inventory" }));
  const c = await connect(t, { MEDUSA_TOOLSETS: "inventory", MEDUSA_TOOLS: "get_order" });
  assert.deepEqual(await names(c), [...group, "get_order"].sort());
  assert.ok((await c.listPrompts()).prompts.length, "a group is on, so are the prompts");
});

test("MEDUSA_TOOLS changes nothing with MEDUSA_TOOLSETS=all", async (t) => {
  const everything = await names(await connect(t));
  assert.deepEqual(await names(await connect(t, { MEDUSA_TOOLSETS: "all", MEDUSA_TOOLS: "get_order" })), everything);
});

test("a named write tool stays off in read-only mode", async (t) => {
  const c = await connect(t, { MEDUSA_TOOLS: "get_product,set_stock_level", MEDUSA_READ_ONLY: "true" });
  assert.deepEqual(await names(c), ["get_product", "get_store_info"]);
});

test("names that match no tool are reported", () => {
  const run = spawnSync(process.execPath, ["dist/index.js", "stdio"], {
    env: settings({ MEDUSA_TOOLS: "get_product,get_prodcut" }),
    input: "",
    encoding: "utf8",
    timeout: 10000,
  });
  assert.match(run.stderr, /MEDUSA_TOOLS not registered: get_prodcut –/);
});
