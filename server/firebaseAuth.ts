import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";

const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  idToken: string;
}

export interface AuthedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;
let cachedProjectId: string | null = null;

export function getFirebaseProjectConfig(): { projectId: string; databaseId: string } {
  if (cachedProjectId) {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf8");
    const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
    return {
      projectId: String(parsed.projectId || ""),
      databaseId: String(parsed.firestoreDatabaseId || "(default)"),
    };
  }
  const raw = fs.readFileSync(path.resolve(process.cwd(), "firebase-applet-config.json"), "utf8");
  const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
  if (!parsed.projectId) {
    throw new Error("firebase-applet-config.json is missing projectId.");
  }
  cachedProjectId = parsed.projectId;
  return {
    projectId: String(parsed.projectId),
    databaseId: String(parsed.firestoreDatabaseId || "(default)"),
  };
}

function base64UrlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/") + pad;
  return Buffer.from(normalized, "base64");
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    throw new Error(`Could not fetch Firebase signing certificates (HTTP ${resp.status}).`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get("cache-control") || "";
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(21600, Math.max(300, parseInt(maxAgeMatch[1], 10))) : 3600;
  certCache = {
    certs,
    expiresAt: now + ttlSec * 1000,
  };
  return certs;
}

/**
 * Verifies a Firebase Auth ID token cryptographically using Google's public x509 certs.
 * Needs zero IAM permissions and works on Starter Tier / Google-hosted projects.
 */
export async function verifyFirebaseIdToken(
  token: string,
  expectedProjectId?: string
): Promise<VerifiedFirebaseUser> {
  if (!token || typeof token !== "string") {
    throw new Error("Missing authentication token.");
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed authentication token.");
  }
  const [headerB64, payloadB64, signatureB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };
  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString("utf8"));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));
  } catch {
    throw new Error("Could not decode authentication token.");
  }

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported token signing algorithm.");
  }

  const projectId = expectedProjectId || getFirebaseProjectConfig().projectId;
  const nowSec = Math.floor(Date.now() / 1000);
  const skew = 30;

  if (payload.aud !== projectId) {
    throw new Error("Token audience mismatch.");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Token issuer mismatch.");
  }
  if (
    typeof payload.sub !== "string" ||
    payload.sub.length < 1 ||
    payload.sub.length > 128 ||
    !/^[a-zA-Z0-9_\-]+$/.test(payload.sub)
  ) {
    throw new Error("Invalid token subject.");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec - skew) {
    throw new Error("Session token expired. Please sign in again.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + skew) {
    throw new Error("Invalid token issued-at time.");
  }
  if (typeof payload.auth_time === "number" && payload.auth_time > nowSec + skew) {
    throw new Error("Invalid token auth time.");
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error("Unknown token signing key.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = base64UrlDecode(signatureB64);
  if (!verifier.verify(pem, signature)) {
    throw new Error("Invalid authentication token signature.");
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === "string" ? payload.email : undefined,
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === "string" ? payload.name : undefined,
    idToken: token,
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function requireFirebaseAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: "Please sign in with Google to use this feature.",
    });
    return;
  }
  try {
    const user = await verifyFirebaseIdToken(token);
    req.firebaseUser = user;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid or expired sign-in token.";
    res.status(401).json({ error: msg });
  }
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  label?: string;
}) {
  const buckets = new Map<string, RateBucket>();

  // Periodic cleanup of expired entries so memory stays bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }, Math.max(30_000, opts.windowMs));
  cleanupTimer.unref?.();

  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.firebaseUser?.uid
      ? `uid:${req.firebaseUser.uid}`
      : `ip:${req.ip || req.socket.remoteAddress || "unknown"}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    res.setHeader("X-RateLimit-Limit", String(opts.max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, opts.max - bucket.count)));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: `Too many ${opts.label || "requests"}. Please wait ${retryAfterSec}s and try again.`,
      });
      return;
    }
    next();
  };
}
