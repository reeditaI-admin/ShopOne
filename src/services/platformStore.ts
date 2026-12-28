import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  deleteDoc,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { auth, authFetch, db, handleFirestoreError, OperationType } from "../lib/firebase";
import { COMMERCE_CATALOG } from "../data/commerceCatalog";
import type {
  CartLineItem,
  OrderRecord,
  OrderStatus,
  ProductItem,
  QuoteRecord,
  TicketRecord,
  TicketType,
  UserPrivateContact,
  UserProfile,
  UserRole,
  VendorCostRecord,
} from "../types/platform";

const BOOTSTRAPPED_ADMIN_EMAIL = "reedit.admin@gmail.com";

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, "users", user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<UserProfile>;
      return {
        uid: user.uid,
        displayName: String(data.displayName || user.displayName || "Guest"),
        role: (data.role as UserRole) || "customer",
        vendorId: typeof data.vendorId === "string" ? data.vendorId : undefined,
        preferredStyle:
          typeof data.preferredStyle === "string" ? data.preferredStyle : undefined,
      };
    }

    const assignedRole: UserRole =
      user.emailVerified && isBootstrappedAdminEmail(user.email)
        ? "admin"
        : "customer";

    const profile = {
      uid: user.uid,
      displayName: (user.displayName || user.email?.split("@")[0] || "Designer").slice(0, 100),
      role: assignedRole,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);

    // Store PII strictly in split private subcollection
    const piiRef = doc(db, "users", user.uid, "private", "contact");
    await setDoc(piiRef, {
      uid: user.uid,
      email: (user.email || "").slice(0, 200),
      updatedAt: serverTimestamp(),
    });

    if (assignedRole === "admin") {
      await setDoc(doc(db, "admins", user.uid), {
        uid: user.uid,
        displayName: profile.displayName,
        role: "admin",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return {
      uid: user.uid,
      displayName: profile.displayName,
      role: assignedRole,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function savePrivateContact(
  uid: string,
  contact: Partial<UserPrivateContact>
): Promise<void> {
  const path = `users/${uid}/private/contact`;
  try {
    await setDoc(
      doc(db, "users", uid, "private", "contact"),
      {
        uid,
        email: (contact.email || "").slice(0, 200),
        phone: (contact.phone || "").slice(0, 40),
        address: (contact.address || "").slice(0, 400),
        city: (contact.city || "").slice(0, 100),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadProducts(): Promise<ProductItem[]> {
  if (!auth.currentUser) return COMMERCE_CATALOG;
  const path = "products";
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    if (snap.empty) return COMMERCE_CATALOG;
    const byId = new Map(COMMERCE_CATALOG.map((p) => [p.id, p]));
    return snap.docs.map((d) => {
      const data = d.data() as Partial<ProductItem>;
      const fallback = byId.get(d.id);
      return {
        id: d.id,
        sku: String(data.sku || fallback?.sku || d.id),
        name: String(data.name || fallback?.name || "Item"),
        category: (data.category || fallback?.category || "furniture") as ProductItem["category"],
        archetype: (data.archetype || fallback?.archetype || "side_table") as ProductItem["archetype"],
        priceInr: Number(data.priceInr ?? fallback?.priceInr ?? 0),
        stockQty: Number(data.stockQty ?? fallback?.stockQty ?? 0),
        reorderLevel: Number(data.reorderLevel ?? fallback?.reorderLevel ?? 3),
        warrantyMonths: Number(data.warrantyMonths ?? fallback?.warrantyMonths ?? 12),
        deliveryDays: Number(data.deliveryDays ?? fallback?.deliveryDays ?? 7),
        widthM: Number(data.widthM ?? fallback?.widthM ?? 1),
        depthM: Number(data.depthM ?? fallback?.depthM ?? 1),
        heightM: Number(data.heightM ?? fallback?.heightM ?? 0.8),
        material: String(data.material || fallback?.material || ""),
        colors: fallback?.colors || ["#D8CFC3"],
        colorNames: fallback?.colorNames || ["Natural"],
        description: String(data.description || fallback?.description || ""),
        imageUrl: String(data.imageUrl || fallback?.imageUrl || ""),
        customizable: Boolean(data.customizable ?? fallback?.customizable ?? true),
        available: Boolean(data.available ?? true),
      };
    });
  } catch (err) {
    console.warn("Falling back to bundled catalog:", err);
    return COMMERCE_CATALOG;
  }
}

/** Explicit admin-triggered catalog initialization executed strictly on the server. */
export async function seedCatalogAndVendorCosts(): Promise<number> {
  const resp = await authFetch("/api/admin/seed-catalog", {
    method: "POST",
    body: JSON.stringify({}),
  });
  const json = (await resp.json().catch(() => ({}))) as { count?: number; error?: string };
  if (!resp.ok) {
    throw new Error(json.error || "Could not initialize catalog.");
  }
  return Number(json.count || 0);
}

export async function loadVendorCosts(
  role: UserRole,
  vendorId?: string
): Promise<VendorCostRecord[]> {
  if (!["admin", "procurement", "finance", "vendor"].includes(role)) {
    return [];
  }
  if (!auth.currentUser) return [];
  const path = "vendorCosts";
  try {
    const q =
      role === "vendor" && vendorId
        ? query(collection(db, path), where("vendorId", "==", vendorId), limit(50))
        : query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) return [];
    return snap.docs.map((d) => d.data() as VendorCostRecord);
  } catch (err) {
    console.warn("Could not read vendorCosts:", err);
    return [];
  }
}

export async function syncCartToFirestore(
  uid: string,
  budgetInr: number,
  items: CartLineItem[],
  projectId?: string
): Promise<void> {
  const path = `carts/${uid}`;
  try {
    const subtotalInr = items.reduce((sum, i) => sum + i.unitPriceInr * i.qty, 0);
    await setDoc(doc(db, "carts", uid), {
      ownerId: uid,
      ...(projectId ? { projectId } : {}),
      budgetInr: Math.max(0, Math.round(budgetInr)),
      subtotalInr: Math.max(0, Math.round(subtotalInr)),
      itemCount: items.reduce((sum, i) => sum + i.qty, 0),
      updatedAt: serverTimestamp(),
    });
    // Sync line items bounded <= 25
    const existingSnap = await getDocs(
      query(collection(db, "carts", uid, "items"), limit(50))
    );
    const keepIds = new Set(items.slice(0, 25).map((i) => i.productId));
    for (const d of existingSnap.docs) {
      if (!keepIds.has(d.id)) {
        await deleteDoc(d.ref);
      }
    }
    for (const item of items.slice(0, 25)) {
      await setDoc(doc(db, "carts", uid, "items", item.productId), {
        productId: item.productId,
        sku: item.sku.slice(0, 40),
        name: item.name.slice(0, 120),
        qty: Math.max(1, Math.min(500, item.qty)),
        unitPriceInr: Math.max(0, item.unitPriceInr),
        color: item.color.slice(0, 40),
        material: item.material.slice(0, 120),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createQuoteRecord(params: {
  ownerId: string;
  projectId?: string;
  title: string;
  items: CartLineItem[];
  notes?: string;
}): Promise<QuoteRecord> {
  // Send only product IDs, quantities, and colors — server calculates all prices & GST from DB.
  const resp = await authFetch("/api/commerce/quote", {
    method: "POST",
    body: JSON.stringify({
      title: params.title,
      projectId: params.projectId,
      notes: params.notes,
      items: params.items.map((i) => ({
        productId: i.productId,
        qty: i.qty,
        color: i.color,
      })),
    }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    quote?: QuoteRecord;
    error?: string;
  };
  if (!resp.ok || !json.quote) {
    throw new Error(json.error || "Could not create quotation.");
  }
  return json.quote;
}

export async function updateQuoteStatus(
  quoteId: string,
  status: "approved" | "rejected"
): Promise<void> {
  const path = `quotes/${quoteId}`;
  try {
    await updateDoc(doc(db, "quotes", quoteId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createOrderRecord(params: {
  ownerId: string;
  projectId?: string;
  items: CartLineItem[];
  shippingCity?: string;
}): Promise<OrderRecord> {
  // Send only product IDs, quantities, and colors — server calculates all prices & GST from DB.
  // No real payment gateway yet: server saves order strictly as paymentStatus = "reserved".
  const resp = await authFetch("/api/commerce/order", {
    method: "POST",
    body: JSON.stringify({
      projectId: params.projectId,
      shippingCity: params.shippingCity,
      items: params.items.map((i) => ({
        productId: i.productId,
        qty: i.qty,
        color: i.color,
      })),
    }),
  });
  const json = (await resp.json().catch(() => ({}))) as {
    order?: OrderRecord;
    error?: string;
  };
  if (!resp.ok || !json.order) {
    throw new Error(json.error || "Could not place reservation order.");
  }
  return json.order;
}

export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createTicketRecord(params: {
  ownerId: string;
  projectId?: string;
  orderId?: string;
  type: TicketType;
  subject: string;
  description: string;
}): Promise<TicketRecord> {
  const id = `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `tickets/${id}`;
  const createdAtIso = new Date().toISOString();

  try {
    await setDoc(doc(db, "tickets", id), {
      id,
      ownerId: params.ownerId,
      ...(params.projectId ? { projectId: params.projectId } : {}),
      ...(params.orderId ? { orderId: params.orderId } : {}),
      type: params.type,
      subject: params.subject.slice(0, 140),
      description: params.description.slice(0, 1000),
      status: "open",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return {
    id,
    ownerId: params.ownerId,
    projectId: params.projectId,
    orderId: params.orderId,
    type: params.type,
    subject: params.subject,
    description: params.description,
    status: "open",
    createdAtIso,
  };
}

export async function loadMyOrders(uid: string): Promise<OrderRecord[]> {
  const path = "orders";
  try {
    const snap = await getDocs(
      query(collection(db, path), where("ownerId", "==", uid), limit(30))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        projectId: data.projectId,
        orderNumber: String(data.orderNumber || d.id),
        subtotalInr: Number(data.subtotalInr || 0),
        taxInr: Number(data.taxInr || 0),
        totalInr: Number(data.totalInr || 0),
        itemCount: Number(data.itemCount || 0),
        status: (data.status || "placed") as OrderStatus,
        paymentStatus: (data.paymentStatus || "pending") as OrderRecord["paymentStatus"],
        shippingCity: data.shippingCity,
        trackingRef: data.trackingRef,
        estimatedDelivery: data.estimatedDelivery,
        delayed: Boolean(data.delayed),
        createdAtIso: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadMyQuotes(uid: string): Promise<QuoteRecord[]> {
  const path = "quotes";
  try {
    const snap = await getDocs(
      query(collection(db, path), where("ownerId", "==", uid), limit(30))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        projectId: data.projectId,
        quoteNumber: String(data.quoteNumber || d.id),
        title: String(data.title || "Quote"),
        subtotalInr: Number(data.subtotalInr || 0),
        taxInr: Number(data.taxInr || 0),
        totalInr: Number(data.totalInr || 0),
        lineCount: Number(data.lineCount || 0),
        status: (data.status || "draft") as QuoteRecord["status"],
        notes: data.notes,
        createdAtIso: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadMyTickets(uid: string): Promise<TicketRecord[]> {
  const path = "tickets";
  try {
    const snap = await getDocs(
      query(collection(db, path), where("ownerId", "==", uid), limit(30))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        projectId: data.projectId,
        orderId: data.orderId,
        type: (data.type || "support") as TicketType,
        subject: String(data.subject || "Request"),
        description: String(data.description || ""),
        status: (data.status || "open") as TicketRecord["status"],
        resolutionNote: data.resolutionNote,
        createdAtIso: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadOpsOrders(role: UserRole, vendorId?: string): Promise<OrderRecord[]> {
  if (!["admin", "sales", "warehouse", "finance", "support", "vendor"].includes(role)) {
    return [];
  }
  const path = "orders";
  try {
    const q =
      role === "vendor" && vendorId
        ? query(collection(db, path), where("vendorId", "==", vendorId), limit(50))
        : query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId),
        projectId: data.projectId,
        orderNumber: String(data.orderNumber || d.id),
        subtotalInr: Number(data.subtotalInr || 0),
        taxInr: Number(data.taxInr || 0),
        totalInr: Number(data.totalInr || 0),
        itemCount: Number(data.itemCount || 0),
        status: (data.status || "placed") as OrderStatus,
        paymentStatus: (data.paymentStatus || "pending") as OrderRecord["paymentStatus"],
        shippingCity: data.shippingCity,
        trackingRef: data.trackingRef,
        estimatedDelivery: data.estimatedDelivery,
        delayed: Boolean(data.delayed),
        createdAtIso: data.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString(),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadOpsProjects(role: UserRole): Promise<
  Array<{ id: string; name: string; budgetInr: number; committedInr: number; status: string }>
> {
  if (!["admin", "designer", "sales", "procurement", "finance"].includes(role)) {
    return [];
  }
  const path = "projects";
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || d.id),
        budgetInr: Number(data.budgetInr || 0),
        committedInr: Number(data.committedInr || 0),
        status: String(data.status || "draft"),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adjustInventoryStock(
  product: ProductItem,
  delta: number,
  reason: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in required.");
  const nextQty = Math.max(0, product.stockQty + delta);
  const logId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await updateDoc(doc(db, "products", product.id), {
      stockQty: nextQty,
      available: nextQty > 0,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, "inventoryLogs", logId), {
      productId: product.id,
      sku: product.sku,
      delta,
      reason: reason.slice(0, 200),
      actorUid: uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${product.id}`);
  }
}
