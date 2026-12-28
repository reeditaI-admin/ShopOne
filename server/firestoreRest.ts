import { getFirebaseProjectConfig } from "./firebaseAuth.ts";
import type { CatalogProductDoc } from "./pricing.ts";

const BOOTSTRAPPED_ADMIN_EMAIL = "reedit.admin@gmail.com";

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { nullValue: null };

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

function dbBasePath(): { docRoot: string; commitUrl: string } {
  const { projectId, databaseId } = getFirebaseProjectConfig();
  const dbSegment = encodeURIComponent(databaseId || "(default)");
  const docRoot = `projects/${projectId}/databases/${dbSegment}/documents`;
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${dbSegment}/documents:commit`;
  return { docRoot, commitUrl };
}

function docUrl(relPath: string): string {
  const { docRoot } = dbBasePath();
  const safePath = relPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `https://firestore.googleapis.com/v1/${docRoot}/${safePath}`;
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  return { stringValue: String(val) };
}

export function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const out: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    out[k] = toFirestoreValue(v);
  }
  return out;
}

export function fromFirestoreValue(v?: FirestoreValue): unknown {
  if (!v) return undefined;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  return undefined;
}

export function fromFirestoreFields(doc: FirestoreDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!doc.fields) return out;
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

export async function getFirestoreDoc(
  relPath: string,
  idToken: string
): Promise<Record<string, unknown> | null> {
  const resp = await fetch(docUrl(relPath), {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}` },
    signal: AbortSignal.timeout(8000),
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Firestore read failed (${resp.status}): ${body.slice(0, 160)}`);
  }
  const doc = (await resp.json()) as FirestoreDocument;
  return fromFirestoreFields(doc);
}

/**
 * Fetches requested product docs strictly from the Firestore `products` collection
 * using the caller's verified Firebase ID token (zero IAM required).
 */
export async function getProductsFromFirestore(
  productIds: string[],
  idToken: string
): Promise<Map<string, CatalogProductDoc>> {
  const uniqueIds = Array.from(new Set(productIds));
  const result = new Map<string, CatalogProductDoc>();

  const entries = await Promise.all(
    uniqueIds.map(async (id) => {
      if (!/^[a-zA-Z0-9_\-]{1,128}$/.test(id)) return null;
      const data = await getFirestoreDoc(`products/${id}`, idToken);
      if (!data) return null;
      const doc: CatalogProductDoc = {
        id,
        sku: String(data.sku || id),
        name: String(data.name || id),
        priceInr: Number(data.priceInr),
        stockQty: Number(data.stockQty ?? 0),
        available: Boolean(data.available),
        material: String(data.material || ""),
        archetype: typeof data.archetype === "string" ? data.archetype : undefined,
      };
      return doc;
    })
  );

  for (const item of entries) {
    if (item) result.set(item.id, item);
  }
  return result;
}

export async function isCallerAdmin(
  uid: string,
  email: string | undefined,
  emailVerified: boolean,
  idToken: string
): Promise<boolean> {
  if (emailVerified && email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) {
    return true;
  }
  try {
    const adminDoc = await getFirestoreDoc(`admins/${uid}`, idToken);
    return Boolean(adminDoc);
  } catch {
    return false;
  }
}

export interface CommitWriteInput {
  relPath: string;
  fields: Record<string, unknown>;
  serverTimeFields?: string[];
}

/**
 * Writes documents atomically to Firestore via REST :commit using the caller's own ID token,
 * applying REQUEST_TIME transforms so security rules requiring `== request.time` succeed.
 */
export async function commitFirestoreWrites(
  writes: CommitWriteInput[],
  idToken: string
): Promise<void> {
  const { docRoot, commitUrl } = dbBasePath();
  const payload = {
    writes: writes.map((w) => {
      const name = `${docRoot}/${w.relPath}`;
      const base: Record<string, unknown> = {
        update: {
          name,
          fields: toFirestoreFields(w.fields),
        },
      };
      if (w.serverTimeFields && w.serverTimeFields.length > 0) {
        base.updateTransforms = w.serverTimeFields.map((fieldPath) => ({
          fieldPath,
          setToServerValue: "REQUEST_TIME",
        }));
      }
      return base;
    }),
  };

  const resp = await fetch(commitUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });

  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Firestore write rejected (${resp.status}): ${body.slice(0, 240)}`);
  }
}
