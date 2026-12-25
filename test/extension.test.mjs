// MEDUSA_EXTENSION: tools, HTTP routes and instructions loaded from a file.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startMockMedusa, MOCK_KEY } from "./mock-medusa.mjs";

const EXTENSION = "test/fixtures/extension.mjs"; // relative to the working directory
const TOKEN = "static-token-for-tests";

let mock, dir;

const settings = (env) => ({ ...process.env, MEDUSA_BACKEND_URL: mock.url, MEDUSA_API_KEY: MOCK_KEY, ...env });

async function connect(t, env = {}) {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(
    new StdioClientTransport({ command: process.execPath, args: ["dist/index.js", "stdio"], env: settings(env), stderr: "ignore" }),
  );
  t.after(() => c.close());
  return c;
}

const names = async (c) => (await c.listTools()).tools.map((t) => t.name);

/** Runs a server that is expected to stop by itself. */
const run = (mode, env) =>
  spawnSync(process.execPath, ["dist/index.js", mode], { env: settings(env), input: "", encoding: "utf8", timeout: 10000 });

const freePort = () =>
  new Promise((res) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });

const httpSettings = (port, env) => ({
  PUBLIC_URL: "https://mcp.example.com",
  OWNER_PASSWORD: "correct-horse-battery-staple",
  MCP_STATIC_TOKEN: TOKEN,
  PORT: String(port),
  HOST: "127.0.0.1",
  DATA_DIR: dir,
  ...env,
});

before(async () => {
  mock = await startMockMedusa();
  dir = mkdtempSync(join(tmpdir(), "medusa-mcp-"));
});
after(() => {
  mock?.server.close();
  rmSync(dir, { recursive: true, force: true });
});

test("without MEDUSA_EXTENSION the server keeps its own instructions and tools", async (t) => {
  const c = await connect(t);
  assert.match(c.getInstructions(), /Start with get_store_info/);
  assert.ok(!(await names(c)).includes("count_products"));
});

test("an extension adds tools and replaces the instructions", async (t) => {
  const audit = join(dir, "audit.jsonl");
  const c = await connect(t, { MEDUSA_EXTENSION: EXTENSION, AUDIT_LOG: audit });
  assert.equal(c.getInstructions(), "Tools for counting products.");
  const tools = await names(c);
  assert.ok(tools.includes("count_products") && tools.includes("leave_note") && tools.includes("get_order"));
  const count = await c.callTool({ name: "count_products", arguments: {} });
  assert.deepEqual(JSON.parse(count.content[0].text), { count: 1 });
  await c.callTool({ name: "leave_note", arguments: {} });
  await c.close();
  assert.equal(JSON.parse(readFileSync(audit, "utf8").trim()).tool, "leave_note");
});

test("read-only mode leaves out the extension's write tools", async (t) => {
  const tools = await names(await connect(t, { MEDUSA_EXTENSION: EXTENSION, MEDUSA_READ_ONLY: "true" }));
  assert.ok(tools.includes("count_products"));
  assert.ok(!tools.includes("leave_note"));
});

test("tool groups choose among built-in tools only", async (t) => {
  const tools = await names(await connect(t, { MEDUSA_EXTENSION: EXTENSION, MEDUSA_TOOLSETS: "inventory" }));
  assert.ok(tools.includes("count_products") && !tools.includes("get_order"));
});

test("extension routes and tools are served over HTTP, behind the token", async (t) => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ["dist/index.js", "http"], {
    env: settings(httpSettings(port, { MEDUSA_EXTENSION: EXTENSION })),
    stdio: "ignore",
  });
  t.after(() => proc.kill());
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/healthz`)).ok) break;
    } catch {}
    assert.ok(i < 50, "server did not start");
    await new Promise((r) => setTimeout(r, 100));
  }
  const headers = { authorization: `Bearer ${TOKEN}` };
  assert.equal((await fetch(`${base}/product-count`)).status, 401);
  assert.deepEqual(await (await fetch(`${base}/product-count`, { headers })).json(), { count: 1 });

  const c = new Client({ name: "test", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers } }));
  t.after(() => c.close());
  assert.ok((await names(c)).includes("count_products"));
});

test("a broken extension stops the server at start", async () => {
  const empty = join(dir, "empty.mjs");
  writeFileSync(empty, "export const nothing = 1;\n");
  const none = run("stdio", { MEDUSA_EXTENSION: empty });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /has no default export/);

  const clash = join(dir, "clash.mjs");
  writeFileSync(
    clash,
    `export default { tools({ tool }) { tool("get_order", { title: "x", description: "x", inputSchema: {}, annotations: { readOnlyHint: true } }, async () => 1); } };\n`,
  );
  const twice = run("http", httpSettings(await freePort(), { MEDUSA_EXTENSION: clash }));
  assert.equal(twice.status, 1);
  assert.match(twice.stderr, /get_order is already registered/);
});
