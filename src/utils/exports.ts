import { jsPDF } from "jspdf";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { Project } from "../types/studio";
import { formatArea, formatLength, getProjectBounds, wallAngleRad, wallLength } from "./geometry";

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "interior-studio-project"
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeCsv(value: string | number | undefined): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function buildPlanSvgString(project: Project): string {
  const bounds = getProjectBounds(project);
  const pad = 1.6;
  const minX = bounds.minX - pad;
  const minY = bounds.minY - pad;
  const worldW = bounds.maxX - bounds.minX + pad * 2;
  const worldH = bounds.maxY - bounds.minY + pad * 2;
  const scale = 90; // px per meter
  const svgW = Math.max(820, Math.round(worldW * scale));
  const svgH = Math.max(600, Math.round(worldH * scale + 74));

  const tx = (x: number) => (x - minX) * scale;
  const ty = (y: number) => (y - minY) * scale;

  const wallLines: string[] = [];
  const wallLabels: string[] = [];
  const openingEls: string[] = [];
  const roomEls: string[] = [];
  const itemEls: string[] = [];

  for (const r of project.rooms) {
    roomEls.push(
      `<g>
        <rect x="${tx(r.cx - r.width / 2).toFixed(1)}" y="${ty(r.y - r.depth / 2).toFixed(1)}" width="${(r.width * scale).toFixed(1)}" height="${(r.depth * scale).toFixed(1)}" fill="#F4F3EF" fill-opacity="0.55" stroke="#DFDDD7" stroke-width="0.75" stroke-dasharray="4 4"/>
        <text x="${tx(r.cx).toFixed(1)}" y="${ty(r.y).toFixed(1)}" font-family="DM Sans, Arial, sans-serif" font-size="11" font-weight="600" fill="#5A5F65" text-anchor="middle">${escapeXml(r.name.toUpperCase())}</text>
        <text x="${tx(r.cx).toFixed(1)}" y="${(ty(r.y) + 14).toFixed(1)}" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#7B8188" text-anchor="middle">${escapeXml(formatArea(r.width * r.depth, project.units))}</text>
      </g>`
    );
  }

  for (const item of project.items) {
    const cx = tx(item.x);
    const cy = ty(item.y);
    const w = item.width * scale;
    const d = item.depth * scale;
    const fill = item.archetype === "rug_rect" ? item.color : "#FFFFFF";
    const opacity = item.archetype === "rug_rect" ? 0.35 : 0.92;
    itemEls.push(
      `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${item.rotation})">
        <rect x="${(-w / 2).toFixed(1)}" y="${(-d / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${d.toFixed(1)}" fill="${escapeXml(fill)}" fill-opacity="${opacity}" stroke="#6B7075" stroke-width="1"/>
        ${
          item.archetype !== "rug_rect"
            ? `<text x="0" y="3" font-family="DM Sans, Arial, sans-serif" font-size="8.5" fill="#3A3E42" text-anchor="middle">${escapeXml(item.name.slice(0, 18))}</text>`
            : ""
        }
      </g>`
    );
  }

  for (const w of project.walls) {
    const x1 = tx(w.x1);
    const y1 = ty(w.y1);
    const x2 = tx(w.x2);
    const y2 = ty(w.y2);
    const sw = Math.max(4, w.thickness * scale);
    const len = wallLength(w);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const angle = wallAngleRad(w);
    const nx = -Math.sin(angle);
    const ny = Math.cos(angle);
    const lx = mx + nx * 19;
    const ly = my + ny * 19;
    const dash = w.kind === "uncertain" ? ` stroke-dasharray="10 6"` : "";

    wallLines.push(
      `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${w.kind === "uncertain" ? "#B45309" : "#1A1C1E"}" stroke-width="${sw.toFixed(1)}" stroke-linecap="square"${dash}/>`
    );
    wallLabels.push(
      `<g>
        <text x="${lx.toFixed(1)}" y="${(ly - 2).toFixed(1)}" font-family="IBM Plex Mono, monospace" font-size="9.5" font-weight="600" fill="#2F5D50" text-anchor="middle">${escapeXml(w.label)}</text>
        <text x="${lx.toFixed(1)}" y="${(ly + 9).toFixed(1)}" font-family="IBM Plex Mono, monospace" font-size="8.5" fill="#5F6368" text-anchor="middle">${escapeXml(formatLength(len, project.units))}</text>
      </g>`
    );
  }

  for (const o of project.openings) {
    const wall = project.walls.find((w) => w.id === o.wallId);
    if (!wall) continue;
    const angle = wallAngleRad(wall);
    const ox = tx(wall.x1 + (wall.x2 - wall.x1) * o.t);
    const oy = ty(wall.y1 + (wall.y2 - wall.y1) * o.t);
    const ow = o.width * scale;
    const ot = Math.max(6, wall.thickness * scale + 2);
    const deg = (angle * 180) / Math.PI;
    if (o.type === "window") {
      openingEls.push(
        `<g transform="translate(${ox.toFixed(1)} ${oy.toFixed(1)}) rotate(${deg.toFixed(2)})">
          <rect x="${(-ow / 2).toFixed(1)}" y="${(-ot / 2).toFixed(1)}" width="${ow.toFixed(1)}" height="${ot.toFixed(1)}" fill="#E7F1F4" stroke="#2F5D50" stroke-width="1"/>
          <line x1="${(-ow / 2).toFixed(1)}" y1="0" x2="${(ow / 2).toFixed(1)}" y2="0" stroke="#2F5D50" stroke-width="1.2"/>
        </g>`
      );
    } else {
      const signX = o.hinge === "right" ? -1 : 1;
      const signY = o.swing === "out" ? -1 : 1;
      const hx = (-ow / 2) * signX;
      const arcEndX = hx + ow * signX;
      const arcEndY = ow * signY;
      openingEls.push(
        `<g transform="translate(${ox.toFixed(1)} ${oy.toFixed(1)}) rotate(${deg.toFixed(2)})">
          <rect x="${(-ow / 2).toFixed(1)}" y="${(-ot / 2).toFixed(1)}" width="${ow.toFixed(1)}" height="${ot.toFixed(1)}" fill="#FFFFFF"/>
          <line x1="${hx.toFixed(1)}" y1="0" x2="${hx.toFixed(1)}" y2="${arcEndY.toFixed(1)}" stroke="#1A1C1E" stroke-width="1.6"/>
          <path d="M ${arcEndX.toFixed(1)} 0 A ${ow.toFixed(1)} ${ow.toFixed(1)} 0 0 ${signX * signY > 0 ? 1 : 0} ${hx.toFixed(1)} ${arcEndY.toFixed(1)}" fill="none" stroke="#6B7075" stroke-width="0.9" stroke-dasharray="3 3"/>
        </g>`
      );
    }
  }

  const footerY = svgH - 54;
  const scaleBarMeters = project.units === "imperial" ? 3.048 : 2;
  const scaleBarLabel = project.units === "imperial" ? "10 ft" : "2.0 m";
  const scaleBarPx = scaleBarMeters * scale;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="background:#FFFFFF">
  <rect x="0" y="0" width="${svgW}" height="${svgH}" fill="#FFFFFF"/>
  <rect x="16" y="16" width="${svgW - 32}" height="${svgH - 32}" fill="none" stroke="#D5D7D3" stroke-width="1"/>
  ${roomEls.join("\n  ")}
  ${itemEls.join("\n  ")}
  ${wallLines.join("\n  ")}
  ${openingEls.join("\n  ")}
  ${wallLabels.join("\n  ")}
  <line x1="16" y1="${footerY}" x2="${svgW - 16}" y2="${footerY}" stroke="#D5D7D3" stroke-width="1"/>
  <text x="30" y="${footerY + 21}" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="13" font-weight="600" fill="#1A1C1E">${escapeXml(project.name)}</text>
  <text x="30" y="${footerY + 36}" font-family="DM Sans, Arial, sans-serif" font-size="10" fill="#5F6368">${escapeXml(project.client)}  ·  ${escapeXml(project.revision)}  ·  Ceiling ${escapeXml(formatLength(project.defaultWallHeight, project.units))}</text>
  <g transform="translate(${svgW - scaleBarPx - 36} ${footerY + 18})">
    <line x1="0" y1="0" x2="${scaleBarPx.toFixed(1)}" y2="0" stroke="#1A1C1E" stroke-width="2"/>
    <line x1="0" y1="-5" x2="0" y2="5" stroke="#1A1C1E" stroke-width="1.5"/>
    <line x1="${(scaleBarPx / 2).toFixed(1)}" y1="-3" x2="${(scaleBarPx / 2).toFixed(1)}" y2="3" stroke="#1A1C1E" stroke-width="1.2"/>
    <line x1="${scaleBarPx.toFixed(1)}" y1="-5" x2="${scaleBarPx.toFixed(1)}" y2="5" stroke="#1A1C1E" stroke-width="1.5"/>
    <text x="${(scaleBarPx / 2).toFixed(1)}" y="16" font-family="IBM Plex Mono, monospace" font-size="9.5" fill="#1A1C1E" text-anchor="middle">SCALE ${scaleBarLabel}</text>
  </g>
</svg>`;
}

export function exportSvg(project: Project): void {
  const svg = buildPlanSvgString(project);
  downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `${slugify(project.name)}-plan.svg`);
}

export async function exportPlanPng(project: Project): Promise<void> {
  const svg = buildPlanSvgString(project);
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not rasterize floor plan SVG."));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth * 2 || 1920;
    canvas.height = img.naturalHeight * 2 || 1360;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable for PNG export.");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    downloadDataUrl(canvas.toDataURL("image/png"), `${slugify(project.name)}-plan-2d.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportDxf(project: Project): void {
  const lines: string[] = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$INSUNITS",
    "70",
    "6", // meters
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "TABLES",
    "0",
    "TABLE",
    "2",
    "LAYER",
    "70",
    "6",
  ];

  const layers: Array<[string, number]> = [
    ["WALLS", 7],
    ["DOORS", 3],
    ["WINDOWS", 5],
    ["FURNITURE", 8],
    ["ROOMS", 2],
    ["LABELS", 4],
  ];
  for (const [name, color] of layers) {
    lines.push("0", "LAYER", "2", name, "70", "0", "62", String(color), "6", "CONTINUOUS");
  }
  lines.push("0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES");

  const pushLine = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    // Flip Y so plan reads upright in CAD software
    lines.push(
      "0",
      "LINE",
      "8",
      layer,
      "10",
      x1.toFixed(4),
      "20",
      (-y1).toFixed(4),
      "30",
      "0.0",
      "11",
      x2.toFixed(4),
      "21",
      (-y2).toFixed(4),
      "31",
      "0.0"
    );
  };

  const pushText = (layer: string, x: number, y: number, h: number, text: string) => {
    lines.push(
      "0",
      "TEXT",
      "8",
      layer,
      "10",
      x.toFixed(4),
      "20",
      (-y).toFixed(4),
      "30",
      "0.0",
      "40",
      h.toFixed(3),
      "1",
      text.replace(/[\r\n]+/g, " ")
    );
  };

  for (const w of project.walls) {
    const a = wallAngleRad(w);
    const nx = -Math.sin(a) * (w.thickness / 2);
    const ny = Math.cos(a) * (w.thickness / 2);
    pushLine("WALLS", w.x1 + nx, w.y1 + ny, w.x2 + nx, w.y2 + ny);
    pushLine("WALLS", w.x1 - nx, w.y1 - ny, w.x2 - nx, w.y2 - ny);
    pushLine("WALLS", w.x1 + nx, w.y1 + ny, w.x1 - nx, w.y1 - ny);
    pushLine("WALLS", w.x2 + nx, w.y2 + ny, w.x2 - nx, w.y2 - ny);
    const mx = (w.x1 + w.x2) / 2 + nx * 2.2;
    const my = (w.y1 + w.y2) / 2 + ny * 2.2;
    pushText("LABELS", mx, my, 0.16, `${w.label} (${wallLength(w).toFixed(2)}m)`);
  }

  for (const o of project.openings) {
    const w = project.walls.find((wall) => wall.id === o.wallId);
    if (!w) continue;
    const a = wallAngleRad(w);
    const cx = w.x1 + (w.x2 - w.x1) * o.t;
    const cy = w.y1 + (w.y2 - w.y1) * o.t;
    const dx = Math.cos(a) * (o.width / 2);
    const dy = Math.sin(a) * (o.width / 2);
    pushLine(o.type === "door" ? "DOORS" : "WINDOWS", cx - dx, cy - dy, cx + dx, cy + dy);
  }

  for (const item of project.items) {
    const rad = (item.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const hw = item.width / 2;
    const hd = item.depth / 2;
    const pts = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([lx, ly]) => [item.x + lx * cos - ly * sin, item.y + lx * sin + ly * cos]);
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      pushLine("FURNITURE", a[0], a[1], b[0], b[1]);
    }
    pushText("FURNITURE", item.x - 0.25, item.y, 0.11, item.name);
  }

  for (const r of project.rooms) {
    pushText("ROOMS", r.cx, r.y, 0.22, `${r.name} (${(r.width * r.depth).toFixed(1)} sqm)`);
  }

  lines.push("0", "ENDSEC", "0", "EOF");
  downloadBlob(
    new Blob([lines.join("\n")], { type: "application/dxf;charset=utf-8" }),
    `${slugify(project.name)}.dxf`
  );
}

export function exportFurnitureCsv(project: Project): void {
  const headers = [
    "SKU",
    "Name",
    "Category",
    "Width (m)",
    "Depth (m)",
    "Height (m)",
    "Elevation (m)",
    "Material",
    "Color Hex",
    "X (m)",
    "Y (m)",
    "Rotation (deg)",
    "Notes",
  ];
  const rows = project.items.map((item) =>
    [
      item.sku || "",
      item.name,
      item.category,
      item.width.toFixed(2),
      item.depth.toFixed(2),
      item.height.toFixed(2),
      item.elevation.toFixed(2),
      item.material,
      item.color,
      item.x.toFixed(2),
      item.y.toFixed(2),
      Math.round(item.rotation),
      item.notes || "",
    ]
      .map(escapeCsv)
      .join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  downloadBlob(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
    `${slugify(project.name)}-furniture-schedule.csv`
  );
}

export function exportProjectJson(project: Project): void {
  const payload = JSON.stringify(project, null, 2);
  downloadBlob(
    new Blob([payload], { type: "application/json;charset=utf-8" }),
    `${slugify(project.name)}.interior.json`
  );
}

export async function parseProjectJson(file: File): Promise<Project> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<Project>;
  if (!parsed || !Array.isArray(parsed.walls) || !Array.isArray(parsed.items)) {
    throw new Error("This file does not look like a valid ShopOne project JSON.");
  }
  return {
    id: parsed.id || `proj_${Date.now()}`,
    name: parsed.name || "Imported Project",
    client: parsed.client || "",
    revision: parsed.revision || "Rev A",
    updatedAt: new Date().toISOString(),
    units: parsed.units === "imperial" ? "imperial" : "metric",
    defaultWallHeight: Number(parsed.defaultWallHeight) || 2.8,
    defaultWallThickness: Number(parsed.defaultWallThickness) || 0.16,
    floorMaterial: parsed.floorMaterial || "oak_herringbone",
    ceilingVisible: Boolean(parsed.ceilingVisible),
    lightingMood: parsed.lightingMood || "daylight",
    walls: parsed.walls,
    openings: Array.isArray(parsed.openings) ? parsed.openings : [],
    rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
    items: parsed.items,
    labels: Array.isArray(parsed.labels) ? parsed.labels : [],
    flags: Array.isArray(parsed.flags) ? parsed.flags : [],
    underlay: parsed.underlay || null,
  };
}

export function exportPdfSheet(project: Project, snapshot3DDataUrl?: string | null): void {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3" });
  const pageW = 420;
  const pageH = 297;
  const margin = 14;

  // Frame
  doc.setDrawColor(200, 204, 198);
  doc.setLineWidth(0.35);
  doc.rect(margin, margin, pageW - margin * 2, pageH - margin * 2);

  // Header band
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(26, 28, 30);
  doc.text("INTERIOR STUDIO", margin + 6, margin + 10);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(95, 99, 104);
  doc.text(
    `${project.name}  |  ${project.client || "Unassigned Client"}  |  ${project.revision}`,
    margin + 6,
    margin + 16
  );

  doc.setFontSize(8.5);
  doc.text(
    `Units: ${project.units === "metric" ? "Metric (m)" : "Imperial (ft-in)"}  |  Wall H: ${formatLength(project.defaultWallHeight, project.units)}  |  Date: ${new Date().toLocaleDateString()}`,
    pageW - margin - 6,
    margin + 12,
    { align: "right" }
  );

  doc.setDrawColor(218, 221, 217);
  doc.line(margin, margin + 21, pageW - margin, margin + 21);

  // Drawing area (left 62%)
  const drawX = margin + 8;
  const drawY = margin + 28;
  const drawW = 240;
  const drawH = 198;
  doc.setDrawColor(225, 227, 223);
  doc.rect(drawX, drawY, drawW, drawH);

  const bounds = getProjectBounds(project);
  const padM = 1.4;
  const spanX = bounds.maxX - bounds.minX + padM * 2;
  const spanY = bounds.maxY - bounds.minY + padM * 2;
  const mmPerM = Math.min((drawW - 14) / spanX, (drawH - 14) / spanY);
  const ox = drawX + (drawW - spanX * mmPerM) / 2;
  const oy = drawY + (drawH - spanY * mmPerM) / 2;
  const px = (m: number) => ox + (m - (bounds.minX - padM)) * mmPerM;
  const py = (m: number) => oy + (m - (bounds.minY - padM)) * mmPerM;

  // Rooms
  for (const r of project.rooms) {
    doc.setFillColor(246, 246, 243);
    doc.setDrawColor(220, 222, 218);
    doc.setLineWidth(0.2);
    doc.rect(px(r.cx - r.width / 2), py(r.y - r.depth / 2), r.width * mmPerM, r.depth * mmPerM, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(95, 99, 104);
    doc.text(r.name.toUpperCase(), px(r.cx), py(r.y), { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.text(formatArea(r.width * r.depth, project.units), px(r.cx), py(r.y) + 3.5, { align: "center" });
  }

  // Furniture footprints
  for (const item of project.items) {
    const rad = (item.rotation * Math.PI) / 180;
    const hw = item.width / 2;
    const hd = item.depth / 2;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const pts = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ].map(([lx, ly]) => [px(item.x + lx * cos - ly * sin), py(item.y + lx * sin + ly * cos)]);
    doc.setDrawColor(135, 140, 146);
    doc.setLineWidth(0.22);
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      doc.line(a[0], a[1], b[0], b[1]);
    }
  }

  // Walls
  for (const w of project.walls) {
    doc.setDrawColor(w.kind === "uncertain" ? 180 : 26, w.kind === "uncertain" ? 83 : 28, w.kind === "uncertain" ? 9 : 30);
    doc.setLineWidth(Math.max(0.7, w.thickness * mmPerM));
    doc.line(px(w.x1), py(w.y1), px(w.x2), py(w.y2));

    const angle = wallAngleRad(w);
    const mx = (px(w.x1) + px(w.x2)) / 2 - Math.sin(angle) * 5.2;
    const my = (py(w.y1) + py(w.y2)) / 2 + Math.cos(angle) * 5.2;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(47, 93, 80);
    doc.text(`${w.label} ${formatLength(wallLength(w), project.units)}`, mx, my, { align: "center" });
  }

  // Scale bar below plan
  const scaleM = project.units === "imperial" ? 3.048 : 2.0;
  const scaleText = project.units === "imperial" ? "10 ft" : "2.0 m";
  const barLen = scaleM * mmPerM;
  const bx = drawX + 6;
  const by = drawY + drawH + 10;
  doc.setDrawColor(26, 28, 30);
  doc.setLineWidth(0.6);
  doc.line(bx, by, bx + barLen, by);
  doc.line(bx, by - 2, bx, by + 2);
  doc.line(bx + barLen / 2, by - 1.2, bx + barLen / 2, by + 1.2);
  doc.line(bx + barLen, by - 2, bx + barLen, by + 2);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(26, 28, 30);
  doc.text(`Scale bar: ${scaleText}  (approx 1:${Math.round(1000 / mmPerM)})`, bx + barLen + 4, by + 1.2);

  // Right column: Optional 3D view + Wall log summary
  const colX = drawX + drawW + 10;
  const colW = pageW - margin - colX - 6;
  let cursorY = drawY;

  if (snapshot3DDataUrl) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(26, 28, 30);
    doc.text("3D PERSPECTIVE", colX, cursorY - 2);
    try {
      doc.addImage(snapshot3DDataUrl, "PNG", colX, cursorY, colW, 74);
      doc.setDrawColor(220, 222, 218);
      doc.setLineWidth(0.25);
      doc.rect(colX, cursorY, colW, 74);
      cursorY += 84;
    } catch {
      cursorY += 4;
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(26, 28, 30);
  doc.text("WALL SCHEDULE & APPROVAL LOG", colX, cursorY + 2);
  cursorY += 7;

  doc.setFontSize(6.8);
  doc.setTextColor(95, 99, 104);
  doc.text("ID", colX, cursorY);
  doc.text("LEN", colX + 12, cursorY);
  doc.text("FINISH", colX + 30, cursorY);
  doc.text("STATUS", colX + 64, cursorY);
  doc.text("NOTES", colX + 90, cursorY);
  cursorY += 2;
  doc.setDrawColor(210, 213, 209);
  doc.line(colX, cursorY, colX + colW, cursorY);
  cursorY += 4;

  doc.setFont("helvetica", "normal");
  for (const w of project.walls.slice(0, 14)) {
    doc.setTextColor(47, 93, 80);
    doc.setFont("helvetica", "bold");
    doc.text(w.label, colX, cursorY);
    doc.setTextColor(26, 28, 30);
    doc.setFont("helvetica", "normal");
    doc.text(formatLength(wallLength(w), project.units), colX + 12, cursorY);
    doc.text(w.finish.replace(/_/g, " ").slice(0, 16), colX + 30, cursorY);
    doc.text(w.approvalStatus.slice(0, 14), colX + 64, cursorY);
    const note = (w.materialNote || w.lightingNote || w.furnitureNote || "—").slice(0, 28);
    doc.text(note, colX + 90, cursorY);
    cursorY += 5.2;
  }

  // Footer: Furniture summary
  const schedY = drawY + drawH + 22;
  doc.setDrawColor(218, 221, 217);
  doc.line(drawX, schedY - 4, pageW - margin - 6, schedY - 4);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(26, 28, 30);
  doc.text(`FURNITURE & FIXTURE SCHEDULE (${project.items.length} items)`, drawX, schedY + 1);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(65, 69, 73);
  const cols = 3;
  const colWidth = (pageW - margin * 2 - 16) / cols;
  project.items.slice(0, 18).forEach((item, idx) => {
    const c = Math.floor(idx / 6);
    const r = idx % 6;
    const tx = drawX + c * colWidth;
    const ty = schedY + 6 + r * 4.2;
    const dims = `${formatLength(item.width, project.units, 1)} × ${formatLength(item.depth, project.units, 1)}`;
    doc.text(`${item.sku || "—"}  ${item.name.slice(0, 22)}  (${dims})`, tx, ty);
  });

  doc.save(`${slugify(project.name)}-sheet.pdf`);
}

export async function exportGlb(sceneGroup: THREE.Object3D, projectName: string): Promise<void> {
  const exporter = new GLTFExporter();
  const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      sceneGroup,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          reject(new Error("GLB export did not return binary data."));
        }
      },
      (err) => reject(err instanceof Error ? err : new Error("GLB export failed.")),
      { binary: true, onlyVisible: true }
    );
  });
  downloadBlob(
    new Blob([arrayBuffer], { type: "model/gltf-binary" }),
    `${slugify(projectName)}.glb`
  );
}
