import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, FileText, HelpCircle, Loader2, Plus, RefreshCw, Send, Trash2, X } from "lucide-react";
import { ARCHITECTURE_KNOWLEDGE_PROMPT } from "../data/architectureKnowledge";
import type {
  CompactProjectContext,
  DesignOperation,
} from "../types/operations";
import { describeOperation, validateOperations } from "../types/operations";
import type { RawDetectionPayload } from "../types/studio";
import type { RestyleResponsePayload } from "../utils/applyOperations";
import { loadFloorPlanFile } from "../utils/pdfHelper";
import { authFetch } from "../lib/firebase";
import { RichChatCards } from "./RichChatCards";
import { tryHandleCommerceOrOpsIntent } from "../utils/commerceIntent";
import type { Project } from "../types/studio";
import type {
  CartLineItem,
  OrderRecord,
  ProductItem,
  QuoteRecord,
  RichCardPayload,
  TicketRecord,
  TicketType,
  UserRole,
  VendorCostRecord,
} from "../types/platform";

interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  fileObj?: File;
}

interface DecodedMeta {
  intent: string;
  workflowStage: string;
  keyEntities: string[];
  mentionedDimensions: string[];
  missingInfo: string[];
  suggestedNextStep: string;
}

type ChatEngine = "cloud" | "ollama";

export interface DetectedPlanProposal {
  underlay: {
    name: string;
    dataUrl: string;
    mimeType: string;
    width: number;
    height: number;
  };
  detection: RawDetectionPayload;
  summary: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  modelLabel?: string;
  attachments?: Array<{ name: string; mimeType: string; dataUrl: string }>;
  decoded?: DecodedMeta | null;
  proposedOps?: DesignOperation[];
  rejectedCount?: number;
  proposedPlan?: DetectedPlanProposal;
  proposalStatus?: "pending" | "applied" | "discarded";
  cards?: RichCardPayload[];
  error?: boolean;
}

export interface ChatCliCommerceHandlers {
  project: Project;
  catalog: ProductItem[];
  cart: CartLineItem[];
  budgetInr: number;
  role: UserRole;
  mode: "customer" | "internal";
  signedIn: boolean;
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
  onAddToCart: (product: ProductItem, color: string, qty?: number) => void;
  onPlaceIn3D: (product: ProductItem, color: string) => void;
  onUpdateCartQty: (productId: string, delta: number) => void;
  onRemoveFromCart: (productId: string) => void;
  onUpdateBudget: (budgetInr: number) => void;
  onCreateQuote: () => Promise<QuoteRecord>;
  onPlaceOrder: () => Promise<OrderRecord>;
  onApproveQuote: (quote: QuoteRecord) => Promise<void>;
  onCreateTicket: (params: {
    type: TicketType;
    subject: string;
    description: string;
    orderId?: string;
  }) => Promise<TicketRecord>;
  onLoadOrders: () => Promise<OrderRecord[]>;
  onLoadTickets: () => Promise<TicketRecord[]>;
  onOpenAccount: () => void;
}

interface ChatCliProps {
  projectContext?: CompactProjectContext;
  onApplyOperations?: (ops: DesignOperation[]) => void;
  onApplyDetectedPlan?: (proposal: DetectedPlanProposal) => void;
  commerce?: ChatCliCommerceHandlers;
  externalPromptTrigger?: { id: number; text: string } | null;
}

const MAX_FILES = 20;
const STORAGE_ENGINE_KEY = "interior_studio_chat_engine";
const STORAGE_OLLAMA_URL_KEY = "interior_studio_ollama_url";
const STORAGE_OLLAMA_MODEL_KEY = "interior_studio_ollama_model";
const DEFAULT_OLLAMA_URL = "http://localhost:11434";

const TEXT_FILE_EXTS = /\.(txt|md|markdown|csv|tsv|json|xml|svg|dxf|yaml|yml|log|ini|obj|mtl)$/i;

function normalizeOllamaUrl(raw: string): string | null {
  let trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  // Auto-add protocol if user omitted it (e.g. "localhost:11434" or "abc.trycloudflare.com")
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    const looksLocal =
      /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(trimmed) ||
      /^:\d+/.test(trimmed);
    if (trimmed.startsWith(":")) trimmed = `localhost${trimmed}`;
    trimmed = `${looksLocal ? "http" : "https"}://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function isLoopbackOllamaUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "127.0.0.1" || host === "::1";
  } catch {
    return false;
  }
}

function getAlternateLoopbackUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost") {
      parsed.hostname = "127.0.0.1";
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
    }
    if (host === "127.0.0.1") {
      parsed.hostname = "localhost";
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
    }
    return null;
  } catch {
    return null;
  }
}

function extractModelNames(data: { models?: Array<{ name?: string; model?: string }> }): string[] {
  return Array.isArray(data.models)
    ? data.models
        .map((m) => (typeof m.name === "string" ? m.name : typeof m.model === "string" ? m.model : ""))
        .filter(Boolean)
    : [];
}

function decodeDataUrlText(dataUrl: string): string | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const base64 = dataUrl.slice(commaIdx + 1);
  try {
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return null;
  }
}

function extractBase64(dataUrl: string): string | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  return dataUrl.slice(commaIdx + 1);
}

function parseOllamaDecodedResponse(raw: string): { reply: string; decoded: DecodedMeta | null } {
  const cleaned = raw.trim();
  if (!cleaned) return { reply: "Done.", decoded: null };

  // Strip optional markdown code fences
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : cleaned;

  try {
    const parsed = JSON.parse(candidate) as {
      reply?: unknown;
      decoded?: Partial<DecodedMeta>;
    };
    if (parsed && typeof parsed === "object" && typeof parsed.reply === "string") {
      const d = parsed.decoded;
      const decoded: DecodedMeta | null =
        d && typeof d === "object"
          ? {
              intent: typeof d.intent === "string" ? d.intent : "",
              workflowStage: typeof d.workflowStage === "string" ? d.workflowStage : "General Guidance",
              keyEntities: Array.isArray(d.keyEntities) ? d.keyEntities.map(String) : [],
              mentionedDimensions: Array.isArray(d.mentionedDimensions)
                ? d.mentionedDimensions.map(String)
                : [],
              missingInfo: Array.isArray(d.missingInfo) ? d.missingInfo.map(String) : [],
              suggestedNextStep: typeof d.suggestedNextStep === "string" ? d.suggestedNextStep : "",
            }
          : null;
      return { reply: parsed.reply, decoded };
    }
  } catch {
    // Smaller local models may return plain prose; show it directly.
  }

  return { reply: cleaned, decoded: null };
}

function buildOllamaSystemPrompt(projectContext?: CompactProjectContext): string {
  const contextBlock = projectContext
    ? `\n\nCURRENT ACTIVE STUDIO PROJECT:\n${JSON.stringify(projectContext)}`
    : "";

  return (
    "You are a senior architectural & interior design assistant inside ShopOne. " +
    "Decode every word, sentence, abbreviation, casual phrase, typo, and attached file accurately before answering.\n\n" +
    ARCHITECTURE_KNOWLEDGE_PROMPT +
    contextBlock +
    `\n\nRESPONSE FORMAT: Return ONLY valid JSON matching this exact shape (no markdown fences, no extra text):\n` +
    `{\n` +
    `  "reply": "Clear, helpful plain-English answer for the designer.",\n` +
    `  "decoded": {\n` +
    `    "intent": "One short sentence summarizing what the user asked",\n` +
    `    "workflowStage": "One of: Stage 1 — Brief & Site Survey | Stage 2 — Space Planning & Zoning | Stage 3 — Concept & Mood Direction | Stage 4 — 2D Plans, Elevations & 3D Modeling | Stage 5 — Materials, Finishes & FF&E Schedule | Stage 6 — Technical / GFC Drawings & MEP Coordination | Stage 7 — Approvals & Revisions | Stage 8 — Execution, Site Supervision & Handover | General Guidance",\n` +
    `    "keyEntities": ["decoded rooms, materials, styles, abbreviations"],\n` +
    `    "mentionedDimensions": ["only dimensions explicitly provided by the user"],\n` +
    `    "missingInfo": ["dimensions or constraints that are unknown/needed — never invent them"],\n` +
    `    "suggestedNextStep": "One clear next action inside ShopOne"\n` +
    `  }\n` +
    `}`
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const ChatCli: React.FC<ChatCliProps> = ({
  projectContext,
  onApplyOperations,
  onApplyDetectedPlan,
  commerce,
  externalPromptTrigger,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastProductIds, setLastProductIds] = useState<string[]>([]);
  const handledTriggerRef = useRef<number | null>(null);

  const [engine, setEngine] = useState<ChatEngine>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ENGINE_KEY);
      return saved === "ollama" ? "ollama" : "cloud";
    } catch {
      return "cloud";
    }
  });
  const [ollamaUrl, setOllamaUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_OLLAMA_URL_KEY) || DEFAULT_OLLAMA_URL;
    } catch {
      return DEFAULT_OLLAMA_URL;
    }
  });
  const [ollamaModel, setOllamaModel] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_OLLAMA_MODEL_KEY) || "";
    } catch {
      return "";
    }
  });
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaChecking, setOllamaChecking] = useState(false);
  const [ollamaConnected, setOllamaConnected] = useState(false);
  const [ollamaRoute, setOllamaRoute] = useState<"direct" | "relay">("direct");
  const [ollamaError, setOllamaError] = useState<string | null>(null);
  const [showOllamaHelp, setShowOllamaHelp] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ENGINE_KEY, engine);
    } catch {
      // ignore storage errors
    }
  }, [engine]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OLLAMA_URL_KEY, ollamaUrl);
    } catch {
      // ignore storage errors
    }
  }, [ollamaUrl]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OLLAMA_MODEL_KEY, ollamaModel);
    } catch {
      // ignore storage errors
    }
  }, [ollamaModel]);

  const copyCommand = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCmd(id);
      setTimeout(() => setCopiedCmd((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      setNotice("Could not copy automatically — select the command and press Ctrl/Cmd+C.");
    }
  };

  const fetchOllamaModels = useCallback(
    async (targetUrl?: string) => {
      const normalized = normalizeOllamaUrl(targetUrl ?? ollamaUrl);
      if (!normalized) {
        setOllamaConnected(false);
        setOllamaModels([]);
        setOllamaError("Enter a valid Ollama URL (e.g. localhost:11434 or https://your-tunnel.trycloudflare.com).");
        return;
      }

      if (normalized !== ollamaUrl) {
        setOllamaUrl(normalized);
      }

      setOllamaChecking(true);
      setOllamaError(null);

      const probeDirect = async (baseUrl: string) => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4500);
        try {
          const resp = await fetch(`${baseUrl}/api/tags`, {
            method: "GET",
            signal: controller.signal,
          });
          if (!resp.ok) {
            return { ok: false as const, status: resp.status, error: `Ollama returned HTTP ${resp.status}.` };
          }
          const data = (await resp.json()) as { models?: Array<{ name?: string; model?: string }> };
          return { ok: true as const, models: extractModelNames(data), url: baseUrl };
        } catch (err) {
          const isAbort = err instanceof DOMException && err.name === "AbortError";
          return { ok: false as const, status: 0, error: isAbort ? "timeout" : "blocked" };
        } finally {
          clearTimeout(timeout);
        }
      };

      try {
        // 1. Try direct browser connection first (and auto-try alternate loopback localhost <-> 127.0.0.1)
        const candidates = [normalized];
        const alt = isLoopbackOllamaUrl(normalized) ? getAlternateLoopbackUrl(normalized) : null;
        if (alt) candidates.push(alt);

        let lastStatus = 0;
        for (const candidate of candidates) {
          const direct = await probeDirect(candidate);
          if (direct.ok) {
            setOllamaUrl(direct.url);
            setOllamaRoute("direct");
            setOllamaModels(direct.models);
            setOllamaConnected(true);
            if (direct.models.length === 0) {
              setOllamaError("Connected, but no models are installed yet. Run `ollama pull llama3.2` locally.");
            } else if (!ollamaModel || !direct.models.includes(ollamaModel)) {
              setOllamaModel(direct.models[0]);
            }
            return;
          }
          if (direct.status) lastStatus = direct.status;
        }

        // 2. For public tunnel URLs (non-loopback), automatically fall back to server relay (bypasses browser CORS)
        if (!isLoopbackOllamaUrl(normalized)) {
          const relayResp = await authFetch("/api/ollama/tags", {
            method: "POST",
            body: JSON.stringify({ baseUrl: normalized }),
          });
          const relayData = (await relayResp.json().catch(() => ({}))) as {
            models?: Array<{ name?: string; model?: string }>;
            error?: string;
          };
          if (relayResp.ok) {
            const list = extractModelNames(relayData);
            setOllamaRoute("relay");
            setOllamaModels(list);
            setOllamaConnected(true);
            if (list.length === 0) {
              setOllamaError("Connected via tunnel relay, but no models are pulled in Ollama yet.");
            } else if (!ollamaModel || !list.includes(ollamaModel)) {
              setOllamaModel(list[0]);
            }
            return;
          }
          setOllamaConnected(false);
          setOllamaModels([]);
          setOllamaError(relayData.error || `Could not reach ${normalized}. Check that the tunnel is active.`);
          setShowOllamaHelp(true);
          return;
        }

        // 3. Honest, specific diagnosis for loopback blocked by browser/CORS/iframe
        setOllamaConnected(false);
        setOllamaModels([]);
        setShowOllamaHelp(true);

        const isHttpsPage = typeof window !== "undefined" && window.location.protocol === "https:";
        const inIframe = typeof window !== "undefined" && window.self !== window.top;

        if (lastStatus === 403) {
          setOllamaError(
            `Ollama rejected this origin (HTTP 403 CORS). Restart Ollama with OLLAMA_ORIGINS="*" (see Setup help below).`
          );
        } else if (lastStatus > 0) {
          setOllamaError(`Ollama responded with HTTP ${lastStatus}. Check your local Ollama server logs.`);
        } else if (isHttpsPage && inIframe) {
          setOllamaError(
            `This HTTPS preview iframe blocks direct connections to ${normalized} (or Ollama CORS is off). Fastest fix: use Option A below (free Cloudflare tunnel URL) — it bypasses browser blocking automatically.`
          );
        } else {
          setOllamaError(
            `Browser could not reach ${normalized}. Check that Ollama is running and allows this origin, or paste a tunnel URL (see Setup help below).`
          );
        }
      } finally {
        setOllamaChecking(false);
      }
    },
    [ollamaUrl, ollamaModel]
  );

  useEffect(() => {
    if (engine === "ollama" && !ollamaConnected && !ollamaChecking && ollamaModels.length === 0) {
      void fetchOllamaModels();
    }
    // Only auto-probe when switching to ollama
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

  const addFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = Math.max(0, MAX_FILES - attachments.length);
    if (remainingSlots === 0) {
      setNotice(`Maximum ${MAX_FILES} files per message.`);
      return;
    }

    const accepted = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setNotice(`Added ${remainingSlots} file(s); limit is ${MAX_FILES} files per message.`);
    }

    const loaded: ChatAttachment[] = [];
    for (const f of accepted) {
      try {
        const dataUrl = await readAsDataUrl(f);
        loaded.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          name: f.name,
          mimeType: f.type || "application/octet-stream",
          size: f.size,
          dataUrl,
          fileObj: f,
        });
      } catch {
        setNotice(`Could not read "${f.name}".`);
      }
    }
    setAttachments((prev) => [...prev, ...loaded]);
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (sending || (!trimmed && attachments.length === 0)) return;

    const currentAttachments = [...attachments];
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text: trimmed,
      attachments: currentAttachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        dataUrl: a.dataUrl,
      })),
    };

    const historyForApi = messages
      .filter((m) => !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setAttachments([]);
    setSending(true);

    try {
      // Handle shopping, cart, quote, order, invoice, ticket, and role-gated ops intents first
      if (commerce && currentAttachments.length === 0 && trimmed) {
        const handled = tryHandleCommerceOrOpsIntent(trimmed, {
          catalog: commerce.catalog,
          cart: commerce.cart,
          budgetInr: commerce.budgetInr,
          lastProductIds,
          role: commerce.role,
          mode: commerce.mode,
          signedIn: commerce.signedIn,
          project: commerce.project,
          vendorCosts: commerce.vendorCosts,
          orders: commerce.orders,
          opsOrders: commerce.opsOrders,
          opsProjects: commerce.opsProjects,
        });

        if (handled) {
          const cards = [...handled.cards];
          let replyText = handled.reply;

          if (handled.sideEffect) {
            const se = handled.sideEffect;
            if (se.type === "add_cart") {
              commerce.onAddToCart(se.product, se.color, se.qty);
            } else if (se.type === "update_budget") {
              commerce.onUpdateBudget(se.budgetInr);
            } else if (se.type === "create_quote") {
              if (!commerce.signedIn) {
                commerce.onOpenAccount();
                replyText = "Please sign in with Google first to save a server-priced quotation.";
              } else {
                const quote = await commerce.onCreateQuote();
                cards.push({ kind: "quote", quote });
                replyText = `Saved draft quotation ${quote.quoteNumber} with server-calculated GST totals. A sales representative must mark it sent before approval.`;
              }
            } else if (se.type === "place_order") {
              if (!commerce.signedIn) {
                commerce.onOpenAccount();
                replyText = "Please sign in with Google first to place a reservation order.";
              } else {
                const order = await commerce.onPlaceOrder();
                cards.push({ kind: "order", order });
                replyText = `Order ${order.orderNumber} reserved with server-calculated totals (no real payment charged).`;
              }
            } else if (se.type === "create_ticket") {
              if (!commerce.signedIn) {
                commerce.onOpenAccount();
                replyText = "Please sign in with Google first to submit a support or return request.";
              } else {
                const ticket = await commerce.onCreateTicket({
                  type: se.ticketType,
                  subject: se.subject,
                  description: se.description,
                });
                cards.push({ kind: "tickets", title: "Submitted Request", tickets: [ticket] });
                replyText = `Logged "${ticket.subject}" (status: ${ticket.status}).`;
              }
            } else if (se.type === "load_orders") {
              if (!commerce.signedIn) {
                commerce.onOpenAccount();
                replyText = "Please sign in with Google to view your orders.";
              } else {
                const loadedOrders = await commerce.onLoadOrders();
                if (loadedOrders.length > 0) {
                  loadedOrders.slice(0, 3).forEach((o) => cards.push({ kind: "order", order: o }));
                  replyText = `Showing ${Math.min(3, loadedOrders.length)} of ${loadedOrders.length} order(s).`;
                } else {
                  replyText = "You have no orders yet.";
                }
              }
            } else if (se.type === "load_tickets") {
              if (!commerce.signedIn) {
                commerce.onOpenAccount();
                replyText = "Please sign in with Google to view your support requests.";
              } else {
                const loadedTickets = await commerce.onLoadTickets();
                cards.push({ kind: "tickets", title: "Your Requests", tickets: loadedTickets });
                replyText = `Found ${loadedTickets.length} request(s).`;
              }
            }
          }

          for (const c of cards) {
            if (c.kind === "products" && c.productIds.length > 0) {
              setLastProductIds(c.productIds);
            }
          }

          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: "assistant",
              text: replyText,
              modelLabel: "commerce",
              cards: cards.length > 0 ? cards : undefined,
            },
          ]);
          return;
        }
      }

      if (engine === "ollama") {
        const normalized = normalizeOllamaUrl(ollamaUrl);
        if (!normalized) {
          throw new Error("Enter a valid Ollama URL (for example http://localhost:11434).");
        }
        const activeModel = ollamaModel.trim();
        if (!activeModel) {
          throw new Error("Select or enter an installed Ollama model first.");
        }

        const images: string[] = [];
        const textSnippets: string[] = [];
        const skippedFiles: string[] = [];

        for (const att of currentAttachments) {
          if (att.mimeType.startsWith("image/")) {
            const b64 = extractBase64(att.dataUrl);
            if (b64) images.push(b64);
          } else if (
            att.mimeType.startsWith("text/") ||
            att.mimeType === "application/json" ||
            att.mimeType === "application/xml" ||
            att.mimeType === "image/svg+xml" ||
            TEXT_FILE_EXTS.test(att.name)
          ) {
            const decodedText = decodeDataUrlText(att.dataUrl);
            if (decodedText !== null) {
              textSnippets.push(
                `--- Attached file: ${att.name} ---\n${decodedText.slice(0, 12000)}${
                  decodedText.length > 12000 ? "\n[truncated]" : ""
                }`
              );
            }
          } else {
            skippedFiles.push(att.name);
          }
        }

        const combinedUserText = [
          trimmed || "Please analyze the attached file(s).",
          ...textSnippets,
          skippedFiles.length > 0
            ? `[Note: Local Ollama cannot read binary files directly here: ${skippedFiles.join(
                ", "
              )}. Mention this honestly or suggest switching to Cloud for PDFs/audio/video.]`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n");

        const ollamaMessages: Array<{
          role: "system" | "user" | "assistant";
          content: string;
          images?: string[];
        }> = [
          {
            role: "system",
            content: buildOllamaSystemPrompt(projectContext),
          },
          ...historyForApi.map((h) => ({
            role: h.role as "user" | "assistant",
            content: h.text,
          })),
          {
            role: "user",
            content: combinedUserText,
            ...(images.length > 0 ? { images } : {}),
          },
        ];

        const callRelayChat = async () => {
          const relayResp = await authFetch("/api/ollama/chat", {
            method: "POST",
            body: JSON.stringify({
              baseUrl: normalized,
              model: activeModel,
              messages: ollamaMessages,
              format: "json",
            }),
          });
          const relayData = (await relayResp.json().catch(() => ({}))) as {
            message?: { content?: string };
            response?: string;
            error?: string;
          };
          if (!relayResp.ok) {
            throw new Error(relayData.error || `Ollama relay returned HTTP ${relayResp.status}.`);
          }
          return relayData;
        };

        let data: {
          message?: { content?: string };
          response?: string;
          error?: string;
        };

        if (ollamaRoute === "relay" && !isLoopbackOllamaUrl(normalized)) {
          data = await callRelayChat();
        } else {
          try {
            const resp = await fetch(`${normalized}/api/chat`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                model: activeModel,
                messages: ollamaMessages,
                stream: false,
                format: "json",
              }),
            });

            if (!resp.ok) {
              const errText = await resp.text().catch(() => "");
              throw new Error(
                errText
                  ? `Ollama error (${resp.status}): ${errText.slice(0, 180)}`
                  : `Ollama responded with HTTP ${resp.status}.`
              );
            }
            data = (await resp.json()) as {
              message?: { content?: string };
              response?: string;
              error?: string;
            };
          } catch (directErr) {
            if (!isLoopbackOllamaUrl(normalized)) {
              setOllamaRoute("relay");
              data = await callRelayChat();
            } else {
              throw directErr;
            }
          }
        }
        if (data.error) throw new Error(data.error);

        const rawReply = data.message?.content ?? data.response ?? "";
        const { reply, decoded } = parseOllamaDecodedResponse(rawReply);

        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            text: reply,
            modelLabel: `ollama · ${activeModel}`,
            decoded,
          },
        ]);
      } else {
        const resp = await authFetch("/api/chat", {
          method: "POST",
          body: JSON.stringify({
            prompt: trimmed,
            history: historyForApi,
            projectContext,
            attachments: currentAttachments.map((a) => ({
              name: a.name,
              mimeType: a.mimeType,
              dataUrl: a.dataUrl,
            })),
          }),
        });
        const data = (await resp.json()) as {
          reply?: string;
          actionHint?: "edit" | "detect_plan" | "restyle" | "advice";
          operations?: unknown[];
          rejectedCount?: number;
          decoded?: DecodedMeta | null;
          error?: string;
        };
        if (!resp.ok || !data.reply) {
          throw new Error(data.error || "Could not get a response.");
        }

        const firstPlanAtt = currentAttachments.find(
          (a) => a.mimeType.startsWith("image/") || a.mimeType === "application/pdf"
        );
        const firstImageAtt = currentAttachments.find((a) =>
          a.mimeType.startsWith("image/")
        );

        let proposedOps: DesignOperation[] = [];
        let rejectedCount = data.rejectedCount || 0;
        let proposedPlan: DetectedPlanProposal | undefined;
        let replyText = data.reply;

        // Re-validate server ops client-side against live context
        if (Array.isArray(data.operations) && data.operations.length > 0) {
          const check = validateOperations(data.operations, projectContext);
          proposedOps = check.valid;
          rejectedCount = Math.max(rejectedCount, check.rejected.length);
        }

        // Route floor plan detection through chat when requested
        if (data.actionHint === "detect_plan" && firstPlanAtt) {
          try {
            let planDataUrl = firstPlanAtt.dataUrl;
            let planMime = firstPlanAtt.mimeType;
            let planWidth = 1200;
            let planHeight = 900;

            if (firstPlanAtt.fileObj) {
              const loaded = await loadFloorPlanFile(firstPlanAtt.fileObj);
              planDataUrl = loaded.dataUrl;
              planMime = loaded.mimeType;
              planWidth = loaded.width;
              planHeight = loaded.height;
            }

            const detResp = await authFetch("/api/detect-plan", {
              method: "POST",
              body: JSON.stringify({
                imageDataUrl: planDataUrl,
                mimeType: planMime,
              }),
            });
            const detJson = (await detResp.json()) as {
              detection?: RawDetectionPayload;
              error?: string;
            };
            if (!detResp.ok || !detJson.detection) {
              throw new Error(detJson.error || "Could not detect floor plan geometry.");
            }
            const det = detJson.detection;
            const summary =
              det.summary ||
              `Detected ${det.walls.length} walls, ${det.doors.length} doors, ${det.windows.length} windows, ${det.rooms.length} rooms, and ${det.furniture.length} items.`;
            proposedPlan = {
              underlay: {
                name: firstPlanAtt.name,
                dataUrl: planDataUrl,
                mimeType: planMime,
                width: planWidth,
                height: planHeight,
              },
              detection: det,
              summary,
            };
            replyText = `${data.reply}\n\nReady to load this detected plan into 2D & 3D (${det.walls.length} walls, ${det.doors.length + det.windows.length} openings, ${det.rooms.length} rooms, ${det.furniture.length} items).`;
          } catch (detErr) {
            replyText = `${data.reply}\n\nFloor plan detection note: ${
              detErr instanceof Error ? detErr.message : "Could not analyze plan."
            }`;
          }
        }

        // Route photo-based restyling through chat when requested
        if (
          data.actionHint === "restyle" &&
          proposedOps.length === 0 &&
          firstImageAtt &&
          projectContext &&
          projectContext.walls.length > 0
        ) {
          try {
            const restyleResp = await authFetch("/api/restyle-design", {
              method: "POST",
              body: JSON.stringify({
                stylePrompt:
                  trimmed ||
                  "Extract colors, finishes, wood tones, and lighting mood from this photo.",
                referenceImageDataUrl: firstImageAtt.dataUrl,
                mimeType: firstImageAtt.mimeType,
                walls: projectContext.walls.map((w) => ({
                  id: w.id,
                  label: w.label,
                  kind: w.kind,
                  finish: w.finish,
                  color: w.color,
                })),
                items: projectContext.items.map((i) => ({
                  id: i.id,
                  name: i.name,
                  category: i.category,
                  archetype: i.archetype,
                  color: i.color,
                  material: i.material,
                })),
              }),
            });
            const restyleJson = (await restyleResp.json()) as {
              restyle?: RestyleResponsePayload;
              error?: string;
            };
            if (!restyleResp.ok || !restyleJson.restyle) {
              throw new Error(restyleJson.error || "Could not extract style palette.");
            }
            const r = restyleJson.restyle;
            const rawOps: unknown[] = [];
            if (r.floorMaterial) rawOps.push({ type: "set_floor", floorMaterial: r.floorMaterial });
            if (r.lightingMood) rawOps.push({ type: "set_lighting", lightingMood: r.lightingMood });
            for (const w of r.wallUpdates || []) {
              rawOps.push({
                type: "set_wall_style",
                wallId: w.id,
                finish: w.finish,
                color: w.color,
                materialNote: w.materialNote,
                lightingNote: w.lightingNote,
              });
            }
            for (const i of r.itemUpdates || []) {
              rawOps.push({
                type: "recolor_item",
                itemId: i.id,
                color: i.color,
                accentColor: i.accentColor,
                material: i.material,
              });
            }
            const check = validateOperations(rawOps, projectContext);
            proposedOps = check.valid;
            rejectedCount += check.rejected.length;
            if (r.summary) {
              replyText = r.summary;
            }
          } catch (restyleErr) {
            replyText = `${data.reply}\n\nRestyle note: ${
              restyleErr instanceof Error ? restyleErr.message : "Could not restyle room."
            }`;
          }
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            text: replyText,
            modelLabel: "cloud",
            decoded: data.decoded || null,
            proposedOps: proposedOps.length > 0 ? proposedOps : undefined,
            rejectedCount: rejectedCount > 0 ? rejectedCount : undefined,
            proposedPlan,
            proposalStatus:
              proposedOps.length > 0 || proposedPlan ? "pending" : undefined,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          text:
            err instanceof TypeError && engine === "ollama"
              ? `Could not connect to local Ollama at ${ollamaUrl}. Ensure Ollama is running with OLLAMA_ORIGINS allowed for ${window.location.origin}.`
              : err instanceof Error
              ? err.message
              : "Request failed.",
          error: true,
        },
      ]);
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  useEffect(() => {
    if (!externalPromptTrigger || !commerce) return;
    if (handledTriggerRef.current === externalPromptTrigger.id) return;
    handledTriggerRef.current = externalPromptTrigger.id;
    setMessages((prev) => [
      ...prev,
      {
        id: `cart_${Date.now()}`,
        role: "assistant",
        text: "Here's your current cart and budget summary.",
        modelLabel: "commerce",
        cards: [{ kind: "cart", title: "Shopping Cart & Budget" }],
      },
    ]);
  }, [externalPromptTrigger, commerce]);

  const currentOrigin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

  return (
    <div
      className={`flex-1 min-h-0 flex flex-col bg-[#F6F6F4] ${dragActive ? "ring-2 ring-inset ring-[#2F5D50]" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (e.dataTransfer.files?.length) {
          void addFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Compact Engine & Local Ollama Connection Bar */}
      <div className="shrink-0 border-b border-[#E2E4E1] bg-white px-4 py-2">
        <div className="max-w-3xl mx-auto space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#6E7378]">
              Engine
            </span>
            <div className="flex border border-[#D7DBD5] text-[11px]">
              <button
                type="button"
                onClick={() => setEngine("cloud")}
                className={`px-2.5 py-1 cursor-pointer ${
                  engine === "cloud"
                    ? "bg-[#2F5D50] text-white font-medium"
                    : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
                }`}
              >
                Cloud
              </button>
              <button
                type="button"
                onClick={() => setEngine("ollama")}
                className={`px-2.5 py-1 border-l border-[#D7DBD5] cursor-pointer ${
                  engine === "ollama"
                    ? "bg-[#2F5D50] text-white font-medium"
                    : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
                }`}
              >
                Local Ollama
              </button>
            </div>

            {engine === "ollama" && (
              <>
                <input
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => {
                    setOllamaUrl(e.target.value);
                    setOllamaConnected(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void fetchOllamaModels();
                    }
                  }}
                  placeholder="http://localhost:11434 or tunnel URL"
                  aria-label="Ollama server URL"
                  className="w-56 border border-[#D7DBD5] bg-[#FAFAF8] px-2 py-1 text-[11px] font-mono text-[#1A1C1E] focus:outline-none focus:border-[#2F5D50]"
                />
                <button
                  type="button"
                  disabled={ollamaChecking}
                  onClick={() => void fetchOllamaModels()}
                  className="flex items-center gap-1 border border-[#D7DBD5] bg-white hover:bg-[#F4F4F1] disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-[#1A1C1E] cursor-pointer"
                >
                  {ollamaChecking ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3 text-[#2F5D50]" />
                  )}
                  Connect
                </button>

                {ollamaModels.length > 0 ? (
                  <select
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    aria-label="Ollama model"
                    className="min-w-[140px] max-w-[220px] border border-[#D7DBD5] bg-[#FAFAF8] px-2 py-1 text-[11px] font-mono text-[#1A1C1E] focus:outline-none focus:border-[#2F5D50]"
                  >
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    placeholder="model name (e.g. llama3.2)"
                    aria-label="Ollama model name"
                    className="w-44 border border-[#D7DBD5] bg-[#FAFAF8] px-2 py-1 text-[11px] font-mono text-[#1A1C1E] focus:outline-none focus:border-[#2F5D50]"
                  />
                )}

                <button
                  type="button"
                  onClick={() => setShowOllamaHelp((prev) => !prev)}
                  className="ml-auto flex items-center gap-1 text-[11px] text-[#5F6368] hover:text-[#1A1C1E] cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  Setup help
                </button>
              </>
            )}
          </div>

          {engine === "ollama" && (ollamaConnected || ollamaError) && (
            <div
              className={`text-[11px] ${
                ollamaError ? "text-[#8E5313]" : "text-[#2F5D50]"
              }`}
            >
              {ollamaError
                ? ollamaError
                : `Connected (${ollamaRoute === "relay" ? "tunnel relay" : "direct browser"}) · ${
                    ollamaModels.length
                  } model${ollamaModels.length === 1 ? "" : "s"} found`}
            </div>
          )}

          {engine === "ollama" && showOllamaHelp && (
            <div className="border border-[#E2E4E1] bg-[#FAFAF8] p-3 text-[11px] text-[#4A4E53] space-y-2.5">
              <div className="space-y-1">
                <div className="font-medium text-[#1A1C1E]">
                  Option A (Recommended — always works inside this cloud preview): HTTPS tunnel
                </div>
                <p>
                  Run this on your computer to expose local Ollama over HTTPS, then paste the printed{" "}
                  <span className="font-mono">https://...trycloudflare.com</span> URL above and click{" "}
                  <span className="font-medium">Connect</span>. No CORS setup needed — the app relays it automatically.
                </p>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 font-mono text-[10.5px] bg-white border border-[#E2E4E1] px-2 py-1.5 text-[#1A1C1E] select-all overflow-x-auto">
                    cloudflared tunnel --url http://localhost:11434
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyCommand("tunnel", "cloudflared tunnel --url http://localhost:11434")}
                    className="shrink-0 border border-[#D7DBD5] bg-white hover:bg-[#F4F4F1] p-1.5 cursor-pointer"
                    title="Copy command"
                  >
                    {copiedCmd === "tunnel" ? <Check className="w-3.5 h-3.5 text-[#2F5D50]" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1 pt-2 border-t border-[#E2E4E1]">
                <div className="font-medium text-[#1A1C1E]">
                  Option B: Direct browser connection to localhost (when not blocked by iframe policy)
                </div>
                <p>
                  Restart Ollama allowing browser origins (wildcard fixes preview iframe origin headers):
                </p>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 font-mono text-[10.5px] bg-white border border-[#E2E4E1] px-2 py-1.5 text-[#1A1C1E] select-all overflow-x-auto">
                    OLLAMA_ORIGINS=&quot;*&quot; ollama serve
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyCommand("unix", 'OLLAMA_ORIGINS="*" ollama serve')}
                    className="shrink-0 border border-[#D7DBD5] bg-white hover:bg-[#F4F4F1] p-1.5 cursor-pointer"
                    title="Copy command"
                  >
                    {copiedCmd === "unix" ? <Check className="w-3.5 h-3.5 text-[#2F5D50]" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="text-[10.5px] text-[#6E7378]">Windows PowerShell (quit the Ollama tray app first):</div>
                <div className="flex items-center gap-1.5">
                  <div className="flex-1 font-mono text-[10.5px] bg-white border border-[#E2E4E1] px-2 py-1.5 text-[#1A1C1E] select-all overflow-x-auto">
                    $env:OLLAMA_ORIGINS=&quot;*&quot;; ollama serve
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyCommand("ps", '$env:OLLAMA_ORIGINS="*"; ollama serve')}
                    className="shrink-0 border border-[#D7DBD5] bg-white hover:bg-[#F4F4F1] p-1.5 cursor-pointer"
                    title="Copy command"
                  >
                    {copiedCmd === "ps" ? <Check className="w-3.5 h-3.5 text-[#2F5D50]" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[10px] text-[#6E7378]">
                  Current app origin: <span className="font-mono">{currentOrigin}</span>. If your browser still blocks{" "}
                  <span className="font-mono">http://localhost</span> inside this preview, use Option A above or open the app in its own browser tab.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.length === 0 && (
            <div className="pt-16 pb-8 text-center space-y-2">
              <h1 className="text-[20px] font-semibold tracking-tight text-[#1A1C1E]">
                ShopOne Chat
              </h1>
              <p className="text-[13px] text-[#5F6368] max-w-md mx-auto">
                Describe any interior or architectural task in plain English or shorthand, or click{" "}
                <span className="font-mono font-semibold text-[#1A1C1E]">+</span> to attach up to{" "}
                {MAX_FILES} files (images, PDFs, CSV, JSON, DXF, text, audio, or video). Each request is decoded by workflow stage, terms, dimensions, and missing details.
              </p>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] border px-3.5 py-2.5 text-[13px] leading-relaxed ${
                  msg.role === "user"
                    ? "bg-white border-[#D7DBD5] text-[#1A1C1E]"
                    : msg.error
                    ? "bg-[#FDF5F3] border-[#F0D0CA] text-[#8E2A1B]"
                    : "bg-[#FAFAF8] border-[#E2E4E1] text-[#1A1C1E]"
                }`}
              >
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#6E7378] mb-1">
                  {msg.role === "user"
                    ? "> you"
                    : msg.modelLabel
                    ? `assistant · ${msg.modelLabel}`
                    : "assistant"}
                </div>

                {msg.attachments && msg.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-2">
                    {msg.attachments.map((att, idx) =>
                      att.mimeType.startsWith("image/") ? (
                        <img
                          key={`${msg.id}_att_${idx}`}
                          src={att.dataUrl}
                          alt={att.name}
                          className="w-20 h-20 object-cover border border-[#E2E4E1]"
                        />
                      ) : (
                        <div
                          key={`${msg.id}_att_${idx}`}
                          className="flex items-center gap-1.5 border border-[#E2E4E1] bg-[#F4F4F1] px-2 py-1 text-[11px] font-mono text-[#3E4246]"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#2F5D50] shrink-0" />
                          <span className="max-w-[160px] truncate">{att.name}</span>
                        </div>
                      )
                    )}
                  </div>
                )}

                {msg.text && <div className="whitespace-pre-wrap break-words">{msg.text}</div>}

                {msg.role === "assistant" &&
                  ((msg.proposedOps && msg.proposedOps.length > 0) || msg.proposedPlan) && (
                    <div className="mt-3 border border-[#D4DCD6] bg-white p-3 space-y-2.5 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono uppercase tracking-wider text-[10px] text-[#2F5D50] font-semibold">
                          {msg.proposedPlan
                            ? "Proposed floor plan import"
                            : `Proposed changes (${msg.proposedOps!.length})`}
                        </span>
                        {msg.proposalStatus === "applied" && (
                          <span className="text-[11px] font-medium text-[#2F5D50]">
                            Applied
                          </span>
                        )}
                        {msg.proposalStatus === "discarded" && (
                          <span className="text-[11px] text-[#6E7378]">
                            Discarded
                          </span>
                        )}
                      </div>

                      {msg.proposedPlan && (
                        <div className="space-y-1 text-[12px] text-[#1A1C1E]">
                          <div>
                            Load <strong>{msg.proposedPlan.underlay.name}</strong> with{" "}
                            <span className="font-mono tabular-nums">
                              {msg.proposedPlan.detection.walls.length}
                            </span>{" "}
                            walls,{" "}
                            <span className="font-mono tabular-nums">
                              {msg.proposedPlan.detection.doors.length}
                            </span>{" "}
                            doors,{" "}
                            <span className="font-mono tabular-nums">
                              {msg.proposedPlan.detection.windows.length}
                            </span>{" "}
                            windows,{" "}
                            <span className="font-mono tabular-nums">
                              {msg.proposedPlan.detection.rooms.length}
                            </span>{" "}
                            rooms, and{" "}
                            <span className="font-mono tabular-nums">
                              {msg.proposedPlan.detection.furniture.length}
                            </span>{" "}
                            items.
                          </div>
                          {msg.proposedPlan.detection.flags.length > 0 && (
                            <div className="text-[11px] text-[#8E5313]">
                              {msg.proposedPlan.detection.flags.length} item(s) flagged to verify
                              (scale/missing walls/labels).
                            </div>
                          )}
                        </div>
                      )}

                      {msg.proposedOps && msg.proposedOps.length > 0 && (
                        <ul className="space-y-1 text-[12px] text-[#1A1C1E] list-disc pl-4">
                          {msg.proposedOps.map((op, opIdx) => (
                            <li key={`${msg.id}_op_${opIdx}`}>
                              {describeOperation(op, projectContext)}
                            </li>
                          ))}
                        </ul>
                      )}

                      {msg.rejectedCount && msg.rejectedCount > 0 ? (
                        <div className="text-[11px] text-[#8E5313]">
                          Skipped {msg.rejectedCount} invalid or unmatched change
                          {msg.rejectedCount === 1 ? "" : "s"}.
                        </div>
                      ) : null}

                      {msg.proposalStatus === "pending" && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (msg.proposedPlan && onApplyDetectedPlan) {
                                onApplyDetectedPlan(msg.proposedPlan);
                              }
                              if (msg.proposedOps && msg.proposedOps.length > 0 && onApplyOperations) {
                                onApplyOperations(msg.proposedOps);
                              }
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id ? { ...m, proposalStatus: "applied" } : m
                                )
                              );
                            }}
                            className="px-3 py-1 bg-[#2F5D50] hover:bg-[#264C41] text-white text-[12px] font-medium cursor-pointer"
                          >
                            Apply
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMessages((prev) =>
                                prev.map((m) =>
                                  m.id === msg.id ? { ...m, proposalStatus: "discarded" } : m
                                )
                              )
                            }
                            className="px-3 py-1 border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] text-[#4A4E53] text-[12px] font-medium cursor-pointer"
                          >
                            Discard
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                {msg.role === "assistant" && commerce && msg.cards && msg.cards.length > 0 && (
                  <div className="space-y-1">
                    {msg.cards.map((card, cIdx) => (
                      <RichChatCards
                        key={`${msg.id}_card_${cIdx}`}
                        card={card}
                        catalog={commerce.catalog}
                        cart={commerce.cart}
                        budgetInr={commerce.budgetInr}
                        onAddToCart={(product, color) => {
                          commerce.onAddToCart(product, color, 1);
                          setNotice(`Added ${product.name} to cart.`);
                        }}
                        onPlaceIn3D={(product, color) => {
                          commerce.onPlaceIn3D(product, color);
                          setNotice(`Placed ${product.name} in 3D room.`);
                        }}
                        onCompareProducts={(ids) => {
                          setMessages((prev) => [
                            ...prev,
                            {
                              id: `cmp_${Date.now()}`,
                              role: "assistant",
                              text: "Here is a side-by-side specification comparison.",
                              modelLabel: "commerce",
                              cards: [{ kind: "comparison", title: "Product Comparison", productIds: ids }],
                            },
                          ]);
                        }}
                        onUpdateCartQty={commerce.onUpdateCartQty}
                        onRemoveFromCart={commerce.onRemoveFromCart}
                        onGenerateQuote={() => {
                          void (async () => {
                            try {
                              if (!commerce.signedIn) {
                                commerce.onOpenAccount();
                                return;
                              }
                              const q = await commerce.onCreateQuote();
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: `qt_${Date.now()}`,
                                  role: "assistant",
                                  text: `Saved draft quotation ${q.quoteNumber} with server-calculated GST totals. Awaiting sales review before customer approval.`,
                                  modelLabel: "commerce",
                                  cards: [{ kind: "quote", quote: q }],
                                },
                              ]);
                            } catch (e) {
                              setNotice(e instanceof Error ? e.message : "Could not save quote.");
                            }
                          })();
                        }}
                        onPlaceOrder={() => {
                          void (async () => {
                            try {
                              if (!commerce.signedIn) {
                                commerce.onOpenAccount();
                                return;
                              }
                              const o = await commerce.onPlaceOrder();
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: `ord_${Date.now()}`,
                                  role: "assistant",
                                  text: `Order ${o.orderNumber} reserved with server-calculated totals (no real payment charged).`,
                                  modelLabel: "commerce",
                                  cards: [{ kind: "order", order: o }],
                                },
                              ]);
                            } catch (e) {
                              setNotice(e instanceof Error ? e.message : "Could not place order.");
                            }
                          })();
                        }}
                        onApproveQuote={(q) => {
                          void (async () => {
                            try {
                              await commerce.onApproveQuote(q);
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: `qa_${Date.now()}`,
                                  role: "assistant",
                                  text: `Approved sent quote ${q.quoteNumber}.`,
                                  modelLabel: "commerce",
                                },
                              ]);
                            } catch (e) {
                              setNotice(e instanceof Error ? e.message : "Could not approve quote.");
                            }
                          })();
                        }}
                        onViewInvoice={(order) => {
                          setMessages((prev) => [
                            ...prev,
                            {
                              id: `inv_${Date.now()}`,
                              role: "assistant",
                              text: `GST invoice preview for ${order.orderNumber}.`,
                              modelLabel: "commerce",
                              cards: [{ kind: "invoice", order }],
                            },
                          ]);
                        }}
                        onRequestReturn={(order) => {
                          void (async () => {
                            try {
                              if (!commerce.signedIn) {
                                commerce.onOpenAccount();
                                return;
                              }
                              const t = await commerce.onCreateTicket({
                                type: "return",
                                subject: `Return request — ${order.orderNumber}`,
                                description: `Customer requested return for order ${order.orderNumber}.`,
                                orderId: order.id,
                              });
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: `ret_${Date.now()}`,
                                  role: "assistant",
                                  text: `Submitted return request for ${order.orderNumber}.`,
                                  modelLabel: "commerce",
                                  cards: [{ kind: "tickets", title: "Return Request", tickets: [t] }],
                                },
                              ]);
                            } catch (e) {
                              setNotice(e instanceof Error ? e.message : "Could not submit return.");
                            }
                          })();
                        }}
                        onReportDamage={(order) => {
                          void (async () => {
                            try {
                              if (!commerce.signedIn) {
                                commerce.onOpenAccount();
                                return;
                              }
                              const t = await commerce.onCreateTicket({
                                type: "damage",
                                subject: `Damage report — ${order.orderNumber}`,
                                description: `Customer reported damage for order ${order.orderNumber}.`,
                                orderId: order.id,
                              });
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: `dmg_${Date.now()}`,
                                  role: "assistant",
                                  text: `Submitted damage report for ${order.orderNumber}.`,
                                  modelLabel: "commerce",
                                  cards: [{ kind: "tickets", title: "Damage Report", tickets: [t] }],
                                },
                              ]);
                            } catch (e) {
                              setNotice(e instanceof Error ? e.message : "Could not submit damage report.");
                            }
                          })();
                        }}
                      />
                    ))}
                  </div>
                )}

                {msg.role === "assistant" && msg.decoded && (
                  <div className="mt-2.5 pt-2 border-t border-[#E2E4E1] space-y-1 text-[11px] leading-snug text-[#4A4E53]">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono uppercase tracking-wider text-[10px] text-[#6E7378]">
                        Stage
                      </span>
                      <span className="font-medium text-[#2F5D50]">
                        {msg.decoded.workflowStage}
                      </span>
                    </div>
                    {msg.decoded.intent && (
                      <div>
                        <span className="font-mono uppercase tracking-wider text-[10px] text-[#6E7378] mr-2">
                          Understood
                        </span>
                        <span className="text-[#1A1C1E]">{msg.decoded.intent}</span>
                      </div>
                    )}
                    {msg.decoded.keyEntities && msg.decoded.keyEntities.length > 0 && (
                      <div>
                        <span className="font-mono uppercase tracking-wider text-[10px] text-[#6E7378] mr-2">
                          Terms
                        </span>
                        <span>{msg.decoded.keyEntities.join(", ")}</span>
                      </div>
                    )}
                    {msg.decoded.mentionedDimensions && msg.decoded.mentionedDimensions.length > 0 && (
                      <div>
                        <span className="font-mono uppercase tracking-wider text-[10px] text-[#6E7378] mr-2">
                          Dimensions
                        </span>
                        <span className="font-mono tabular-nums text-[#1A1C1E]">
                          {msg.decoded.mentionedDimensions.join(", ")}
                        </span>
                      </div>
                    )}
                    {msg.decoded.missingInfo && msg.decoded.missingInfo.length > 0 && (
                      <div className="text-[#8E5313]">
                        <span className="font-mono uppercase tracking-wider text-[10px] text-[#8E5313] mr-2">
                          To confirm
                        </span>
                        <span>{msg.decoded.missingInfo.join(" · ")}</span>
                      </div>
                    )}
                    {msg.decoded.suggestedNextStep && (
                      <div>
                        <span className="font-mono uppercase tracking-wider text-[10px] text-[#6E7378] mr-2">
                          Next step
                        </span>
                        <span className="text-[#1A1C1E]">{msg.decoded.suggestedNextStep}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 border border-[#E2E4E1] bg-[#FAFAF8] px-3.5 py-2 text-[12px] text-[#5F6368]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2F5D50]" />
                Thinking…
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      {/* Input Bar */}
      <div className="shrink-0 border-t border-[#E2E4E1] bg-white px-4 py-3">
        <div className="max-w-3xl mx-auto space-y-2">
          {notice && (
            <div className="text-[11px] text-[#8E5313] bg-[#FFFBF2] border border-[#EED9AE] px-2.5 py-1">
              {notice}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-1">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-1.5 border border-[#DCE0DA] bg-[#F8F8F6] px-2 py-1 text-[11px]"
                >
                  {att.mimeType.startsWith("image/") ? (
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      className="w-5 h-5 object-cover border border-black/10"
                    />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-[#2F5D50] shrink-0" />
                  )}
                  <span className="max-w-[140px] truncate text-[#1A1C1E]">{att.name}</span>
                  <span className="text-[10px] font-mono text-[#767B81]">
                    {formatBytes(att.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    title="Remove file"
                    className="text-[#6A6E74] hover:text-[#1A1C1E] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <span className="self-center text-[10px] font-mono text-[#767B81] pl-1">
                {attachments.length}/{MAX_FILES}
              </span>
            </div>
          )}

          <div className="flex items-end gap-2 border border-[#CFD3CD] bg-[#FAFAF8] px-2 py-2 focus-within:border-[#2F5D50]">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void addFiles(e.target.files);
                }
                e.target.value = "";
              }}
            />
            <button
              type="button"
              title={`Upload files (up to ${MAX_FILES})`}
              onClick={() => fileInputRef.current?.click()}
              className="shrink-0 w-9 h-9 flex items-center justify-center border border-[#D4D8D2] bg-white hover:bg-[#F0F2EF] text-[#1A1C1E] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              autoFocus
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="> Type a message or press + to upload files…"
              className="flex-1 bg-transparent resize-none px-2 py-1.5 text-[13px] font-mono text-[#1A1C1E] placeholder:text-[#7D8287] focus:outline-none max-h-36"
            />

            {messages.length > 0 && (
              <button
                type="button"
                title="Clear chat"
                onClick={() => setMessages([])}
                className="shrink-0 w-9 h-9 flex items-center justify-center text-[#6A6E74] hover:text-[#8E2A1B] hover:bg-[#FDF3F2] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              title="Send message"
              disabled={sending || (!input.trim() && attachments.length === 0)}
              onClick={() => void handleSend()}
              className="shrink-0 h-9 px-3 flex items-center gap-1.5 bg-[#2F5D50] hover:bg-[#264C41] disabled:opacity-40 text-white text-[12px] font-medium cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
