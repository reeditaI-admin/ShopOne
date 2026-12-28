import express from "express";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import dns from "dns/promises";
import net from "net";
import { GoogleGenAI } from "@google/genai";
import { ARCHITECTURE_KNOWLEDGE_PROMPT } from "./src/data/architectureKnowledge.ts";
import {
  FLOOR_MATERIALS,
  ITEM_ARCHETYPES,
  LIGHTING_MOODS,
  MATERIAL_FINISHES,
  OPENING_TYPES,
  validateOperations,
  type CompactProjectContext,
} from "./src/types/operations.ts";

import {
  createRateLimiter,
  requireFirebaseAuth,
  type AuthedRequest,
} from "./server/firebaseAuth.ts";
import { computeServerTotals } from "./server/pricing.ts";
import {
  SERVER_PRODUCT_SEED,
  SERVER_VENDOR_COSTS_SEED,
} from "./server/commerceData.ts";
import {
  commitFirestoreWrites,
  getProductsFromFirestore,
  isCallerAdmin,
  type CommitWriteInput,
} from "./server/firestoreRest.ts";

dotenv.config();

const app = express();
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

app.use(express.json({ limit: "25mb" }));

const aiRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 20,
  label: "AI requests",
});
const commerceRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 25,
  label: "quote/order requests",
});
const adminSeedRateLimit = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 5,
  label: "catalog setup requests",
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

const FLOOR_PLAN_SCHEMA = {
  type: "object",
  properties: {
    walls: {
      type: "array",
      description: "Wall segments detected directly from the floor plan image in normalized 0..1000 coordinates.",
      items: {
        type: "object",
        properties: {
          x1: { type: "number", description: "Start X coordinate in 0..1000 relative to image width" },
          y1: { type: "number", description: "Start Y coordinate in 0..1000 relative to image height" },
          x2: { type: "number", description: "End X coordinate in 0..1000 relative to image width" },
          y2: { type: "number", description: "End Y coordinate in 0..1000 relative to image height" },
          thicknessNorm: { type: "number", description: "Approximate visual thickness in 0..1000 normalized units" },
          kind: { type: "string", enum: ["exterior", "interior", "uncertain"] },
          confidence: { type: "number", description: "Confidence score from 0 to 1" },
          note: { type: "string", description: "Optional caution note if obscured or inferred" },
        },
        required: ["x1", "y1", "x2", "y2", "kind", "confidence"],
      },
    },
    doors: {
      type: "array",
      items: {
        type: "object",
        properties: {
          wallIndex: { type: "integer", description: "0-based index into walls array" },
          t: { type: "number", description: "Normalized position 0..1 along that wall segment" },
          widthNorm: { type: "number", description: "Door opening width in 0..1000 normalized image units" },
          hinge: { type: "string", enum: ["left", "right"] },
          swing: { type: "string", enum: ["in", "out"] },
          confidence: { type: "number" },
        },
        required: ["wallIndex", "t", "widthNorm", "confidence"],
      },
    },
    windows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          wallIndex: { type: "integer", description: "0-based index into walls array" },
          t: { type: "number", description: "Normalized position 0..1 along that wall segment" },
          widthNorm: { type: "number", description: "Window width in 0..1000 normalized image units" },
          confidence: { type: "number" },
        },
        required: ["wallIndex", "t", "widthNorm", "confidence"],
      },
    },
    rooms: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Exact room label written on plan, or 'Unlabeled Room'" },
          cx: { type: "number", description: "Room label center X in 0..1000" },
          cy: { type: "number", description: "Room label center Y in 0..1000" },
          widthNorm: { type: "number", description: "Approximate visual span X in 0..1000" },
          heightNorm: { type: "number", description: "Approximate visual span Y in 0..1000" },
          confidence: { type: "number" },
        },
        required: ["name", "cx", "cy", "confidence"],
      },
    },
    furniture: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            description: "Simple category key such as sofa, bed, dining_table, chair, desk, toilet, sink, shower, bathtub, kitchen_counter, fridge, stove, wardrobe, coffee_table, rug, plant",
          },
          label: { type: "string" },
          cx: { type: "number" },
          cy: { type: "number" },
          widthNorm: { type: "number" },
          depthNorm: { type: "number" },
          rotationDeg: { type: "number" },
          confidence: { type: "number" },
        },
        required: ["type", "label", "cx", "cy", "widthNorm", "depthNorm", "confidence"],
      },
    },
    labels: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          cx: { type: "number" },
          cy: { type: "number" },
          isDimensionText: { type: "boolean" },
        },
        required: ["text", "cx", "cy", "isDimensionText"],
      },
    },
    flags: {
      type: "array",
      description: "Explicitly flag missing walls, illegible text, ambiguous openings, broken enclosures, or missing scale/dimensions.",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["warning", "info"] },
          category: { type: "string", enum: ["missing_wall", "dimension_missing", "uncertain_opening", "illegible_label", "scale_needed"] },
          message: { type: "string" },
          cx: { type: "number" },
          cy: { type: "number" },
        },
        required: ["severity", "category", "message"],
      },
    },
    summary: { type: "string" },
  },
  required: ["walls", "doors", "windows", "rooms", "furniture", "labels", "flags", "summary"],
};

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
});

app.post("/api/detect-plan", requireFirebaseAuth, aiRateLimit, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: "GEMINI_API_KEY is not configured. Please check Settings > Secrets.",
      });
      return;
    }

    const { imageBase64, imageDataUrl, mimeType, imageWidth, imageHeight } = req.body ?? {};
    const rawImage = typeof imageDataUrl === "string" && imageDataUrl.length >= 100 ? imageDataUrl : imageBase64;
    if (typeof rawImage !== "string" || rawImage.length < 100) {
      res.status(400).json({ error: "A valid floor plan image is required." });
      return;
    }

    const normalizedMime =
      typeof mimeType === "string" && ALLOWED_IMAGE_MIMES.has(mimeType.toLowerCase())
        ? mimeType.toLowerCase() === "image/jpg"
          ? "image/jpeg"
          : mimeType.toLowerCase()
        : "image/png";

    const cleanBase64 = rawImage.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
    const aspectHint =
      typeof imageWidth === "number" && typeof imageHeight === "number" && imageHeight > 0
        ? `Image aspect ratio is ${imageWidth}x${imageHeight} px.`
        : "";

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are a precise architectural floor-plan reading assistant. " +
        "Return coordinates strictly in normalized 0..1000 space where (0,0) is top-left and (1000,1000) is bottom-right of the provided image. " +
        "CRITICAL HONESTY RULES: " +
        "1. NEVER invent real-world dimensions or assume a metric/imperial scale. Always include a flag with category 'scale_needed' reminding the designer to calibrate using one known wall length. " +
        "2. NEVER invent missing or cut-off walls. If a wall line appears incomplete, faded, obscured by text/furniture, or cut off at an edge, DO NOT close it silently — add a flag with category 'missing_wall' and locate it with cx/cy. " +
        "3. Mark ambiguous door swings or uncertain window symbols with lower confidence (<0.7) and add a flag with category 'uncertain_opening'. " +
        "4. Record any dimension strings or room labels verbatim in 'labels' and flag illegible ones with 'illegible_label'. " +
        "5. Keep wall endpoints precisely aligned on the wall centerlines visible in the image so straight walls connect cleanly at corners.",
      input: [
        {
          type: "image",
          mime_type: normalizedMime,
          data: cleanBase64,
        },
        {
          type: "text",
          text:
            `Read this floor plan into structured JSON. ${aspectHint} ` +
            "Trace all visible exterior and interior walls (keeping wallIndex accurate for doors and windows), " +
            "doors, windows, room names/centers, visible furniture/fixtures, verbatim text labels (flagging dimension text), and any flags for missing walls, illegible notes, uncertain openings, or missing dimensions/scale.",
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: FLOOR_PLAN_SCHEMA,
      },
      generation_config: {
        thinking_level: "medium",
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: "Gemini returned an empty response while reading the floor plan." });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({ ok: true, detection: parsed });
  } catch (err: unknown) {
    console.error("detect-plan error:", err);
    const message = err instanceof Error ? err.message : "Failed to analyze floor plan.";
    const status = message.includes("API_KEY_INVALID") || message.includes("403") ? 403 : 500;
    res.status(status).json({ error: message });
  }
});

const RESTYLE_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "One crisp designer note summarizing the applied palette and material direction." },
    floorMaterial: {
      type: "string",
      enum: ["oak_herringbone", "oak_plank", "walnut_parquet", "warm_travertine", "marble_tile", "polished_concrete"],
    },
    lightingMood: {
      type: "string",
      enum: ["daylight", "golden", "evening", "studio"],
    },
    wallUpdates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          color: { type: "string", description: "Valid 6-digit hex color code like #EFECE6" },
          finish: {
            type: "string",
            enum: ["matte_plaster", "limewash", "walnut_slats", "oak_slats", "veined_marble", "travertine", "microcement", "panel_molding"],
          },
          materialNote: { type: "string" },
          lightingNote: { type: "string" },
        },
        required: ["id", "color", "finish"],
      },
    },
    itemUpdates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          color: { type: "string", description: "Valid 6-digit hex color code" },
          accentColor: { type: "string", description: "Valid 6-digit hex color code" },
          material: { type: "string" },
        },
        required: ["id", "color", "accentColor", "material"],
      },
    },
  },
  required: ["summary", "floorMaterial", "lightingMood", "wallUpdates", "itemUpdates"],
};

app.post("/api/restyle-design", requireFirebaseAuth, aiRateLimit, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: "GEMINI_API_KEY is not configured." });
      return;
    }

    const { stylePrompt, referenceImageDataUrl, mimeType, walls, items } = req.body ?? {};
    const promptText = typeof stylePrompt === "string" ? stylePrompt.trim().slice(0, 500) : "";
    const hasImage = typeof referenceImageDataUrl === "string" && referenceImageDataUrl.length > 100;

    if (!promptText && !hasImage) {
      res.status(400).json({ error: "Provide a style description or choose a reference photo." });
      return;
    }
    if (!Array.isArray(walls) || !Array.isArray(items)) {
      res.status(400).json({ error: "Current walls and items are required." });
      return;
    }

    const wallSummary = walls.slice(0, 40).map((w: { id: string; label?: string; kind?: string; finish?: string; color?: string }) => ({
      id: String(w.id),
      label: String(w.label || ""),
      kind: String(w.kind || "interior"),
      currentFinish: String(w.finish || "matte_plaster"),
      currentColor: String(w.color || "#EFECE6"),
    }));

    const itemSummary = items.slice(0, 60).map((i: { id: string; name?: string; category?: string; archetype?: string; color?: string; material?: string }) => ({
      id: String(i.id),
      name: String(i.name || ""),
      category: String(i.category || "furniture"),
      archetype: String(i.archetype || ""),
      currentColor: String(i.color || "#D8CFC3"),
      currentMaterial: String(i.material || ""),
    }));

    const parts: Array<{ type: "image"; mime_type: string; data: string } | { type: "text"; text: string }> = [];

    if (hasImage) {
      const safeMime =
        typeof mimeType === "string" && ALLOWED_IMAGE_MIMES.has(mimeType.toLowerCase())
          ? mimeType.toLowerCase() === "image/jpg"
            ? "image/jpeg"
            : mimeType.toLowerCase()
          : "image/jpeg";
      const cleanBase64 = referenceImageDataUrl.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
      parts.push({ type: "image", mime_type: safeMime, data: cleanBase64 });
    }

    parts.push({
      type: "text",
      text:
        `Restyle this interior room's colors, architectural wall finishes, floor material, lighting mood, and furniture materials/colors ` +
        `WITHOUT changing any room geometry or item positions.\n` +
        (hasImage ? "Extract the cohesive palette, wood tones, plaster/stone finishes, fabric hues, and lighting mood directly from the reference photograph.\n" : "") +
        (promptText ? `User design direction: "${promptText}"\n` : "") +
        `\nWalls:\n${JSON.stringify(wallSummary)}\n` +
        `\nItems:\n${JSON.stringify(itemSummary)}\n` +
        `\nRules: Return valid 6-digit hex codes (e.g. #E6DFD3). Keep 1-2 focal accent walls in a richer finish (e.g. walnut_slats, oak_slats, limewash, travertine, panel_molding) and remaining walls calm and bright so the room stays architectural and balanced. Update every wall ID and item ID cleanly.`,
    });

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are an expert senior interior designer. Translate visual inspiration photos and design prompts into cohesive, realistic architectural material, color, and lighting specifications matching the exact enum values in the schema.",
      input: parts,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: RESTYLE_SCHEMA,
      },
      generation_config: {
        thinking_level: "low",
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: "Gemini returned an empty style palette." });
      return;
    }
    const parsed = JSON.parse(rawText);
    res.json({ ok: true, restyle: parsed });
  } catch (err: unknown) {
    console.error("restyle-design error:", err);
    const message = err instanceof Error ? err.message : "Failed to restyle design.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/render-prompt", requireFirebaseAuth, aiRateLimit, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: "GEMINI_API_KEY is not configured." });
      return;
    }

    const { projectName, viewMode, floorMaterial, lightingMood, wallHeight, walls, items, customDirection } =
      req.body ?? {};

    const sceneContext = {
      projectName: String(projectName || "Interior Space"),
      cameraView: String(viewMode || "orbit"),
      ceilingHeightMeters: Number(wallHeight) || 2.8,
      floorMaterial: String(floorMaterial || "oak_herringbone").replace(/_/g, " "),
      lightingMood: String(lightingMood || "daylight"),
      walls: Array.isArray(walls) ? walls.slice(0, 30) : [],
      items: Array.isArray(items) ? items.slice(0, 40) : [],
      customDirection: typeof customDirection === "string" ? customDirection.trim().slice(0, 400) : "",
    };

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are an architectural visualization director. Write ONE vivid, concise, copy-ready text-to-image prompt (90-140 words) that turns the provided 3D room specification into an ultra-realistic editorial interior photograph. Explicitly instruct keeping the exact room geometry, openings, and furniture layout unchanged. Specify exact wall finishes, colors, flooring, furniture materials, natural/artificial lighting, and realistic camera optics. Output ONLY the prompt paragraph — no headers, quotes, or markdown.",
      input: [
        {
          type: "text",
          text: JSON.stringify(sceneContext),
        },
      ],
      generation_config: {
        thinking_level: "low",
      },
      store: false,
    });

    const prompt = interaction.output_text?.trim();
    if (!prompt) {
      res.status(502).json({ error: "Gemini returned an empty render prompt." });
      return;
    }
    res.json({ ok: true, prompt });
  } catch (err: unknown) {
    console.error("render-prompt error:", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Failed to build render prompt." });
  }
});

type ChatAttachmentInput = {
  name: string;
  mimeType: string;
  dataUrl: string;
};

app.post("/api/chat", requireFirebaseAuth, aiRateLimit, async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: "GEMINI_API_KEY is not configured." });
      return;
    }

    const { prompt, history, attachments, projectContext } = req.body ?? {};
    const userText = typeof prompt === "string" ? prompt.trim() : "";
    const files: ChatAttachmentInput[] = Array.isArray(attachments)
      ? attachments.slice(0, 20)
      : [];

    if (!userText && files.length === 0) {
      res.status(400).json({ error: "Type a message or attach at least one file." });
      return;
    }

    const inputParts: Array<
      | { type: "image" | "audio" | "video" | "document"; mime_type: string; data: string }
      | { type: "text"; text: string }
    > = [];

    // Include short recent conversation transcript for continuity
    if (Array.isArray(history) && history.length > 0) {
      const recent = history
        .slice(-10)
        .map((m: { role?: string; text?: string }) => {
          const role = m.role === "assistant" ? "Assistant" : "User";
          return `${role}: ${String(m.text || "").slice(0, 2000)}`;
        })
        .join("\n");
      if (recent.trim()) {
        inputParts.push({
          type: "text",
          text: `Previous conversation:\n${recent}\n\n---\nCurrent user message:`,
        });
      }
    }

    for (const file of files) {
      if (!file || typeof file.dataUrl !== "string") continue;
      const mime = String(file.mimeType || "application/octet-stream").toLowerCase();
      const base64Match = file.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      const base64Data = base64Match ? base64Match[2] : "";
      if (!base64Data) continue;

      if (mime.startsWith("image/")) {
        inputParts.push({
          type: "image",
          mime_type: mime === "image/jpg" ? "image/jpeg" : mime,
          data: base64Data,
        });
      } else if (mime === "application/pdf") {
        inputParts.push({
          type: "document",
          mime_type: "application/pdf",
          data: base64Data,
        });
      } else if (mime.startsWith("audio/")) {
        inputParts.push({
          type: "audio",
          mime_type: mime,
          data: base64Data,
        });
      } else if (mime.startsWith("video/")) {
        inputParts.push({
          type: "video",
          mime_type: mime,
          data: base64Data,
        });
      } else {
        // Text, CSV, JSON, Markdown, SVG, DXF, source code, etc.
        try {
          const decoded = Buffer.from(base64Data, "base64").toString("utf8").slice(0, 24000);
          inputParts.push({
            type: "text",
            text: `[Attached file: ${String(file.name || "file")} (${mime})]\n${decoded}`,
          });
        } catch {
          inputParts.push({
            type: "text",
            text: `[Attached binary file: ${String(file.name || "file")} (${mime})]`,
          });
        }
      }
    }

    const contextObj =
      projectContext && typeof projectContext === "object"
        ? (projectContext as CompactProjectContext)
        : null;

    if (contextObj) {
      inputParts.push({
        type: "text",
        text:
          `Active project context (use exact IDs from this JSON when proposing operations; never invent IDs or dimensions):\n` +
          JSON.stringify(contextObj),
      });
    }

    inputParts.push({
      type: "text",
      text:
        userText ||
        "Analyze and decode the attached files using interior & architectural process knowledge, summarize what is visible, flag missing details, and suggest the best next steps.",
    });

    const CHAT_DECODE_SCHEMA = {
      type: "object",
      properties: {
        reply: {
          type: "string",
          description:
            "Clear, plain-English, practical response directly addressing the user's request. If proposing edits, summarize the plan briefly without dumping raw IDs or JSON.",
        },
        actionHint: {
          type: "string",
          enum: ["edit", "detect_plan", "restyle", "advice"],
          description:
            "Set to 'edit' when returning operations[] that directly modify the design; 'detect_plan' if the user attached a floor plan image/PDF asking to trace/import/detect walls; 'restyle' if the user attached a style inspiration photo asking to restyle the current room; 'advice' for questions/guidance only.",
        },
        operations: {
          type: "array",
          description:
            "Structured design edits to propose for user Apply/Discard confirmation. Leave empty if only giving advice or if required IDs/dimensions are missing.",
          items: {
            type: "object",
            properties: {
              type: {
                type: "string",
                enum: [
                  "set_wall_style",
                  "set_floor",
                  "set_lighting",
                  "add_item",
                  "move_item",
                  "rotate_item",
                  "recolor_item",
                  "remove_item",
                  "add_opening",
                  "remove_opening",
                  "set_scale",
                ],
              },
              wallId: { type: "string", description: "Exact wall id from context walls[].id" },
              itemId: { type: "string", description: "Exact item id from context items[].id" },
              openingId: { type: "string", description: "Exact opening id from context openings[].id" },
              finish: { type: "string", enum: [...MATERIAL_FINISHES] },
              floorMaterial: { type: "string", enum: [...FLOOR_MATERIALS] },
              lightingMood: { type: "string", enum: [...LIGHTING_MOODS] },
              archetype: { type: "string", enum: [...ITEM_ARCHETYPES] },
              openingType: { type: "string", enum: [...OPENING_TYPES] },
              name: { type: "string" },
              color: { type: "string", description: "Strict 6-digit hex color like #E6DFD3" },
              accentColor: { type: "string", description: "Strict 6-digit hex color like #3B312B" },
              frameColor: { type: "string", description: "Strict 6-digit hex color like #26282A" },
              material: { type: "string" },
              materialNote: { type: "string" },
              lightingNote: { type: "string" },
              x: { type: "number", description: "World X in meters" },
              y: { type: "number", description: "World Y in meters" },
              rotation: { type: "number", description: "Rotation angle in degrees (0-360)" },
              t: { type: "number", description: "Position along wall centerline from 0.05 to 0.95" },
              width: { type: "number", description: "Opening width in meters (0.45-4.5)" },
              height: { type: "number", description: "Opening height in meters" },
              sillHeight: { type: "number", description: "Window sill height in meters (0 for door)" },
              hinge: { type: "string", enum: ["left", "right"] },
              swing: { type: "string", enum: ["in", "out"] },
              targetLengthMeters: { type: "number", description: "Known real length of wallId in meters for scale calibration" },
            },
            required: ["type"],
          },
        },
        decoded: {
          type: "object",
          properties: {
            intent: {
              type: "string",
              description: "One concise sentence summarizing what the user is actually asking for (resolving typos/shorthand/abbreviations).",
            },
            workflowStage: {
              type: "string",
              enum: [
                "1. Brief & Site Survey",
                "2. Space Planning & Zoning",
                "3. Concept & Mood Direction",
                "4. 2D Plans, Elevations & 3D",
                "5. Materials, Finishes & FF&E",
                "6. Technical / GFC & MEP",
                "7. Approvals & Revisions",
                "8. Execution & Handover",
                "General Guidance",
              ],
            },
            keyEntities: {
              type: "array",
              items: { type: "string" },
              description: "Rooms, wall IDs, fixtures, materials, drawings, or terms decoded from the request.",
            },
            mentionedDimensions: {
              type: "array",
              items: { type: "string" },
              description: "Only explicit measurements stated by the user or visibly readable in attached files. Empty if none.",
            },
            missingInfo: {
              type: "array",
              items: { type: "string" },
              description: "Dimensions, wall/ceiling constraints, unclear labels, or decisions needed before finalizing. Never invent these.",
            },
            suggestedNextStep: {
              type: "string",
              description: "One clear next action inside ShopOne (e.g., Apply proposed changes, Import/Detect, Set Scale, Edit in 2D/3D, Wall Log, Export).",
            },
          },
          required: [
            "intent",
            "workflowStage",
            "keyEntities",
            "mentionedDimensions",
            "missingInfo",
            "suggestedNextStep",
          ],
        },
      },
      required: ["reply", "actionHint", "operations", "decoded"],
    };

    const EDITING_RULES =
      `\n\nDESIGN EDITING RULES:\n` +
      `- When the user asks to change styles, palettes, finishes, walls, floor, lighting, furniture, doors/windows, or scale on the active project, emit concrete operations[] using ONLY exact IDs from Active project context.\n` +
      `- For whole-room style prompts (e.g., "Make the living room warm Japandi with an oak floor"), update floorMaterial, lightingMood, relevant walls (1-2 warm focal walls e.g. oak_slats/limewash/travertine + calm matte_plaster walls), and recolor relevant existing furniture items cleanly so Apply updates the room cohesively.\n` +
      `- Never invent missing room dimensions, scale factors, prices, or structural facts. Only emit set_scale when the user explicitly provides a real wall length (convert feet/inches/mm to meters carefully: 1 ft = 0.3048 m, 1 in = 0.0254 m, 1000 mm = 1 m).\n` +
      `- If the user uploads a floor plan image/PDF asking to trace/detect/import it, set actionHint to "detect_plan" and leave operations[] empty.\n` +
      `- If the user uploads a style inspiration photo asking to apply its colors/mood/materials, set actionHint to "restyle" and leave operations[] empty (or emit operations if they only gave text).\n` +
      `- Keep every color strictly as a 6-digit hex code (#RRGGBB). Keep add_item/move_item coordinates inside the room bounds from context.`;

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction:
        "You are a senior architectural & interior design assistant inside ShopOne. " +
        "Decode every word, sentence, abbreviation, casual phrase, typo, and uploaded file accurately before answering.\n\n" +
        ARCHITECTURE_KNOWLEDGE_PROMPT +
        EDITING_RULES,
      input: inputParts,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: CHAT_DECODE_SCHEMA,
      },
      generation_config: {
        thinking_level: "low",
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: "No reply returned. Please try again." });
      return;
    }

    const parsed = JSON.parse(rawText) as {
      reply?: string;
      actionHint?: "edit" | "detect_plan" | "restyle" | "advice";
      operations?: unknown[];
      decoded?: {
        intent?: string;
        workflowStage?: string;
        keyEntities?: string[];
        mentionedDimensions?: string[];
        missingInfo?: string[];
        suggestedNextStep?: string;
      };
    };

    const validation = validateOperations(parsed.operations, contextObj);

    res.json({
      ok: true,
      reply: parsed.reply || "Done.",
      actionHint: parsed.actionHint || (validation.valid.length > 0 ? "edit" : "advice"),
      operations: validation.valid,
      rejectedCount: validation.rejected.length,
      rejectedReasons: validation.rejected.map((r) => r.reason),
      decoded: parsed.decoded || null,
    });
  } catch (err: unknown) {
    console.error("chat error:", err);
    const message = err instanceof Error ? err.message : "Chat request failed.";
    res.status(500).json({ error: message });
  }
});

function isDisallowedIp(ip: string): boolean {
  const clean = ip.toLowerCase().replace(/^::ffff:/, "");
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (clean === "::" || clean === "::1") return true;
    if (clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80:")) return true;
    return false;
  }
  return true;
}

async function validatePublicOllamaUrl(rawUrl: unknown): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return { ok: false, error: "Ollama URL is required." };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Enter a valid URL (for example https://your-tunnel.trycloudflare.com)." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Only http:// or https:// URLs are supported." };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    return {
      ok: false,
      error:
        "This cloud server cannot reach your computer's localhost directly. Use a public HTTPS tunnel URL (for example `cloudflared tunnel --url http://localhost:11434`) to connect cleanly from the browser preview.",
    };
  }

  if (net.isIP(host)) {
    if (isDisallowedIp(host)) {
      return { ok: false, error: "Private, loopback, or metadata IP addresses cannot be relayed." };
    }
  } else {
    try {
      const addresses = await dns.lookup(host, { all: true });
      if (addresses.length === 0 || addresses.some((a) => isDisallowedIp(a.address))) {
        return { ok: false, error: "Resolved address is private or unreachable from the cloud relay." };
      }
    } catch {
      return { ok: false, error: `Could not resolve hostname "${host}". Check your tunnel URL.` };
    }
  }

  const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  return { ok: true, url: normalized };
}

app.post("/api/ollama/tags", requireFirebaseAuth, aiRateLimit, async (req, res) => {
  try {
    const check = await validatePublicOllamaUrl(req.body?.baseUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const resp = await fetch(`${check.url}/api/tags`, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) {
      res.status(resp.status).json({ error: `Ollama returned HTTP ${resp.status}.` });
      return;
    }
    const data = await resp.json();
    res.json(data);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Could not reach Ollama tunnel URL.";
    res.status(502).json({ error: msg });
  }
});

app.post("/api/ollama/chat", requireFirebaseAuth, aiRateLimit, async (req, res) => {
  try {
    const { baseUrl, model, messages, format } = req.body ?? {};
    const check = await validatePublicOllamaUrl(baseUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (typeof model !== "string" || !model.trim()) {
      res.status(400).json({ error: "Ollama model name is required." });
      return;
    }
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: "Messages array is required." });
      return;
    }

    const resp = await fetch(`${check.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(90000),
      body: JSON.stringify({
        model: model.trim(),
        messages,
        stream: false,
        ...(format ? { format } : {}),
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      res.status(resp.status).json({
        error: errText
          ? `Ollama error (${resp.status}): ${errText.slice(0, 200)}`
          : `Ollama returned HTTP ${resp.status}.`,
      });
      return;
    }

    const data = await resp.json();
    res.json(data);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Ollama relay request failed.";
    res.status(502).json({ error: msg });
  }
});

const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;

function extractRequestedProductIds(rawItems: unknown): string[] {
  if (!Array.isArray(rawItems)) return [];
  const ids: string[] = [];
  for (const entry of rawItems) {
    if (entry && typeof entry === "object" && typeof (entry as { productId?: unknown }).productId === "string") {
      const id = (entry as { productId: string }).productId.trim();
      if (SAFE_ID_RE.test(id)) ids.push(id);
    }
  }
  return Array.from(new Set(ids)).slice(0, 25);
}

app.post(
  "/api/commerce/quote",
  requireFirebaseAuth,
  commerceRateLimit,
  async (req: AuthedRequest, res) => {
    try {
      const user = req.firebaseUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: "Please verify your email address before saving a quote." });
        return;
      }
      const { items, title, projectId, notes } = req.body ?? {};
      const productIds = extractRequestedProductIds(items);
      if (productIds.length === 0) {
        res.status(400).json({ error: "Cart must contain at least one valid product." });
        return;
      }

      const productsById = await getProductsFromFirestore(productIds, user.idToken);
      if (productsById.size === 0) {
        res.status(409).json({
          error:
            "Product catalog is not initialized in Firestore yet. Sign in as admin and click Initialize Firestore Catalog.",
        });
        return;
      }

      const pricing = computeServerTotals(items, productsById);
      if (!pricing.ok) {
        res.status(pricing.status).json({ error: pricing.error });
        return;
      }

      const id = `qt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const quoteNumber = `EO-Q-${String(Date.now()).slice(-6)}`;
      const cleanTitle =
        typeof title === "string" && title.trim()
          ? title.trim().slice(0, 140)
          : "Interior Quotation";
      const cleanNotes =
        typeof notes === "string" && notes.trim() ? notes.trim().slice(0, 500) : undefined;
      const cleanProjectId =
        typeof projectId === "string" && SAFE_ID_RE.test(projectId.trim())
          ? projectId.trim()
          : undefined;

      const headerFields: Record<string, unknown> = {
        id,
        ownerId: user.uid,
        ...(cleanProjectId ? { projectId: cleanProjectId } : {}),
        quoteNumber,
        title: cleanTitle,
        subtotalInr: pricing.data.subtotalInr,
        taxInr: pricing.data.taxInr,
        totalInr: pricing.data.totalInr,
        lineCount: pricing.data.itemCount,
        status: "draft",
        ...(cleanNotes ? { notes: cleanNotes } : {}),
      };

      const writes: CommitWriteInput[] = [
        {
          relPath: `quotes/${id}`,
          fields: headerFields,
          serverTimeFields: ["createdAt", "updatedAt"],
        },
        ...pricing.data.items.map((item) => ({
          relPath: `quotes/${id}/items/${item.productId}`,
          fields: {
            productId: item.productId,
            sku: item.sku,
            name: item.name,
            qty: item.qty,
            unitPriceInr: item.unitPriceInr,
            color: item.color,
            material: item.material,
          },
        })),
      ];

      await commitFirestoreWrites(writes, user.idToken);

      res.status(201).json({
        ok: true,
        quote: {
          ...headerFields,
          items: pricing.data.items,
          createdAtIso: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error("commerce/quote error:", err);
      const msg = err instanceof Error ? err.message : "Could not create quote.";
      res.status(500).json({ error: msg });
    }
  }
);

app.post(
  "/api/commerce/order",
  requireFirebaseAuth,
  commerceRateLimit,
  async (req: AuthedRequest, res) => {
    try {
      const user = req.firebaseUser!;
      if (!user.emailVerified) {
        res.status(403).json({ error: "Please verify your email address before placing an order." });
        return;
      }
      const { items, projectId, shippingCity } = req.body ?? {};
      const productIds = extractRequestedProductIds(items);
      if (productIds.length === 0) {
        res.status(400).json({ error: "Cart must contain at least one valid product." });
        return;
      }

      const productsById = await getProductsFromFirestore(productIds, user.idToken);
      if (productsById.size === 0) {
        res.status(409).json({
          error:
            "Product catalog is not initialized in Firestore yet. Sign in as admin and click Initialize Firestore Catalog.",
        });
        return;
      }

      const pricing = computeServerTotals(items, productsById);
      if (!pricing.ok) {
        res.status(pricing.status).json({ error: pricing.error });
        return;
      }

      const id = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const orderNumber = `EO-ORD-${String(Date.now()).slice(-6)}`;
      const trackingRef = `TRK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const etaDate = new Date(Date.now() + 12 * 86400_000).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
      const cleanProjectId =
        typeof projectId === "string" && SAFE_ID_RE.test(projectId.trim())
          ? projectId.trim()
          : undefined;
      const cleanCity =
        typeof shippingCity === "string" && shippingCity.trim()
          ? shippingCity.trim().slice(0, 100)
          : "Bengaluru";

      // No real payments yet — always created strictly as a reservation.
      const headerFields: Record<string, unknown> = {
        id,
        ownerId: user.uid,
        ...(cleanProjectId ? { projectId: cleanProjectId } : {}),
        orderNumber,
        subtotalInr: pricing.data.subtotalInr,
        taxInr: pricing.data.taxInr,
        totalInr: pricing.data.totalInr,
        itemCount: pricing.data.itemCount,
        status: "placed",
        paymentStatus: "reserved",
        shippingCity: cleanCity,
        trackingRef,
        estimatedDelivery: etaDate,
        delayed: false,
      };

      const writes: CommitWriteInput[] = [
        {
          relPath: `orders/${id}`,
          fields: headerFields,
          serverTimeFields: ["createdAt", "updatedAt"],
        },
        ...pricing.data.items.map((item) => ({
          relPath: `orders/${id}/items/${item.productId}`,
          fields: {
            productId: item.productId,
            sku: item.sku,
            name: item.name,
            qty: item.qty,
            unitPriceInr: item.unitPriceInr,
            color: item.color,
            material: item.material,
          },
        })),
      ];

      await commitFirestoreWrites(writes, user.idToken);

      res.status(201).json({
        ok: true,
        order: {
          ...headerFields,
          items: pricing.data.items,
          createdAtIso: new Date().toISOString(),
        },
      });
    } catch (err) {
      console.error("commerce/order error:", err);
      const msg = err instanceof Error ? err.message : "Could not place reservation order.";
      res.status(500).json({ error: msg });
    }
  }
);

app.post(
  "/api/admin/seed-catalog",
  requireFirebaseAuth,
  adminSeedRateLimit,
  async (req: AuthedRequest, res) => {
    try {
      const user = req.firebaseUser!;
      const allowed = await isCallerAdmin(
        user.uid,
        user.email,
        user.emailVerified,
        user.idToken
      );
      if (!allowed) {
        res.status(403).json({ error: "Admin access is required to initialize the catalog." });
        return;
      }

      const writes: CommitWriteInput[] = [
        ...SERVER_PRODUCT_SEED.slice(0, 10).map((p) => ({
          relPath: `products/${p.id}`,
          fields: { ...p },
          serverTimeFields: ["updatedAt"],
        })),
        ...SERVER_VENDOR_COSTS_SEED.slice(0, 10).map((vc) => ({
          relPath: `vendorCosts/${vc.productId}`,
          fields: { ...vc },
          serverTimeFields: ["updatedAt"],
        })),
      ];

      await commitFirestoreWrites(writes, user.idToken);
      res.json({ ok: true, count: SERVER_PRODUCT_SEED.length });
    } catch (err) {
      console.error("admin/seed-catalog error:", err);
      const msg = err instanceof Error ? err.message : "Could not initialize catalog.";
      res.status(500).json({ error: msg });
    }
  }
);

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.resolve(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ShopOne server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
