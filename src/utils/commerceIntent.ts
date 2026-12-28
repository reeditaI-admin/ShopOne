import { searchCatalog } from "../data/commerceCatalog";
import type {
  CartLineItem,
  OrderRecord,
  ProductItem,
  RichCardPayload,
  TicketType,
  UserRole,
  VendorCostRecord,
} from "../types/platform";
import { formatInr, isStaffRole } from "../types/platform";
import type { Project } from "../types/studio";
import { wallLength } from "./geometry";

export interface CommerceContext {
  catalog: ProductItem[];
  cart: CartLineItem[];
  budgetInr: number;
  lastProductIds: string[];
  role: UserRole;
  mode: "customer" | "internal";
  signedIn: boolean;
  project: Project;
  vendorCosts: VendorCostRecord[];
  orders: OrderRecord[];
  opsOrders: OrderRecord[];
  opsProjects: Array<{
    id: string;
    name: string;
    budgetInr: number;
    committedInr: number;
    status: string;
  }>;
}

export interface CommerceHandledResult {
  reply: string;
  cards: RichCardPayload[];
  stillNeeded?: string;
  sideEffect?:
    | { type: "add_cart"; product: ProductItem; qty: number; color: string }
    | { type: "update_budget"; budgetInr: number }
    | { type: "create_quote" }
    | { type: "place_order" }
    | { type: "create_ticket"; ticketType: TicketType; subject: string; description: string }
    | { type: "load_orders" }
    | { type: "load_tickets" };
}

function parseInrAmount(text: string): number | null {
  // Handle ₹45,000 | 45000 | 45k | 1.5 lakh | 20,000
  const lakhMatch = text.match(/₹?\s*([\d.]+)\s*(?:lakh|lac|l)\b/i);
  if (lakhMatch) {
    const n = parseFloat(lakhMatch[1]);
    if (Number.isFinite(n)) return Math.round(n * 100000);
  }
  const kMatch = text.match(/₹?\s*([\d.]+)\s*k\b/i);
  if (kMatch) {
    const n = parseFloat(kMatch[1]);
    if (Number.isFinite(n)) return Math.round(n * 1000);
  }
  const numMatch = text.match(/₹\s*([\d,]+)|under\s+([\d,]+)|below\s+([\d,]+)|by\s+([\d,]+)|budget\s*(?:to|of|is)?\s*([\d,]+)/i);
  if (numMatch) {
    const raw = (numMatch[1] || numMatch[2] || numMatch[3] || numMatch[4] || numMatch[5] || "").replace(/,/g, "");
    const n = parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function parseQuantity(text: string): number {
  const words: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
  };
  const digitMatch = text.match(/\b(\d+)\s*(?:more|x|nos|units|chairs?|sofas?|tables?|lamps?|rugs?)?\b/i);
  if (digitMatch) {
    const n = parseInt(digitMatch[1], 10);
    if (n >= 1 && n <= 20) return n;
  }
  for (const [w, n] of Object.entries(words)) {
    if (new RegExp(`\\b${w}\\b`, "i").test(text)) return n;
  }
  return 1;
}

export function tryHandleCommerceOrOpsIntent(
  rawPrompt: string,
  ctx: CommerceContext
): CommerceHandledResult | null {
  const p = rawPrompt.trim();
  const low = p.toLowerCase();
  if (!p) return null;

  // ---------- 1. INTERNAL BUSINESS OPS (strictly role-gated!) ----------
  const isOpsQuery =
    /(pending.*order|low stock|running low|exceeding.*budget|over.?budget|delayed.*deliver|best price|vendor.*price|manufacturing spec|outstanding payment|supplier cost|internal margin)/i.test(
      low
    );

  if (isOpsQuery) {
    if (ctx.mode !== "internal" || !isStaffRole(ctx.role)) {
      return {
        reply:
          "Supplier pricing, internal margins, inventory logs, and company-wide operations are restricted to authorized internal team roles. Switch to Internal Ops mode from your Account menu if you have staff access.",
        cards: [],
      };
    }

    if (/low stock|running low/i.test(low)) {
      const lowItems = ctx.catalog.filter((i) => i.stockQty <= i.reorderLevel);
      return {
        reply:
          lowItems.length > 0
            ? `Found ${lowItems.length} SKU(s) at or below reorder level.`
            : "All catalog SKUs are currently above their reorder levels.",
        cards: [
          {
            kind: "ops_table",
            title: "Low-Stock Alert",
            subtitle: `Role: ${ctx.role}`,
            columns: ["SKU", "Item", "Stock", "Reorder At", "Delivery Lead"],
            rows: lowItems.map((i) => ({
              cells: [i.sku, i.name, `${i.stockQty}`, `${i.reorderLevel}`, `${i.deliveryDays}d`],
              highlight: "warn",
            })),
          },
        ],
      };
    }

    if (/vendor.*price|best price|supplier cost|internal margin/i.test(low)) {
      if (!["admin", "procurement", "finance", "vendor"].includes(ctx.role)) {
        return {
          reply: "Vendor cost and margin data is restricted to Admin, Procurement, Finance, or assigned Vendors.",
          cards: [],
        };
      }
      const rows = ctx.vendorCosts
        .slice()
        .sort((a, b) => a.supplierCostInr - b.supplierCostInr)
        .map((vc) => {
          const prod = ctx.catalog.find((pr) => pr.id === vc.productId);
          return {
            cells: [
              prod?.name || vc.productId,
              vc.vendorName,
              formatInr(vc.supplierCostInr),
              prod ? formatInr(prod.priceInr) : "—",
              `${vc.marginPercent}%`,
              `${vc.leadTimeDays}d`,
            ],
            highlight: vc.marginPercent >= 40 ? ("ok" as const) : ("neutral" as const),
          };
        });
      return {
        reply: "Showing confidential supplier cost and margin records allowed for your role.",
        cards: [
          {
            kind: "ops_table",
            title: "Vendor Cost & Margin Comparison (Confidential)",
            columns: ["Product", "Vendor", "Supplier Cost", "Selling Price", "Margin", "Lead"],
            rows,
            note: "Never visible in Customer Mode or customer API responses.",
          },
        ],
      };
    }

    if (/pending.*order|outstanding payment|delayed.*deliver/i.test(low)) {
      const wantDelayed = /delayed/i.test(low);
      const wantPayments = /payment/i.test(low);
      const source = ctx.opsOrders.length > 0 ? ctx.opsOrders : ctx.orders;
      const filtered = source.filter((o) => {
        if (wantDelayed) return Boolean(o.delayed);
        if (wantPayments) return o.paymentStatus === "pending" || o.paymentStatus === "reserved";
        return ["placed", "confirmed", "in_production"].includes(o.status);
      });
      return {
        reply:
          filtered.length > 0
            ? `Found ${filtered.length} matching order(s).`
            : "No matching orders found in Firestore right now.",
        cards: [
          {
            kind: "ops_table",
            title: wantDelayed
              ? "Delayed Deliveries"
              : wantPayments
              ? "Outstanding Payments"
              : "Pending Furniture Orders",
            columns: ["Order #", "Status", "Payment", "Total", "ETA", "City"],
            rows: filtered.map((o) => ({
              cells: [
                o.orderNumber,
                o.status.replace(/_/g, " "),
                o.paymentStatus,
                formatInr(o.totalInr),
                o.estimatedDelivery || "—",
                o.shippingCity || "—",
              ],
              highlight: o.delayed ? "warn" : "neutral",
            })),
          },
        ],
      };
    }

    if (/exceeding.*budget|over.?budget/i.test(low)) {
      const over = ctx.opsProjects.filter((pr) => pr.budgetInr > 0 && pr.committedInr > pr.budgetInr);
      return {
        reply:
          over.length > 0
            ? `${over.length} project(s) are currently over budget.`
            : "No projects are currently exceeding their budget.",
        cards: [
          {
            kind: "ops_table",
            title: "Projects Exceeding Budget",
            columns: ["Project", "Budget", "Committed", "Variance", "Status"],
            rows: over.map((pr) => ({
              cells: [
                pr.name,
                formatInr(pr.budgetInr),
                formatInr(pr.committedInr),
                formatInr(pr.committedInr - pr.budgetInr),
                pr.status,
              ],
              highlight: "warn",
            })),
          },
        ],
      };
    }

    if (/manufacturing spec/i.test(low)) {
      return {
        reply: `Prepared manufacturing & wall specification from active project "${ctx.project.name}". Confirm site-measured dimensions before fabrication.`,
        cards: [
          {
            kind: "ops_table",
            title: "Manufacturing & Wall Specification",
            subtitle: `${ctx.project.name} · ${ctx.project.units}`,
            columns: ["Wall", "Length (m)", "Height (m)", "Finish", "Color", "Status"],
            rows: ctx.project.walls.map((w) => ({
              cells: [
                w.label,
                wallLength(w).toFixed(2),
                w.height.toFixed(2),
                w.finish.replace(/_/g, " "),
                w.color,
                w.approvalStatus,
              ],
            })),
            note: "Check scale calibration flag before issuing GFC / fabrication drawings.",
          },
        ],
        stillNeeded: "Verify site-measured wall lengths and joinery shop drawings before release.",
      };
    }
  }

  // ---------- 2. BUDGET UPDATES ----------
  if (/reduce.*budget.*by|lower.*budget.*by/i.test(low)) {
    const delta = parseInrAmount(low);
    if (delta && delta > 0) {
      const nextBudget = Math.max(0, ctx.budgetInr - delta);
      return {
        reply: `Updated your project budget from ${formatInr(ctx.budgetInr)} to ${formatInr(nextBudget)}.`,
        cards: [{ kind: "cart", title: "Cart & Updated Budget" }],
        sideEffect: { type: "update_budget", budgetInr: nextBudget },
      };
    }
  }
  if (/(set|my)\s+budget\s+(is|to|=)/i.test(low)) {
    const amt = parseInrAmount(low);
    if (amt && amt > 0) {
      return {
        reply: `Got it — your project budget is now ${formatInr(amt)}. I'll track recommendations and your cart against this limit.`,
        cards: [{ kind: "cart", title: "Cart & Budget Tracker" }],
        sideEffect: { type: "update_budget", budgetInr: amt },
      };
    }
  }

  // ---------- 3. CART, QUOTATION, ORDER, INVOICE ----------
  if (/^(show\s+)?(my\s+)?cart\b|what'?s in my cart|check.*budget/i.test(low)) {
    return {
      reply: "Here's your current cart and live budget balance.",
      cards: [{ kind: "cart", title: "Shopping Cart & Budget" }],
    };
  }

  if (/(generate|create|save|send|request)\s+(a\s+)?(quote|quotation|boq)/i.test(low)) {
    if (ctx.cart.length === 0) {
      return {
        reply: "Your cart is currently empty. Add furniture or ask me to suggest items first, then I'll prepare a quotation with GST.",
        cards: [],
      };
    }
    return {
      reply: "Creating your quotation with GST breakdown.",
      cards: [],
      sideEffect: { type: "create_quote" },
    };
  }

  if (/place\s+(the\s+)?order|checkout|buy\s+(this|now|cart)/i.test(low)) {
    if (ctx.cart.length === 0) {
      return {
        reply: "Your cart is empty right now. Add items to your cart first, then say \"Place the order\".",
        cards: [],
      };
    }
    return {
      reply: "Placing your order as a reservation (no real card charge in preview mode).",
      cards: [],
      sideEffect: { type: "place_order" },
    };
  }

  if (/where\s+is\s+my\s+order|track\s+(my\s+)?order|my\s+orders/i.test(low)) {
    return {
      reply: "Checking your latest orders.",
      cards: [],
      sideEffect: { type: "load_orders" },
    };
  }

  if (/download\s+(my\s+)?invoice|show\s+(my\s+)?invoice|my\s+invoice/i.test(low)) {
    if (ctx.orders.length > 0) {
      return {
        reply: `Here is your GST invoice preview for ${ctx.orders[0].orderNumber}. Use your browser's Print → Save as PDF to save a copy.`,
        cards: [{ kind: "invoice", order: ctx.orders[0] }],
      };
    }
    return {
      reply: "No placed orders found yet. Place an order first to view and download its invoice.",
      cards: [],
    };
  }

  // ---------- 4. AFTER-SALES, RETURNS, WARRANTY, HUMAN DESIGNER ----------
  if (/damaged|arrived broken|defect/i.test(low)) {
    return {
      reply: "I'm sorry about the damaged item. I'm logging a damage inspection & replacement request linked to your account.",
      cards: [],
      sideEffect: {
        type: "create_ticket",
        ticketType: "damage",
        subject: "Damaged item report",
        description: p,
      },
      stillNeeded: "Please share your order number and a clear photo of the damage if not already attached.",
    };
  }

  if (/request\s+(a\s+)?return|return\s+my|refund/i.test(low)) {
    const isRefund = /refund/i.test(low);
    return {
      reply: `Creating a ${isRefund ? "refund" : "return"} request for support review.`,
      cards: [],
      sideEffect: {
        type: "create_ticket",
        ticketType: isRefund ? "refund" : "return",
        subject: isRefund ? "Refund request" : "Return request",
        description: p,
      },
      stillNeeded: "Confirm the order number and reason if not included.",
    };
  }

  if (/warranty/i.test(low)) {
    const lines = ctx.catalog
      .slice(0, 6)
      .map((i) => `${i.name}: ${i.warrantyMonths} mo`);
    return {
      reply:
        "Standard warranties cover structural framing and manufacturing defects (typically 12–60 months depending on SKU). I can also log a warranty claim right here if an item needs service.",
      cards: [
        {
          kind: "ops_table",
          title: "Warranty Coverage Reference",
          columns: ["Product", "Warranty", "Material"],
          rows: ctx.catalog.slice(0, 8).map((i) => ({
            cells: [i.name, `${i.warrantyMonths} months`, i.material],
          })),
        },
      ],
    };
    void lines;
  }

  if (/(human|real|speak.*to|request.*a)\s+designer|handoff/i.test(low)) {
    return {
      reply: "Submitting a human designer handoff request with your current project context.",
      cards: [],
      sideEffect: {
        type: "create_ticket",
        ticketType: "designer_handoff",
        subject: `Designer handoff — ${ctx.project.name}`,
        description: p,
      },
    };
  }

  if (/my\s+tickets|support\s+status|return\s+status/i.test(low)) {
    return {
      reply: "Checking your open support, return, warranty, and designer requests.",
      cards: [],
      sideEffect: { type: "load_tickets" },
    };
  }

  // ---------- 5. ADD TO CART ("add two more dining chairs", "add sofa") ----------
  if (/^add\s+/i.test(low) && !/(wall|door|window)/i.test(low)) {
    const qty = parseQuantity(low);
    const hits = searchCatalog(ctx.catalog, {
      query: low
        .replace(/^add\s+/i, "")
        .replace(/\b(to cart|more|please|two|three|four|five|six|one|\d+)\b/gi, ""),
    });
    if (hits.length > 0) {
      const target = hits[0];
      return {
        reply: `Added ${qty} × ${target.name} (${formatInr(target.priceInr)} each) to your cart.`,
        cards: [{ kind: "cart", title: "Updated Cart & Budget" }],
        sideEffect: {
          type: "add_cart",
          product: target,
          qty,
          color: target.colors[0] || "#D8CFC3",
        },
      };
    }
  }

  // ---------- 6. CHEAPER ALTERNATIVE / COMPARE ----------
  if (/cheaper\s+alternative|more\s+affordable|less\s+expensive/i.test(low)) {
    const refProd = ctx.catalog.find((i) => ctx.lastProductIds.includes(i.id));
    if (refProd) {
      const cheaper = ctx.catalog
        .filter((i) => i.category === refProd.category && i.priceInr < refProd.priceInr)
        .sort((a, b) => b.priceInr - a.priceInr);
      if (cheaper.length > 0) {
        return {
          reply: `Here are lower-priced alternatives to ${refProd.name} (${formatInr(refProd.priceInr)}).`,
          cards: [
            {
              kind: "products",
              title: "Cheaper Alternatives",
              productIds: cheaper.slice(0, 4).map((i) => i.id),
            },
          ],
        };
      }
      return {
        reply: `${refProd.name} (${formatInr(refProd.priceInr)}) is already the lowest-priced option in our ${refProd.category} catalog.`,
        cards: [],
      };
    }
  }

  if (/^compare\b/i.test(low) && ctx.lastProductIds.length >= 2) {
    return {
      reply: "Here is a side-by-side specification comparison.",
      cards: [
        {
          kind: "comparison",
          title: "Product Comparison",
          productIds: ctx.lastProductIds.slice(0, 3),
        },
      ],
    };
  }

  // ---------- 7. CONVERSATIONAL SHOPPING / SEARCH ----------
  const isShoppingSearch =
    /(show me|find|browse|need|looking for|recommend|buy|shop|options)\b/i.test(low) &&
    /(sofa|couch|sectional|chair|armchair|table|coffee|dining|bed|console|tv|lamp|pendant|light|rug|carpet|kitchen|island|vanity|bath|furniture)/i.test(
      low
    ) &&
    !/(make the living room|japandi|warm|restyle|move|rotate|scale|detect|floor plan|paint|wall finish)/i.test(
      low
    );

  if (isShoppingSearch) {
    const maxPrice = parseInrAmount(low) || undefined;
    const category =
      /lamp|pendant|light/i.test(low)
        ? "lighting"
        : /rug|carpet/i.test(low)
        ? "decor"
        : /island|kitchen/i.test(low)
        ? "kitchen"
        : /vanity|bath/i.test(low)
        ? "bathroom"
        : undefined;

    const searchTerms = low
      .replace(/three[-\s]?seater/i, "3-seater")
      .replace(/\b(show|me|find|browse|need|looking|for|recommend|under|below|inr|rs|please|a|an|the|options|some|buy|shop)\b/gi, "")
      .replace(/₹?[\d,]+k?/gi, "")
      .trim();

    const hits = searchCatalog(ctx.catalog, {
      query: searchTerms || undefined,
      category,
      maxPriceInr: maxPrice,
    });

    if (hits.length > 0) {
      return {
        reply: maxPrice
          ? `Here are ${hits.length} option(s) matching your request under ${formatInr(maxPrice)}. You can compare, customize color, add to cart, or drop any piece straight into the 3D room.`
          : `Here are ${hits.length} matching option(s) from the ShopOne catalog.`,
        cards: [
          {
            kind: "products",
            title: maxPrice ? `Matching Options (Under ${formatInr(maxPrice)})` : "Matching Products",
            subtitle: "Verified selling prices · GST 18% calculated at quote/checkout",
            productIds: hits.slice(0, 4).map((i) => i.id),
          },
        ],
      };
    }

    return {
      reply: maxPrice
        ? `No catalog items matched under ${formatInr(maxPrice)}. Try raising your budget slightly or ask to see all options in that category.`
        : "No exact catalog match found. Try asking for sofas, armchairs, dining tables, beds, lighting, rugs, kitchen islands, or bath vanities.",
      cards: [],
    };
  }

  return null;
}
