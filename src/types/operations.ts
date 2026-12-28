import type {
  FloorMaterial,
  ItemArchetype,
  LightingMood,
  MaterialFinish,
  OpeningType,
  UnitSystem,
  WallKind,
  ApprovalStatus,
} from "./studio.ts";

export const MATERIAL_FINISHES: readonly MaterialFinish[] = [
  "matte_plaster",
  "limewash",
  "walnut_slats",
  "oak_slats",
  "veined_marble",
  "travertine",
  "microcement",
  "terrazzo",
  "brick",
  "panel_molding",
] as const;

export const FLOOR_MATERIALS: readonly FloorMaterial[] = [
  "oak_herringbone",
  "oak_plank",
  "warm_travertine",
  "polished_concrete",
  "marble_tile",
  "walnut_parquet",
] as const;

export const LIGHTING_MOODS: readonly LightingMood[] = [
  "daylight",
  "golden",
  "evening",
  "studio",
] as const;

export const OPENING_TYPES: readonly OpeningType[] = ["door", "window"] as const;

export const ITEM_ARCHETYPES: readonly ItemArchetype[] = [
  "sofa_sectional",
  "sofa_3seat",
  "armchair",
  "coffee_table",
  "side_table",
  "dining_table",
  "dining_chair",
  "bed_queen",
  "nightstand",
  "wardrobe",
  "tv_console",
  "desk",
  "office_chair",
  "bookshelf",
  "display_pedestal",
  "reception_desk",
  "bar_stool",
  "kitchen_counter",
  "kitchen_island",
  "kitchen_sink",
  "stove_range",
  "fridge",
  "toilet",
  "bath_vanity",
  "shower_enclosure",
  "bathtub",
  "pendant_lamp",
  "floor_lamp_arc",
  "table_lamp",
  "track_light",
  "rug_rect",
  "plant_tall",
  "wall_art",
] as const;

export type SetWallStyleOp = {
  type: "set_wall_style";
  wallId: string;
  finish?: MaterialFinish;
  color?: string;
  materialNote?: string;
  lightingNote?: string;
};

export type SetFloorOp = {
  type: "set_floor";
  floorMaterial: FloorMaterial;
};

export type SetLightingOp = {
  type: "set_lighting";
  lightingMood: LightingMood;
};

export type AddItemOp = {
  type: "add_item";
  archetype: ItemArchetype;
  name?: string;
  x: number;
  y: number;
  rotation?: number;
  color?: string;
  accentColor?: string;
  material?: string;
};

export type MoveItemOp = {
  type: "move_item";
  itemId: string;
  x: number;
  y: number;
};

export type RotateItemOp = {
  type: "rotate_item";
  itemId: string;
  rotation: number;
};

export type RecolorItemOp = {
  type: "recolor_item";
  itemId: string;
  color?: string;
  accentColor?: string;
  material?: string;
};

export type RemoveItemOp = {
  type: "remove_item";
  itemId: string;
};

export type AddOpeningOp = {
  type: "add_opening";
  wallId: string;
  openingType: OpeningType;
  t: number; // 0..1 along wall centerline
  width?: number;
  height?: number;
  sillHeight?: number;
  hinge?: "left" | "right";
  swing?: "in" | "out";
  frameColor?: string;
};

export type RemoveOpeningOp = {
  type: "remove_opening";
  openingId: string;
};

export type SetScaleOp = {
  type: "set_scale";
  wallId: string;
  targetLengthMeters: number;
};

export type DesignOperation =
  | SetWallStyleOp
  | SetFloorOp
  | SetLightingOp
  | AddItemOp
  | MoveItemOp
  | RotateItemOp
  | RecolorItemOp
  | RemoveItemOp
  | AddOpeningOp
  | RemoveOpeningOp
  | SetScaleOp;

export interface CompactWallContext {
  id: string;
  label: string;
  kind: WallKind;
  length: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  finish: MaterialFinish;
  color: string;
  approvalStatus: ApprovalStatus;
}

export interface CompactOpeningContext {
  id: string;
  wallId: string;
  type: OpeningType;
  t: number;
  width: number;
}

export interface CompactRoomContext {
  id: string;
  name: string;
  cx: number;
  y: number;
  width: number;
  depth: number;
}

export interface CompactItemContext {
  id: string;
  name: string;
  archetype: ItemArchetype;
  category: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  rotation: number;
  color: string;
  material: string;
}

export interface CompactProjectContext {
  name: string;
  units: UnitSystem;
  defaultWallHeight: number;
  floorMaterial: FloorMaterial;
  lightingMood: LightingMood;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  rooms: CompactRoomContext[];
  walls: CompactWallContext[];
  openings: CompactOpeningContext[];
  items: CompactItemContext[];
}

export interface RejectedOperation {
  index: number;
  type?: string;
  reason: string;
}

export interface ValidationResult {
  valid: DesignOperation[];
  rejected: RejectedOperation[];
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const FINISH_SET = new Set<string>(MATERIAL_FINISHES);
const FLOOR_SET = new Set<string>(FLOOR_MATERIALS);
const LIGHTING_SET = new Set<string>(LIGHTING_MOODS);
const ARCHETYPE_SET = new Set<string>(ITEM_ARCHETYPES);
const OPENING_TYPE_SET = new Set<string>(OPENING_TYPES);

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isHexColor(v: unknown): v is string {
  return typeof v === "string" && HEX_COLOR_RE.test(v.trim());
}

function normalizeRotation(deg: number): number {
  const m = deg % 360;
  return Number((m < 0 ? m + 360 : m).toFixed(1));
}

function cleanText(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

export function validateOperations(
  rawOps: unknown,
  context?: CompactProjectContext | null
): ValidationResult {
  if (!Array.isArray(rawOps)) {
    return { valid: [], rejected: [] };
  }

  const wallMap = new Map<string, CompactWallContext>();
  const itemIds = new Set<string>();
  const openingIds = new Set<string>();

  if (context) {
    for (const w of context.walls || []) wallMap.set(w.id, w);
    for (const i of context.items || []) itemIds.add(i.id);
    for (const o of context.openings || []) openingIds.add(o.id);
  }

  // Reasonable coordinate bounds relative to project (fallback ±50 m)
  const minX = context ? Math.min(context.bounds.minX - 10, -25) : -50;
  const maxX = context ? Math.max(context.bounds.maxX + 10, 40) : 50;
  const minY = context ? Math.min(context.bounds.minY - 10, -25) : -50;
  const maxY = context ? Math.max(context.bounds.maxY + 10, 40) : 50;
  const coordOk = (x: number, y: number) =>
    x >= minX && x <= maxX && y >= minY && y <= maxY;

  const valid: DesignOperation[] = [];
  const rejected: RejectedOperation[] = [];

  rawOps.forEach((raw, index) => {
    if (!raw || typeof raw !== "object") {
      rejected.push({ index, reason: "Operation is not an object." });
      return;
    }

    const op = raw as Record<string, unknown>;
    const type = typeof op.type === "string" ? op.type : "";

    switch (type) {
      case "set_wall_style": {
        const wallId = typeof op.wallId === "string" ? op.wallId.trim() : "";
        if (!wallId || (context && !wallMap.has(wallId))) {
          rejected.push({ index, type, reason: `Unknown wall ID "${wallId}".` });
          return;
        }
        const finish = typeof op.finish === "string" ? op.finish.trim() : undefined;
        if (finish !== undefined && !FINISH_SET.has(finish)) {
          rejected.push({ index, type, reason: `Invalid wall finish "${finish}".` });
          return;
        }
        const color = op.color !== undefined ? String(op.color).trim() : undefined;
        if (color !== undefined && color !== "" && !isHexColor(color)) {
          rejected.push({ index, type, reason: `Invalid hex color "${color}".` });
          return;
        }
        const materialNote = cleanText(op.materialNote, 240);
        const lightingNote = cleanText(op.lightingNote, 240);
        if (!finish && (!color || color === "") && !materialNote && !lightingNote) {
          rejected.push({ index, type, reason: "No wall style fields provided." });
          return;
        }
        valid.push({
          type: "set_wall_style",
          wallId,
          ...(finish ? { finish: finish as MaterialFinish } : {}),
          ...(color && isHexColor(color) ? { color: color.toUpperCase() } : {}),
          ...(materialNote ? { materialNote } : {}),
          ...(lightingNote ? { lightingNote } : {}),
        });
        return;
      }

      case "set_floor": {
        const floorMaterial =
          typeof op.floorMaterial === "string" ? op.floorMaterial.trim() : "";
        if (!FLOOR_SET.has(floorMaterial)) {
          rejected.push({ index, type, reason: `Invalid floor material "${floorMaterial}".` });
          return;
        }
        valid.push({ type: "set_floor", floorMaterial: floorMaterial as FloorMaterial });
        return;
      }

      case "set_lighting": {
        const lightingMood =
          typeof op.lightingMood === "string" ? op.lightingMood.trim() : "";
        if (!LIGHTING_SET.has(lightingMood)) {
          rejected.push({ index, type, reason: `Invalid lighting mood "${lightingMood}".` });
          return;
        }
        valid.push({ type: "set_lighting", lightingMood: lightingMood as LightingMood });
        return;
      }

      case "add_item": {
        const archetype = typeof op.archetype === "string" ? op.archetype.trim() : "";
        if (!ARCHETYPE_SET.has(archetype)) {
          rejected.push({ index, type, reason: `Unknown furniture archetype "${archetype}".` });
          return;
        }
        if (!isFiniteNumber(op.x) || !isFiniteNumber(op.y) || !coordOk(op.x, op.y)) {
          rejected.push({ index, type, reason: "Item coordinates are out of bounds." });
          return;
        }
        if (op.rotation !== undefined && !isFiniteNumber(op.rotation)) {
          rejected.push({ index, type, reason: "Invalid item rotation." });
          return;
        }
        if (op.color !== undefined && op.color !== "" && !isHexColor(op.color)) {
          rejected.push({ index, type, reason: `Invalid item color "${String(op.color)}".` });
          return;
        }
        if (op.accentColor !== undefined && op.accentColor !== "" && !isHexColor(op.accentColor)) {
          rejected.push({
            index,
            type,
            reason: `Invalid accent color "${String(op.accentColor)}".`,
          });
          return;
        }
        valid.push({
          type: "add_item",
          archetype: archetype as ItemArchetype,
          ...(cleanText(op.name, 80) ? { name: cleanText(op.name, 80) } : {}),
          x: Number(op.x.toFixed(2)),
          y: Number(op.y.toFixed(2)),
          ...(isFiniteNumber(op.rotation) ? { rotation: normalizeRotation(op.rotation) } : {}),
          ...(isHexColor(op.color) ? { color: op.color.trim().toUpperCase() } : {}),
          ...(isHexColor(op.accentColor)
            ? { accentColor: op.accentColor.trim().toUpperCase() }
            : {}),
          ...(cleanText(op.material, 100) ? { material: cleanText(op.material, 100) } : {}),
        });
        return;
      }

      case "move_item": {
        const itemId = typeof op.itemId === "string" ? op.itemId.trim() : "";
        if (!itemId || (context && !itemIds.has(itemId))) {
          rejected.push({ index, type, reason: `Unknown item ID "${itemId}".` });
          return;
        }
        if (!isFiniteNumber(op.x) || !isFiniteNumber(op.y) || !coordOk(op.x, op.y)) {
          rejected.push({ index, type, reason: "Target coordinates are out of bounds." });
          return;
        }
        valid.push({
          type: "move_item",
          itemId,
          x: Number(op.x.toFixed(2)),
          y: Number(op.y.toFixed(2)),
        });
        return;
      }

      case "rotate_item": {
        const itemId = typeof op.itemId === "string" ? op.itemId.trim() : "";
        if (!itemId || (context && !itemIds.has(itemId))) {
          rejected.push({ index, type, reason: `Unknown item ID "${itemId}".` });
          return;
        }
        if (!isFiniteNumber(op.rotation) || Math.abs(op.rotation) > 3600) {
          rejected.push({ index, type, reason: "Rotation angle out of range." });
          return;
        }
        valid.push({
          type: "rotate_item",
          itemId,
          rotation: normalizeRotation(op.rotation),
        });
        return;
      }

      case "recolor_item": {
        const itemId = typeof op.itemId === "string" ? op.itemId.trim() : "";
        if (!itemId || (context && !itemIds.has(itemId))) {
          rejected.push({ index, type, reason: `Unknown item ID "${itemId}".` });
          return;
        }
        const color = op.color !== undefined ? String(op.color).trim() : undefined;
        const accentColor =
          op.accentColor !== undefined ? String(op.accentColor).trim() : undefined;
        if (color !== undefined && color !== "" && !isHexColor(color)) {
          rejected.push({ index, type, reason: `Invalid hex color "${color}".` });
          return;
        }
        if (accentColor !== undefined && accentColor !== "" && !isHexColor(accentColor)) {
          rejected.push({ index, type, reason: `Invalid accent color "${accentColor}".` });
          return;
        }
        const material = cleanText(op.material, 100);
        if ((!color || color === "") && (!accentColor || accentColor === "") && !material) {
          rejected.push({ index, type, reason: "No color or material provided." });
          return;
        }
        valid.push({
          type: "recolor_item",
          itemId,
          ...(color && isHexColor(color) ? { color: color.toUpperCase() } : {}),
          ...(accentColor && isHexColor(accentColor)
            ? { accentColor: accentColor.toUpperCase() }
            : {}),
          ...(material ? { material } : {}),
        });
        return;
      }

      case "remove_item": {
        const itemId = typeof op.itemId === "string" ? op.itemId.trim() : "";
        if (!itemId || (context && !itemIds.has(itemId))) {
          rejected.push({ index, type, reason: `Unknown item ID "${itemId}".` });
          return;
        }
        valid.push({ type: "remove_item", itemId });
        return;
      }

      case "add_opening": {
        const wallId = typeof op.wallId === "string" ? op.wallId.trim() : "";
        const wall = wallMap.get(wallId);
        if (!wallId || (context && !wall)) {
          rejected.push({ index, type, reason: `Unknown wall ID "${wallId}".` });
          return;
        }
        const openingType =
          typeof op.openingType === "string" ? op.openingType.trim() : "";
        if (!OPENING_TYPE_SET.has(openingType)) {
          rejected.push({ index, type, reason: `Invalid opening type "${openingType}".` });
          return;
        }
        if (!isFiniteNumber(op.t) || op.t < 0.05 || op.t > 0.95) {
          rejected.push({ index, type, reason: "Opening position t must be between 0.05 and 0.95." });
          return;
        }
        const maxWidth = wall ? Math.max(0.45, Math.min(4.5, wall.length * 0.92)) : 4.5;
        let width: number | undefined;
        if (op.width !== undefined) {
          if (!isFiniteNumber(op.width) || op.width < 0.45 || op.width > maxWidth) {
            rejected.push({
              index,
              type,
              reason: `Opening width must be between 0.45 m and ${maxWidth.toFixed(2)} m.`,
            });
            return;
          }
          width = Number(op.width.toFixed(2));
        }
        let height: number | undefined;
        if (op.height !== undefined) {
          const maxH = context ? Math.max(2.4, context.defaultWallHeight) : 4.0;
          if (!isFiniteNumber(op.height) || op.height < 0.4 || op.height > maxH) {
            rejected.push({ index, type, reason: `Opening height must be between 0.4 m and ${maxH.toFixed(2)} m.` });
            return;
          }
          height = Number(op.height.toFixed(2));
        }
        let sillHeight: number | undefined;
        if (op.sillHeight !== undefined) {
          if (!isFiniteNumber(op.sillHeight) || op.sillHeight < 0 || op.sillHeight > 2.2) {
            rejected.push({ index, type, reason: "Sill height must be between 0 m and 2.2 m." });
            return;
          }
          sillHeight = Number(op.sillHeight.toFixed(2));
        }
        if (op.frameColor !== undefined && op.frameColor !== "" && !isHexColor(op.frameColor)) {
          rejected.push({ index, type, reason: `Invalid frame color "${String(op.frameColor)}".` });
          return;
        }
        const hinge = op.hinge === "left" || op.hinge === "right" ? op.hinge : undefined;
        const swing = op.swing === "in" || op.swing === "out" ? op.swing : undefined;

        valid.push({
          type: "add_opening",
          wallId,
          openingType: openingType as OpeningType,
          t: Number(op.t.toFixed(3)),
          ...(width !== undefined ? { width } : {}),
          ...(height !== undefined ? { height } : {}),
          ...(sillHeight !== undefined ? { sillHeight } : {}),
          ...(hinge ? { hinge } : {}),
          ...(swing ? { swing } : {}),
          ...(isHexColor(op.frameColor) ? { frameColor: op.frameColor.trim().toUpperCase() } : {}),
        });
        return;
      }

      case "remove_opening": {
        const openingId = typeof op.openingId === "string" ? op.openingId.trim() : "";
        if (!openingId || (context && !openingIds.has(openingId))) {
          rejected.push({ index, type, reason: `Unknown opening ID "${openingId}".` });
          return;
        }
        valid.push({ type: "remove_opening", openingId });
        return;
      }

      case "set_scale": {
        const wallId = typeof op.wallId === "string" ? op.wallId.trim() : "";
        const wall = wallMap.get(wallId);
        if (!wallId || (context && !wall)) {
          rejected.push({ index, type, reason: `Unknown wall ID "${wallId}".` });
          return;
        }
        if (
          !isFiniteNumber(op.targetLengthMeters) ||
          op.targetLengthMeters < 0.3 ||
          op.targetLengthMeters > 100
        ) {
          rejected.push({
            index,
            type,
            reason: "Target wall length must be between 0.3 m and 100 m.",
          });
          return;
        }
        if (wall && wall.length <= 0.01) {
          rejected.push({ index, type, reason: "Selected wall has zero length." });
          return;
        }
        valid.push({
          type: "set_scale",
          wallId,
          targetLengthMeters: Number(op.targetLengthMeters.toFixed(3)),
        });
        return;
      }

      default:
        rejected.push({ index, type, reason: `Unsupported operation type "${type}".` });
    }
  });

  return { valid, rejected };
}

function prettyEnum(val: string): string {
  return val.replace(/_/g, " ");
}

export function describeOperation(
  op: DesignOperation,
  context?: CompactProjectContext | null
): string {
  const wallLabel = (id: string) =>
    context?.walls.find((w) => w.id === id)?.label || id;
  const itemName = (id: string) =>
    context?.items.find((i) => i.id === id)?.name || id;
  const openingDesc = (id: string) => {
    const o = context?.openings.find((x) => x.id === id);
    if (!o) return `opening ${id}`;
    return `${o.type} on wall ${wallLabel(o.wallId)}`;
  };

  switch (op.type) {
    case "set_wall_style": {
      const parts: string[] = [];
      if (op.finish) parts.push(prettyEnum(op.finish));
      if (op.color) parts.push(op.color);
      if (!parts.length && op.materialNote) parts.push(op.materialNote);
      return `Update wall ${wallLabel(op.wallId)} → ${parts.join(" · ") || "style note"}`;
    }
    case "set_floor":
      return `Change floor to ${prettyEnum(op.floorMaterial)}`;
    case "set_lighting":
      return `Set lighting mood to ${prettyEnum(op.lightingMood)}`;
    case "add_item":
      return `Add ${op.name || prettyEnum(op.archetype)} at (${op.x.toFixed(1)} m, ${op.y.toFixed(1)} m)${
        op.color ? ` in ${op.color}` : ""
      }`;
    case "move_item":
      return `Move ${itemName(op.itemId)} to (${op.x.toFixed(1)} m, ${op.y.toFixed(1)} m)`;
    case "rotate_item":
      return `Rotate ${itemName(op.itemId)} to ${op.rotation}°`;
    case "recolor_item": {
      const parts: string[] = [];
      if (op.color) parts.push(op.color);
      if (op.material) parts.push(op.material);
      return `Restyle ${itemName(op.itemId)} → ${parts.join(" · ") || "updated finish"}`;
    }
    case "remove_item":
      return `Remove ${itemName(op.itemId)}`;
    case "add_opening":
      return `Add ${op.openingType} on wall ${wallLabel(op.wallId)} (${Math.round(op.t * 100)}% along${
        op.width ? `, ${op.width.toFixed(2)} m wide` : ""
      })`;
    case "remove_opening":
      return `Remove ${openingDesc(op.openingId)}`;
    case "set_scale":
      return `Set scale using wall ${wallLabel(op.wallId)} = ${op.targetLengthMeters.toFixed(2)} m`;
  }
}
