import * as THREE from "three";
import { FloorMaterial, MaterialFinish } from "../types/studio";

const textureCache = new Map<string, THREE.CanvasTexture>();

function createCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function adjustHex(hex: string, delta: number): string {
  const clean = hex.replace("#", "");
  const num = parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + delta));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + delta));
  const b = Math.min(255, Math.max(0, (num & 255) + delta));
  return `rgb(${r},${g},${b})`;
}

export function getFloorTexture(
  material: FloorMaterial,
  worldW: number,
  worldD: number,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const key = `floor_${material}`;
  let base = textureCache.get(key);
  if (!base) {
    const size = 512;
    const [canvas, ctx] = createCanvas(size);
    const rand = seededRand(material.length * 919);

    if (material === "oak_herringbone") {
      ctx.fillStyle = "#B8936C";
      ctx.fillRect(0, 0, size, size);
      const pw = 64;
      const ph = 18;
      for (let row = -4; row < 40; row++) {
        for (let col = -4; col < 16; col++) {
          const isEven = (row + col) % 2 === 0;
          const x = col * pw + (row % 2) * (pw / 2);
          const y = row * ph;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(isEven ? Math.PI / 4 : -Math.PI / 4);
          const tone = Math.round((rand() - 0.5) * 28);
          ctx.fillStyle = adjustHex("#BA956E", tone);
          ctx.fillRect(0, 0, pw, ph);
          ctx.strokeStyle = "rgba(74, 52, 34, 0.28)";
          ctx.lineWidth = 1;
          ctx.strokeRect(0, 0, pw, ph);
          ctx.restore();
        }
      }
    } else if (material === "oak_plank" || material === "walnut_parquet") {
      const baseHex = material === "oak_plank" ? "#C5A680" : "#6F523C";
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, size, size);
      const rows = 8;
      const h = size / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * h;
        const splits = [0, Math.round(size * (0.28 + rand() * 0.2)), size];
        for (let s = 0; s < splits.length - 1; s++) {
          const sx = splits[s];
          const sw = splits[s + 1] - sx;
          ctx.fillStyle = adjustHex(baseHex, Math.round((rand() - 0.5) * 22));
          ctx.fillRect(sx, y, sw, h);
          // subtle grain streaks
          for (let g = 0; g < 16; g++) {
            ctx.fillStyle =
              rand() > 0.5 ? "rgba(255,248,236,0.06)" : "rgba(42,26,14,0.08)";
            ctx.fillRect(sx, y + rand() * h, sw, 1 + rand() * 2);
          }
          ctx.strokeStyle = "rgba(45, 30, 18, 0.35)";
          ctx.lineWidth = 1.2;
          ctx.strokeRect(sx, y, sw, h);
        }
      }
    } else if (material === "warm_travertine" || material === "marble_tile") {
      const baseHex = material === "warm_travertine" ? "#DDD4C6" : "#CCCDC9";
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, size, size);
      const grid = 2;
      const tile = size / grid;
      for (let gx = 0; gx < grid; gx++) {
        for (let gy = 0; gy < grid; gy++) {
          const x = gx * tile;
          const y = gy * tile;
          ctx.fillStyle = adjustHex(baseHex, Math.round((rand() - 0.5) * 14));
          ctx.fillRect(x, y, tile, tile);
          // Veins
          for (let v = 0; v < 12; v++) {
            ctx.strokeStyle =
              material === "warm_travertine"
                ? `rgba(145, 130, 108, ${0.12 + rand() * 0.14})`
                : `rgba(92, 96, 98, ${0.12 + rand() * 0.18})`;
            ctx.lineWidth = 1 + rand() * 2.5;
            ctx.beginPath();
            const vy = y + rand() * tile;
            ctx.moveTo(x, vy);
            ctx.bezierCurveTo(
              x + tile * 0.33,
              vy + (rand() - 0.5) * 28,
              x + tile * 0.66,
              vy + (rand() - 0.5) * 28,
              x + tile,
              vy + (rand() - 0.5) * 16
            );
            ctx.stroke();
          }
          ctx.strokeStyle = "rgba(90, 90, 86, 0.35)";
          ctx.lineWidth = 2;
          ctx.strokeRect(x, y, tile, tile);
        }
      }
    } else {
      // polished_concrete
      ctx.fillStyle = "#B0B2AE";
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 650; i++) {
        const rad = 12 + rand() * 48;
        ctx.fillStyle =
          rand() > 0.5 ? "rgba(255,255,255,0.035)" : "rgba(65,68,66,0.045)";
        ctx.beginPath();
        ctx.arc(rand() * size, rand() * size, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(80,82,80,0.22)";
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, size, size);
    }

    base = finalizeTexture(canvas, 1, 1, maxAnisotropy);
    textureCache.set(key, base);
  }

  const clone = base.clone();
  clone.needsUpdate = true;
  clone.repeat.set(Math.max(1, worldW / 1.9), Math.max(1, worldD / 1.9));
  return clone;
}

export function getWallTexture(
  finish: MaterialFinish,
  colorHex: string,
  wallWidth: number,
  wallHeight: number,
  maxAnisotropy = 4
): THREE.CanvasTexture | null {
  if (finish === "matte_plaster") return null;

  const key = `wall_${finish}_${colorHex}`;
  let base = textureCache.get(key);
  if (!base) {
    const size = 256;
    const [canvas, ctx] = createCanvas(size);
    const rand = seededRand(finish.length * 373 + colorHex.charCodeAt(1) * 19);

    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, size, size);

    if (finish === "walnut_slats" || finish === "oak_slats") {
      const slatCount = 16;
      const slatW = size / slatCount;
      for (let i = 0; i < slatCount; i++) {
        const x = i * slatW;
        // shadow groove
        ctx.fillStyle = "rgba(22, 16, 12, 0.58)";
        ctx.fillRect(x, 0, slatW * 0.34, size);
        // slat body
        ctx.fillStyle = adjustHex(colorHex, Math.round((rand() - 0.5) * 18));
        ctx.fillRect(x + slatW * 0.34, 0, slatW * 0.66, size);
        // highlight edge
        ctx.fillStyle = "rgba(255, 245, 228, 0.14)";
        ctx.fillRect(x + slatW * 0.34, 0, 2, size);
      }
    } else if (finish === "limewash" || finish === "microcement") {
      const blobs = finish === "limewash" ? 260 : 340;
      for (let i = 0; i < blobs; i++) {
        ctx.fillStyle =
          rand() > 0.45 ? "rgba(255,255,255,0.065)" : "rgba(40,36,32,0.06)";
        ctx.beginPath();
        ctx.ellipse(
          rand() * size,
          rand() * size,
          12 + rand() * 36,
          18 + rand() * 44,
          rand() * Math.PI,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    } else if (finish === "veined_marble" || finish === "travertine") {
      const veins = finish === "veined_marble" ? 18 : 34;
      for (let v = 0; v < veins; v++) {
        ctx.strokeStyle =
          finish === "veined_marble"
            ? `rgba(70, 72, 74, ${0.12 + rand() * 0.2})`
            : `rgba(110, 96, 78, ${0.08 + rand() * 0.14})`;
        ctx.lineWidth = finish === "veined_marble" ? 1 + rand() * 2.5 : 1 + rand() * 1.6;
        ctx.beginPath();
        const y0 = rand() * size;
        ctx.moveTo(0, y0);
        if (finish === "travertine") {
          ctx.lineTo(size, y0 + (rand() - 0.5) * 6);
        } else {
          ctx.bezierCurveTo(
            size * 0.3,
            y0 + (rand() - 0.5) * 60,
            size * 0.7,
            y0 + (rand() - 0.5) * 60,
            size,
            rand() * size
          );
        }
        ctx.stroke();
      }
    } else if (finish === "panel_molding") {
      const pad = 22;
      ctx.strokeStyle = "rgba(0,0,0,0.14)";
      ctx.lineWidth = 4;
      ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2;
      ctx.strokeRect(pad + 5, pad + 5, size - (pad + 5) * 2, size - (pad + 5) * 2);
    }

    base = finalizeTexture(canvas, 1, 1, maxAnisotropy);
    textureCache.set(key, base);
  }

  const clone = base.clone();
  clone.needsUpdate = true;
  if (finish === "walnut_slats" || finish === "oak_slats") {
    clone.repeat.set(Math.max(1, wallWidth * 1.25), 1);
  } else if (finish === "panel_molding") {
    clone.repeat.set(Math.max(1, Math.round(wallWidth / 1.1)), Math.max(1, Math.round(wallHeight / 1.4)));
  } else {
    clone.repeat.set(Math.max(1, wallWidth / 2.2), Math.max(1, wallHeight / 2.2));
  }
  return clone;
}
