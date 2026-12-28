export const GST_RATE = 0.18;
export const MAX_LINE_ITEMS = 25;
export const MAX_ITEM_QTY = 500;

export interface CatalogProductDoc {
  id: string;
  sku: string;
  name: string;
  priceInr: number;
  stockQty: number;
  available: boolean;
  material: string;
  archetype?: string;
}

export interface RequestedCartItemInput {
  productId?: unknown;
  qty?: unknown;
  color?: unknown;
}

export interface ServerPricedLineItem {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitPriceInr: number;
  color: string;
  material: string;
}

export interface ServerTotalsResult {
  items: ServerPricedLineItem[];
  subtotalInr: number;
  taxInr: number;
  totalInr: number;
  itemCount: number;
}

const VALID_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;

function sanitizeColor(raw: unknown): string {
  if (typeof raw !== "string") return "#D8CFC3";
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (trimmed.length >= 1 && trimmed.length <= 40 && /^[a-zA-Z0-9 #\-,()]+$/.test(trimmed)) {
    return trimmed;
  }
  return "#D8CFC3";
}

/**
 * Computes authoritative prices, GST (18%), and totals exclusively from database product records.
 * Client-supplied unitPriceInr, subtotalInr, taxInr, totalInr, name, sku, and material are ignored.
 */
export function computeServerTotals(
  rawItems: unknown,
  productsById: Map<string, CatalogProductDoc>
): { ok: true; data: ServerTotalsResult } | { ok: false; status: number; error: string } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, status: 400, error: "Cart must contain at least one item." };
  }
  if (rawItems.length > MAX_LINE_ITEMS) {
    return {
      ok: false,
      status: 400,
      error: `A single quote or order cannot exceed ${MAX_LINE_ITEMS} line items.`,
    };
  }

  const merged = new Map<string, { qty: number; color: string }>();
  for (const entry of rawItems as RequestedCartItemInput[]) {
    if (!entry || typeof entry !== "object") {
      return { ok: false, status: 400, error: "Invalid line item entry." };
    }
    const productId = typeof entry.productId === "string" ? entry.productId.trim() : "";
    if (!VALID_ID_RE.test(productId)) {
      return { ok: false, status: 400, error: "Invalid product ID." };
    }
    const qtyNum = Number(entry.qty);
    if (!Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > MAX_ITEM_QTY) {
      return {
        ok: false,
        status: 400,
        error: `Quantity for "${productId}" must be a whole number between 1 and ${MAX_ITEM_QTY}.`,
      };
    }
    const existing = merged.get(productId);
    if (existing) {
      const combined = existing.qty + qtyNum;
      if (combined > MAX_ITEM_QTY) {
        return {
          ok: false,
          status: 400,
          error: `Combined quantity for "${productId}" exceeds ${MAX_ITEM_QTY}.`,
        };
      }
      existing.qty = combined;
    } else {
      merged.set(productId, { qty: qtyNum, color: sanitizeColor(entry.color) });
    }
  }

  const pricedItems: ServerPricedLineItem[] = [];
  let subtotalInr = 0;
  let itemCount = 0;

  for (const [productId, reqLine] of merged) {
    const product = productsById.get(productId);
    if (!product) {
      return {
        ok: false,
        status: 404,
        error: `Product "${productId}" was not found in the product database.`,
      };
    }
    if (!product.available) {
      return {
        ok: false,
        status: 409,
        error: `"${product.name}" is currently unavailable.`,
      };
    }
    if (reqLine.qty > product.stockQty) {
      return {
        ok: false,
        status: 409,
        error: `Only ${product.stockQty} unit(s) of "${product.name}" are currently in stock.`,
      };
    }
    if (!Number.isFinite(product.priceInr) || product.priceInr < 0) {
      return {
        ok: false,
        status: 500,
        error: `Product "${product.name}" has an invalid database price.`,
      };
    }

    const unitPriceInr = Math.round(product.priceInr);
    subtotalInr += unitPriceInr * reqLine.qty;
    itemCount += reqLine.qty;

    pricedItems.push({
      productId: product.id,
      sku: String(product.sku).slice(0, 40),
      name: String(product.name).slice(0, 120),
      qty: reqLine.qty,
      unitPriceInr,
      color: reqLine.color,
      material: String(product.material || "").slice(0, 120),
    });
  }

  const roundedSubtotal = Math.round(subtotalInr);
  const taxInr = Math.round(roundedSubtotal * GST_RATE);
  const totalInr = roundedSubtotal + taxInr;

  return {
    ok: true,
    data: {
      items: pricedItems,
      subtotalInr: roundedSubtotal,
      taxInr,
      totalInr,
      itemCount,
    },
  };
}
