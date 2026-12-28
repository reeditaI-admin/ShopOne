import { Point2D, Project, UnitSystem, Wall } from "../types/studio";

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

export function wallLength(w: Pick<Wall, "x1" | "y1" | "x2" | "y2">): number {
  return Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
}

export function wallAngleRad(w: Pick<Wall, "x1" | "y1" | "x2" | "y2">): number {
  return Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
}

export function wallMidpoint(w: Pick<Wall, "x1" | "y1" | "x2" | "y2">): Point2D {
  return { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
}

export function projectPointOntoWall(
  p: Point2D,
  w: Pick<Wall, "x1" | "y1" | "x2" | "y2">
): { t: number; point: Point2D; dist: number } {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { t: 0, point: { x: w.x1, y: w.y1 }, dist: Math.hypot(p.x - w.x1, p.y - w.y1) };
  }
  const rawT = ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const px = w.x1 + t * dx;
  const py = w.y1 + t * dy;
  return { t, point: { x: px, y: py }, dist: Math.hypot(p.x - px, p.y - py) };
}

export function formatLength(meters: number, units: UnitSystem, decimals = 2): string {
  if (units === "imperial") {
    const totalInches = meters * 39.3700787;
    const feet = Math.floor(totalInches / 12);
    const inches = Math.round(totalInches - feet * 12);
    if (inches === 12) return `${feet + 1}' 0"`;
    return `${feet}' ${inches}"`;
  }
  return `${meters.toFixed(decimals)} m`;
}

export function formatSmallLength(meters: number, units: UnitSystem): string {
  if (units === "imperial") {
    const inches = meters * 39.3700787;
    return `${inches.toFixed(1)}"`;
  }
  return `${Math.round(meters * 1000)} mm`;
}

export function formatArea(sqm: number, units: UnitSystem): string {
  if (units === "imperial") {
    return `${(sqm * 10.7639).toFixed(0)} sq ft`;
  }
  return `${sqm.toFixed(1)} m²`;
}

export function metersToDisplayInput(meters: number, units: UnitSystem): number {
  if (units === "imperial") {
    return Number((meters * 3.28084).toFixed(2));
  }
  return Number(meters.toFixed(2));
}

export function displayInputToMeters(val: number, units: UnitSystem): number {
  if (units === "imperial") {
    return val / 3.28084;
  }
  return val;
}

export function getProjectBounds(project: Project): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const w of project.walls) {
    minX = Math.min(minX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2);
    maxX = Math.max(maxX, w.x1, w.x2);
    maxY = Math.max(maxY, w.y1, w.y2);
  }
  for (const item of project.items) {
    const r = Math.max(item.width, item.depth) / 2;
    minX = Math.min(minX, item.x - r);
    minY = Math.min(minY, item.y - r);
    maxX = Math.max(maxX, item.x + r);
    maxY = Math.max(maxY, item.y + r);
  }
  if (project.underlay?.visible) {
    minX = Math.min(minX, project.underlay.offsetX);
    minY = Math.min(minY, project.underlay.offsetY);
    maxX = Math.max(maxX, project.underlay.offsetX + project.underlay.worldWidth);
    maxY = Math.max(maxY, project.underlay.offsetY + project.underlay.worldHeight);
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 10, maxY: 8, width: 10, height: 8, cx: 5, cy: 4 };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function nextWallLabel(walls: Wall[]): string {
  const used = new Set(
    walls
      .map((w) => {
        const m = /^L(\d+)$/i.exec(w.label.trim());
        return m ? Number(m[1]) : 0;
      })
      .filter((n) => n > 0)
  );
  let i = 1;
  while (used.has(i)) i++;
  return `L${i}`;
}

export function snapPoint(
  raw: Point2D,
  walls: Wall[],
  anchor: Point2D | null,
  gridSize = 0.1,
  snapDist = 0.28
): { point: Point2D; snappedTo: "endpoint" | "midpoint" | "angle" | "grid" | null } {
  // 1. Snap to existing wall endpoints
  let bestEndpoint: Point2D | null = null;
  let bestDist = snapDist;
  for (const w of walls) {
    const d1 = Math.hypot(raw.x - w.x1, raw.y - w.y1);
    if (d1 < bestDist) {
      bestDist = d1;
      bestEndpoint = { x: w.x1, y: w.y1 };
    }
    const d2 = Math.hypot(raw.x - w.x2, raw.y - w.y2);
    if (d2 < bestDist) {
      bestDist = d2;
      bestEndpoint = { x: w.x2, y: w.y2 };
    }
  }
  if (bestEndpoint) return { point: bestEndpoint, snappedTo: "endpoint" };

  // 2. Snap to existing wall midpoints
  for (const w of walls) {
    const mid = wallMidpoint(w);
    if (Math.hypot(raw.x - mid.x, raw.y - mid.y) < snapDist * 0.75) {
      return { point: mid, snappedTo: "midpoint" };
    }
  }

  // 3. Orthogonal / 45-deg lock from anchor
  if (anchor) {
    const dx = raw.x - anchor.x;
    const dy = raw.y - anchor.y;
    const len = Math.hypot(dx, dy);
    if (len > 0.1) {
      const angle = Math.atan2(dy, dx);
      const step = Math.PI / 4;
      const snappedAngle = Math.round(angle / step) * step;
      if (Math.abs(angle - snappedAngle) < 0.085) {
        const sLen = Math.round(len / gridSize) * gridSize;
        return {
          point: {
            x: Number((anchor.x + Math.cos(snappedAngle) * sLen).toFixed(3)),
            y: Number((anchor.y + Math.sin(snappedAngle) * sLen).toFixed(3)),
          },
          snappedTo: "angle",
        };
      }
    }
  }

  // 4. Grid snap
  return {
    point: {
      x: Math.round(raw.x / gridSize) * gridSize,
      y: Math.round(raw.y / gridSize) * gridSize,
    },
    snappedTo: "grid",
  };
}

export function scaleProjectFromKnownLength(
  project: Project,
  measuredMeters: number,
  targetMeters: number
): Project {
  if (measuredMeters <= 0.001 || targetMeters <= 0.001) return project;
  const factor = targetMeters / measuredMeters;

  return {
    ...project,
    updatedAt: new Date().toISOString(),
    walls: project.walls.map((w) => ({
      ...w,
      x1: w.x1 * factor,
      y1: w.y1 * factor,
      x2: w.x2 * factor,
      y2: w.y2 * factor,
    })),
    openings: project.openings.map((o) => ({
      ...o,
      width: Math.max(0.45, Math.min(4.5, o.width * factor)),
    })),
    rooms: project.rooms.map((r) => ({
      ...r,
      cx: r.cx * factor,
      y: r.y * factor,
      width: r.width * factor,
      depth: r.depth * factor,
    })),
    items: project.items.map((item) => ({
      ...item,
      x: item.x * factor,
      y: item.y * factor,
    })),
    labels: project.labels.map((l) => ({
      ...l,
      x: l.x * factor,
      y: l.y * factor,
    })),
    flags: project.flags
      .map((f) =>
        f.category === "scale_needed"
          ? { ...f, resolved: true, message: `Scale calibrated (${factor.toFixed(3)}× factor applied).` }
          : {
              ...f,
              x: f.x !== undefined ? f.x * factor : undefined,
              y: f.y !== undefined ? f.y * factor : undefined,
            }
      ),
    underlay: project.underlay
      ? {
          ...project.underlay,
          worldWidth: project.underlay.worldWidth * factor,
          worldHeight: project.underlay.worldHeight * factor,
          offsetX: project.underlay.offsetX * factor,
          offsetY: project.underlay.offsetY * factor,
          scaleCalibrated: true,
        }
      : null,
  };
}
