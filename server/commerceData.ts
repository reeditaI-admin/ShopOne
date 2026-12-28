/**
 * SERVER-ONLY catalog initialization & confidential supplier cost records.
 * NEVER import this file from anything under src/ so vendor costs and margins
 * never ship in browser bundles.
 */

export interface ServerProductSeed {
  id: string;
  sku: string;
  name: string;
  category: "furniture" | "kitchen" | "bathroom" | "lighting" | "decor";
  archetype: string;
  priceInr: number;
  stockQty: number;
  reorderLevel: number;
  warrantyMonths: number;
  deliveryDays: number;
  widthM: number;
  depthM: number;
  heightM: number;
  material: string;
  description: string;
  imageUrl: string;
  customizable: boolean;
  available: boolean;
}

export interface ServerVendorCostSeed {
  productId: string;
  vendorId: string;
  vendorName: string;
  supplierCostInr: number;
  marginPercent: number;
  leadTimeDays: number;
  moq: number;
}

export const SERVER_PRODUCT_SEED: ServerProductSeed[] = [
  {
    id: "prod-sofa-japandi-3",
    sku: "EO-SOF-101",
    name: "Koto 3-Seater Linen Sofa",
    category: "furniture",
    archetype: "sofa_3seat",
    priceInr: 42500,
    stockQty: 14,
    reorderLevel: 5,
    warrantyMonths: 36,
    deliveryDays: 10,
    widthM: 2.2,
    depthM: 0.94,
    heightM: 0.78,
    material: "Warm bouclé linen & solid oak plinth",
    description: "Low-profile 3-seater with removable linen covers and kiln-dried oak base.",
    imageUrl: "/assets/aistudio/pexels-rachel-claire-4846450_7447ac32.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-sofa-sectional-l",
    sku: "EO-SOF-102",
    name: "Sora Modular L-Shape Sofa",
    category: "furniture",
    archetype: "sofa_sectional",
    priceInr: 68900,
    stockQty: 6,
    reorderLevel: 4,
    warrantyMonths: 60,
    deliveryDays: 14,
    widthM: 2.7,
    depthM: 1.75,
    heightM: 0.78,
    material: "Performance weave & smoked ash legs",
    description: "Family-friendly stain-resistant modular sectional with reversible chaise.",
    imageUrl: "/assets/aistudio/pexels-artbovich-6198662_443548a8.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-sofa-compact-3",
    sku: "EO-SOF-103",
    name: "Vero Compact 3-Seater Sofa",
    category: "furniture",
    archetype: "sofa_3seat",
    priceInr: 34900,
    stockQty: 3,
    reorderLevel: 5,
    warrantyMonths: 24,
    deliveryDays: 7,
    widthM: 2.0,
    depthM: 0.88,
    heightM: 0.79,
    material: "Cotton-linen blend & matte walnut feet",
    description: "Budget-smart 3-seater tailored for city apartments with crisp tailored arms.",
    imageUrl: "/assets/aistudio/pexels-perqued-9757618__3__c18aa3a0.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-armchair-terra",
    sku: "EO-CHR-201",
    name: "Nori Lounge Armchair",
    category: "furniture",
    archetype: "armchair",
    priceInr: 18500,
    stockQty: 19,
    reorderLevel: 6,
    warrantyMonths: 24,
    deliveryDays: 6,
    widthM: 0.82,
    depthM: 0.84,
    heightM: 0.76,
    material: "Textured weave & powder-coated steel",
    description: "Sculptural reading chair with wide supportive seat and matte black frame.",
    imageUrl: "/assets/aistudio/Non_ai_4_a934fe3a.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-coffee-walnut",
    sku: "EO-TBL-301",
    name: "Mina Nested Coffee Table",
    category: "furniture",
    archetype: "coffee_table",
    priceInr: 16800,
    stockQty: 22,
    reorderLevel: 6,
    warrantyMonths: 36,
    deliveryDays: 5,
    widthM: 1.25,
    depthM: 0.78,
    heightM: 0.36,
    material: "Walnut veneer & honed travertine top",
    description: "Rounded architectural coffee table pairing warm timber with stone slab.",
    imageUrl: "/assets/aistudio/pexels-alef-morais-336305364-41389836_6d1826a3.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-dining-oak",
    sku: "EO-DIN-401",
    name: "Aalto Solid Oak Dining Table",
    category: "furniture",
    archetype: "dining_table",
    priceInr: 48000,
    stockQty: 4,
    reorderLevel: 4,
    warrantyMonths: 60,
    deliveryDays: 12,
    widthM: 1.85,
    depthM: 0.92,
    heightM: 0.75,
    material: "Solid white oak with chamfered edge",
    description: "Six-seater dining table crafted from FSC-certified white oak planks.",
    imageUrl: "/assets/aistudio/pexels-hello-pipcke-1008732483-20259349_a6193962.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-dining-chair",
    sku: "EO-DIN-402",
    name: "Taro Curved Dining Chair",
    category: "furniture",
    archetype: "dining_chair",
    priceInr: 7900,
    stockQty: 36,
    reorderLevel: 12,
    warrantyMonths: 24,
    deliveryDays: 5,
    widthM: 0.48,
    depthM: 0.52,
    heightM: 0.82,
    material: "Bent ash frame & padded linen seat",
    description: "Ergonomic curved backrest chair designed for long dinners.",
    imageUrl: "/assets/aistudio/pexels-alef-morais-336305364-41389905_e885fa3c.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-bed-queen",
    sku: "EO-BED-501",
    name: "Hana Upholstered Queen Bed",
    category: "furniture",
    archetype: "bed_queen",
    priceInr: 54000,
    stockQty: 7,
    reorderLevel: 3,
    warrantyMonths: 60,
    deliveryDays: 14,
    widthM: 1.72,
    depthM: 2.15,
    heightM: 1.05,
    material: "Soft woven headboard & teakwood slats",
    description: "Low-slung queen bed with cushioned acoustic headboard and quiet slats.",
    imageUrl: "/assets/aistudio/pexels-ahmed-khaled-930559652-20035976_955aef37.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-tv-console",
    sku: "EO-MED-601",
    name: "Kyoto Fluted Walnut TV Console",
    category: "furniture",
    archetype: "tv_console",
    priceInr: 29500,
    stockQty: 2,
    reorderLevel: 4,
    warrantyMonths: 36,
    deliveryDays: 9,
    widthM: 2.1,
    depthM: 0.44,
    heightM: 0.52,
    material: "Fluted walnut veneer & cable management",
    description: "Concealed media unit with soft-close fluted doors and brushed brass pulls.",
    imageUrl: "/assets/aistudio/Non_ai_5_4e65a486.jpg",
    customizable: true,
    available: true,
  },
  {
    id: "prod-pendant-linen",
    sku: "EO-LGT-701",
    name: "Luma Pleated Pendant Lamp",
    category: "lighting",
    archetype: "pendant_lamp",
    priceInr: 8900,
    stockQty: 25,
    reorderLevel: 8,
    warrantyMonths: 18,
    deliveryDays: 4,
    widthM: 0.52,
    depthM: 0.52,
    heightM: 0.34,
    material: "Rice-paper textile & antique brass rod",
    description: "Diffused 2700K–3000K pendant fixture ideal over dining tables and lounges.",
    imageUrl: "/assets/aistudio/pexels-miff-ibra-387362143-32704161_326e4e8a.jpg",
    customizable: false,
    available: true,
  },
];

export const SERVER_VENDOR_COSTS_SEED: ServerVendorCostSeed[] = [
  { productId: "prod-sofa-japandi-3", vendorId: "vendor-kora-living", vendorName: "Kora Living Workshops", supplierCostInr: 26800, marginPercent: 37, leadTimeDays: 7, moq: 2 },
  { productId: "prod-sofa-sectional-l", vendorId: "vendor-kora-living", vendorName: "Kora Living Workshops", supplierCostInr: 44200, marginPercent: 36, leadTimeDays: 11, moq: 1 },
  { productId: "prod-sofa-compact-3", vendorId: "vendor-deccan-craft", vendorName: "Deccan Craft Seating", supplierCostInr: 21500, marginPercent: 38, leadTimeDays: 5, moq: 3 },
  { productId: "prod-armchair-terra", vendorId: "vendor-deccan-craft", vendorName: "Deccan Craft Seating", supplierCostInr: 10900, marginPercent: 41, leadTimeDays: 4, moq: 4 },
  { productId: "prod-coffee-walnut", vendorId: "vendor-timber-co", vendorName: "Solis Timber Co.", supplierCostInr: 9800, marginPercent: 42, leadTimeDays: 4, moq: 3 },
  { productId: "prod-dining-oak", vendorId: "vendor-timber-co", vendorName: "Solis Timber Co.", supplierCostInr: 30400, marginPercent: 37, leadTimeDays: 10, moq: 1 },
  { productId: "prod-dining-chair", vendorId: "vendor-timber-co", vendorName: "Solis Timber Co.", supplierCostInr: 4700, marginPercent: 40, leadTimeDays: 4, moq: 6 },
  { productId: "prod-bed-queen", vendorId: "vendor-kora-living", vendorName: "Kora Living Workshops", supplierCostInr: 34500, marginPercent: 36, leadTimeDays: 10, moq: 1 },
  { productId: "prod-tv-console", vendorId: "vendor-timber-co", vendorName: "Solis Timber Co.", supplierCostInr: 18200, marginPercent: 38, leadTimeDays: 7, moq: 2 },
  { productId: "prod-pendant-linen", vendorId: "vendor-atelier-light", vendorName: "Atelier Light House", supplierCostInr: 4900, marginPercent: 45, leadTimeDays: 3, moq: 5 },
];
