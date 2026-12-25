import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { MedusaClient } from "../medusa.js";
import type { MedusaConfig, Toolset } from "../config.js";
import { createContext, type ToolContext } from "./helpers.js";
import { registerStoreTools } from "./store.js";
import { registerOrderTools } from "./orders.js";
import { registerCustomerTools } from "./customers.js";
import { registerProductTools } from "./products.js";
import { registerCatalogTools } from "./catalog.js";
import { registerInventoryTools } from "./inventory.js";
import { registerPricingTools } from "./pricing.js";
import { registerPromotionTools } from "./promotions.js";
import { registerReportTools } from "./reports.js";
import { registerBulkTools } from "./bulk.js";
import { registerRawTool } from "./raw.js";

const MODULES: Record<Toolset, (ctx: ToolContext) => void> = {
  orders: registerOrderTools,
  customers: registerCustomerTools,
  products: registerProductTools,
  catalog: registerCatalogTools,
  inventory: registerInventoryTools,
  pricing: registerPricingTools,
  promotions: registerPromotionTools,
  reports: registerReportTools,
  bulk: registerBulkTools,
  raw: registerRawTool,
};

let warned = false;

/** Named tools that no module offered: a typo, or left out by another setting. Said once, not on every HTTP request. */
function warnMissing(names: Set<string>) {
  if (warned || !names.size) return;
  warned = true;
  console.error(
    `[medusa-mcp] MEDUSA_TOOLS not registered: ${[...names].join(", ")} – unknown, or off by MEDUSA_READ_ONLY / MEDUSA_RAW_API`,
  );
}

/** Each module registers its read tools and, unless the server is read-only, its write tools. */
export function registerTools(server: McpServer, medusa: MedusaClient, cfg: MedusaConfig): ToolContext {
  const ctx = createContext(server, medusa, cfg);
  const missing = new Set(cfg.tools);
  /** Registers everything a module offers, or only what MEDUSA_TOOLS names. */
  const load = (register: (ctx: ToolContext) => void, all: boolean) =>
    register({
      ...ctx,
      tool: ((name, config, handler) => {
        if (!all && !cfg.tools?.has(name)) return;
        missing.delete(name);
        return ctx.tool(name, config, handler);
      }) as ToolContext["tool"],
    });

  load(registerStoreTools, true);
  for (const [name, register] of Object.entries(MODULES) as [Toolset, (ctx: ToolContext) => void][]) {
    const on = !cfg.toolsets || cfg.toolsets.has(name);
    if (on || cfg.tools) load(register, on);
  }
  warnMissing(missing);
  return ctx;
}
