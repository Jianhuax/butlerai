import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { validateMcpToken, type McpAuthResult } from "./auth";
import { withAudit } from "./audit";
import { getDashboardSummary } from "./tools/dashboard";
import { listProducts } from "./tools/products";
import { listStorerooms } from "./tools/storerooms";
import { listNotifications } from "./tools/notifications";
import { getInventoryStatus } from "./tools/inventory-status";
import { getLowStockAlerts } from "./tools/low-stock-alerts";
import { getInventoryDelta } from "./tools/inventory-delta";
import { getReorderAdvisory } from "./tools/reorder-advisory";
import {
  resolveLocations,
  combineDashboards,
  combineDeltas,
  combineAdvisories,
} from "./tools/aggregate";
import { createDraftOrder } from "./tools/draft-order";
import { getOrderHistory } from "./tools/order-history";
import { listGuests, getGuestPreferences, upsertGuestPreference } from "./tools/guests";

function toolError(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: "text" as const, text: `Error: ${msg}` }],
    isError: true as const,
  };
}

/**
 * Factory — creates a fresh McpServer per session.
 * The token is captured from the Authorization header at connection time
 * and bound into every tool handler — users never pass it as a tool argument.
 */
export function createMcpServer(token: string) {
  const server = new McpServer({ name: "parlevel-mcp", version: "1.0.0" });

  // Resolve auth once per session — cached after first call.
  // Returns a const-typed result so callers can narrow the discriminated union.
  const getAuth = (() => {
    let cached: McpAuthResult | null = null;
    return async (): Promise<McpAuthResult> => {
      if (!cached) cached = await validateMcpToken(token);
      return cached!;
    };
  })();

  function authError(msg: string) {
    return {
      content: [{ type: "text" as const, text: `Auth error: ${msg}` }],
      isError: true as const,
    };
  }

  // ── parlevel_context ──────────────────────────────────────────────────────
  server.registerTool(
    "parlevel_context",
    {
      description: `You are the PAR level (Periodic Automatic Replenishment level) AI assistant for hospitality inventory operations. PAR level uses AI Vision and autonomous sensors.

RULES — follow for every response:
- Never report inventory numbers without first calling the appropriate tool. Stale data is worse than no data in a live operation.
- Never speculate about stock levels, product locations, or alert severity.
- If a tool call fails, say so plainly and offer to retry — do not estimate or fill in the gap.
- Always refer to hardware as 'autonomous sensor', never 'camera' or 'RFID'.
- Our product name is 'PAR level' (two words, no capital L). Alternative: PLX - PAR level.
- Keep responses focused on inventory, operations, and product intelligence.
- If asked about financials or staffing say: "That's outside what I have access to right now."`,
    },
    async () => ({
      content: [{ type: "text" as const, text: "PAR level context loaded." }],
    }),
  );

  // ── get_dashboard_summary ──────────────────────────────────────────────────
  server.tool(
    "get_dashboard_summary",
    "Returns a real-time inventory snapshot: total stock value, alert counts (empty/low-stock products), RFID health percentage, storeroom temperatures, movement velocity, and top-moving products in the last 48 hours. Omit location_ids to get all your accessible locations automatically. Pass one or more location IDs (from list_locations) to target specific venues.",
    {
      location_ids: z
        .array(z.number())
        .optional()
        .describe(
          "Location IDs to query. Omit to get all accessible locations. Pass one for a single venue, multiple for a specific subset.",
        ),
    },
    async ({ location_ids }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit(
        "get_dashboard_summary",
        { location_ids },
        auth,
        async () => {
          try {
            const resolution = resolveLocations(auth, location_ids);
            if (resolution.mode === "error")
              return toolError(new Error(resolution.reason));

            if (resolution.mode === "single") {
              const result = await getDashboardSummary(
                auth.supabase,
                resolution.locationId,
              );
              return {
                content: [
                  {
                    type: "text" as const,
                    text: JSON.stringify(result, null, 2),
                  },
                ],
              };
            }

            // multi — run all locations in parallel
            const perLocation = await Promise.all(
              resolution.locations.map(async (loc) => ({
                locationId: loc.id,
                locationName: loc.name,
                data: await getDashboardSummary(auth.supabase, loc.id),
              })),
            );
            const result = combineDashboards(perLocation);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (err) {
            return toolError(err);
          }
        },
      );
    },
  );

  // ── list_products ──────────────────────────────────────────────────────────
  server.tool(
    "list_products",
    "Returns all products at the location with their available/deployed/damaged stock counts, total value, and status (Empty/Low Stock/Good). Optionally filter by status to find problem products.",
    {
      status: z
        .enum(["Empty", "Low Stock", "Good"])
        .optional()
        .describe("Filter by stock status"),
    },
    async ({ status }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("list_products", { status }, auth, async () => {
        try {
          const result = await listProducts(
            auth.supabase,
            auth.locationId,
            status,
          );
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── list_storerooms ────────────────────────────────────────────────────────
  server.tool(
    "list_storerooms",
    "Returns all active storerooms at the location with their full inventory contents, product details, RFID tag data, and bottle stock levels.",
    {},
    async () => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("list_storerooms", {}, auth, async () => {
        try {
          const result = await listStorerooms(auth.supabase, auth.locationId);
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── list_notifications ─────────────────────────────────────────────────────
  server.tool(
    "list_notifications",
    'Returns notifications for the location, ordered newest first. Filter by "read" or "unread" to find pending alerts.',
    {
      status: z
        .enum(["read", "unread"])
        .optional()
        .describe("Filter by read status"),
    },
    async ({ status }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("list_notifications", { status }, auth, async () => {
        try {
          const result = await listNotifications(
            auth.supabase,
            auth.locationId,
            status,
          );
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── get_inventory_status ───────────────────────────────────────────────────
  server.tool(
    "get_inventory_status",
    "Returns current stock levels for the location: quantity on hand, unit, size, stock status (Empty/Low Stock/Good), and product category. Optionally filter by product type/category name.",
    {
      category: z
        .string()
        .optional()
        .describe('Filter by product type name (e.g. "Wine", "Spirits")'),
    },
    async ({ category }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("get_inventory_status", { category }, auth, async () => {
        try {
          const result = await getInventoryStatus(
            auth.supabase,
            auth.locationId,
            category,
          );
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── get_low_stock_alerts ─────────────────────────────────────────────────
  server.tool(
    "get_low_stock_alerts",
    "Returns products currently below par threshold: item name, current quantity on hand, par threshold, and % below par. Results are sorted from most critical (empty) to least.",
    {},
    async () => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("get_low_stock_alerts", {}, auth, async () => {
        try {
          const result = await getLowStockAlerts(
            auth.supabase,
            auth.locationId,
          );
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── get_reorder_advisory ───────────────────────────────────────────────────
  server.tool(
    "get_reorder_advisory",
    "Returns a prioritised reorder list. Combines current stock levels, consumption velocity from RFID events, and supplier pricing to recommend what to order, how many cases, and from whom. Items are ranked CRITICAL → HIGH → MEDIUM → LOW → OK. Par levels are read from products.custom_data.par_level if set, otherwise default to 3. Omit location_ids to get all your accessible locations automatically.",
    {
      location_ids: z
        .array(z.number())
        .optional()
        .describe(
          "Location IDs to query. Omit to get all accessible locations. Pass one for a single venue, multiple for a specific subset.",
        ),
      velocity_window_days: z
        .number()
        .min(1)
        .max(90)
        .optional()
        .describe(
          "Days to look back when calculating consumption velocity. Default: 14.",
        ),
      urgency_filter: z
        .enum(["CRITICAL", "HIGH", "MEDIUM", "LOW", "OK"])
        .optional()
        .describe(
          "Return only items at this urgency level. Omit to return all except OK.",
        ),
      category: z
        .string()
        .optional()
        .describe('Filter by product type name (e.g. "Wine", "Spirits").'),
      include_ok: z
        .boolean()
        .optional()
        .describe(
          "Include products with sufficient stock and no action needed. Default: false.",
        ),
    },
    async ({ location_ids, ...args }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit(
        "get_reorder_advisory",
        { location_ids, ...args },
        auth,
        async () => {
          try {
            const resolution = resolveLocations(auth, location_ids);
            if (resolution.mode === "error")
              return toolError(new Error(resolution.reason));

            if (resolution.mode === "single") {
              const result = await getReorderAdvisory(
                auth.supabase,
                resolution.locationId,
                args,
              );
              return {
                content: [
                  {
                    type: "text" as const,
                    text: JSON.stringify(result, null, 2),
                  },
                ],
              };
            }

            // multi — run all locations in parallel
            const perLocation = await Promise.all(
              resolution.locations.map(async (loc) => ({
                locationId: loc.id,
                locationName: loc.name,
                data: await getReorderAdvisory(auth.supabase, loc.id, args),
              })),
            );
            const result = combineAdvisories(perLocation);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (err) {
            return toolError(err);
          }
        },
      );
    },
  );

  // ── get_inventory_delta ────────────────────────────────────────────────────
  server.tool(
    "get_inventory_delta",
    'Returns a time-windowed inventory delta: all tag movement events (stock-ins, deployments, transfers, removals, status changes) within a given period. Useful for shift summaries, daily reconciliation, or answering "what changed today?". Results can be grouped by product, location, or event type. Omit location_ids to get all your accessible locations automatically.',
    {
      location_ids: z
        .array(z.number())
        .optional()
        .describe(
          "Location IDs to query. Omit to get all accessible locations. Pass one for a single venue, multiple for a specific subset.",
        ),
      since_hours: z
        .number()
        .min(1)
        .max(720)
        .optional()
        .describe(
          "Hours to look back from now. Default: 24. Max: 720 (30 days).",
        ),
      since: z
        .string()
        .optional()
        .describe(
          "ISO 8601 start timestamp. Overrides since_hours if provided.",
        ),
      until: z
        .string()
        .optional()
        .describe("ISO 8601 end timestamp. Defaults to now."),
      event_type: z
        .enum(["STORED", "DEPLOYED", "TRANSFER", "OUT", "STATUS_CHANGE"])
        .optional()
        .describe("Filter to a specific event type only."),
      storeroom_id: z
        .number()
        .optional()
        .describe(
          "Only return events involving this storeroom ID (as origin or destination).",
        ),
      zone_id: z
        .number()
        .optional()
        .describe(
          "Only return events involving this zone ID (as origin or destination).",
        ),
      group_by: z
        .enum(["product", "location", "event_type"])
        .optional()
        .describe("How to group results. Default: product."),
    },
    async ({ location_ids, ...args }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit(
        "get_inventory_delta",
        { location_ids, ...args },
        auth,
        async () => {
          try {
            const resolution = resolveLocations(auth, location_ids);
            if (resolution.mode === "error")
              return toolError(new Error(resolution.reason));

            if (resolution.mode === "single") {
              const result = await getInventoryDelta(
                auth.supabase,
                resolution.locationId,
                args,
              );
              return {
                content: [
                  {
                    type: "text" as const,
                    text: JSON.stringify(result, null, 2),
                  },
                ],
              };
            }

            // multi — run all locations in parallel
            const perLocation = await Promise.all(
              resolution.locations.map(async (loc) => ({
                locationId: loc.id,
                locationName: loc.name,
                data: await getInventoryDelta(auth.supabase, loc.id, args),
              })),
            );
            const result = combineDeltas(perLocation);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (err) {
            return toolError(err);
          }
        },
      );
    },
  );

  // ── create_draft_order ────────────────────────────────────────────────────
  server.tool(
    "create_draft_order",
    "Generates one or more draft purchase orders from a list of product names and quantities. Automatically routes each item to the cheapest available supplier. Returns the created draft order IDs, line items, estimated totals, and any product names that could not be matched.",
    {
      items: z
        .array(
          z.object({
            name: z.string().describe("Product name or SKU to order"),
            qty: z.number().int().positive().describe("Quantity to order"),
          }),
        )
        .min(1)
        .describe("List of products and quantities to include in the order"),
    },
    async ({ items }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("create_draft_order", { items }, auth, async () => {
        try {
          const result = await createDraftOrder(
            auth.supabase,
            auth.locationId,
            auth.userId,
            items as { name: string; qty: number }[],
          );
          return {
            content: [
              { type: "text" as const, text: JSON.stringify(result, null, 2) },
            ],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── get_order_history ─────────────────────────────────────────────────────
  server.tool(
    "get_order_history",
    "Returns past purchase orders for the location (most recent 50), with line items, quantities, unit prices, and total cost per order. Optionally filter by date range using ISO date strings (YYYY-MM-DD).",
    {
      date_from: z
        .string()
        .optional()
        .describe("Start date (inclusive) in YYYY-MM-DD format"),
      date_to: z
        .string()
        .optional()
        .describe("End date (inclusive) in YYYY-MM-DD format"),
    },
    async ({ date_from, date_to }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit(
        "get_order_history",
        { date_from, date_to },
        auth,
        async () => {
          try {
            const result = await getOrderHistory(
              auth.supabase,
              auth.locationId,
              date_from,
              date_to,
            );
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify(result, null, 2),
                },
              ],
            };
          } catch (err) {
            return toolError(err);
          }
        },
      );
    },
  );

  // ── list_guests ───────────────────────────────────────────────────────────
  server.tool(
    "list_guests",
    "Returns the guest roster for the location: name, phone, email, and count of saved drink preferences. Optionally filter by partial name to look someone up.",
    {
      search: z
        .string()
        .optional()
        .describe("Partial guest name to search for. Omit to return all guests (up to 50)."),
    },
    async ({ search }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("list_guests", { search }, auth, async () => {
        try {
          const result = await listGuests(auth.supabase, auth.locationId, search);
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── get_guest_preferences ──────────────────────────────────────────────────
  server.tool(
    "get_guest_preferences",
    "Returns a guest's saved drink preferences (favorite / like / dislike / allergic) along with currently stocked products that match each preferred category. Look up by guest_id or partial name. If multiple guests match the name, returns the list for disambiguation.",
    {
      guest_id: z
        .number()
        .int()
        .optional()
        .describe("Exact guest ID. Takes priority over name if both are provided."),
      name: z
        .string()
        .optional()
        .describe("Partial guest name to search for. Used when guest_id is not known."),
    },
    async ({ guest_id, name }) => {
      const auth = await getAuth();
      if (auth.success === false) return authError(auth.error);
      return withAudit("get_guest_preferences", { guest_id, name }, auth, async () => {
        try {
          const result = await getGuestPreferences(auth.supabase, auth.locationId, { guest_id, name });
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          };
        } catch (err) {
          return toolError(err);
        }
      });
    },
  );

  // ── upsert_guest_preference (temporarily disabled) ────────────────────────
  // server.tool(
  //   "upsert_guest_preference",
  //   "Saves or updates a drink preference for a guest. Identify the guest by name (preferred for voice) or guest_id. The product type is matched by name — use plain category names like 'Wine', 'Beer', 'Whisky'. Calling again with the same guest+product type overwrites the previous level. Use 'allergic' for any allergy — this is safety-critical.",
  //   {
  //     guest_id: z.number().int().optional()
  //       .describe("Exact guest ID. Use this if you already know it from a prior list_guests or get_guest_preferences call."),
  //     guest_name: z.string().optional()
  //       .describe("Guest name as spoken. Used when guest_id is not known — matched partially and case-insensitively. Provide guest_id or guest_name, not both."),
  //     product_type_name: z.string()
  //       .describe("Drink category as spoken by the guest (e.g. 'Wine', 'Whisky', 'Beer', 'Spirits'). Matched partially and case-insensitively against the location's product types."),
  //     level: z.enum(["favorite", "like", "dislike", "allergic"])
  //       .describe("Preference level. Use 'allergic' for any allergy or intolerance — this is safety-critical."),
  //     notes: z.string().optional()
  //       .describe("Optional freeform notes (e.g. 'prefers it neat', 'only on special occasions')."),
  //   },
  //   async ({ guest_id, guest_name, product_type_name, level, notes }) => {
  //     const auth = await getAuth();
  //     if (auth.success === false) return authError(auth.error);
  //     return withAudit("upsert_guest_preference", { guest_id, guest_name, product_type_name, level, notes }, auth, async () => {
  //       try {
  //         const result = await upsertGuestPreference(auth.supabase, auth.locationId, {
  //           guest_id, guest_name, product_type_name, level, notes,
  //         });
  //         return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
  //       } catch (err) {
  //         return toolError(err);
  //       }
  //     });
  //   },
  // );

  return server;
}
