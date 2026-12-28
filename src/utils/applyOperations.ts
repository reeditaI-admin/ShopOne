import { CATALOG_ITEMS } from "../data/catalog";
import type {
  DetectionFlag,
  FloorMaterial,
  FurnitureItem,
  ItemArchetype,
  LightingMood,
  MaterialFinish,
  Opening,
  Project,
  RawDetectionPayload,
  UnderlayImage,
  Wall,
} from "../types/studio";
import type { CompactProjectContext, DesignOperation } from "../types/operations";
import { validateOperations } from "../types/operations";
import {
  getProjectBounds,
  scaleProjectFromKnownLength,
  uid,
  wallLength,
} from "./geometry";

export function mapFurnitureTypeToCatalog(typeStr: string) {
  const s = typeStr.toLowerCase();
  const findByArch = (a: ItemArchetype) => CATALOG_ITEMS.find((c) => c.archetype === a);
  if (s.includes("sectional")) return findByArch("sofa_sectional");
  if (s.includes("sofa") || s.includes("couch")) return findByArch("sofa_3seat");
  if (s.includes("armchair") || s.includes("lounge")) return findByArch("armchair");
  if (s.includes("coffee")) return findByArch("coffee_table");
  if (s.includes("dining table") || s.includes("conference")) return findByArch("dining_table");
  if (s.includes("dining chair") || s.includes("chair")) return findByArch("dining_chair");
  if (s.includes("bed")) return findByArch("bed_queen");
  if (s.includes("nightstand") || s.includes("bedside")) return findByArch("nightstand");
  if (s.includes("wardrobe") || s.includes("closet")) return findByArch("wardrobe");
  if (s.includes("tv") || s.includes("media")) return findByArch("tv_console");
  if (s.includes("desk")) return findByArch("desk");
  if (s.includes("shelf") || s.includes("bookcase")) return findByArch("bookshelf");
  if (s.includes("island")) return findByArch("kitchen_island");
  if (s.includes("sink")) return findByArch("kitchen_sink");
  if (s.includes("stove") || s.includes("range") || s.includes("oven")) return findByArch("stove_range");
  if (s.includes("fridge") || s.includes("refrigerator")) return findByArch("fridge");
  if (s.includes("kitchen") || s.includes("counter") || s.includes("cabinet")) return findByArch("kitchen_counter");
  if (s.includes("toilet") || s.includes("wc")) return findByArch("toilet");
  if (s.includes("vanity") || s.includes("basin")) return findByArch("bath_vanity");
  if (s.includes("shower")) return findByArch("shower_enclosure");
  if (s.includes("tub") || s.includes("bath")) return findByArch("bathtub");
  if (s.includes("rug") || s.includes("carpet")) return findByArch("rug_rect");
  if (s.includes("plant")) return findByArch("plant_tall");
  return findByArch("side_table") || CATALOG_ITEMS[0];
}

export function buildCompactProjectContext(project: Project): CompactProjectContext {
  const b = getProjectBounds(project);
  return {
    name: project.name,
    units: project.units,
    defaultWallHeight: Number(project.defaultWallHeight.toFixed(2)),
    floorMaterial: project.floorMaterial,
    lightingMood: project.lightingMood,
    bounds: {
      minX: Number(b.minX.toFixed(2)),
      minY: Number(b.minY.toFixed(2)),
      maxX: Number(b.maxX.toFixed(2)),
      maxY: Number(b.maxY.toFixed(2)),
    },
    rooms: project.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      cx: Number(r.cx.toFixed(2)),
      y: Number(r.y.toFixed(2)),
      width: Number(r.width.toFixed(2)),
      depth: Number(r.depth.toFixed(2)),
    })),
    walls: project.walls.map((w) => ({
      id: w.id,
      label: w.label,
      kind: w.kind,
      length: Number(wallLength(w).toFixed(2)),
      x1: Number(w.x1.toFixed(2)),
      y1: Number(w.y1.toFixed(2)),
      x2: Number(w.x2.toFixed(2)),
      y2: Number(w.y2.toFixed(2)),
      finish: w.finish,
      color: w.color,
      approvalStatus: w.approvalStatus,
    })),
    openings: project.openings.map((o) => ({
      id: o.id,
      wallId: o.wallId,
      type: o.type,
      t: Number(o.t.toFixed(3)),
      width: Number(o.width.toFixed(2)),
    })),
    items: project.items.map((i) => ({
      id: i.id,
      name: i.name,
      archetype: i.archetype,
      category: i.category,
      x: Number(i.x.toFixed(2)),
      y: Number(i.y.toFixed(2)),
      width: Number(i.width.toFixed(2)),
      depth: Number(i.depth.toFixed(2)),
      rotation: Number(i.rotation.toFixed(1)),
      color: i.color,
      material: i.material,
    })),
  };
}

export function applyOperationsToProject(
  project: Project,
  ops: DesignOperation[]
): Project {
  const ctx = buildCompactProjectContext(project);
  const { valid } = validateOperations(ops, ctx);
  if (valid.length === 0) return project;

  let next: Project = {
    ...project,
    updatedAt: new Date().toISOString(),
    walls: project.walls.map((w) => ({ ...w })),
    openings: project.openings.map((o) => ({ ...o })),
    items: project.items.map((i) => ({ ...i })),
    rooms: project.rooms.map((r) => ({ ...r })),
    labels: project.labels.map((l) => ({ ...l })),
    flags: project.flags.map((f) => ({ ...f })),
  };

  for (const op of valid) {
    switch (op.type) {
      case "set_wall_style": {
        next.walls = next.walls.map((w) =>
          w.id !== op.wallId
            ? w
            : {
                ...w,
                finish: op.finish ?? w.finish,
                color: op.color ?? w.color,
                materialNote: op.materialNote ?? w.materialNote,
                lightingNote: op.lightingNote ?? w.lightingNote,
              }
        );
        break;
      }

      case "set_floor": {
        next.floorMaterial = op.floorMaterial;
        break;
      }

      case "set_lighting": {
        next.lightingMood = op.lightingMood;
        break;
      }

      case "add_item": {
        const cat =
          CATALOG_ITEMS.find((c) => c.archetype === op.archetype) ||
          CATALOG_ITEMS[0];
        const newItem: FurnitureItem = {
          id: uid("item"),
          catalogId: cat.id,
          archetype: op.archetype,
          category: cat.category,
          name: op.name || cat.name,
          x: op.x,
          y: op.y,
          width: cat.width,
          depth: cat.depth,
          height: cat.height,
          elevation: cat.elevation,
          rotation: op.rotation ?? 0,
          color: op.color || cat.color,
          accentColor: op.accentColor || cat.accentColor,
          material: op.material || cat.material,
          sku: cat.sku,
        };
        next.items = [...next.items, newItem];
        break;
      }

      case "move_item": {
        next.items = next.items.map((i) =>
          i.id === op.itemId ? { ...i, x: op.x, y: op.y } : i
        );
        break;
      }

      case "rotate_item": {
        next.items = next.items.map((i) =>
          i.id === op.itemId ? { ...i, rotation: op.rotation } : i
        );
        break;
      }

      case "recolor_item": {
        next.items = next.items.map((i) =>
          i.id !== op.itemId
            ? i
            : {
                ...i,
                color: op.color ?? i.color,
                accentColor: op.accentColor ?? i.accentColor,
                material: op.material ?? i.material,
              }
        );
        break;
      }

      case "remove_item": {
        next.items = next.items.filter((i) => i.id !== op.itemId);
        break;
      }

      case "add_opening": {
        const wall = next.walls.find((w) => w.id === op.wallId);
        if (!wall) break;
        const wLen = wallLength(wall);
        const isDoor = op.openingType === "door";
        const defaultWidth = isDoor ? 0.9 : 1.4;
        const width = Math.max(0.45, Math.min(wLen * 0.92, op.width ?? defaultWidth));
        const opening: Opening = {
          id: uid(isDoor ? "door" : "win"),
          wallId: op.wallId,
          type: op.openingType,
          t: Math.max(0.05, Math.min(0.95, op.t)),
          width,
          height: op.height ?? (isDoor ? 2.15 : 1.45),
          sillHeight: op.sillHeight ?? (isDoor ? 0 : 0.85),
          hinge: op.hinge ?? "left",
          swing: op.swing ?? "in",
          frameColor: op.frameColor ?? "#26282A",
        };
        next.openings = [...next.openings, opening];
        break;
      }

      case "remove_opening": {
        next.openings = next.openings.filter((o) => o.id !== op.openingId);
        break;
      }

      case "set_scale": {
        const wall = next.walls.find((w) => w.id === op.wallId);
        if (!wall) break;
        const measured = wallLength(wall);
        if (measured > 0.01) {
          next = scaleProjectFromKnownLength(next, measured, op.targetLengthMeters);
        }
        break;
      }
    }
  }

  return next;
}

export interface RestyleResponsePayload {
  summary: string;
  floorMaterial: FloorMaterial;
  lightingMood: LightingMood;
  wallUpdates: Array<{
    id: string;
    color: string;
    finish: MaterialFinish;
    materialNote?: string;
    lightingNote?: string;
  }>;
  itemUpdates: Array<{
    id: string;
    color: string;
    accentColor: string;
    material: string;
  }>;
}

export function restyleResultToOperations(
  restyle: RestyleResponsePayload,
  project: Project
): DesignOperation[] {
  const rawOps: unknown[] = [];

  if (restyle.floorMaterial) {
    rawOps.push({ type: "set_floor", floorMaterial: restyle.floorMaterial });
  }
  if (restyle.lightingMood) {
    rawOps.push({ type: "set_lighting", lightingMood: restyle.lightingMood });
  }
  for (const w of restyle.wallUpdates || []) {
    rawOps.push({
      type: "set_wall_style",
      wallId: w.id,
      finish: w.finish,
      color: w.color,
      materialNote: w.materialNote,
      lightingNote: w.lightingNote,
    });
  }
  for (const i of restyle.itemUpdates || []) {
    rawOps.push({
      type: "recolor_item",
      itemId: i.id,
      color: i.color,
      accentColor: i.accentColor,
      material: i.material,
    });
  }

  const { valid } = validateOperations(rawOps, buildCompactProjectContext(project));
  return valid;
}

export function buildDetectedProjectPatch(
  d: RawDetectionPayload,
  underlay: UnderlayImage,
  defaultWallThickness: number,
  defaultWallHeight: number
) {
  const toX = (n: number) =>
    underlay.offsetX + (Math.max(0, Math.min(1000, n)) / 1000) * underlay.worldWidth;
  const toY = (n: number) =>
    underlay.offsetY + (Math.max(0, Math.min(1000, n)) / 1000) * underlay.worldHeight;

  const walls: Wall[] = d.walls.map((w, idx) => ({
    id: uid("dw"),
    label: `L${idx + 1}`,
    x1: toX(w.x1),
    y1: toY(w.y1),
    x2: toX(w.x2),
    y2: toY(w.y2),
    thickness: w.thicknessNorm
      ? Math.max(0.08, Math.min(0.45, (w.thicknessNorm / 1000) * underlay.worldWidth))
      : defaultWallThickness,
    height: defaultWallHeight,
    kind: w.kind || "interior",
    color: "#EFECE6",
    finish: "matte_plaster",
    materialNote: w.note || "",
    lightingNote: "",
    furnitureNote: "",
    approvalStatus: "Draft",
    confidence: w.confidence,
    flagged: w.kind === "uncertain" || (w.confidence !== undefined && w.confidence < 0.65),
    flagNote: w.note,
  }));

  const openings: Opening[] = [];
  d.doors.forEach((door) => {
    const wall = walls[door.wallIndex];
    if (!wall) return;
    const wLen = wallLength(wall);
    openings.push({
      id: uid("dd"),
      wallId: wall.id,
      type: "door",
      t: Math.max(0.08, Math.min(0.92, door.t)),
      width: Math.max(0.55, Math.min(wLen * 0.9, (door.widthNorm / 1000) * underlay.worldWidth)),
      height: 2.15,
      sillHeight: 0,
      hinge: door.hinge || "left",
      swing: door.swing || "in",
      frameColor: "#26282A",
      confidence: door.confidence,
    });
  });
  d.windows.forEach((win) => {
    const wall = walls[win.wallIndex];
    if (!wall) return;
    const wLen = wallLength(wall);
    openings.push({
      id: uid("dw_o"),
      wallId: wall.id,
      type: "window",
      t: Math.max(0.08, Math.min(0.92, win.t)),
      width: Math.max(0.55, Math.min(wLen * 0.92, (win.widthNorm / 1000) * underlay.worldWidth)),
      height: 1.45,
      sillHeight: 0.85,
      hinge: "left",
      swing: "in",
      frameColor: "#26282A",
      confidence: win.confidence,
    });
  });

  const rooms = d.rooms.map((r) => ({
    id: uid("dr"),
    name: r.name,
    cx: toX(r.cx),
    y: toY(r.cy),
    width: r.widthNorm ? Math.max(1.2, (r.widthNorm / 1000) * underlay.worldWidth) : 3.2,
    depth: r.heightNorm ? Math.max(1.2, (r.heightNorm / 1000) * underlay.worldHeight) : 2.8,
    confidence: r.confidence,
  }));

  const items: FurnitureItem[] = d.furniture.map((f) => {
    const cat = mapFurnitureTypeToCatalog(f.type);
    return {
      id: uid("di"),
      catalogId: cat?.id || "side-table",
      archetype: cat?.archetype || "side_table",
      category: cat?.category || "furniture",
      name: f.label || cat?.name || f.type,
      x: toX(f.cx),
      y: toY(f.cy),
      width: f.widthNorm ? Math.max(0.35, (f.widthNorm / 1000) * underlay.worldWidth) : cat?.width || 0.9,
      depth: f.depthNorm ? Math.max(0.35, (f.depthNorm / 1000) * underlay.worldHeight) : cat?.depth || 0.9,
      height: cat?.height || 0.8,
      elevation: cat?.elevation || 0,
      rotation: f.rotationDeg || 0,
      color: cat?.color || "#D8CFC3",
      accentColor: cat?.accentColor || "#3D3834",
      material: cat?.material || "Detected placeholder",
      sku: cat?.sku,
      confidence: f.confidence,
    };
  });

  const labels = d.labels.map((l) => ({
    id: uid("dl"),
    text: l.text,
    x: toX(l.cx),
    y: toY(l.cy),
    isDimensionText: l.isDimensionText,
  }));

  const flags: DetectionFlag[] = d.flags.map((f) => ({
    id: uid("df"),
    severity: f.severity,
    category: f.category,
    message: f.message,
    x: f.cx !== undefined ? toX(f.cx) : undefined,
    y: f.cy !== undefined ? toY(f.cy) : undefined,
    resolved: false,
  }));

  if (!flags.some((f) => f.category === "scale_needed")) {
    flags.unshift({
      id: uid("df_scale"),
      severity: "warning",
      category: "scale_needed",
      message:
        "Pick 2 points along one known wall length (or tell chat a wall length) to calibrate scale before exporting.",
      x: underlay.offsetX + underlay.worldWidth / 2,
      y: underlay.offsetY + underlay.worldHeight / 2,
      resolved: false,
    });
  }

  return { walls, openings, rooms, items, labels, flags };
}
