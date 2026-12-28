import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  FurnitureItem,
  LightingMood,
  Project,
  SelectionTarget,
  ViewMode,
  Wall,
} from "../types/studio";
import { CATALOG_ITEMS, WALL_FINISHES } from "../data/catalog";
import { getProjectBounds, uid, wallAngleRad, wallLength } from "../utils/geometry";
import { getFloorTexture, getWallTexture } from "../utils/proceduralTextures";
import { exportGlb as downloadGlb } from "../utils/exports";

export interface Viewport3DHandle {
  capturePng: () => string | null;
  exportGlb: () => Promise<void>;
  resetCamera: () => void;
  frameWall: (wallId: string) => void;
}

interface Viewport3DProps {
  project: Project;
  viewMode: ViewMode;
  selection: SelectionTarget;
  onSelect: (sel: SelectionTarget) => void;
  onCommitProject: (updater: (prev: Project) => Project) => void;
}

function createFurnitureGroup(item: FurnitureItem, selected: boolean): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h, color, accentColor = "#2E3033", archetype } = item;

  const mainMat = new THREE.MeshStandardMaterial({
    color,
    roughness: archetype === "fridge" || archetype === "stove_range" ? 0.28 : 0.72,
    metalness: archetype === "fridge" || archetype === "stove_range" || archetype === "pendant_lamp" ? 0.45 : 0.04,
  });
  const accMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.45,
    metalness: archetype === "table_lamp" || archetype === "floor_lamp_arc" ? 0.55 : 0.12,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: "#DCE8EC",
    roughness: 0.08,
    metalness: 0.0,
    transparent: true,
    opacity: 0.38,
    transmission: 0.3,
  });
  const darkMetal = new THREE.MeshStandardMaterial({ color: "#26282B", roughness: 0.4, metalness: 0.65 });
  const warmGlow = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: new THREE.Color("#FFDCA8"),
    emissiveIntensity: 0.85,
    roughness: 0.4,
  });

  const addBox = (
    bw: number,
    bh: number,
    bd: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  const addCyl = (
    rt: number,
    rb: number,
    ch: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    segs = 20
  ) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, ch, segs), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  switch (archetype) {
    case "sofa_sectional": {
      const seatH = h * 0.48;
      const baseD = Math.min(d * 0.56, 0.96);
      // base plinth
      addBox(w, 0.08, baseD, 0, 0.04, -d / 2 + baseD / 2, accMat);
      // main seat
      addBox(w, seatH - 0.08, baseD, 0, 0.08 + (seatH - 0.08) / 2, -d / 2 + baseD / 2, mainMat);
      // chaise wing on left
      const cw = w * 0.36;
      const cd = d - baseD;
      addBox(cw, 0.08, cd, -w / 2 + cw / 2, 0.04, -d / 2 + baseD + cd / 2, accMat);
      addBox(cw, seatH - 0.08, cd, -w / 2 + cw / 2, 0.08 + (seatH - 0.08) / 2, -d / 2 + baseD + cd / 2, mainMat);
      // backrest
      addBox(w, h - 0.08, 0.2, 0, 0.08 + (h - 0.08) / 2, -d / 2 + 0.1, mainMat);
      // armrests
      addBox(0.16, h * 0.72, baseD, -w / 2 + 0.08, h * 0.36, -d / 2 + baseD / 2, mainMat);
      addBox(0.16, h * 0.72, baseD, w / 2 - 0.08, h * 0.36, -d / 2 + baseD / 2, mainMat);
      // accent pillows
      addBox(0.42, 0.36, 0.12, -w * 0.26, seatH + 0.16, -d / 2 + 0.26, accMat).rotation.x = -0.18;
      addBox(0.42, 0.36, 0.12, w * 0.22, seatH + 0.16, -d / 2 + 0.26, accMat).rotation.x = -0.18;
      break;
    }
    case "sofa_3seat": {
      const seatH = h * 0.5;
      addBox(w, 0.1, d - 0.08, 0, 0.05, 0, accMat);
      addBox(w - 0.04, seatH - 0.1, d - 0.12, 0, 0.1 + (seatH - 0.1) / 2, 0.04, mainMat);
      addBox(w, h - 0.1, 0.22, 0, 0.1 + (h - 0.1) / 2, -d / 2 + 0.11, mainMat);
      addBox(0.16, h * 0.74, d - 0.04, -w / 2 + 0.08, h * 0.37, 0, mainMat);
      addBox(0.16, h * 0.74, d - 0.04, w / 2 - 0.08, h * 0.37, 0, mainMat);
      addBox(0.38, 0.34, 0.1, -w * 0.32, seatH + 0.15, -d / 2 + 0.28, accMat).rotation.x = -0.2;
      addBox(0.38, 0.34, 0.1, w * 0.32, seatH + 0.15, -d / 2 + 0.28, accMat).rotation.x = -0.2;
      break;
    }
    case "armchair": {
      // 4 legs
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
        addCyl(0.022, 0.018, 0.26, sx * (w * 0.38), 0.13, sz * (d * 0.36), accMat, 10);
      });
      addBox(w * 0.88, 0.18, d * 0.86, 0, 0.34, 0.02, mainMat);
      addBox(w * 0.88, h - 0.34, 0.16, 0, 0.34 + (h - 0.34) / 2, -d * 0.36, mainMat);
      addBox(0.1, 0.26, d * 0.74, -w * 0.42, 0.48, 0, mainMat);
      addBox(0.1, 0.26, d * 0.74, w * 0.42, 0.48, 0, mainMat);
      break;
    }
    case "coffee_table": {
      // nested plinth + marble round top
      addCyl(d * 0.36, d * 0.36, h * 0.85, -w * 0.18, h * 0.425, 0, mainMat, 28);
      addCyl(d * 0.42, d * 0.42, 0.04, -w * 0.18, h - 0.02, 0, mainMat, 28);
      addCyl(d * 0.38, d * 0.38, 0.04, w * 0.2, h * 0.74, 0.05, accMat, 28);
      addCyl(0.05, 0.05, h * 0.72, w * 0.2, h * 0.36, 0.05, mainMat, 14);
      break;
    }
    case "side_table": {
      addCyl(w * 0.22, w * 0.26, h - 0.04, 0, (h - 0.04) / 2, 0, accMat, 20);
      addCyl(w * 0.5, w * 0.5, 0.04, 0, h - 0.02, 0, mainMat, 24);
      break;
    }
    case "dining_table": {
      addBox(w, 0.045, d, 0, h - 0.0225, 0, mainMat);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
        addCyl(0.032, 0.022, h - 0.045, sx * (w * 0.4), (h - 0.045) / 2, sz * (d * 0.36), accMat, 12);
      });
      break;
    }
    case "dining_chair": {
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
        addCyl(0.018, 0.015, 0.45, sx * (w * 0.38), 0.225, sz * (d * 0.36), accMat, 10);
      });
      addBox(w * 0.88, 0.07, d * 0.84, 0, 0.46, 0.02, mainMat);
      addBox(w * 0.86, h - 0.48, 0.06, 0, 0.48 + (h - 0.48) / 2, -d * 0.38, mainMat);
      break;
    }
    case "bed_queen": {
      const frameH = 0.26;
      // headboard
      addBox(w + 0.14, h, 0.14, 0, h / 2, -d / 2 + 0.07, mainMat);
      // platform frame
      addBox(w, frameH, d - 0.12, 0, frameH / 2, 0.06, mainMat);
      // mattress + duvet
      const duvetMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.9 });
      addBox(w - 0.08, 0.26, d - 0.22, 0, frameH + 0.13, 0.06, duvetMat);
      // folded throw at foot
      addBox(w - 0.06, 0.28, d * 0.28, 0, frameH + 0.14, d * 0.28, mainMat);
      // pillows
      addBox(w * 0.38, 0.14, 0.42, -w * 0.22, frameH + 0.31, -d / 2 + 0.4, duvetMat);
      addBox(w * 0.38, 0.14, 0.42, w * 0.22, frameH + 0.31, -d / 2 + 0.4, duvetMat);
      break;
    }
    case "nightstand": {
      addBox(w, h * 0.72, d, 0, h * 0.64, 0, mainMat);
      addBox(w * 0.92, 0.015, 0.02, 0, h * 0.68, d / 2 + 0.005, accMat);
      addBox(w * 0.18, 0.018, 0.025, 0, h * 0.76, d / 2 + 0.015, accMat);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
        addCyl(0.014, 0.012, h * 0.28, sx * (w * 0.38), h * 0.14, sz * (d * 0.34), darkMetal, 8);
      });
      break;
    }
    case "wardrobe": {
      addBox(w, h, d, 0, h / 2, 0, mainMat);
      // door split groove + vertical handles
      addBox(0.01, h - 0.1, 0.015, 0, h / 2, d / 2 + 0.006, accMat);
      addBox(0.016, 0.42, 0.028, -0.08, h * 0.48, d / 2 + 0.02, accMat);
      addBox(0.016, 0.42, 0.028, 0.08, h * 0.48, d / 2 + 0.02, accMat);
      break;
    }
    case "tv_console": {
      const cabH = 0.46;
      addBox(w, cabH, d, 0, cabH / 2 + 0.08, 0, mainMat);
      addBox(w * 0.92, 0.08, d * 0.85, 0, 0.04, 0, accMat);
      // slender screen mounted above
      const tvW = Math.min(w * 0.8, 1.5);
      const tvH = Math.min(h - cabH - 0.16, 0.86);
      addBox(tvW, tvH, 0.045, 0, cabH + 0.22 + tvH / 2, -d * 0.22, darkMetal);
      const screenMat = new THREE.MeshStandardMaterial({ color: "#111316", roughness: 0.15, metalness: 0.35 });
      addBox(tvW - 0.04, tvH - 0.04, 0.01, 0, cabH + 0.22 + tvH / 2, -d * 0.22 + 0.025, screenMat);
      break;
    }
    case "desk": {
      addBox(w, 0.04, d, 0, h - 0.02, 0, mainMat);
      addBox(0.04, h - 0.04, d * 0.84, -w / 2 + 0.06, (h - 0.04) / 2, 0, accMat);
      addBox(0.04, h - 0.04, d * 0.84, w / 2 - 0.06, (h - 0.04) / 2, 0, accMat);
      // minimal monitor
      addBox(0.56, 0.34, 0.025, 0, h + 0.26, -d * 0.28, darkMetal);
      addBox(0.06, 0.1, 0.06, 0, h + 0.05, -d * 0.28, darkMetal);
      break;
    }
    case "office_chair": {
      addCyl(0.28, 0.28, 0.04, 0, 0.05, 0, accMat, 5);
      addCyl(0.028, 0.028, 0.4, 0, 0.25, 0, darkMetal, 10);
      addBox(w * 0.78, 0.08, d * 0.76, 0, 0.47, 0.02, mainMat);
      addBox(w * 0.72, h - 0.5, 0.06, 0, 0.5 + (h - 0.5) / 2, -d * 0.32, mainMat);
      break;
    }
    case "bookshelf": {
      const shelves = 5;
      addBox(0.04, h, d, -w / 2 + 0.02, h / 2, 0, mainMat);
      addBox(0.04, h, d, w / 2 - 0.02, h / 2, 0, mainMat);
      for (let i = 0; i <= shelves; i++) {
        const y = (h / shelves) * i;
        addBox(w, 0.035, d, 0, Math.max(0.02, y), 0, mainMat);
      }
      // stylized book stacks
      addBox(w * 0.24, 0.28, d * 0.65, -w * 0.25, h * 0.2 + 0.16, 0, accMat);
      addBox(w * 0.18, 0.24, d * 0.65, w * 0.22, h * 0.4 + 0.14, 0, accMat);
      addBox(w * 0.28, 0.22, d * 0.6, 0, h * 0.6 + 0.13, 0, accMat);
      break;
    }
    case "reception_desk": {
      addBox(w, h * 0.88, d, 0, h * 0.44, 0, mainMat);
      addBox(w + 0.04, 0.08, d * 0.45, 0, h - 0.04, -d * 0.24, accMat);
      addBox(w, 0.04, d * 0.55, 0, h * 0.76, d * 0.22, accMat);
      break;
    }
    case "display_pedestal": {
      addBox(w, h, d, 0, h / 2, 0, mainMat);
      addCyl(w * 0.22, w * 0.14, 0.24, 0, h + 0.12, 0, accMat, 18);
      break;
    }
    case "kitchen_counter": {
      addBox(w, h - 0.05, d, 0, (h - 0.05) / 2, 0, mainMat);
      addBox(w + 0.02, 0.05, d + 0.04, 0, h - 0.025, 0.01, accMat);
      // recessed toe kick
      addBox(w - 0.04, 0.09, d - 0.06, 0, 0.045, -0.02, darkMetal);
      break;
    }
    case "kitchen_island": {
      addBox(w - 0.06, h - 0.055, d - 0.18, 0, (h - 0.055) / 2, 0.06, mainMat);
      addBox(w, 0.055, d, 0, h - 0.0275, 0, accMat);
      // waterfall slab sides
      addBox(0.055, h, d, -w / 2 + 0.0275, h / 2, 0, accMat);
      addBox(0.055, h, d, w / 2 - 0.0275, h / 2, 0, accMat);
      break;
    }
    case "kitchen_sink": {
      addBox(w, h - 0.05, d, 0, (h - 0.05) / 2, 0, mainMat);
      addBox(w + 0.02, 0.05, d + 0.04, 0, h - 0.025, 0.01, accMat);
      // basin recess
      addBox(w * 0.56, 0.02, d * 0.62, 0, h - 0.01, 0, darkMetal);
      // faucet gooseneck
      addCyl(0.016, 0.018, 0.34, 0, h + 0.17, -d * 0.28, accMat, 10);
      addBox(0.028, 0.028, 0.18, 0, h + 0.32, -d * 0.18, accMat);
      break;
    }
    case "stove_range": {
      addBox(w, h - 0.02, d, 0, (h - 0.02) / 2, 0, mainMat);
      // oven door handle
      addBox(w * 0.8, 0.026, 0.04, 0, h * 0.72, d / 2 + 0.025, accMat);
      // glass cooktop + 4 burners
      addBox(w - 0.04, 0.02, d - 0.04, 0, h - 0.01, 0, darkMetal);
      [[-0.22, -0.14], [0.22, -0.14], [-0.22, 0.14], [0.22, 0.14]].forEach(([bx, bz]) => {
        addCyl(0.095, 0.095, 0.006, bx * w, h + 0.004, bz * d, accMat, 16);
      });
      break;
    }
    case "fridge": {
      addBox(w, h, d, 0, h / 2, 0, mainMat);
      // center split & tall bar handles
      addBox(0.01, h - 0.08, 0.015, 0, h / 2, d / 2 + 0.005, darkMetal);
      addBox(0.02, 0.65, 0.036, -0.08, h * 0.62, d / 2 + 0.03, accMat);
      addBox(0.02, 0.65, 0.036, 0.08, h * 0.62, d / 2 + 0.03, accMat);
      break;
    }
    case "bar_stool": {
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
        addCyl(0.014, 0.012, h - 0.08, sx * (w * 0.34), (h - 0.08) / 2, sz * (d * 0.34), accMat, 8);
      });
      // footrest ring
      const ring = new THREE.Mesh(new THREE.TorusGeometry(w * 0.36, 0.01, 8, 20), accMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = h * 0.32;
      g.add(ring);
      addCyl(w * 0.44, w * 0.42, 0.08, 0, h - 0.04, 0, mainMat, 20);
      break;
    }
    case "bath_vanity": {
      const counterH = 0.85;
      addBox(w, counterH - 0.14, d, 0, 0.14 + (counterH - 0.14) / 2, 0, mainMat);
      addBox(w + 0.02, 0.04, d + 0.02, 0, counterH, 0, accMat);
      // vessel basin
      addCyl(0.22, 0.16, 0.11, 0, counterH + 0.075, 0.02, accMat, 22);
      // illuminated mirror above
      addCyl(Math.min(w * 0.34, 0.38), Math.min(w * 0.34, 0.38), 0.04, 0, 1.48, -d / 2 + 0.04, warmGlow, 28).rotation.x = Math.PI / 2;
      addCyl(Math.min(w * 0.31, 0.34), Math.min(w * 0.31, 0.34), 0.05, 0, 1.48, -d / 2 + 0.045, glassMat, 28).rotation.x = Math.PI / 2;
      break;
    }
    case "toilet": {
      addBox(w * 0.94, h, d * 0.28, 0, h / 2, -d / 2 + d * 0.14, mainMat);
      addCyl(w * 0.42, w * 0.34, 0.42, 0, 0.21, d * 0.14, mainMat, 20);
      addCyl(w * 0.42, w * 0.42, 0.05, 0, 0.43, d * 0.14, mainMat, 20);
      addBox(0.14, 0.09, 0.02, 0, h * 0.72, -d / 2 + d * 0.29, accMat);
      break;
    }
    case "shower_enclosure": {
      // stone tray
      addBox(w, 0.08, d, 0, 0.04, 0, mainMat);
      // glass enclosure panels
      addBox(0.02, h, d, -w / 2 + 0.01, h / 2, 0, glassMat);
      addBox(w * 0.65, h, 0.02, -w * 0.17, h / 2, -d / 2 + 0.01, glassMat);
      // matte black frame rails
      addBox(w * 0.65, 0.035, 0.035, -w * 0.17, h, -d / 2 + 0.01, accMat);
      addBox(0.035, 0.035, d, -w / 2 + 0.01, h, 0, accMat);
      // rain showerhead
      addCyl(0.12, 0.12, 0.02, w * 0.2, h - 0.12, 0, accMat, 18);
      break;
    }
    case "bathtub": {
      addCyl(w * 0.45, w * 0.42, h, 0, h / 2, 0, mainMat, 24).scale.set(1, 1, d / w);
      addCyl(w * 0.38, w * 0.35, h * 0.2, 0, h * 0.92, 0, glassMat, 24).scale.set(1, 1, d / w);
      addCyl(0.018, 0.022, h + 0.28, w * 0.48, (h + 0.28) / 2, 0, accMat, 10);
      break;
    }
    case "pendant_lamp": {
      // canopy cord up toward ceiling (~0.8m above item)
      addCyl(0.01, 0.01, 0.85, 0, h / 2 + 0.42, 0, darkMetal, 8);
      addCyl(w * 0.14, w * 0.5, h * 0.62, 0, h * 0.3, 0, mainMat, 28);
      addCyl(w * 0.38, w * 0.38, 0.04, 0, 0.05, 0, warmGlow, 24);
      break;
    }
    case "floor_lamp_arc": {
      addCyl(0.2, 0.22, 0.07, 0, 0.035, -d * 0.32, mainMat, 20);
      addCyl(0.018, 0.018, h * 0.88, 0, h * 0.44, -d * 0.32, mainMat, 10);
      addBox(0.024, 0.024, d * 0.72, 0, h * 0.88, 0.04, mainMat);
      addCyl(0.08, 0.24, 0.24, 0, h * 0.75, d * 0.38, warmGlow, 20);
      break;
    }
    case "table_lamp": {
      addCyl(w * 0.26, w * 0.34, h * 0.54, 0, h * 0.27, 0, mainMat, 18);
      addCyl(w * 0.38, w * 0.48, h * 0.46, 0, h * 0.77, 0, warmGlow, 22);
      break;
    }
    case "track_light": {
      addBox(w, 0.04, 0.06, 0, 0.02, 0, mainMat);
      [-0.35, 0, 0.35].forEach((tx) => {
        addCyl(0.035, 0.035, 0.08, tx * w, -0.02, 0, darkMetal, 12);
        addCyl(0.028, 0.028, 0.012, tx * w, -0.062, 0, warmGlow, 12);
      });
      break;
    }
    case "rug_rect": {
      addBox(w, h, d, 0, h / 2, 0, new THREE.MeshStandardMaterial({ color, roughness: 0.96, metalness: 0.0 }));
      break;
    }
    case "plant_tall": {
      // planter pot
      addCyl(w * 0.4, w * 0.3, 0.48, 0, 0.24, 0, accMat, 20);
      // trunk
      addCyl(0.026, 0.042, h * 0.55, 0, 0.48 + h * 0.24, 0, new THREE.MeshStandardMaterial({ color: "#5C4735", roughness: 0.9 }), 10);
      // foliage clusters
      const leafMat = new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
      const offsets: Array<[number, number, number, number]> = [
        [0, h * 0.74, 0, w * 0.44],
        [w * 0.2, h * 0.68, w * 0.14, w * 0.34],
        [-w * 0.2, h * 0.78, -w * 0.1, w * 0.36],
        [0.05, h * 0.88, -0.04, w * 0.3],
      ];
      offsets.forEach(([ox, oy, oz, rad]) => {
        const s = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 1), leafMat);
        s.position.set(ox, oy, oz);
        s.castShadow = true;
        g.add(s);
      });
      break;
    }
    case "wall_art": {
      // outer oak frame
      addBox(w, h, d, 0, h / 2, 0, accMat);
      // canvas
      addBox(w - 0.08, h - 0.08, d * 0.5, 0, h / 2, d * 0.35, mainMat);
      // abstract geometric shapes
      addBox(w * 0.28, h * 0.38, 0.015, -w * 0.16, h * 0.58, d * 0.62, accMat);
      addCyl(w * 0.16, w * 0.16, 0.015, w * 0.18, h * 0.36, d * 0.62, new THREE.MeshStandardMaterial({ color: "#B86E4E", roughness: 0.85 }), 20).rotation.x = Math.PI / 2;
      break;
    }
    default: {
      addBox(w, h, d, 0, h / 2, 0, mainMat);
    }
  }

  // Selection highlight outline ring
  if (selected) {
    const ringGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.08, h + 0.08, d + 0.08));
    const ringLine = new THREE.LineSegments(
      ringGeo,
      new THREE.LineBasicMaterial({ color: "#2F5D50" })
    );
    ringLine.position.y = h / 2;
    g.add(ringLine);
  }

  return g;
}

function createWallGroup(
  wall: Wall,
  project: Project,
  selected: boolean,
  maxAnisotropy: number
): THREE.Group {
  const g = new THREE.Group();
  const len = wallLength(wall);
  if (len < 0.05) return g;
  const angle = wallAngleRad(wall);
  const t = Math.max(0.06, wall.thickness);
  const h = Math.max(0.6, wall.height);

  // Local shape in X:[0..len], Y:[0..h], extruded along Z by thickness t then centered
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(len, 0);
  shape.lineTo(len, h);
  shape.lineTo(0, h);
  shape.closePath();

  const wallOpenings = project.openings.filter((o) => o.wallId === wall.id);
  for (const o of wallOpenings) {
    const cx = o.t * len;
    const hw = Math.min(o.width / 2, len / 2 - 0.06);
    const xL = Math.max(0.04, cx - hw);
    const xR = Math.min(len - 0.04, cx + hw);
    const yB = Math.max(0.0, o.sillHeight);
    const yT = Math.min(h - 0.06, o.sillHeight + o.height);
    if (xR - xL < 0.1 || yT - yB < 0.1) continue;

    const hole = new THREE.Path();
    hole.moveTo(xL, yB);
    hole.lineTo(xR, yB);
    hole.lineTo(xR, yT);
    hole.lineTo(xL, yT);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
  geo.translate(0, 0, -t / 2);

  const finishDef = WALL_FINISHES.find((f) => f.id === wall.finish) || WALL_FINISHES[0];
  const wallTex = getWallTexture(wall.finish, wall.color, len, h, maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    color: wallTex ? "#FFFFFF" : wall.color,
    map: wallTex || undefined,
    roughness: finishDef.roughness,
    metalness: finishDef.metalness,
    emissive: selected ? new THREE.Color("#2F5D50") : new THREE.Color("#000000"),
    emissiveIntensity: selected ? 0.14 : 0,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { target: { type: "wall", id: wall.id } as SelectionTarget };
  g.add(mesh);

  // Subtle architectural baseboard
  const baseMat = new THREE.MeshStandardMaterial({ color: "#DEDAD3", roughness: 0.7 });
  const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, t + 0.02), baseMat);
  baseMesh.position.set(len / 2, 0.045, 0);
  baseMesh.receiveShadow = true;
  baseMesh.userData = { target: { type: "wall", id: wall.id } as SelectionTarget };
  g.add(baseMesh);

  // Doors & Windows hardware
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: "#E4F0F3",
    roughness: 0.06,
    metalness: 0.0,
    transparent: true,
    opacity: 0.28,
  });

  for (const o of wallOpenings) {
    const cx = o.t * len;
    const ow = Math.min(o.width, len - 0.1);
    const oh = Math.min(o.height, h - o.sillHeight - 0.04);
    const frameMat = new THREE.MeshStandardMaterial({ color: o.frameColor || "#26282A", roughness: 0.45, metalness: 0.25 });
    const og = new THREE.Group();
    og.position.set(cx, o.sillHeight, 0);

    const fT = 0.055;
    // top / sides frame
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.02, fT, t + 0.03), frameMat);
    topBar.position.set(0, oh - fT / 2, 0);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(fT, oh, t + 0.03), frameMat);
    leftBar.position.set(-ow / 2 + fT / 2, oh / 2, 0);
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(fT, oh, t + 0.03), frameMat);
    rightBar.position.set(ow / 2 - fT / 2, oh / 2, 0);
    og.add(topBar, leftBar, rightBar);

    if (o.type === "window") {
      const botBar = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.06, fT, t + 0.08), frameMat);
      botBar.position.set(0, fT / 2, 0);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(ow - fT * 2, oh - fT * 2, 0.02), glassMat);
      pane.position.set(0, oh / 2, 0);
      // center vertical mullion
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.035, oh - fT * 2, 0.045), frameMat);
      mullion.position.set(0, oh / 2, 0);
      og.add(botBar, pane, mullion);
    } else {
      const doorMat = new THREE.MeshStandardMaterial({ color: "#DFD7CC", roughness: 0.65 });
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(ow - fT * 2, oh - fT, 0.045), doorMat);
      leaf.position.set(0, (oh - fT) / 2, 0);
      leaf.castShadow = true;
      // handle
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.028, 0.14, 0.11),
        new THREE.MeshStandardMaterial({ color: "#B89B68", roughness: 0.3, metalness: 0.75 })
      );
      handle.position.set(o.hinge === "right" ? -ow * 0.34 : ow * 0.34, 1.0, 0);
      og.add(leaf, handle);
    }

    og.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.userData = { target: { type: "opening", id: o.id } as SelectionTarget };
      }
    });
    g.add(og);
  }

  g.position.set(wall.x1, 0, wall.y1);
  g.rotation.y = -angle;
  return g;
}

function getLightingPalette(mood: LightingMood) {
  switch (mood) {
    case "golden":
      return { bg: "#EEE7DC", hemiSky: "#FFF2DA", hemiGround: "#8A745F", hemiInt: 0.85, sunColor: "#FFD7A0", sunInt: 2.3, sunPos: [14, 9, -8] as const };
    case "evening":
      return { bg: "#262B33", hemiSky: "#6D7C93", hemiGround: "#332E2A", hemiInt: 0.65, sunColor: "#FFCC8C", sunInt: 1.0, sunPos: [-10, 8, 12] as const };
    case "studio":
      return { bg: "#F4F5F3", hemiSky: "#FFFFFF", hemiGround: "#C5C8C4", hemiInt: 1.15, sunColor: "#FFFFFF", sunInt: 1.65, sunPos: [10, 18, 12] as const };
    default:
      return { bg: "#F2F1ED", hemiSky: "#FAFBFD", hemiGround: "#B8B2A8", hemiInt: 1.05, sunColor: "#FFF8EE", sunInt: 2.0, sunPos: [12, 16, 10] as const };
  }
}

export const Viewport3D = forwardRef<Viewport3DHandle, Viewport3DProps>(
  ({ project, viewMode, selection, onSelect, onCommitProject }, ref) => {
    const mountRef = useRef<HTMLDivElement>(null);
    const [contextLost, setContextLost] = useState(false);

    // Persistent Three.js object refs
    const threeRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      modelRoot: THREE.Group;
      hemiLight: THREE.HemisphereLight;
      sunLight: THREE.DirectionalLight;
      fillLight: THREE.DirectionalLight;
      isSoftwareGl: boolean;
      maxAnisotropy: number;
      rafId: number | null;
      dirty: boolean;
      goalPos: THREE.Vector3 | null;
      goalTarget: THREE.Vector3 | null;
      keys: Set<string>;
      walkYaw: number;
      walkPitch: number;
      lastFrameTime: number;
      requestRender: () => void;
    } | null>(null);

    const projectRef = useRef(project);
    projectRef.current = project;
    const viewModeRef = useRef(viewMode);
    viewModeRef.current = viewMode;
    const selectionRef = useRef(selection);
    selectionRef.current = selection;
    const onSelectRef = useRef(onSelect);
    onSelectRef.current = onSelect;

    const computeCameraForView = useCallback((mode: ViewMode, proj: Project, sel: SelectionTarget) => {
      const b = getProjectBounds(proj);
      const center = new THREE.Vector3(b.cx, 1.0, b.cy);
      const radius = Math.max(b.width, b.height, 4.5);

      if (mode === "plan") {
        return {
          pos: new THREE.Vector3(b.cx, radius * 1.65, b.cy + 0.05),
          target: new THREE.Vector3(b.cx, 0, b.cy),
        };
      }
      if (mode === "isometric") {
        return {
          pos: new THREE.Vector3(b.cx + radius * 1.15, radius * 1.05, b.cy + radius * 1.15),
          target: center,
        };
      }
      if (mode === "walkthrough") {
        return {
          pos: new THREE.Vector3(b.cx - b.width * 0.22, 1.62, b.cy + b.height * 0.26),
          target: new THREE.Vector3(b.cx + b.width * 0.12, 1.48, b.cy - b.height * 0.1),
        };
      }
      if (mode === "elevation") {
        const wall =
          (sel?.type === "wall" ? proj.walls.find((w) => w.id === sel.id) : null) || proj.walls[0];
        if (wall) {
          const mx = (wall.x1 + wall.x2) / 2;
          const my = (wall.y1 + wall.y2) / 2;
          const angle = wallAngleRad(wall);
          // normal pointing toward room center
          let nx = -Math.sin(angle);
          let ny = Math.cos(angle);
          const dot = (b.cx - mx) * nx + (b.cy - my) * ny;
          if (dot < 0) {
            nx = -nx;
            ny = -ny;
          }
          const dist = Math.max(3.6, wallLength(wall) * 0.9);
          return {
            pos: new THREE.Vector3(mx + nx * dist, wall.height * 0.52, my + ny * dist),
            target: new THREE.Vector3(mx, wall.height * 0.48, my),
          };
        }
      }
      // orbit default
      return {
        pos: new THREE.Vector3(b.cx + radius * 0.92, radius * 0.72, b.cy + radius * 0.95),
        target: center,
      };
    }, []);

    // Initialize WebGL scene once
    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;

      const gl = renderer.getContext();
      const debugExt = gl.getExtension("WEBGL_debug_renderer_info");
      const glRendererStr = debugExt ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) || "") : "";
      const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(glRendererStr);

      if (isSoftwareGl) {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = false;
      } else {
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
      }

      container.appendChild(renderer.domElement);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";

      const scene = new THREE.Scene();
      scene.background = new THREE.Color("#F2F1ED");

      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      scene.environmentIntensity = 0.65;
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(
        46,
        Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
        0.1,
        120
      );

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.minDistance = 0.8;
      controls.maxDistance = 42;

      const hemiLight = new THREE.HemisphereLight("#FAFBFD", "#B8B2A8", 1.05);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight("#FFF8EE", 2.0);
      sunLight.position.set(12, 16, 10);
      if (!isSoftwareGl) {
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(2048, 2048);
        sunLight.shadow.camera.near = 1;
        sunLight.shadow.camera.far = 48;
        const d = 14;
        sunLight.shadow.camera.left = -d;
        sunLight.shadow.camera.right = d;
        sunLight.shadow.camera.top = d;
        sunLight.shadow.camera.bottom = -d;
        sunLight.shadow.bias = -0.0005;
        sunLight.shadow.normalBias = 0.02;
      }
      scene.add(sunLight);

      const fillLight = new THREE.DirectionalLight("#E4ECF2", 0.55);
      fillLight.position.set(-10, 9, -8);
      scene.add(fillLight);

      const modelRoot = new THREE.Group();
      scene.add(modelRoot);

      // Subtle infinite ground grid below slab
      const grid = new THREE.GridHelper(48, 48, "#DCDCD6", "#E8E8E3");
      grid.position.y = -0.04;
      scene.add(grid);

      const state = {
        renderer,
        scene,
        camera,
        controls,
        modelRoot,
        hemiLight,
        sunLight,
        fillLight,
        isSoftwareGl,
        maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        rafId: null as number | null,
        dirty: true,
        goalPos: null as THREE.Vector3 | null,
        goalTarget: null as THREE.Vector3 | null,
        keys: new Set<string>(),
        walkYaw: 0,
        walkPitch: 0,
        lastFrameTime: performance.now(),
        requestRender: () => {},
      };

      const renderFrame = (now: number) => {
        state.rafId = null;
        const dt = Math.min(0.05, Math.max(0.001, (now - state.lastFrameTime) / 1000));
        state.lastFrameTime = now;
        let keepGoing = false;

        // Smooth camera transitions (cancelled on user drag)
        if (state.goalPos && state.goalTarget) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, state.goalPos.x, 7, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, state.goalPos.y, 7, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, state.goalPos.z, 7, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, state.goalTarget.x, 7, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, state.goalTarget.y, 7, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, state.goalTarget.z, 7, dt);
          if (
            camera.position.distanceTo(state.goalPos) < 0.03 &&
            controls.target.distanceTo(state.goalTarget) < 0.03
          ) {
            camera.position.copy(state.goalPos);
            controls.target.copy(state.goalTarget);
            state.goalPos = null;
            state.goalTarget = null;
          } else {
            keepGoing = true;
          }
        }

        // Walkthrough WASD movement
        if (viewModeRef.current === "walkthrough" && state.keys.size > 0) {
          const forward = new THREE.Vector3();
          camera.getWorldDirection(forward);
          forward.y = 0;
          if (forward.lengthSq() > 0.001) forward.normalize();
          const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
          const speed = 3.2 * dt;
          const move = new THREE.Vector3();
          if (state.keys.has("KeyW") || state.keys.has("ArrowUp")) move.add(forward);
          if (state.keys.has("KeyS") || state.keys.has("ArrowDown")) move.sub(forward);
          if (state.keys.has("KeyD") || state.keys.has("ArrowRight")) move.add(right);
          if (state.keys.has("KeyA") || state.keys.has("ArrowLeft")) move.sub(right);
          if (move.lengthSq() > 0) {
            move.normalize().multiplyScalar(speed);
            camera.position.add(move);
            controls.target.add(move);
            keepGoing = true;
          }
        }

        if (controls.update()) {
          keepGoing = true;
        }

        renderer.render(scene, camera);
        state.dirty = false;

        if (keepGoing || state.dirty) {
          state.requestRender();
        }
      };

      state.requestRender = () => {
        state.dirty = true;
        if (state.rafId === null) {
          state.rafId = requestAnimationFrame(renderFrame);
        }
      };

      threeRef.current = state;

      // Cancel camera transitions immediately on user OrbitControls interaction
      controls.addEventListener("start", () => {
        state.goalPos = null;
        state.goalTarget = null;
      });
      controls.addEventListener("change", () => {
        state.requestRender();
      });

      // Click raycast selection
      let downPos = { x: 0, y: 0 };
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();

      const onPointerDown = (e: PointerEvent) => {
        downPos = { x: e.clientX, y: e.clientY };
      };
      const onPointerUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(modelRoot.children, true);
        for (const hit of hits) {
          const t = hit.object.userData?.target as SelectionTarget | undefined;
          if (t) {
            onSelectRef.current(t);
            return;
          }
        }
        onSelectRef.current(null);
      };
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointerup", onPointerUp);

      // Context loss handlers
      const onLost = (e: Event) => {
        e.preventDefault();
        setContextLost(true);
      };
      const onRestored = () => {
        setContextLost(false);
        state.requestRender();
      };
      renderer.domElement.addEventListener("webglcontextlost", onLost);
      renderer.domElement.addEventListener("webglcontextrestored", onRestored);

      // Walkthrough keyboard listeners
      const onKeyDown = (e: KeyboardEvent) => {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
        if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) {
          state.keys.add(e.code);
          if (viewModeRef.current === "walkthrough") state.requestRender();
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        state.keys.delete(e.code);
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);

      // Initial camera
      const initCam = computeCameraForView(viewModeRef.current, projectRef.current, selectionRef.current);
      camera.position.copy(initCam.pos);
      controls.target.copy(initCam.target);
      controls.update();

      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(100, entry.contentRect.width);
          const h = Math.max(100, entry.contentRect.height);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          state.requestRender();
        }
      });
      ro.observe(container);

      state.requestRender();

      return () => {
        ro.disconnect();
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("pointerup", onPointerUp);
        renderer.domElement.removeEventListener("webglcontextlost", onLost);
        renderer.domElement.removeEventListener("webglcontextrestored", onRestored);
        if (state.rafId !== null) cancelAnimationFrame(state.rafId);
        controls.dispose();
        envTex.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
        threeRef.current = null;
      };
    }, [computeCameraForView]);

    // Rebuild 3D model when project or selection changes
    useEffect(() => {
      const st = threeRef.current;
      if (!st) return;

      // Clear old meshes & geometries cleanly
      while (st.modelRoot.children.length > 0) {
        const child = st.modelRoot.children[0];
        st.modelRoot.remove(child);
        child.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) {
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mat) => mat.dispose());
          }
        });
      }

      // Lighting mood
      const mood = getLightingPalette(project.lightingMood);
      st.scene.background = new THREE.Color(mood.bg);
      st.hemiLight.color.set(mood.hemiSky);
      st.hemiLight.groundColor.set(mood.hemiGround);
      st.hemiLight.intensity = mood.hemiInt;
      st.sunLight.color.set(mood.sunColor);
      st.sunLight.intensity = mood.sunInt;
      st.sunLight.position.set(mood.sunPos[0], mood.sunPos[1], mood.sunPos[2]);

      const b = getProjectBounds(project);

      // Floor slab
      const floorW = Math.max(4, b.width + 0.4);
      const floorD = Math.max(4, b.height + 0.4);
      const floorTex = getFloorTexture(project.floorMaterial, floorW, floorD, st.maxAnisotropy);
      const floorMat = new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: project.floorMaterial === "marble_tile" || project.floorMaterial === "polished_concrete" ? 0.34 : 0.68,
        metalness: 0.04,
      });
      const floorSlab = new THREE.Mesh(new THREE.BoxGeometry(floorW, 0.06, floorD), floorMat);
      floorSlab.position.set(b.cx, -0.03, b.cy);
      floorSlab.receiveShadow = true;
      st.modelRoot.add(floorSlab);

      // Optional ceiling slab
      if (project.ceilingVisible) {
        const ceilMat = new THREE.MeshStandardMaterial({
          color: "#F6F5F2",
          roughness: 0.92,
          side: THREE.DoubleSide,
        });
        const ceilMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(floorW, floorD),
          ceilMat
        );
        ceilMesh.rotation.x = Math.PI / 2;
        ceilMesh.position.set(b.cx, project.defaultWallHeight + 0.01, b.cy);
        st.modelRoot.add(ceilMesh);
      }

      // Walls with extruded openings
      for (const wall of project.walls) {
        const isSel = selection?.type === "wall" && selection.id === wall.id;
        const wg = createWallGroup(wall, project, isSel, st.maxAnisotropy);
        st.modelRoot.add(wg);
      }

      // Furniture & fixtures
      for (const item of project.items) {
        const isSel = selection?.type === "item" && selection.id === item.id;
        const fg = createFurnitureGroup(item, isSel);
        fg.position.set(item.x, item.elevation || 0, item.y);
        fg.rotation.y = (-item.rotation * Math.PI) / 180;
        fg.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            obj.userData = { target: { type: "item", id: item.id } as SelectionTarget };
          }
        });
        st.modelRoot.add(fg);
      }

      st.requestRender();
    }, [project, selection]);

    // Smooth camera transition when viewMode changes
    useEffect(() => {
      const st = threeRef.current;
      if (!st) return;
      const next = computeCameraForView(viewMode, projectRef.current, selectionRef.current);
      st.goalPos = next.pos;
      st.goalTarget = next.target;
      st.requestRender();
    }, [viewMode, computeCameraForView]);

    // Imperative handle for PNG / GLB export & framing walls from Wall Log
    useImperativeHandle(
      ref,
      () => ({
        capturePng: () => {
          const st = threeRef.current;
          if (!st) return null;
          st.renderer.render(st.scene, st.camera);
          return st.renderer.domElement.toDataURL("image/png");
        },
        exportGlb: async () => {
          const st = threeRef.current;
          if (!st) throw new Error("3D viewport not ready.");
          await downloadGlb(st.modelRoot, projectRef.current.name);
        },
        resetCamera: () => {
          const st = threeRef.current;
          if (!st) return;
          const next = computeCameraForView(viewModeRef.current, projectRef.current, selectionRef.current);
          st.goalPos = next.pos;
          st.goalTarget = next.target;
          st.requestRender();
        },
        frameWall: (wallId: string) => {
          const st = threeRef.current;
          if (!st) return;
          const next = computeCameraForView("elevation", projectRef.current, { type: "wall", id: wallId });
          st.goalPos = next.pos;
          st.goalTarget = next.target;
          st.requestRender();
        },
      }),
      [computeCameraForView]
    );

    // Drag & drop furniture from catalog directly onto the 3D floor plane
    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const catalogId = e.dataTransfer.getData("application/x-interior-studio-item");
      const st = threeRef.current;
      if (!catalogId || !st) return;
      const def = CATALOG_ITEMS.find((c) => c.id === catalogId);
      if (!def) return;

      const rect = st.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, st.camera);
      const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const hit = new THREE.Vector3();
      if (!rc.ray.intersectPlane(floorPlane, hit)) return;

      const newItem: FurnitureItem = {
        id: uid("item"),
        catalogId: def.id,
        archetype: def.archetype,
        category: def.category,
        name: def.name,
        x: Math.round(hit.x * 20) / 20,
        y: Math.round(hit.z * 20) / 20,
        width: def.width,
        depth: def.depth,
        height: def.height,
        elevation: def.elevation,
        rotation: 0,
        color: def.color,
        accentColor: def.accentColor,
        material: def.material,
        sku: def.sku,
      };

      onCommitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        items: [...prev.items, newItem],
      }));
      onSelect({ type: "item", id: newItem.id });
    };

    return (
      <div
        className="relative w-full h-full overflow-hidden bg-[#F2F1ED]"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
      >
        <div ref={mountRef} className="w-full h-full" />

        {contextLost && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#F6F6F4] text-sm text-[#1A1C1E]">
            WebGL context paused — restoring 3D view…
          </div>
        )}

        {viewMode === "walkthrough" && (
          <div className="pointer-events-none absolute bottom-3 left-3 bg-white border border-[#E2E4E1] px-2.5 py-1 text-[11px] text-[#4A4E53]">
            Walkthrough · WASD / Arrow keys to move · Drag to look
          </div>
        )}
      </div>
    );
  }
);

Viewport3D.displayName = "Viewport3D";
