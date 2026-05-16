import { supabase } from "@/lib/supabase/smart-client";
import type {
  StatusBreakdown,
  AlertItem as AlertProduct,
  StockLevelItem,
  StoreroomStats,
  ZoneData,
  HourlyBucket,
  TopMover,
  OfflineTagAlert,
  DashboardSummary,
} from "@/app/api/dashboard/types";
import {
  STATUS,
  EVENT_TYPE_ID,
  LOW_STOCK_THRESHOLD,
  OVERSTOCK_MIN_STOCK,
  OVERSTOCK_THRESHOLD,
  TEMP_HIGH,
  TEMP_LOW,
  TEMP_STALE_MS,
  STALE_IN_TRANSIT_MS,
  EVENTS_WINDOW_HOURS,
  TOP_MOVERS_LIMIT,
  ALERT_PRODUCTS_LIMIT,
  VELOCITY_HOUR_START,
  VELOCITY_HOUR_END,
} from "./constants";

// ── Raw DB types (private to this file) ──────────────────────────────────────

type CatalogRaw = { name: string; image_url: string | null; per_case?: number | null } | null;

type InventoryStockRaw = {
  id: number;
  storeroom_id: number | null;
  zone_id: number | null;
  status: number | null;
  updated_at: string | null;
};

type ProductTagRaw = {
  id: number;
  tag_epc: string | null;
  product_inventory_stock: InventoryStockRaw[] | InventoryStockRaw | null;
};

type HotelProductRaw = {
  id: number;
  sku: string | null;
  barcode: string | null;
  selling_price: number | null;
  cost_price: number | null;
  products_catalog: CatalogRaw | CatalogRaw[];
  products_tag: ProductTagRaw[] | ProductTagRaw | null;
};

type ProductRefRaw = {
  id: number;
  location_id: number;
  products_catalog: CatalogRaw | CatalogRaw[];
};

type OfflineTagRaw = {
  id: number;
  tag_epc: string | null;
  products: ProductRefRaw | ProductRefRaw[] | null;
  product_inventory_stock: InventoryStockRaw[] | InventoryStockRaw | null;
};

type TagProductRaw = {
  id: number;
  products: ProductRefRaw | ProductRefRaw[] | null;
};

type RfidEventRaw = {
  id: number;
  event_type_id: number | null;
  area_from: string | null;
  area_to: string | null;
  created_at: string;
  products_tag: TagProductRaw | TagProductRaw[] | null;
  rfid_events_type: { event_type: string } | { event_type: string }[] | null;
};

type StoreroomRaw = {
  id: number;
  name: string;
  location: string | null;
  reader_serial: string | null;
  temperature_tag_id: string | null;
  requires_temperature_tag: boolean | null;
};

type ZoneRaw = { id: number; name: string; reader_serial?: string | null };

type TempReadingRaw = {
  storeroom_id: number | null;
  temperature_celsius: number;
  recorded_at: string;
};

type ReaderAssignmentRaw = {
  storeroom_id: number | null;
  antenna_reader:
    | { id: number; model: string | null; serial_no: string | null }
    | { id: number; model: string | null; serial_no: string | null }[]
    | null;
};

// ── Normalised intermediate types ─────────────────────────────────────────────

type ProductEntry = {
  productId: number;
  productName: string;
  imageUrl: string | null;
  sku: string | null;
  barcode: string | null;
  unitPrice: number;
  costPrice: number;
  totalStock: number;
  totalValue: number;
  totalCostValue: number;
  globalStatusBreakdown: StatusBreakdown;
};

type StoreroomAccum = {
  statusBreakdown: StatusBreakdown;
  totalItems: number;
  totalValue: number;
  productDisplayStock: Map<number, number>;
};

export type OfflineTagRow = {
  product_tag_id:   number;
  product_id:       number | null;
  tag_epc:          string | null;
  product_name:     string;
  image_url:        string | null;
  tag_status:       string;
  last_event_time:  string | null;
  current_location: string | null;
  time_elapsed:     string | null;
};

export type ProductEventRow = {
  eventId:         number;
  eventTypeId:     number | null;
  productTagId:    number | null;
  productId:       number | null;
  productName:     string;
  imageUrl:        string | null;
  eventType:       string | null;
  lastEventTime:   string;
  areaFrom:        string | null;
  areaTo:          string | null;
  oldLocation:     string | null;
  currentLocation: string | null;
};

export type StockRow = {
  id:            number;
  storeroom_id:  number | null;
  zone_id:       number | null;
  status:        number | null;
  updated_at:    string | null;
  product_id:    number;
  tag_id:        number;
  tag_epc:       string | null;
  product_name:  string;
  image_url:     string | null;
  selling_price: number;
  cost_price:    number;
  sku:           string | null;
  barcode:       string | null;
  per_case:      number | null;
};

export type DashboardData = {
  hotelProducts: HotelProductRaw[];
  storerooms: StoreroomRaw[];
  zones: ZoneRaw[];
  offlineTagsRaw: OfflineTagRaw[];
  readerAssignments: ReaderAssignmentRaw[];
  tempReadingsRaw: TempReadingRaw[];
  productEventsRaw: RfidEventRaw[];
};

// ── Private utilities ─────────────────────────────────────────────────────────

function emptyBreakdown(): StatusBreakdown {
  return { available: 0, deployed: 0, inTransit: 0, damaged: 0, retired: 0, lost: 0, sold: 0, offline: 0 };
}

function incBreakdown(bd: StatusBreakdown, statusId: number) {
  switch (statusId) {
    case STATUS.AVAILABLE:  bd.available++;  break;
    case STATUS.DEPLOYED:   bd.deployed++;   break;
    case STATUS.IN_TRANSIT: bd.inTransit++;  break;
    case STATUS.DAMAGED:    bd.damaged++;    break;
    case STATUS.RETIRED:    bd.retired++;    break;
    case STATUS.LOST:       bd.lost++;       break;
    case STATUS.SOLD:       bd.sold++;       break;
    case STATUS.OFFLINE:    bd.offline++;    break;
  }
}

function makeHourLabel(h: number): string {
  if (h === 0)  return "12AM";
  if (h < 12)   return `${h}AM`;
  if (h === 12) return "12PM";
  return `${h - 12}PM`;
}

function formatTimeElapsed(lastTime: string): string {
  const secs = Math.round((Date.now() - new Date(lastTime).getTime()) / 1000);
  if (secs < 60)    return `${secs} sec${secs === 1 ? "" : "s"} ago`;
  if (secs < 3600)  { const m = Math.round(secs / 60);   return `${m} min${m === 1 ? "" : "s"} ago`; }
  if (secs < 86400) { const h = Math.round(secs / 3600); return `${h} hour${h === 1 ? "" : "s"} ago`; }
  const d = Math.round(secs / 86400);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

// ── Fetch ─────────────────────────────────────────────────────────────────────

export async function fetchDashboardData(
  locationId: number,
): Promise<{ data: DashboardData | null; error: string | null }> {
  const eventsSince = new Date(Date.now() - EVENTS_WINDOW_HOURS * 60 * 60 * 1000).toISOString();

  const [
    hotelProductsResult,
    storeroomsResult,
    zonesResult,
    offlineTagsResult,
    readerAssignmentsResult,
    tempReadingsResult,
    productEventsResult,
  ] = await Promise.all([
    supabase
      .from("products")
      .select(`
        id, sku, barcode, selling_price, cost_price,
        products_catalog ( name, per_case, size, image_url, unit_id, units ( name, symbol ) ),
        products_tag (
          id, tag_epc,
          product_inventory_stock ( id, storeroom_id, zone_id, status, updated_at )
        )
      `)
      .eq("location_id", locationId)
      .eq("status", 1),

    supabase
      .from("storerooms")
      .select("id, name, location, reader_serial, temperature_tag_id, requires_temperature_tag")
      .eq("location_id", locationId)
      .eq("status", 1),

    supabase
      .from("zones")
      .select("id, name, reader_serial")
      .eq("location_id", locationId)
      .eq("status", 1),

    supabase
      .from("products_tag")
      .select(`
        id, tag_epc,
        products!inner ( id, location_id, products_catalog ( name, image_url ) ),
        product_inventory_stock ( id, status, updated_at )
      `)
      .eq("products.location_id", locationId),

    supabase
      .from("storeroom_outlet_antenna_reader")
      .select("storeroom_id, antenna_reader ( id, model, serial_no )")
      .not("storeroom_id", "is", null),

    supabase
      .from("temperature_readings")
      .select("storeroom_id, temperature_celsius, recorded_at")
      .eq("location_id", locationId)
      .order("recorded_at", { ascending: false })
      .limit(500),

    supabase
      .from("rfid_events")
      .select(`
        id, event_type_id, area_from, area_to, created_at,
        products_tag!inner (
          id,
          products!inner ( id, location_id, products_catalog ( name, image_url ) )
        ),
        rfid_events_type ( event_type )
      `)
      .eq("products_tag.products.location_id", locationId)
      .gte("created_at", eventsSince)
      .order("created_at", { ascending: false }),
  ]);

  const error =
    hotelProductsResult.error?.message     ??
    storeroomsResult.error?.message        ??
    zonesResult.error?.message             ??
    offlineTagsResult.error?.message       ??
    readerAssignmentsResult.error?.message ??
    tempReadingsResult.error?.message      ??
    productEventsResult.error?.message     ??
    null;

  if (error) return { data: null, error };

  return {
    data: {
      hotelProducts:     (hotelProductsResult.data     ?? []) as HotelProductRaw[],
      storerooms:        (storeroomsResult.data         ?? []) as StoreroomRaw[],
      zones:             (zonesResult.data              ?? []) as ZoneRaw[],
      offlineTagsRaw:    (offlineTagsResult.data        ?? []) as OfflineTagRaw[],
      readerAssignments: (readerAssignmentsResult.data  ?? []) as ReaderAssignmentRaw[],
      tempReadingsRaw:   (tempReadingsResult.data       ?? []) as TempReadingRaw[],
      productEventsRaw:  (productEventsResult.data      ?? []) as RfidEventRaw[],
    },
    error: null,
  };
}

// ── Normalisers ───────────────────────────────────────────────────────────────

export function normalizeProductEvents(raw: RfidEventRaw[]): ProductEventRow[] {
  return raw.map((ev) => {
    const tag     = Array.isArray(ev.products_tag) ? ev.products_tag[0] : ev.products_tag;
    const product = tag     ? (Array.isArray(tag.products)             ? tag.products[0]             : tag.products)             : null;
    const catalog = product ? (Array.isArray(product.products_catalog) ? product.products_catalog[0] : product.products_catalog) : null;
    const evtType = ev.rfid_events_type
      ? (Array.isArray(ev.rfid_events_type) ? ev.rfid_events_type[0]?.event_type : ev.rfid_events_type.event_type)
      : null;
    const typeId = ev.event_type_id ?? null;
    return {
      eventId:         ev.id,
      eventTypeId:     typeId,
      productTagId:    tag?.id            ?? null,
      productId:       product?.id        ?? null,
      productName:     catalog?.name      ?? "Unknown Product",
      imageUrl:        catalog?.image_url ?? null,
      eventType:       ev.area_to === "Outlet" ? "DEPLOYED" : evtType,
      lastEventTime:   ev.created_at,
      areaFrom:        ev.area_from,
      areaTo:          ev.area_to,
      oldLocation:     ev.area_from,
      currentLocation:
        typeId === EVENT_TYPE_ID.OUT    ? null :
        typeId === EVENT_TYPE_ID.STATUS ? ev.area_from :
        typeId !== null && ([EVENT_TYPE_ID.STOCK_IN, EVENT_TYPE_ID.TRANSFER, EVENT_TYPE_ID.DEPLOY] as number[]).includes(typeId) ? ev.area_to : null,
    } satisfies ProductEventRow;
  });
}

export function flattenStockRows(hotelProducts: HotelProductRaw[]): StockRow[] {
  return hotelProducts.flatMap((product) => {
    const catalog = Array.isArray(product.products_catalog) ? product.products_catalog[0] : product.products_catalog;
    const tags: ProductTagRaw[] = Array.isArray(product.products_tag) ? product.products_tag : [];
    return tags.flatMap((tag) => {
      const stockRows: InventoryStockRaw[] = Array.isArray(tag.product_inventory_stock)
        ? tag.product_inventory_stock
        : [];
      return stockRows.map((pis) => ({
        id:            pis.id,
        storeroom_id:  pis.storeroom_id,
        zone_id:       pis.zone_id,
        status:        pis.status,
        updated_at:    pis.updated_at,
        product_id:    product.id,
        tag_id:        tag.id,
        tag_epc:       tag.tag_epc,
        product_name:  catalog?.name        ?? "Unknown Product",
        image_url:     catalog?.image_url   ?? null,
        selling_price: product.selling_price ?? 0,
        cost_price:    product.cost_price    ?? 0,
        sku:           product.sku           ?? null,
        barcode:       product.barcode       ?? null,
        per_case:      catalog?.per_case     ?? null,
      } satisfies StockRow));
    });
  });
}

export function deriveOfflineTags(
  rawTags: OfflineTagRaw[],
): { offlineTags: OfflineTagRow[]; staleCount: number } {
  const offlineTags: OfflineTagRow[] = [];
  let staleCount = 0;

  for (const tag of rawTags) {
    const product   = Array.isArray(tag.products) ? tag.products[0] : tag.products;
    const catalog   = product ? (Array.isArray(product.products_catalog) ? product.products_catalog[0] : product.products_catalog) : null;
    const stockRows: InventoryStockRaw[] = Array.isArray(tag.product_inventory_stock) ? tag.product_inventory_stock : [];
    const latestStock = stockRows.sort((a, b) =>
      new Date(b.updated_at ?? 0).getTime() - new Date(a.updated_at ?? 0).getTime()
    )[0];

    const statusNum = latestStock ? Number(latestStock.status) : null;

    if (statusNum === STATUS.IN_TRANSIT) {
      const ageMs = latestStock?.updated_at
        ? Date.now() - new Date(latestStock.updated_at).getTime()
        : Infinity;
      if (ageMs > STALE_IN_TRANSIT_MS) staleCount++;
    }

    const isOffline = !latestStock || (statusNum !== STATUS.AVAILABLE && statusNum !== STATUS.DEPLOYED);
    if (!isOffline) continue;

    const lastTime = latestStock?.updated_at ?? null;
    offlineTags.push({
      product_tag_id:   tag.id,
      product_id:       product?.id         ?? null,
      tag_epc:          tag.tag_epc         ?? null,
      product_name:     catalog?.name       ?? "Unknown Product",
      image_url:        catalog?.image_url  ?? null,
      tag_status:       statusNum === STATUS.IN_TRANSIT ? "In Transit" : "Offline",
      last_event_time:  lastTime,
      current_location: null,
      time_elapsed:     lastTime ? formatTimeElapsed(lastTime) : null,
    } satisfies OfflineTagRow);
  }

  return { offlineTags, staleCount };
}

export function buildOfflineStockMap(offlineTags: OfflineTagRow[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const tag of offlineTags) {
    // Only count in-transit tags toward displayStock — damaged/retired/lost tags
    // should not inflate stock counts or affect Empty/Low Stock classification.
    if (tag.product_id && tag.tag_status === "In Transit") {
      map.set(tag.product_id, (map.get(tag.product_id) ?? 0) + 1);
    }
  }
  return map;
}

export function buildProductMap(
  allStock: StockRow[],
  hotelProducts: HotelProductRaw[],
): {
  productMap: Map<number, ProductEntry>;
  globalStatusTotals: StatusBreakdown;
  storeroomStockMap: Map<number, StoreroomAccum>;
  zoneStockCount: Map<number, number>;
  zoneProductIds: Map<number, Set<number>>;
} {
  const priceByProductId = new Map<number, number>();
  const costByProductId  = new Map<number, number>();
  hotelProducts.forEach((p) => {
    if (p.selling_price) priceByProductId.set(p.id, p.selling_price);
    if (p.cost_price)    costByProductId.set(p.id, p.cost_price);
  });

  const productMap         = new Map<number, ProductEntry>();
  const globalStatusTotals = emptyBreakdown();
  const storeroomStockMap  = new Map<number, StoreroomAccum>();
  const zoneStockCount     = new Map<number, number>();
  const zoneProductIds     = new Map<number, Set<number>>();

  allStock.forEach((row) => {
    const productId = row.product_id;
    if (!productId) return;

    const statusId  = row.status ?? STATUS.AVAILABLE;
    const unitPrice = priceByProductId.get(productId) ?? row.selling_price ?? 0;
    const costPrice = costByProductId.get(productId)  ?? row.cost_price    ?? 0;

    if (!productMap.has(productId)) {
      productMap.set(productId, {
        productId,
        productName: row.product_name,
        imageUrl:    row.image_url,
        sku:         row.sku,
        barcode:     row.barcode,
        unitPrice,
        costPrice,
        totalStock:            0,
        totalValue:            0,
        totalCostValue:        0,
        globalStatusBreakdown: emptyBreakdown(),
      });
    }

    const entry = productMap.get(productId)!;
    entry.totalStock++;
    incBreakdown(entry.globalStatusBreakdown, statusId);
    incBreakdown(globalStatusTotals, statusId);

    if (row.storeroom_id) {
      if (!storeroomStockMap.has(row.storeroom_id)) {
        storeroomStockMap.set(row.storeroom_id, {
          statusBreakdown:     emptyBreakdown(),
          totalItems:          0,
          totalValue:          0,
          productDisplayStock: new Map(),
        });
      }
      const sr = storeroomStockMap.get(row.storeroom_id)!;
      sr.totalItems++;
      if (statusId === STATUS.AVAILABLE || statusId === STATUS.DEPLOYED) {
        sr.totalValue += unitPrice;
      }
      incBreakdown(sr.statusBreakdown, statusId);
      if (statusId === STATUS.AVAILABLE || statusId === STATUS.DEPLOYED) {
        sr.productDisplayStock.set(productId, (sr.productDisplayStock.get(productId) ?? 0) + 1);
      } else if (!sr.productDisplayStock.has(productId)) {
        sr.productDisplayStock.set(productId, 0);
      }
    }

    if (row.zone_id && (statusId === STATUS.AVAILABLE || statusId === STATUS.DEPLOYED)) {
      zoneStockCount.set(row.zone_id, (zoneStockCount.get(row.zone_id) ?? 0) + 1);
      if (!zoneProductIds.has(row.zone_id)) zoneProductIds.set(row.zone_id, new Set());
      zoneProductIds.get(row.zone_id)!.add(productId);
    }
  });

  // Fold in zero-stock products so they appear in stock levels
  hotelProducts.forEach((p) => {
    if (productMap.has(p.id)) return;
    const catalog = Array.isArray(p.products_catalog) ? p.products_catalog[0] : p.products_catalog;
    productMap.set(p.id, {
      productId:             p.id,
      productName:           catalog?.name      ?? "Unknown Product",
      imageUrl:              catalog?.image_url ?? null,
      sku:                   p.sku              ?? null,
      barcode:               p.barcode          ?? null,
      unitPrice:             p.selling_price    ?? 0,
      costPrice:             p.cost_price       ?? 0,
      totalStock:            0,
      totalValue:            0,
      totalCostValue:        0,
      globalStatusBreakdown: emptyBreakdown(),
    });
  });

  productMap.forEach((entry) => {
    entry.unitPrice   = priceByProductId.get(entry.productId) ?? entry.unitPrice;
    entry.costPrice   = costByProductId.get(entry.productId)  ?? entry.costPrice;
    const activeUnits = entry.globalStatusBreakdown.available + entry.globalStatusBreakdown.deployed;
    entry.totalValue      = Math.round(activeUnits * entry.unitPrice * 100) / 100;
    entry.totalCostValue  = Math.round(activeUnits * entry.costPrice * 100) / 100;
  });

  return { productMap, globalStatusTotals, storeroomStockMap, zoneStockCount, zoneProductIds };
}

export function buildStockAnalysis(
  productMap: Map<number, ProductEntry>,
  offlineStockByProduct: Map<number, number>,
): {
  stockLevels: StockLevelItem[];
  emptyCount: number;
  lowStockCount: number;
  goodCount: number;
  emptyProducts: AlertProduct[];
  lowStockProducts: AlertProduct[];
  overstockProducts: AlertProduct[];
  reconVarianceProducts: AlertProduct[];
} {
  let emptyCount = 0, lowStockCount = 0, goodCount = 0;
  const emptyProducts: AlertProduct[]    = [];
  const lowStockProducts: AlertProduct[] = [];

  const stockLevels = Array.from(productMap.values()).map((p) => {
    const { available, deployed } = p.globalStatusBreakdown;
    const offlineStock = offlineStockByProduct.get(p.productId) ?? 0;
    const displayStock = available + deployed + offlineStock;

    let status: "Empty" | "Low Stock" | "Good" = "Good";
    if (displayStock === 0) {
      status = "Empty";
      emptyCount++;
      emptyProducts.push({ productId: p.productId, productName: p.productName, totalUnits: p.totalStock, available, deployed });
    } else if (displayStock < LOW_STOCK_THRESHOLD) {
      status = "Low Stock";
      lowStockCount++;
      lowStockProducts.push({ productId: p.productId, productName: p.productName, totalUnits: p.totalStock, available, deployed });
    } else {
      goodCount++;
    }

    return {
      productId:       p.productId,
      product:         p.productName,
      sku:             p.sku,
      barcode:         p.barcode,
      stock:           displayStock,
      totalStock:      p.totalStock,
      totalValue:      p.totalValue,
      status,
      statusBreakdown: p.globalStatusBreakdown,
    };
  });

  stockLevels.sort((a, b) => {
    const pri = { Empty: 0, "Low Stock": 1, Good: 2 };
    return pri[a.status] - pri[b.status];
  });

  const overstockProducts = stockLevels
    .filter((item) => {
      const activeUnits = item.statusBreakdown.available + item.statusBreakdown.deployed;
      return activeUnits >= OVERSTOCK_MIN_STOCK && item.statusBreakdown.available / activeUnits >= OVERSTOCK_THRESHOLD;
    })
    .slice(0, ALERT_PRODUCTS_LIMIT)
    .map((item) => ({ productId: item.productId, productName: item.product, totalUnits: item.totalStock, available: item.statusBreakdown.available, deployed: item.statusBreakdown.deployed }));

  const reconVarianceProducts = stockLevels
    .filter((item) => (item.statusBreakdown.damaged + item.statusBreakdown.lost + item.statusBreakdown.retired) > 0)
    .slice(0, ALERT_PRODUCTS_LIMIT)
    .map((item) => ({ productId: item.productId, productName: item.product, totalUnits: item.totalStock, available: item.statusBreakdown.available, deployed: item.statusBreakdown.deployed }));

  return { stockLevels, emptyCount, lowStockCount, goodCount, emptyProducts, lowStockProducts, overstockProducts, reconVarianceProducts };
}

export function buildStoreroomStats(
  storerooms: StoreroomRaw[],
  storeroomStockMap: Map<number, StoreroomAccum>,
  tempReadingsRaw: TempReadingRaw[],
  readerAssignments: ReaderAssignmentRaw[],
): StoreroomStats[] {
  const latestTempByStoreroom = new Map<number, { tempCelsius: number; recordedAt: string }>();
  for (const tr of tempReadingsRaw) {
    if (tr.storeroom_id != null && !latestTempByStoreroom.has(tr.storeroom_id)) {
      latestTempByStoreroom.set(tr.storeroom_id, {
        tempCelsius: Number(tr.temperature_celsius),
        recordedAt:  tr.recorded_at,
      });
    }
  }

  const locationStoreroomIds = new Set(storerooms.map((sr) => sr.id));
  const readersByStoreroom   = new Map<number, string | null>();
  readerAssignments.forEach((ra) => {
    const sid = ra.storeroom_id;
    if (!sid || !locationStoreroomIds.has(sid)) return;
    const reader = Array.isArray(ra.antenna_reader) ? ra.antenna_reader[0] : ra.antenna_reader;
    if (reader?.serial_no && !readersByStoreroom.has(sid)) {
      readersByStoreroom.set(sid, reader.serial_no);
    }
  });

  return storerooms.map((sr) => {
    const stock       = storeroomStockMap.get(sr.id);
    const temp        = latestTempByStoreroom.get(sr.id);
    const tempCelsius = temp?.tempCelsius ?? null;
    const tempIsStale = temp?.recordedAt
      ? Date.now() - new Date(temp.recordedAt).getTime() > TEMP_STALE_MS
      : true;

    let tempStatus: "ok" | "high" | "low" | "no-sensor" = "no-sensor";
    if (tempCelsius !== null && !tempIsStale) {
      if (tempCelsius > TEMP_HIGH)     tempStatus = "high";
      else if (tempCelsius < TEMP_LOW) tempStatus = "low";
      else                             tempStatus = "ok";
    }

    return {
      id:                     sr.id,
      name:                   sr.name,
      location:               sr.location ?? "",
      totalItems:             stock?.totalItems ?? 0,
      totalValue:             Math.round((stock?.totalValue ?? 0) * 100) / 100,
      statusBreakdown:        stock?.statusBreakdown ?? emptyBreakdown(),
      readerSerial:           readersByStoreroom.get(sr.id) ?? sr.reader_serial ?? null,
      requiresTemperatureTag: sr.requires_temperature_tag ?? false,
      temperatureTagId:       sr.temperature_tag_id ?? null,
      tempCelsius,
      tempStatus,
      tempRecordedAt:         temp?.recordedAt ?? null,
    };
  });
}

export function buildZoneDistribution(
  zones: ZoneRaw[],
  zoneStockCount: Map<number, number>,
  zoneProductIds: Map<number, Set<number>>,
): ZoneData[] {
  return zones
    .map((z) => ({
      id:             z.id,
      name:           z.name,
      value:          zoneStockCount.get(z.id) ?? 0,
      uniqueProducts: zoneProductIds.get(z.id)?.size ?? 0,
      readerSerial:   z.reader_serial ?? null,
    }))
    .sort((a, b) => b.value - a.value);
}

export function buildSummaryTotals(
  productMap: Map<number, ProductEntry>,
  globalStatusTotals: StatusBreakdown,
  storerooms: StoreroomRaw[],
  zones: ZoneRaw[],
  offlineTags: OfflineTagRow[],
  allStock: StockRow[],
  staleCount: number,
): DashboardSummary["summary"] {
  const totalItems = globalStatusTotals.available + globalStatusTotals.deployed + globalStatusTotals.inTransit;
  const totalValue = Array.from(productMap.values()).reduce((s, p) => s + p.totalValue, 0);
  const totalCost  = Array.from(productMap.values()).reduce((s, p) => s + p.totalCostValue, 0);

  const uniqueTagIds  = new Set(allStock.map((r) => r.tag_id).filter(Boolean));
  const totalTags     = uniqueTagIds.size;
  const offlineCount  = offlineTags.length;
  const rfidHealthPct = totalTags > 0
    ? Math.round(((totalTags - offlineCount) / totalTags) * 1000) / 10
    : 100;

  return {
    totalStorerooms:     storerooms.length,
    totalZones:          zones.length,
    totalProducts:       productMap.size,
    totalItems,
    totalValue:          Math.round(totalValue * 100) / 100,
    totalCost:           Math.round(totalCost * 100) / 100,
    availableUnits:      globalStatusTotals.available,
    deployedUnits:       globalStatusTotals.deployed,
    inTransitUnits:      globalStatusTotals.inTransit,
    rfidHealthPct,
    offlineTagCount:     offlineCount,
    staleInTransitCount: staleCount,
  };
}

export function toOfflineTagAlert(t: OfflineTagRow): OfflineTagAlert {
  return {
    productId:       t.product_id,
    productName:     t.product_name,
    tagEpc:          t.tag_epc,
    tagStatus:       t.tag_status,
    lastEventTime:   t.last_event_time,
    currentLocation: t.current_location,
    timeElapsed:     t.time_elapsed,
  };
}

export function buildVelocityAndMovers(
  productEvents: ProductEventRow[],
  todayStartMs: number,
): { velocity: HourlyBucket[]; topMovers: { deployed: TopMover[]; restocked: TopMover[] } } {
  const yesterdayStartMs = todayStartMs - 24 * 60 * 60 * 1000;
  const todayBuckets     = new Array(24).fill(0);
  const yesterdayBuckets = new Array(24).fill(0);

  for (const ev of productEvents) {
    const t = ev.lastEventTime;
    if (!t) continue;
    const evMs = new Date(t).getTime();
    const hour = new Date(t).getHours();
    if (evMs >= todayStartMs)          todayBuckets[hour]++;
    else if (evMs >= yesterdayStartMs) yesterdayBuckets[hour]++;
  }

  const velocity = [];
  for (let h = VELOCITY_HOUR_START; h <= VELOCITY_HOUR_END; h++) {
    velocity.push({ hour: makeHourLabel(h), today: todayBuckets[h], yesterday: yesterdayBuckets[h] });
  }

  const deployedMap  = new Map<number, { name: string; imageUrl: string | null; count: number; locations: Set<string> }>();
  const restockedMap = new Map<number, { name: string; imageUrl: string | null; count: number; locations: Set<string> }>();

  for (const ev of productEvents) {
    if (!ev.lastEventTime) continue;
    if (new Date(ev.lastEventTime).getTime() < todayStartMs) continue;
    const pid = ev.productId;
    if (!pid) continue;

    const name     = ev.productName ?? "Unknown Product";
    const imageUrl = ev.imageUrl    ?? null;
    const location = ev.currentLocation ?? ev.areaTo ?? "";

    if (ev.eventTypeId === EVENT_TYPE_ID.DEPLOY || ev.areaTo === "Outlet") {
      if (!deployedMap.has(pid)) deployedMap.set(pid, { name, imageUrl, count: 0, locations: new Set() });
      const e = deployedMap.get(pid)!;
      e.count++;
      if (location) e.locations.add(location);
    }

    if (ev.eventTypeId === EVENT_TYPE_ID.STOCK_IN || ev.eventTypeId === EVENT_TYPE_ID.TRANSFER) {
      if (!restockedMap.has(pid)) restockedMap.set(pid, { name, imageUrl, count: 0, locations: new Set() });
      const e = restockedMap.get(pid)!;
      e.count++;
      if (location) e.locations.add(location);
    }
  }

  const toTopMover = (map: typeof deployedMap) =>
    Array.from(map.entries())
      .map(([productId, d]) => ({ productId, productName: d.name, imageUrl: d.imageUrl, count: d.count, locations: Array.from(d.locations) }))
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_MOVERS_LIMIT);

  return {
    velocity,
    topMovers: { deployed: toTopMover(deployedMap), restocked: toTopMover(restockedMap) },
  };
}
