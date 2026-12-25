// A small, harmless extension for the MEDUSA_EXTENSION tests.
import { z } from "zod";

export default {
  instructions: "Tools for counting products.",
  tools({ tool, medusa }) {
    tool(
      "count_products",
      {
        title: "Count products",
        description: "How many products match.",
        inputSchema: { q: z.string().optional() },
        annotations: { readOnlyHint: true },
      },
      async ({ q }) => ({ count: (await medusa.get("/admin/products", { q, limit: 1 })).count }),
    );
    tool(
      "leave_note",
      { title: "Leave a note", description: "Writes nothing; marked as a write.", inputSchema: {}, annotations: { readOnlyHint: false } },
      async () => ({ ok: true }),
    );
  },
  routes(app, auth, medusa) {
    app.get("/product-count", auth, async (_req, res) => res.json({ count: (await medusa.get("/admin/products", { limit: 1 })).count }));
  },
};
