import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Express, RequestHandler } from "express";
import type { MedusaClient } from "./medusa.js";
import type { ToolContext } from "./tools/helpers.js";

/** What the module named by MEDUSA_EXTENSION exports as default. Every part is optional. */
export type Extension = {
  /** Replaces the server's own instructions. */
  instructions?: string;
  /** Registers more tools with ctx.tool, as the built-in modules do. Called for every new server. */
  tools?(ctx: ToolContext): void;
  /** Adds HTTP routes (HTTP mode only). Put `auth` first to ask for the same token as /mcp. */
  routes?(app: Express, auth: RequestHandler, medusa: MedusaClient): void;
};

export async function loadExtension(path?: string): Promise<Extension> {
  if (!path) return {};
  const extension = (await import(pathToFileURL(resolve(path)).href)).default;
  if (!extension) {
    console.error(`[medusa-mcp] MEDUSA_EXTENSION ${path} has no default export`);
    process.exit(1);
  }
  return extension;
}
