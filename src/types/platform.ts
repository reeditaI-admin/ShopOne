import type { CatalogCategory, ItemArchetype } from "./studio";

export type UserRole =
  | "customer"
  | "admin"
  | "designer"
  | "sales"
  | "procurement"
  | "warehouse"
  | "finance"
  | "support"
  | "vendor";

export const INTERNAL_ROLES: readonly UserRole[] = [
  "admin",
  "designer",
  "sales",
  "procurement",
  "warehouse",
  "finance",
  "support",
] as const;

export function isStaffRole(role: UserRole): boolean {
  return role !== "customer";
}

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  vendorId?: string;
  preferredStyle?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserPrivateContact {
  uid: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
}

export interface ProductItem {
  id: string;
  sku: string;
  name: string;
  category: CatalogCategory;
  archetype: ItemArchetype;
  priceInr: number;
  stockQty: number;
  reorderLevel: number;
  warrantyMonths: number;
  deliveryDays: number;
  widthM: number;
  depthM: number;
  heightM: number;
  material: string;
  colors: string[];
  colorNames?: string[];
  description: string;
  imageUrl: string;
  customizable: boolean;
  available: boolean;
}

export interface VendorCostRecord {
  productId: string;
  vendorId: string;
  vendorName: string;
  supplierCostInr: number;
  marginPercent: number;
  leadTimeDays: number;
  moq: number;
}

export interface CartLineItem {
  productId: string;
  sku: string;
  name: string;
  archetype: ItemArchetype;
  qty: number;
  unitPriceInr: number;
  color: string;
  material: string;
  imageUrl?: string;
  warrantyMonths?: number;
}

export interface QuoteRecord {
  id: string;
  ownerId: string;
  projectId?: string;
  vendorId?: string;
  quoteNumber: string;
  title: string;
  subtotalInr: number;
  taxInr: number;
  totalInr: number;
  lineCount: number;
  status: "draft" | "sent" | "approved" | "rejected" | "expired";
  notes?: string;
  items?: CartLineItem[];
  createdAtIso: string;
}

export type OrderStatus =
  | "placed"
  | "confirmed"
  | "in_production"
  | "dispatched"
  | "delivered"
  | "cancelled"
  | "return_requested"
  | "refunded";

export interface OrderRecord {
  id: string;
  ownerId: string;
  projectId?: string;
  vendorId?: string;
  orderNumber: string;
  subtotalInr: number;
  taxInr: number;
  totalInr: number;
  itemCount: number;
  status: OrderStatus;
  paymentStatus: "pending" | "reserved" | "paid" | "refunded";
  shippingCity?: string;
  trackingRef?: string;
  estimatedDelivery?: string;
  delayed?: boolean;
  items?: CartLineItem[];
  createdAtIso: string;
}

export type TicketType =
  | "return"
  | "refund"
  | "warranty"
  | "damage"
  | "designer_handoff"
  | "support";

export interface TicketRecord {
  id: string;
  ownerId: string;
  projectId?: string;
  orderId?: string;
  type: TicketType;
  subject: string;
  description: string;
  status: "open" | "in_review" | "approved" | "resolved" | "closed";
  resolutionNote?: string;
  createdAtIso: string;
}

export interface OpsTableRow {
  cells: string[];
  highlight?: "warn" | "ok" | "neutral";
}

export type RichCardPayload =
  | {
      kind: "products";
      title: string;
      subtitle?: string;
      productIds: string[];
      showCompareButton?: boolean;
    }
  | {
      kind: "comparison";
      title: string;
      productIds: string[];
    }
  | {
      kind: "cart";
      title: string;
    }
  | {
      kind: "quote";
      quote: QuoteRecord;
    }
  | {
      kind: "order";
      order: OrderRecord;
    }
  | {
      kind: "invoice";
      order: OrderRecord;
    }
  | {
      kind: "tickets";
      title: string;
      tickets: TicketRecord[];
    }
  | {
      kind: "ops_table";
      title: string;
      subtitle?: string;
      columns: string[];
      rows: OpsTableRow[];
      note?: string;
    };

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}
