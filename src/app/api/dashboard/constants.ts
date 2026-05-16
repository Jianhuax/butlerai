// ── Status IDs (must match rfid_events_type and product_inventory_status tables) ──

export const STATUS = {
  AVAILABLE:  1,
  DEPLOYED:   2,
  IN_TRANSIT: 3,
  DAMAGED:    4,
  RETIRED:    5,
  LOST:       6,
  SOLD:       8,
  OFFLINE:    9,
} as const;

// ── Event type IDs (must match rfid_events_type table) ───────────────────────

export const EVENT_TYPE_ID = {
  STOCK_IN: 1,
  OUT:      2,
  TRANSFER: 3,
  DEPLOY:   4,
  STATUS:   5,
} as const;

// ── Thresholds ────────────────────────────────────────────────────────────────

export const LOW_STOCK_THRESHOLD  = 3;
export const OVERSTOCK_MIN_STOCK  = 4;
export const OVERSTOCK_THRESHOLD  = 0.8;
export const TEMP_HIGH            = 22;
export const TEMP_LOW             = 5;
export const TEMP_STALE_MS        = 2 * 60 * 60 * 1000; // 2 hours
export const STALE_IN_TRANSIT_MS  = 5 * 60 * 1000;      // 5 minutes
export const EVENTS_WINDOW_HOURS  = 48;
export const TOP_MOVERS_LIMIT     = 5;
export const ALERT_PRODUCTS_LIMIT = 10;
export const VELOCITY_HOUR_START  = 6;
export const VELOCITY_HOUR_END    = 23;
export const MAX_PAGE_SIZE        = 200;
export const DEFAULT_PAGE_SIZE    = 50;
