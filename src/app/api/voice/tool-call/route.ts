import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validateMcpToken } from "@/lib/mcp/auth";
import { applyMcpRateLimit } from "@/lib/rate-limiter";
import { withAudit } from "@/lib/mcp/audit";
import {
  resolveLocations,
  combineDashboards,
  combineAdvisories,
  combineDeltas,
} from "@/lib/mcp/tools/aggregate";
import { getDashboardSummary } from "@/lib/mcp/tools/dashboard";
import { listProducts } from "@/lib/mcp/tools/products";
import { listStorerooms } from "@/lib/mcp/tools/storerooms";
import { listNotifications } from "@/lib/mcp/tools/notifications";
import { getInventoryStatus } from "@/lib/mcp/tools/inventory-status";
import { getLowStockAlerts } from "@/lib/mcp/tools/low-stock-alerts";
import { getInventoryDelta } from "@/lib/mcp/tools/inventory-delta";
import { getReorderAdvisory } from "@/lib/mcp/tools/reorder-advisory";
import { createDraftOrder } from "@/lib/mcp/tools/draft-order";
import { getOrderHistory } from "@/lib/mcp/tools/order-history";
import { listGuests, getGuestPreferences, upsertGuestPreference } from "@/lib/mcp/tools/guests";

export const runtime = "nodejs";
export const maxDuration = 60;

// ── Request schema ────────────────────────────────────────────────────────────

const requestSchema = z.object({
  tool_name: z.string(),
  args: z.record(z.unknown()).default({}),
});

// ── Route handler ─────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  // 1. Rate limit — per-token, 60 req/min (mirrors MCP server policy)
  const rl = await applyMcpRateLimit(req);
  if (!rl.success) {
    const retryAfter = Math.ceil((rl.reset - Date.now()) / 1000);
    return NextResponse.json(
      { error: "rate_limit_exceeded", retry_after: retryAfter },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  // 2. Auth — validateMcpToken returns { supabase, locationId, locationIds,
  //    locations, userId }, which is the exact shape resolveLocations() expects.
  //    Single auth call; no double round-trip.
  const token = req.headers.get("authorization")?.replace("Bearer ", "") ?? "";
  const auth = await validateMcpToken(token);
  if (auth.success === false) {
    return NextResponse.json({ error: auth.error }, { status: 401 });
  }

  // Honour x-selected-location for single-location tools.
  // getAuthHeadersWithSelectedLocation() sends this header on every call so
  // a mid-session location switch is reflected immediately.
  const selectedHeader = req.headers.get("x-selected-location");
  const effectiveLocationId = selectedHeader
    ? parseInt(selectedHeader, 10) || auth.locationId
    : auth.locationId;

  // 3. Validate body
  const body = await req.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { tool_name, args } = parsed.data;

  // 4. Dispatch + audit (withAudit is fire-and-forget — never delays response)
  try {
    const result = await withAudit(
      tool_name,
      args,
      {
        userId: auth.userId,
        locationId: effectiveLocationId,
        supabase: auth.supabase,
      },
      () => dispatch(tool_name, args, auth, effectiveLocationId),
    );
    return NextResponse.json({ result: JSON.stringify(result, null, 2) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "unknown_tool") {
      return NextResponse.json(
        { error: `Unknown tool: ${tool_name}` },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ── Dispatch ──────────────────────────────────────────────────────────────────

type Auth = Extract<
  Awaited<ReturnType<typeof validateMcpToken>>,
  { success: true }
>;

async function dispatch(
  tool_name: string,
  args: Record<string, unknown>,
  auth: Auth,
  effectiveLocationId: number,
): Promise<unknown> {
  const { supabase } = auth;

  switch (tool_name) {
    // ── Multi-location tools ───────────────────────────────────────────────

    case "get_dashboard_summary": {
      const resolution = resolveLocations(
        auth,
        args.location_ids as number[] | undefined,
      );
      if (resolution.mode === "error") throw new Error(resolution.reason);
      if (resolution.mode === "single") {
        return getDashboardSummary(supabase, resolution.locationId);
      }
      const results = await Promise.allSettled(
        resolution.locations.map((loc) =>
          getDashboardSummary(supabase, loc.id).then((data) => ({
            locationId: loc.id,
            locationName: loc.name,
            data,
          })),
        ),
      );
      const fulfilled = results
        .filter(
          (r): r is PromiseFulfilledResult<any> => r.status === "fulfilled",
        )
        .map((r) => r.value);
      if (fulfilled.length === 0)
        throw new Error("No data available for any location");
      return combineDashboards(fulfilled);
    }

    case "get_reorder_advisory": {
      const { location_ids, ...restArgs } = args;
      const resolution = resolveLocations(
        auth,
        location_ids as number[] | undefined,
      );
      if (resolution.mode === "error") throw new Error(resolution.reason);
      if (resolution.mode === "single") {
        return getReorderAdvisory(supabase, resolution.locationId, restArgs);
      }
      const results = await Promise.allSettled(
        resolution.locations.map((loc) =>
          getReorderAdvisory(supabase, loc.id, restArgs).then((data) => ({
            locationId: loc.id,
            locationName: loc.name,
            data,
          })),
        ),
      );
      const fulfilled = results
        .filter(
          (r): r is PromiseFulfilledResult<any> => r.status === "fulfilled",
        )
        .map((r) => r.value);
      if (fulfilled.length === 0)
        throw new Error("No data available for any location");
      return combineAdvisories(fulfilled);
    }

    case "get_inventory_delta": {
      const { location_ids, ...restArgs } = args;
      const resolution = resolveLocations(
        auth,
        location_ids as number[] | undefined,
      );
      if (resolution.mode === "error") throw new Error(resolution.reason);
      if (resolution.mode === "single") {
        return getInventoryDelta(supabase, resolution.locationId, restArgs);
      }
      const results = await Promise.allSettled(
        resolution.locations.map((loc) =>
          getInventoryDelta(supabase, loc.id, restArgs).then((data) => ({
            locationId: loc.id,
            locationName: loc.name,
            data,
          })),
        ),
      );
      const fulfilled = results
        .filter(
          (r): r is PromiseFulfilledResult<any> => r.status === "fulfilled",
        )
        .map((r) => r.value);
      if (fulfilled.length === 0)
        throw new Error("No data available for any location");
      return combineDeltas(fulfilled);
    }

    // ── Single-location tools ──────────────────────────────────────────────

    case "list_products": {
      const PRODUCT_STATUSES = ["Empty", "Low Stock", "Good"] as const;
      type ProductStatus = (typeof PRODUCT_STATUSES)[number];
      const productStatus = PRODUCT_STATUSES.includes(
        args.status as ProductStatus,
      )
        ? (args.status as ProductStatus)
        : undefined;
      return listProducts(supabase, effectiveLocationId, productStatus);
    }

    case "list_storerooms":
      return listStorerooms(supabase, effectiveLocationId);

    case "list_notifications": {
      const NOTIFICATION_STATUSES = ["read", "unread"] as const;
      type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];
      const notificationStatus = NOTIFICATION_STATUSES.includes(
        args.status as NotificationStatus,
      )
        ? (args.status as NotificationStatus)
        : undefined;
      return listNotifications(
        supabase,
        effectiveLocationId,
        notificationStatus,
      );
    }

    case "get_inventory_status":
      return getInventoryStatus(
        supabase,
        effectiveLocationId,
        args.category as string | undefined,
      );

    case "get_low_stock_alerts":
      return getLowStockAlerts(supabase, effectiveLocationId);

    case "create_draft_order":
      return createDraftOrder(
        supabase,
        effectiveLocationId,
        auth.userId,
        args.items as { name: string; qty: number }[],
      );

    case "get_order_history":
      return getOrderHistory(
        supabase,
        effectiveLocationId,
        args.date_from as string | undefined,
        args.date_to as string | undefined,
      );

    case "list_guests":
      return listGuests(
        supabase,
        effectiveLocationId,
        args.search as string | undefined,
      );

    case "get_guest_preferences":
      return getGuestPreferences(supabase, effectiveLocationId, {
        guest_id: args.guest_id as number | undefined,
        name: args.name as string | undefined,
      });

    case "upsert_guest_preference":
      return upsertGuestPreference(supabase, effectiveLocationId, {
        guest_id: args.guest_id as number | undefined,
        guest_name: args.guest_name as string | undefined,
        product_type_name: args.product_type_name as string,
        level: args.level as "favorite" | "like" | "dislike" | "allergic",
        notes: args.notes as string | undefined,
      });

    default:
      throw new Error("unknown_tool");
  }
}
