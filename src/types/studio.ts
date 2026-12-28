export type UnitSystem = "metric" | "imperial";

export type ViewMode = "plan" | "elevation" | "isometric" | "orbit" | "walkthrough";

export type WorkspaceSplit = "split" | "2d" | "3d";

export type DrawTool =
  | "select"
  | "wall"
  | "door"
  | "window"
  | "room"
  | "scale"
  | "measure";

export type WallKind = "exterior" | "interior" | "uncertain";

export type ApprovalStatus =
  | "Draft"
  | "Pending Review"
  | "Approved"
  | "Revision Needed";

export type MaterialFinish =
  | "matte_plaster"
  | "limewash"
  | "walnut_slats"
  | "oak_slats"
  | "veined_marble"
  | "travertine"
  | "microcement"
  | "terrazzo"
  | "brick"
  | "panel_molding";

export type FloorMaterial =
  | "oak_herringbone"
  | "oak_plank"
  | "warm_travertine"
  | "polished_concrete"
  | "marble_tile"
  | "walnut_parquet";

export interface Point2D {
  x: number; // meters
  y: number; // meters
}

export interface Wall {
  id: string;
  label: string; // L1, L2, ...
  x1: number; // meters
  y1: number; // meters
  x2: number; // meters
  y2: number; // meters
  thickness: number; // meters
  height: number; // meters
  kind: WallKind;
  color: string; // hex
  finish: MaterialFinish;
  exteriorColor?: string;
  materialNote: string;
  lightingNote: string;
  furnitureNote: string;
  approvalStatus: ApprovalStatus;
  confidence?: number;
  flagged?: boolean;
  flagNote?: string;
}

export type OpeningType = "door" | "window";

export interface Opening {
  id: string;
  wallId: string;
  type: OpeningType;
  t: number; // 0..1 along wall centerline
  width: number; // meters
  height: number; // meters
  sillHeight: number; // meters from floor
  hinge: "left" | "right";
  swing: "in" | "out";
  frameColor: string;
  confidence?: number;
  label?: string;
}

export interface Room {
  id: string;
  name: string;
  cx: number; // meters
  y: number; // meters
  width: number; // meters
  depth: number; // meters
  floorMaterial?: FloorMaterial;
  confidence?: number;
}

export type CatalogCategory = "furniture" | "kitchen" | "bathroom" | "lighting" | "decor";

export type ItemArchetype =
  | "sofa_sectional"
  | "sofa_3seat"
  | "armchair"
  | "coffee_table"
  | "side_table"
  | "dining_table"
  | "dining_chair"
  | "bed_queen"
  | "nightstand"
  | "wardrobe"
  | "tv_console"
  | "desk"
  | "office_chair"
  | "bookshelf"
  | "display_pedestal"
  | "reception_desk"
  | "bar_stool"
  | "kitchen_counter"
  | "kitchen_island"
  | "kitchen_sink"
  | "stove_range"
  | "fridge"
  | "toilet"
  | "bath_vanity"
  | "shower_enclosure"
  | "bathtub"
  | "pendant_lamp"
  | "floor_lamp_arc"
  | "table_lamp"
  | "track_light"
  | "rug_rect"
  | "plant_tall"
  | "wall_art";

export interface FurnitureItem {
  id: string;
  catalogId: string;
  archetype: ItemArchetype;
  category: CatalogCategory;
  name: string;
  x: number; // meters
  y: number; // meters
  width: number; // meters
  depth: number; // meters
  height: number; // meters
  elevation: number; // meters above floor
  rotation: number; // degrees
  color: string;
  accentColor?: string;
  material: string;
  sku?: string;
  notes?: string;
  confidence?: number;
}

export interface PlanLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  isDimensionText?: boolean;
}

export type FlagCategory =
  | "missing_wall"
  | "dimension_missing"
  | "uncertain_opening"
  | "illegible_label"
  | "scale_needed";

export interface DetectionFlag {
  id: string;
  severity: "warning" | "info";
  category: FlagCategory;
  message: string;
  x?: number; // meters
  y?: number; // meters
  resolved?: boolean;
}

export interface UnderlayImage {
  name: string;
  dataUrl: string;
  mimeType: string;
  naturalWidth: number;
  naturalHeight: number;
  worldWidth: number; // meters
  worldHeight: number; // meters
  offsetX: number; // meters (top-left X in world)
  offsetY: number; // meters (top-left Y in world)
  opacity: number; // 0..1
  visible: boolean;
  scaleCalibrated: boolean;
}

export type LightingMood = "daylight" | "golden" | "evening" | "studio";

export interface Project {
  id: string;
  name: string;
  client: string;
  revision: string;
  updatedAt: string;
  units: UnitSystem;
  defaultWallHeight: number; // meters
  defaultWallThickness: number; // meters
  floorMaterial: FloorMaterial;
  ceilingVisible: boolean;
  lightingMood: LightingMood;
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  items: FurnitureItem[];
  labels: PlanLabel[];
  flags: DetectionFlag[];
  underlay: UnderlayImage | null;
}

export type SelectionTarget =
  | { type: "wall"; id: string }
  | { type: "opening"; id: string }
  | { type: "item"; id: string }
  | { type: "room"; id: string }
  | null;

export interface RawDetectionPayload {
  walls: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    thicknessNorm?: number;
    kind?: WallKind;
    confidence?: number;
    note?: string;
  }>;
  doors: Array<{
    wallIndex: number;
    t: number;
    widthNorm: number;
    hinge?: "left" | "right";
    swing?: "in" | "out";
    confidence?: number;
  }>;
  windows: Array<{
    wallIndex: number;
    t: number;
    widthNorm: number;
    confidence?: number;
  }>;
  rooms: Array<{
    name: string;
    cx: number;
    cy: number;
    widthNorm?: number;
    heightNorm?: number;
    confidence?: number;
  }>;
  furniture: Array<{
    type: string;
    label: string;
    cx: number;
    cy: number;
    widthNorm: number;
    depthNorm: number;
    rotationDeg?: number;
    confidence?: number;
  }>;
  labels: Array<{
    text: string;
    cx: number;
    cy: number;
    isDimensionText?: boolean;
  }>;
  flags: Array<{
    severity: "warning" | "info";
    category: FlagCategory;
    message: string;
    cx?: number;
    cy?: number;
  }>;
  summary: string;
}
