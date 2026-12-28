import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Box,
  DoorOpen,
  FolderOpen,
  HelpCircle,
  MousePointer2,
  PanelLeft,
  PencilRuler,
  Redo2,
  RotateCcw,
  Ruler,
  ShoppingCart,
  Sparkles,
  Square,
  Undo2,
  User as UserIcon,
} from "lucide-react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  DetectionFlag,
  DrawTool,
  FloorMaterial,
  FurnitureItem,
  ItemArchetype,
  LightingMood,
  MaterialFinish,
  Opening,
  Point2D,
  Project,
  RawDetectionPayload,
  SelectionTarget,
  ViewMode,
  Wall,
  WorkspaceSplit,
} from "./types/studio";
import { CATALOG_ITEMS, ColorPalette, InspirationPhoto, LAYOUT_PRESETS, PresetKey } from "./data/catalog";
import { createSampleApartment } from "./data/sampleApartment";
import {
  displayInputToMeters,
  formatLength,
  getProjectBounds,
  nextWallLabel,
  scaleProjectFromKnownLength,
  uid,
  wallLength,
} from "./utils/geometry";
import { loadFloorPlanFile } from "./utils/pdfHelper";
import {
  downloadDataUrl,
  exportDxf,
  exportFurnitureCsv,
  exportPdfSheet,
  exportPlanPng,
  exportProjectJson,
  exportSvg,
  parseProjectJson,
} from "./utils/exports";
import { FloorPlan2D } from "./components/FloorPlan2D";
import { Viewport3D, Viewport3DHandle } from "./components/Viewport3D";
import { DesignSidebar, LeftTab } from "./components/DesignSidebar";
import { InspectorPanel, RightTab } from "./components/InspectorPanel";
import { ChatCli, DetectedPlanProposal } from "./components/ChatCli";
import {
  applyOperationsToProject,
  buildCompactProjectContext,
  buildDetectedProjectPatch,
} from "./utils/applyOperations";
import type { DesignOperation } from "./types/operations";
import { auth, authFetch, googleProvider, testConnection } from "./lib/firebase";
import { AccountModal } from "./components/AuthGate";
import { COMMERCE_CATALOG } from "./data/commerceCatalog";
import {
  createOrderRecord,
  createQuoteRecord,
  createTicketRecord,
  ensureUserProfile,
  loadMyOrders,
  loadMyQuotes,
  loadMyTickets,
  loadOpsOrders,
  loadOpsProjects,
  loadProducts,
  loadVendorCosts,
  syncCartToFirestore,
  updateQuoteStatus,
} from "./services/platformStore";
import type {
  CartLineItem,
  OrderRecord,
  ProductItem,
  QuoteRecord,
  TicketRecord,
  TicketType,
  UserProfile,
  VendorCostRecord,
} from "./types/platform";
import { isStaffRole } from "./types/platform";

const STORAGE_KEY = "interior_studio_project_v1";

function loadInitialProject(): Project {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Project;
      if (parsed && Array.isArray(parsed.walls) && Array.isArray(parsed.items)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return createSampleApartment();
}

export default function App() {
  const [project, setProject] = useState<Project>(loadInitialProject);
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);

  const [appMode, setAppMode] = useState<"chat" | "studio">("chat");
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [workspaceSplit, setWorkspaceSplit] = useState<WorkspaceSplit>("split");
  const [tool, setTool] = useState<DrawTool>("select");
  const [viewMode, setViewMode] = useState<ViewMode>("orbit");
  const [leftTab, setLeftTab] = useState<LeftTab>("import");
  const [rightTab, setRightTab] = useState<RightTab>("inspector");

  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detectSummary, setDetectSummary] = useState<string | null>(null);

  const [restyling, setRestyling] = useState(false);
  const [restyleError, setRestyleError] = useState<string | null>(null);
  const [restyleSummary, setRestyleSummary] = useState<string | null>(null);

  const [promptModal, setPromptModal] = useState<{
    loading: boolean;
    prompt: string;
    customDirection: string;
    snapshotUrl: string | null;
    error: string | null;
  } | null>(null);

  const [scaleModal, setScaleModal] = useState<{
    measuredMeters: number;
    label: string;
    inputValue: string;
  } | null>(null);

  const [focusPoint, setFocusPoint] = useState<Point2D | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "local-no-img">("saved");
  const [toast, setToast] = useState<string | null>(null);

  // Firebase Auth & Commerce state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<"customer" | "internal">("customer");
  const [catalog, setCatalog] = useState<ProductItem[]>(COMMERCE_CATALOG);
  const [vendorCosts, setVendorCosts] = useState<VendorCostRecord[]>([]);
  const [cart, setCart] = useState<CartLineItem[]>([]);
  const [budgetInr, setBudgetInr] = useState<number>(150000);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [quotes, setQuotes] = useState<QuoteRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [opsOrders, setOpsOrders] = useState<OrderRecord[]>([]);
  const [opsProjects, setOpsProjects] = useState<
    Array<{ id: string; name: string; budgetInr: number; committedInr: number; status: string }>
  >([]);
  const [cartTrigger, setCartTrigger] = useState<{ id: number; text: string } | null>(null);

  const viewport3DRef = useRef<Viewport3DHandle>(null);
  const openJsonRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const refreshSignedInData = useCallback(async (u: User) => {
    const profile = await ensureUserProfile(u);
    setUserProfile(profile);
    const [prods, myOrders, myQuotes, myTickets] = await Promise.all([
      loadProducts(),
      loadMyOrders(u.uid),
      loadMyQuotes(u.uid),
      loadMyTickets(u.uid),
    ]);
    setCatalog(prods);
    setOrders(myOrders);
    setQuotes(myQuotes);
    setTickets(myTickets);
    if (isStaffRole(profile.role)) {
      const [vc, allOpsOrders, allOpsProjects] = await Promise.all([
        loadVendorCosts(profile.role, profile.vendorId),
        loadOpsOrders(profile.role, profile.vendorId),
        loadOpsProjects(profile.role),
      ]);
      setVendorCosts(vc);
      setOpsOrders(allOpsOrders);
      setOpsProjects(allOpsProjects);
    } else {
      setVendorCosts([]);
      setOpsOrders([]);
      setOpsProjects([]);
      setWorkspaceMode("customer");
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
      if (u) {
        void testConnection();
        void refreshSignedInData(u).catch((err) => {
          console.error("Failed loading account data:", err);
        });
      } else {
        setUserProfile(null);
        setVendorCosts([]);
        setOrders([]);
        setQuotes([]);
        setTickets([]);
        setOpsOrders([]);
        setOpsProjects([]);
        setWorkspaceMode("customer");
        setCatalog(COMMERCE_CATALOG);
      }
    });
    return () => unsub();
  }, [refreshSignedInData]);

  // Debounced cart sync for signed-in users
  useEffect(() => {
    if (!authUser) return;
    const t = setTimeout(() => {
      void syncCartToFirestore(authUser.uid, budgetInr, cart, project.id).catch(() => {});
    }, 1000);
    return () => clearTimeout(t);
  }, [authUser, budgetInr, cart, project.id]);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast("Signed in with Google.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Sign-in cancelled.");
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setAccountOpen(false);
    showToast("Signed out.");
  };

  const handleAddToCart = useCallback(
    (product: ProductItem, color: string, qty = 1) => {
      setCart((prev) => {
        const existing = prev.find((i) => i.productId === product.id);
        if (existing) {
          return prev.map((i) =>
            i.productId === product.id
              ? { ...i, qty: Math.min(product.stockQty || 50, i.qty + qty), color }
              : i
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            sku: product.sku,
            name: product.name,
            archetype: product.archetype,
            qty: Math.max(1, qty),
            unitPriceInr: product.priceInr,
            color,
            material: product.material,
            imageUrl: product.imageUrl,
            warrantyMonths: product.warrantyMonths,
          },
        ];
      });
    },
    []
  );

  const commitProject = useCallback((updater: (prev: Project) => Project) => {
    setProject((prev) => {
      const next = updater(prev);
      setPast((h) => [...h.slice(-39), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  const handlePlaceIn3D = useCallback(
    (product: ProductItem, color: string) => {
      const b = getProjectBounds(project);
      const offset = (project.items.length % 5) * 0.3 - 0.6;
      const newItem: FurnitureItem = {
        id: uid("item"),
        catalogId: product.id,
        archetype: product.archetype,
        category: product.category,
        name: product.name,
        x: b.cx + offset,
        y: b.cy + offset,
        width: product.widthM,
        depth: product.depthM,
        height: product.heightM,
        elevation: 0,
        rotation: 0,
        color,
        accentColor: "#3B312B",
        material: product.material,
        sku: product.sku,
      };
      commitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        items: [...prev.items, newItem],
      }));
      setSelection({ type: "item", id: newItem.id });
      showToast(`Placed ${product.name} in 3D room (Undo to revert).`);
    },
    [commitProject, project, showToast]
  );

  const handleUpdateCartQty = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.productId === productId ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  }, []);

  const handleRemoveFromCart = useCallback((productId: string) => {
    setCart((prev) => prev.filter((i) => i.productId !== productId));
  }, []);

  const handleCreateQuote = useCallback(async (): Promise<QuoteRecord> => {
    if (!authUser) throw new Error("Please sign in with Google first.");
    const quote = await createQuoteRecord({
      ownerId: authUser.uid,
      projectId: project.id,
      title: `${project.name} Quotation`,
      items: cart,
    });
    setQuotes((prev) => [quote, ...prev]);
    return quote;
  }, [authUser, cart, project.id, project.name]);

  const handlePlaceOrder = useCallback(async (): Promise<OrderRecord> => {
    if (!authUser) throw new Error("Please sign in with Google first.");
    const order = await createOrderRecord({
      ownerId: authUser.uid,
      projectId: project.id,
      items: cart,
    });
    setOrders((prev) => [order, ...prev]);
    setCart([]);
    return order;
  }, [authUser, cart, project.id]);

  const handleApproveQuote = useCallback(async (quote: QuoteRecord): Promise<void> => {
    if (quote.status !== "sent") {
      throw new Error("Only quotes marked sent by sales can be approved.");
    }
    await updateQuoteStatus(quote.id, "approved");
    setQuotes((prev) =>
      prev.map((q) => (q.id === quote.id ? { ...q, status: "approved" } : q))
    );
  }, []);

  const handleCreateTicket = useCallback(
    async (params: {
      type: TicketType;
      subject: string;
      description: string;
      orderId?: string;
    }): Promise<TicketRecord> => {
      if (!authUser) throw new Error("Please sign in with Google first.");
      const ticket = await createTicketRecord({
        ownerId: authUser.uid,
        projectId: project.id,
        ...params,
      });
      setTickets((prev) => [ticket, ...prev]);
      return ticket;
    },
    [authUser, project.id]
  );

  const handleLoadOrders = useCallback(async (): Promise<OrderRecord[]> => {
    if (!authUser) return [];
    const loaded = await loadMyOrders(authUser.uid);
    setOrders(loaded);
    return loaded;
  }, [authUser]);

  const handleLoadTickets = useCallback(async (): Promise<TicketRecord[]> => {
    if (!authUser) return [];
    const loaded = await loadMyTickets(authUser.uid);
    setTickets(loaded);
    return loaded;
  }, [authUser]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Autosave to localStorage
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
        setSaveState("saved");
      } catch {
        // Underlay dataUrl may exceed quota — persist geometry/notes without raw image
        try {
          const stripped = { ...project, underlay: null };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(stripped));
          setSaveState("local-no-img");
        } catch {
          // ignore
        }
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [project]);

  const undo = useCallback(() => {
    setPast((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [project, ...f.slice(0, 39)]);
      setProject(previous);
      return h.slice(0, -1);
    });
  }, [project]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((h) => [...h.slice(-39), project]);
      setProject(next);
      return f.slice(1);
    });
  }, [project]);

  // Undo/Redo + Delete keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.key === "Delete" || e.key === "Backspace") && selection) {
        e.preventDefault();
        commitProject((prev) => {
          if (selection.type === "wall") {
            return {
              ...prev,
              updatedAt: new Date().toISOString(),
              walls: prev.walls.filter((w) => w.id !== selection.id),
              openings: prev.openings.filter((o) => o.wallId !== selection.id),
            };
          }
          if (selection.type === "opening") {
            return {
              ...prev,
              updatedAt: new Date().toISOString(),
              openings: prev.openings.filter((o) => o.id !== selection.id),
            };
          }
          if (selection.type === "item") {
            return {
              ...prev,
              updatedAt: new Date().toISOString(),
              items: prev.items.filter((i) => i.id !== selection.id),
            };
          }
          if (selection.type === "room") {
            return {
              ...prev,
              updatedAt: new Date().toISOString(),
              rooms: prev.rooms.filter((r) => r.id !== selection.id),
            };
          }
          return prev;
        });
        setSelection(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commitProject, redo, selection, undo]);

  // IMPORT JPG / PNG / PDF
  const handleUploadFile = async (file: File) => {
    setDetectError(null);
    setDetectSummary(null);
    try {
      const loaded = await loadFloorPlanFile(file);
      const aspect = loaded.width / Math.max(1, loaded.height);
      const worldW = aspect >= 1 ? 12 : Number((12 * aspect).toFixed(2));
      const worldH = aspect >= 1 ? Number((12 / aspect).toFixed(2)) : 12;

      commitProject((prev) => ({
        ...prev,
        name: file.name.replace(/\.[^.]+$/, ""),
        updatedAt: new Date().toISOString(),
        walls: [],
        openings: [],
        rooms: [],
        items: [],
        labels: [],
        flags: [
          {
            id: uid("flag"),
            severity: "warning",
            category: "scale_needed",
            message: "Floor plan uploaded without a calibrated scale. Run detection or pick 2 points with a known length.",
            x: worldW / 2,
            y: worldH / 2,
          },
        ],
        underlay: {
          name: loaded.name,
          dataUrl: loaded.dataUrl,
          mimeType: loaded.mimeType,
          naturalWidth: loaded.width,
          naturalHeight: loaded.height,
          worldWidth: worldW,
          worldHeight: worldH,
          offsetX: 0,
          offsetY: 0,
          opacity: 0.72,
          visible: true,
          scaleCalibrated: false,
        },
      }));
      setSelection(null);
      setWorkspaceSplit("2d");
      showToast(`Loaded "${loaded.name}" — ready to detect or trace.`);
    } catch (err) {
      setDetectError(err instanceof Error ? err.message : "Could not load file.");
    }
  };

  // DETECT with Gemini (/api/detect-plan)
  const handleDetectPlan = async () => {
    if (!project.underlay) return;
    setDetecting(true);
    setDetectError(null);
    setDetectSummary(null);

    try {
      const resp = await authFetch("/api/detect-plan", {
        method: "POST",
        body: JSON.stringify({
          imageDataUrl: project.underlay.dataUrl,
          mimeType: project.underlay.mimeType,
        }),
      });
      const json = (await resp.json()) as { detection?: RawDetectionPayload; error?: string };
      if (!resp.ok || !json.detection) {
        throw new Error(json.error || "Detection failed.");
      }

      const d = json.detection;
      const patch = buildDetectedProjectPatch(
        d,
        project.underlay,
        project.defaultWallThickness,
        project.defaultWallHeight
      );

      commitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        ...patch,
      }));

      setDetectSummary(
        d.summary ||
          `Detected ${patch.walls.length} walls, ${patch.openings.length} openings, ${patch.rooms.length} rooms, and ${patch.items.length} items.`
      );
      setWorkspaceSplit("split");
      setTool("select");
      showToast(
        `Detected ${patch.walls.length} walls & ${patch.openings.length} openings. Verify flags & set scale.`
      );
    } catch (err) {
      setDetectError(err instanceof Error ? err.message : "Could not analyze floor plan.");
    } finally {
      setDetecting(false);
    }
  };

  // Apply Scale Calibration
  const handleConfirmScale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scaleModal) return;
    const rawVal = Number(scaleModal.inputValue);
    if (!Number.isFinite(rawVal) || rawVal <= 0) return;
    const targetMeters = displayInputToMeters(rawVal, project.units);
    commitProject((prev) => scaleProjectFromKnownLength(prev, scaleModal.measuredMeters, targetMeters));
    setScaleModal(null);
    setTool("select");
    showToast(`Scale calibrated to ${formatLength(targetMeters, project.units)}.`);
  };

  const handleAddCatalogItem = (catalogId: string) => {
    const def = CATALOG_ITEMS.find((c) => c.id === catalogId);
    if (!def) return;
    const b = getProjectBounds(project);
    const offset = (project.items.length % 5) * 0.28 - 0.56;
    const newItem: FurnitureItem = {
      id: uid("item"),
      catalogId: def.id,
      archetype: def.archetype,
      category: def.category,
      name: def.name,
      x: b.cx + offset,
      y: b.cy + offset,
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
    commitProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      items: [...prev.items, newItem],
    }));
    setSelection({ type: "item", id: newItem.id });
    showToast(`Added ${def.name}`);
  };

  const handleApplyPreset = (key: PresetKey) => {
    if (key === "residential") {
      commitProject(() => createSampleApartment());
      setSelection(null);
      showToast("Loaded Residential Apartment preset.");
      return;
    }
    const preset = LAYOUT_PRESETS.find((p) => p.id === key);
    if (!preset) return;
    commitProject((prev) => ({
      ...prev,
      ...preset.build(prev),
      id: uid("proj"),
      updatedAt: new Date().toISOString(),
    }));
    setSelection(null);
    showToast(`Loaded ${preset.name} preset.`);
  };

  const handleApplyWallColor = (hex: string, scope: "selected" | "all") => {
    commitProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      walls: prev.walls.map((w) =>
        scope === "all" || (selection?.type === "wall" && w.id === selection.id)
          ? { ...w, color: hex }
          : w
      ),
    }));
  };

  const handleApplyWallFinish = (finish: MaterialFinish, scope: "selected" | "all") => {
    commitProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      walls: prev.walls.map((w) =>
        scope === "all" || (selection?.type === "wall" && w.id === selection.id)
          ? { ...w, finish }
          : w
      ),
    }));
  };

  const handleApplyPalette = (palette: ColorPalette) => {
    commitProject((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      floorMaterial: palette.floorMaterial,
      walls: prev.walls.map((w, idx) =>
        idx === 3 || (selection?.type === "wall" && w.id === selection.id)
          ? { ...w, color: palette.accentWall, finish: palette.accentFinish }
          : { ...w, color: palette.primaryWall, finish: palette.primaryFinish }
      ),
    }));
    showToast(`Applied "${palette.name}" palette.`);
  };

  const handleApplyFloorMaterial = (floorMaterial: FloorMaterial) => {
    commitProject((prev) => ({ ...prev, updatedAt: new Date().toISOString(), floorMaterial }));
  };

  const applyRestyleRequest = async (payload: {
    stylePrompt?: string;
    referenceImageDataUrl?: string;
    mimeType?: string;
  }) => {
    setRestyling(true);
    setRestyleError(null);
    setRestyleSummary(null);
    try {
      const resp = await authFetch("/api/restyle-design", {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          walls: project.walls.map((w) => ({
            id: w.id,
            label: w.label,
            kind: w.kind,
            finish: w.finish,
            color: w.color,
          })),
          items: project.items.map((i) => ({
            id: i.id,
            name: i.name,
            category: i.category,
            archetype: i.archetype,
            color: i.color,
            material: i.material,
          })),
        }),
      });
      const json = (await resp.json()) as {
        restyle?: {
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
        };
        error?: string;
      };
      if (!resp.ok || !json.restyle) {
        throw new Error(json.error || "Could not restyle room.");
      }
      const r = json.restyle;
      const isHex = (c?: string) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);
      const wallMap = new Map(r.wallUpdates.map((u) => [u.id, u]));
      const itemMap = new Map(r.itemUpdates.map((u) => [u.id, u]));

      commitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        floorMaterial: r.floorMaterial || prev.floorMaterial,
        lightingMood: r.lightingMood || prev.lightingMood,
        walls: prev.walls.map((w) => {
          const upd = wallMap.get(w.id);
          if (!upd) return w;
          return {
            ...w,
            color: isHex(upd.color) ? upd.color : w.color,
            finish: upd.finish || w.finish,
            materialNote: upd.materialNote || w.materialNote,
            lightingNote: upd.lightingNote || w.lightingNote,
          };
        }),
        items: prev.items.map((i) => {
          const upd = itemMap.get(i.id);
          if (!upd) return i;
          return {
            ...i,
            color: isHex(upd.color) ? upd.color : i.color,
            accentColor: isHex(upd.accentColor) ? upd.accentColor : i.accentColor,
            material: upd.material || i.material,
          };
        }),
      }));

      setRestyleSummary(r.summary);
      showToast("Restyled colors, finishes & lighting (geometry unchanged).");
    } catch (err) {
      setRestyleError(err instanceof Error ? err.message : "Failed to restyle room.");
    } finally {
      setRestyling(false);
    }
  };

  const handleRestyleFromPhoto = async (photo: InspirationPhoto) => {
    try {
      const res = await fetch(photo.src);
      if (!res.ok) throw new Error("Could not load reference photo.");
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read reference photo."));
        reader.readAsDataURL(blob);
      });
      await applyRestyleRequest({
        stylePrompt: photo.prompt,
        referenceImageDataUrl: dataUrl,
        mimeType: photo.mimeType,
      });
    } catch (err) {
      setRestyleError(err instanceof Error ? err.message : "Could not load inspiration photo.");
    }
  };

  const handleRestyleFromFile = async (file: File, note: string) => {
    try {
      const loaded = await loadFloorPlanFile(file);
      await applyRestyleRequest({
        stylePrompt: note.trim() || "Extract the colors, finishes, wood tones, and lighting mood from this photo.",
        referenceImageDataUrl: loaded.dataUrl,
        mimeType: loaded.mimeType,
      });
    } catch (err) {
      setRestyleError(err instanceof Error ? err.message : "Could not read uploaded photo.");
    }
  };

  const handleRestyleFromPrompt = async (prompt: string) => {
    await applyRestyleRequest({ stylePrompt: prompt });
  };

  const generateRenderPrompt = async (customDirection = "") => {
    const snapshotUrl = viewport3DRef.current?.capturePng() || promptModal?.snapshotUrl || null;
    setPromptModal({ loading: true, prompt: "", customDirection, snapshotUrl, error: null });
    try {
      const resp = await authFetch("/api/render-prompt", {
        method: "POST",
        body: JSON.stringify({
          projectName: project.name,
          viewMode,
          floorMaterial: project.floorMaterial,
          lightingMood: project.lightingMood,
          wallHeight: project.defaultWallHeight,
          customDirection,
          walls: project.walls.map((w) => ({
            label: w.label,
            finish: w.finish,
            color: w.color,
            materialNote: w.materialNote,
            lightingNote: w.lightingNote,
          })),
          items: project.items.map((i) => ({
            name: i.name,
            category: i.category,
            color: i.color,
            material: i.material,
          })),
        }),
      });
      const json = (await resp.json()) as { prompt?: string; error?: string };
      if (!resp.ok || !json.prompt) {
        setPromptModal({
          loading: false,
          prompt: "",
          customDirection,
          snapshotUrl,
          error: json.error || "Could not generate render prompt.",
        });
        return;
      }
      setPromptModal({
        loading: false,
        prompt: json.prompt,
        customDirection,
        snapshotUrl,
        error: null,
      });
    } catch (err) {
      setPromptModal({
        loading: false,
        prompt: "",
        customDirection,
        snapshotUrl,
        error: err instanceof Error ? err.message : "Could not generate render prompt.",
      });
    }
  };

  const handleExportAction = async (
    kind: "png2d" | "png3d" | "pdf" | "svg" | "dxf" | "glb" | "csv" | "json" | "prompt"
  ) => {
    try {
      if (kind === "prompt") {
        await generateRenderPrompt("");
        return;
      }
      if (kind === "png2d") {
        await exportPlanPng(project);
        showToast("Exported 2D floor plan PNG.");
      } else if (kind === "png3d") {
        const dataUrl = viewport3DRef.current?.capturePng();
        if (!dataUrl) throw new Error("Switch to Split or 3D view to capture a 3D PNG.");
        downloadDataUrl(dataUrl, `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-3d.png`);
        showToast("Exported 3D camera view PNG.");
      } else if (kind === "pdf") {
        const snap = viewport3DRef.current?.capturePng() || null;
        exportPdfSheet(project, snap);
        showToast("Exported architectural PDF sheet.");
      } else if (kind === "svg") {
        exportSvg(project);
        showToast("Exported SVG vector floor plan.");
      } else if (kind === "dxf") {
        exportDxf(project);
        showToast("Exported CAD DXF file.");
      } else if (kind === "glb") {
        if (!viewport3DRef.current) throw new Error("Open 3D or Split view to export GLB.");
        await viewport3DRef.current.exportGlb();
        showToast("Exported binary GLB 3D model.");
      } else if (kind === "csv") {
        exportFurnitureCsv(project);
        showToast("Exported furniture schedule CSV.");
      } else if (kind === "json") {
        exportProjectJson(project);
        showToast("Saved project JSON file.");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Export failed.");
    }
  };

  const handleImportJson = async (file: File) => {
    try {
      const loaded = await parseProjectJson(file);
      commitProject(() => loaded);
      setSelection(null);
      showToast(`Opened "${loaded.name}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not open JSON project.");
    }
  };

  const selectedWall =
    selection?.type === "wall" ? project.walls.find((w) => w.id === selection.id) || null : null;

  const DRAW_TOOLS: Array<{ id: DrawTool; label: string; icon: React.ReactNode }> = [
    { id: "select", label: "Select", icon: <MousePointer2 className="w-3.5 h-3.5" /> },
    { id: "wall", label: "Wall", icon: <PencilRuler className="w-3.5 h-3.5" /> },
    { id: "door", label: "Door", icon: <DoorOpen className="w-3.5 h-3.5" /> },
    { id: "window", label: "Window", icon: <Square className="w-3.5 h-3.5" /> },
    { id: "room", label: "Room", icon: <Box className="w-3.5 h-3.5" /> },
    { id: "scale", label: "Scale", icon: <Ruler className="w-3.5 h-3.5" /> },
    { id: "measure", label: "Measure", icon: <PanelLeft className="w-3.5 h-3.5" /> },
  ];

  const VIEW_MODES: Array<{ id: ViewMode; label: string }> = [
    { id: "plan", label: "Plan" },
    { id: "elevation", label: "Elevation" },
    { id: "isometric", label: "Isometric" },
    { id: "orbit", label: "Orbit" },
    { id: "walkthrough", label: "Walkthrough" },
  ];

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#F6F6F4] text-[#1A1C1E]">
      {/* Minimal Studio Top Bar */}
      <header className="h-12 shrink-0 bg-white border-b border-[#E2E4E1] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-display text-[15px] font-semibold tracking-tight text-[#1A1C1E] whitespace-nowrap shrink-0">
            ShopOne
          </span>
          {appMode === "studio" && (
            <>
              <span className="text-[#D2D5D0]">/</span>
              <span className="text-[12px] text-[#5F6368] truncate">{project.name}</span>
              {saveState === "local-no-img" && (
                <span className="text-[10px] text-[#92400E] whitespace-nowrap shrink-0">
                  · geometry saved
                </span>
              )}
            </>
          )}
        </div>

        {/* Center Mode Switch */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center border border-[#E2E4E1] divide-x divide-[#E2E4E1]">
            <button
              type="button"
              onClick={() => setAppMode("chat")}
              className={`px-3 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                appMode === "chat"
                  ? "bg-[#2F5D50] text-white"
                  : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setAppMode("studio")}
              className={`px-3 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                appMode === "studio"
                  ? "bg-[#2F5D50] text-white"
                  : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
              }`}
            >
              Studio
            </button>
          </div>

          {appMode === "studio" && (
            <div className="flex items-center border border-[#E2E4E1] divide-x divide-[#E2E4E1]">
              {(
                [
                  ["2d", "2D Plan"],
                  ["split", "Split"],
                  ["3d", "3D View"],
                ] as Array<[WorkspaceSplit, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setWorkspaceSplit(id)}
                  className={`px-3 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    workspaceSplit === id
                      ? "bg-[#1A1C1E] text-white"
                      : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Utilities */}
        <div className={`flex items-center gap-2 shrink-0 ${appMode === "chat" ? "invisible pointer-events-none" : ""}`}>
          <div className="flex items-center border border-[#E2E4E1] divide-x divide-[#E2E4E1]">
            <button
              type="button"
              title="Undo (Ctrl/Cmd+Z)"
              disabled={past.length === 0}
              onClick={undo}
              className="p-1.5 text-[#4A4E53] hover:bg-[#F4F4F1] disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Redo (Ctrl/Cmd+Shift+Z)"
              disabled={future.length === 0}
              onClick={redo}
              className="p-1.5 text-[#4A4E53] hover:bg-[#F4F4F1] disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            title="Toggle metric / imperial units"
            onClick={() =>
              commitProject((prev) => ({
                ...prev,
                units: prev.units === "metric" ? "imperial" : "metric",
              }))
            }
            className="border border-[#E2E4E1] hover:bg-[#F4F4F1] px-2.5 py-1 text-[11px] font-mono text-[#1A1C1E] cursor-pointer whitespace-nowrap shrink-0"
          >
            {project.units === "metric" ? "m / mm" : "ft / in"}
          </button>

          <input
            ref={openJsonRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleImportJson(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            title="Open text prompt & render window"
            onClick={() => {
              const snapshotUrl = viewport3DRef.current?.capturePng() || null;
              setPromptModal({
                loading: false,
                prompt: "",
                customDirection: "",
                snapshotUrl,
                error: null,
              });
            }}
            className="flex items-center gap-1.5 bg-[#2F5D50] hover:bg-[#264C41] text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Style & Prompt
          </button>

          <button
            type="button"
            title="How to use ShopOne"
            onClick={() => setShowGuide(true)}
            className="flex items-center gap-1 border border-[#E2E4E1] hover:bg-[#F4F4F1] px-2 py-1 text-[11px] font-medium text-[#4A4E53] cursor-pointer whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Guide
          </button>

          <button
            type="button"
            title="Open saved JSON project"
            onClick={() => openJsonRef.current?.click()}
            className="flex items-center gap-1.5 border border-[#E2E4E1] hover:bg-[#F4F4F1] px-2.5 py-1 text-[11px] font-medium text-[#1A1C1E] cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#2F5D50]" />
            Open
          </button>
        </div>

        {/* Always-visible Cart & Account Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            title="Open cart in chat"
            onClick={() => {
              setAppMode("chat");
              setCartTrigger({ id: Date.now(), text: "show cart" });
            }}
            className="flex items-center gap-1.5 border border-[#E2E4E1] hover:bg-[#F4F4F1] px-2.5 py-1 text-[11px] font-medium text-[#1A1C1E] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShoppingCart className="w-3.5 h-3.5 text-[#2F5D50]" />
            <span className="font-mono tabular-nums">
              {cart.reduce((s, i) => s + i.qty, 0)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className="flex items-center gap-1.5 border border-[#E2E4E1] hover:bg-[#F4F4F1] px-2.5 py-1 text-[11px] font-medium text-[#1A1C1E] cursor-pointer whitespace-nowrap shrink-0"
          >
            <UserIcon className="w-3.5 h-3.5 text-[#2F5D50]" />
            <span>{authUser ? userProfile?.displayName || "Account" : "Sign in"}</span>
          </button>
        </div>
      </header>

      {/* Main Area: Simple Chat CLI or Full Studio */}
      {appMode === "chat" ? (
        <ChatCli
          projectContext={buildCompactProjectContext(project)}
          externalPromptTrigger={cartTrigger}
          commerce={{
            project,
            catalog,
            cart,
            budgetInr,
            role: userProfile?.role || "customer",
            mode: workspaceMode,
            signedIn: Boolean(authUser),
            vendorCosts,
            orders,
            opsOrders,
            opsProjects,
            onAddToCart: handleAddToCart,
            onPlaceIn3D: handlePlaceIn3D,
            onUpdateCartQty: handleUpdateCartQty,
            onRemoveFromCart: handleRemoveFromCart,
            onUpdateBudget: setBudgetInr,
            onCreateQuote: handleCreateQuote,
            onPlaceOrder: handlePlaceOrder,
            onApproveQuote: handleApproveQuote,
            onCreateTicket: handleCreateTicket,
            onLoadOrders: handleLoadOrders,
            onLoadTickets: handleLoadTickets,
            onOpenAccount: () => setAccountOpen(true),
          }}
          onApplyOperations={(ops: DesignOperation[]) => {
            commitProject((prev) => applyOperationsToProject(prev, ops));
            showToast(`Applied ${ops.length} change${ops.length === 1 ? "" : "s"} (Undo to revert).`);
          }}
          onApplyDetectedPlan={(proposal: DetectedPlanProposal) => {
            const aspect =
              proposal.underlay.width / Math.max(1, proposal.underlay.height);
            const worldW = aspect >= 1 ? 12 : Number((12 * aspect).toFixed(2));
            const worldH = aspect >= 1 ? Number((12 / aspect).toFixed(2)) : 12;
            const underlay = {
              name: proposal.underlay.name,
              dataUrl: proposal.underlay.dataUrl,
              mimeType: proposal.underlay.mimeType,
              naturalWidth: proposal.underlay.width,
              naturalHeight: proposal.underlay.height,
              worldWidth: worldW,
              worldHeight: worldH,
              offsetX: 0,
              offsetY: 0,
              opacity: 0.72,
              visible: true,
              scaleCalibrated: false,
            };
            commitProject((prev) => {
              const patch = buildDetectedProjectPatch(
                proposal.detection,
                underlay,
                prev.defaultWallThickness,
                prev.defaultWallHeight
              );
              return {
                ...prev,
                name: proposal.underlay.name.replace(/\.[^.]+$/, ""),
                updatedAt: new Date().toISOString(),
                underlay,
                ...patch,
              };
            });
            setSelection(null);
            setWorkspaceSplit("split");
            setTool("select");
            showToast(
              `Imported "${proposal.underlay.name}" — switch to Studio to review flags & set scale.`
            );
          }}
        />
      ) : (
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <DesignSidebar
          activeTab={leftTab}
          onTabChange={setLeftTab}
          project={project}
          selection={selection}
          detecting={detecting}
          detectError={detectError}
          detectSummary={detectSummary}
          onUploadFile={handleUploadFile}
          onDetectPlan={handleDetectPlan}
          onStartScalePick={() => {
            setWorkspaceSplit((s) => (s === "3d" ? "split" : s));
            setTool("scale");
          }}
          onScaleSelectedWall={() => {
            if (!selectedWall) return;
            const measured = wallLength(selectedWall);
            setScaleModal({
              measuredMeters: measured,
              label: `wall ${selectedWall.label}`,
              inputValue:
                project.units === "imperial"
                  ? (measured * 3.28084).toFixed(2)
                  : measured.toFixed(2),
            });
          }}
          onToggleUnderlayVisible={() =>
            commitProject((prev) =>
              prev.underlay
                ? { ...prev, underlay: { ...prev.underlay, visible: !prev.underlay.visible } }
                : prev
            )
          }
          onUnderlayOpacity={(opacity) =>
            setProject((prev) =>
              prev.underlay ? { ...prev, underlay: { ...prev.underlay, opacity } } : prev
            )
          }
          onFocusFlag={(flag) => {
            if (flag.x !== undefined && flag.y !== undefined) {
              setFocusPoint({ x: flag.x, y: flag.y });
              setWorkspaceSplit((s) => (s === "3d" ? "split" : s));
            }
          }}
          onResolveFlag={(flagId) =>
            commitProject((prev) => ({
              ...prev,
              flags: prev.flags.map((f) => (f.id === flagId ? { ...f, resolved: true } : f)),
            }))
          }
          onLoadSample={() => handleApplyPreset("residential")}
          onAddCatalogItem={handleAddCatalogItem}
          onApplyPreset={handleApplyPreset}
          onApplyWallColor={handleApplyWallColor}
          onApplyWallFinish={handleApplyWallFinish}
          onApplyPalette={handleApplyPalette}
          onApplyFloorMaterial={handleApplyFloorMaterial}
          restyling={restyling}
          restyleSummary={restyleSummary}
          restyleError={restyleError}
          onRestyleFromPhoto={handleRestyleFromPhoto}
          onRestyleFromFile={handleRestyleFromFile}
          onRestyleFromPrompt={handleRestyleFromPrompt}
        />

        {/* Center Viewports */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[#F6F6F4]">
          {/* Context Tool & Camera Bar */}
          <div className="h-9 shrink-0 bg-[#FAFAF8] border-b border-[#E2E4E1] px-3 flex items-center justify-between gap-3 overflow-x-auto">
            <div className="flex items-center gap-0.5 shrink-0">
              {workspaceSplit !== "3d" ? (
                DRAW_TOOLS.map((dt) => (
                  <button
                    key={dt.id}
                    type="button"
                    onClick={() => setTool(dt.id)}
                    className={`flex items-center gap-1 px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      tool === dt.id
                        ? "bg-[#2F5D50] text-white"
                        : "text-[#4A4E53] hover:bg-[#ECEEEB]"
                    }`}
                  >
                    {dt.icon}
                    <span>{dt.label}</span>
                  </button>
                ))
              ) : (
                <span className="text-[11px] text-[#6A6E74]">
                  3D Studio · {project.walls.length} walls · {project.items.length} items
                </span>
              )}
            </div>

            {workspaceSplit !== "2d" && (
              <div className="flex items-center gap-1 shrink-0">
                {VIEW_MODES.map((vm) => (
                  <button
                    key={vm.id}
                    type="button"
                    onClick={() => setViewMode(vm.id)}
                    className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap cursor-pointer border-b-2 transition-colors ${
                      viewMode === vm.id
                        ? "border-[#2F5D50] text-[#1A1C1E]"
                        : "border-transparent text-[#6A6E74] hover:text-[#1A1C1E]"
                    }`}
                  >
                    {vm.label}
                  </button>
                ))}
                <button
                  type="button"
                  title="Reset 3D camera"
                  onClick={() => viewport3DRef.current?.resetCamera()}
                  className="ml-1 p-1 text-[#5F6368] hover:text-[#1A1C1E] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Synced 2D + 3D Split Canvas */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {workspaceSplit !== "3d" && (
              <div
                className={`${
                  workspaceSplit === "split" ? "w-1/2 border-r border-[#E2E4E1]" : "w-full"
                } h-full min-w-0`}
              >
                <FloorPlan2D
                  project={project}
                  selection={selection}
                  tool={tool}
                  onSelect={(sel) => {
                    setSelection(sel);
                    if (sel) setRightTab("inspector");
                  }}
                  onCommitProject={commitProject}
                  onScaleMeasured={(measuredMeters) => {
                    setScaleModal({
                      measuredMeters,
                      label: "measured span",
                      inputValue:
                        project.units === "imperial"
                          ? (measuredMeters * 3.28084).toFixed(2)
                          : measuredMeters.toFixed(2),
                    });
                  }}
                  onFlagClick={(flagId) => {
                    const flag = project.flags.find((f) => f.id === flagId);
                    if (flag) {
                      setLeftTab("import");
                      showToast(flag.message);
                    }
                  }}
                  focusPoint={focusPoint}
                />
              </div>
            )}

            {workspaceSplit !== "2d" && (
              <div
                className={`${workspaceSplit === "split" ? "w-1/2" : "w-full"} h-full min-w-0`}
              >
                <Viewport3D
                  ref={viewport3DRef}
                  project={project}
                  viewMode={viewMode}
                  selection={selection}
                  onSelect={(sel) => {
                    setSelection(sel);
                    if (sel) setRightTab("inspector");
                  }}
                  onCommitProject={commitProject}
                />
              </div>
            )}
          </div>
        </main>

        <InspectorPanel
          activeTab={rightTab}
          onTabChange={setRightTab}
          project={project}
          selection={selection}
          onSelect={setSelection}
          onFrameWallIn3D={(wallId) => {
            setWorkspaceSplit((s) => (s === "2d" ? "split" : s));
            setViewMode("elevation");
            setTimeout(() => viewport3DRef.current?.frameWall(wallId), 40);
          }}
          onUpdateProject={(patch) =>
            commitProject((prev) => ({ ...prev, ...patch, updatedAt: new Date().toISOString() }))
          }
          onApplyWallDefaultsToAll={() => {
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              walls: prev.walls.map((w) => ({
                ...w,
                height: prev.defaultWallHeight,
                thickness: prev.defaultWallThickness,
              })),
            }));
            showToast("Updated height & thickness on all walls.");
          }}
          onUpdateWall={(wallId, patch) =>
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              walls: prev.walls.map((w) => (w.id === wallId ? { ...w, ...patch } : w)),
            }))
          }
          onDeleteWall={(wallId) => {
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              walls: prev.walls.filter((w) => w.id !== wallId),
              openings: prev.openings.filter((o) => o.wallId !== wallId),
            }));
            setSelection(null);
          }}
          onUpdateOpening={(openingId, patch) =>
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              openings: prev.openings.map((o) => (o.id === openingId ? { ...o, ...patch } : o)),
            }))
          }
          onDeleteOpening={(openingId) => {
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              openings: prev.openings.filter((o) => o.id !== openingId),
            }));
            setSelection(null);
          }}
          onUpdateItem={(itemId, patch) =>
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              items: prev.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)),
            }))
          }
          onDuplicateItem={(itemId) => {
            const orig = project.items.find((i) => i.id === itemId);
            if (!orig) return;
            const dup: FurnitureItem = {
              ...orig,
              id: uid("item"),
              name: `${orig.name} Copy`,
              x: orig.x + 0.4,
              y: orig.y + 0.4,
            };
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              items: [...prev.items, dup],
            }));
            setSelection({ type: "item", id: dup.id });
          }}
          onDeleteItem={(itemId) => {
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              items: prev.items.filter((i) => i.id !== itemId),
            }));
            setSelection(null);
          }}
          onUpdateRoom={(roomId, name) =>
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              rooms: prev.rooms.map((r) => (r.id === roomId ? { ...r, name } : r)),
            }))
          }
          onDeleteRoom={(roomId) => {
            commitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              rooms: prev.rooms.filter((r) => r.id !== roomId),
            }));
            setSelection(null);
          }}
          onExportAction={handleExportAction}
          onImportJsonFile={handleImportJson}
        />
      </div>
      )}

      {/* Scale Calibration Modal */}
      {scaleModal && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmScale}
            className="bg-white border border-[#D8DBD6] w-full max-w-sm p-5 space-y-4 shadow-lg"
          >
            <div>
              <h2 className="text-[15px] font-semibold text-[#1A1C1E]">Set Known Scale Length</h2>
              <p className="text-[12px] text-[#5F6368] mt-1">
                Enter the true real-world length of the {scaleModal.label} (currently{" "}
                <span className="font-mono tabular-nums">
                  {formatLength(scaleModal.measuredMeters, project.units)}
                </span>
                ). Every wall, room, and underlay image will rescale proportionally.
              </p>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#4A4E53]">
                Real length ({project.units === "imperial" ? "feet" : "meters"})
              </span>
              <input
                type="number"
                step="0.01"
                min="0.1"
                autoFocus
                value={scaleModal.inputValue}
                onChange={(e) => setScaleModal({ ...scaleModal, inputValue: e.target.value })}
                className="w-full border border-[#C9CDC7] px-3 py-2 text-[14px] font-mono tabular-nums focus:outline-none focus:border-[#2F5D50]"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setScaleModal(null);
                  setTool("select");
                }}
                className="px-3 py-1.5 text-[12px] text-[#4A4E53] border border-[#D8DBD6] hover:bg-[#F5F5F2] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-[12px] font-medium text-white bg-[#2F5D50] hover:bg-[#264C41] cursor-pointer"
              >
                Apply Scale
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Text-to-Image Render Prompt & Style Modal */}
      {promptModal && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
          <div className="bg-white border border-[#D8DBD6] w-full max-w-xl p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[15px] font-semibold text-[#1A1C1E]">
                  Style Input & Text-to-Image Prompt
                </h2>
                <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                  Describe the look you want to restyle your live 3D room or generate a copy-ready text-to-image prompt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPromptModal(null)}
                className="text-[12px] text-[#5F6368] hover:text-[#1A1C1E] cursor-pointer px-2 py-0.5"
              >
                Close
              </button>
            </div>

            {promptModal.snapshotUrl && (
              <div className="border border-[#E2E4E1] bg-[#F6F6F4] overflow-hidden">
                <img
                  src={promptModal.snapshotUrl}
                  alt="Current 3D camera view"
                  className="w-full h-44 object-cover"
                />
              </div>
            )}

            <div className="space-y-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#1A1C1E]">
                  Describe colors, finishes, style, or lighting
                </span>
                <textarea
                  rows={2}
                  autoFocus
                  value={promptModal.customDirection}
                  onChange={(e) =>
                    setPromptModal({ ...promptModal, customDirection: e.target.value })
                  }
                  placeholder="e.g. Warm Japandi oak slats, sage limewash accent wall, cream bouclé sofa, soft golden sunlight"
                  className="w-full border border-[#BFC3BD] p-2.5 text-[12px] text-[#1A1C1E] focus:outline-none focus:border-[#2F5D50]"
                />
              </label>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={restyling || !promptModal.customDirection.trim()}
                  onClick={async () => {
                    const dir = promptModal.customDirection.trim();
                    if (!dir) return;
                    await handleRestyleFromPrompt(dir);
                    // refresh 3D snapshot after restyling
                    setTimeout(() => {
                      const nextSnap = viewport3DRef.current?.capturePng() || null;
                      setPromptModal((cur) => (cur ? { ...cur, snapshotUrl: nextSnap } : cur));
                    }, 180);
                  }}
                  className="px-3.5 py-1.5 text-[12px] font-medium text-white bg-[#2F5D50] hover:bg-[#264C41] disabled:opacity-50 cursor-pointer"
                >
                  {restyling ? "Restyling 3D Room…" : "Apply to Live 3D Room"}
                </button>
                <button
                  type="button"
                  disabled={promptModal.loading}
                  onClick={() => generateRenderPrompt(promptModal.customDirection)}
                  className="px-3.5 py-1.5 text-[12px] font-medium text-[#1A1C1E] border border-[#C9CDC7] hover:bg-[#F5F5F2] disabled:opacity-50 cursor-pointer"
                >
                  {promptModal.loading ? "Drafting Prompt…" : "Generate Text-to-Image Prompt"}
                </button>
              </div>
            </div>

            {promptModal.error && (
              <div className="border border-[#F0D0CA] bg-[#FDF5F3] p-2.5 text-[12px] text-[#8E2A1B]">
                {promptModal.error}
              </div>
            )}

            {promptModal.prompt && (
              <div className="space-y-1.5 pt-2 border-t border-[#ECECE8]">
                <div className="text-[11px] font-medium text-[#4A4E53]">
                  Ready-to-paste text-to-image prompt
                </div>
                <textarea
                  rows={4}
                  value={promptModal.prompt}
                  onChange={(e) => setPromptModal({ ...promptModal, prompt: e.target.value })}
                  className="w-full border border-[#C9CDC7] p-2.5 text-[12px] leading-relaxed text-[#1A1C1E] focus:outline-none focus:border-[#2F5D50]"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              {promptModal.snapshotUrl && (
                <button
                  type="button"
                  onClick={() => {
                    downloadDataUrl(
                      promptModal.snapshotUrl!,
                      `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-3d-ref.png`
                    );
                    showToast("Downloaded 3D reference snapshot.");
                  }}
                  className="px-3 py-1.5 text-[12px] text-[#1A1C1E] border border-[#D8DBD6] hover:bg-[#F5F5F2] cursor-pointer"
                >
                  Download 3D Snapshot PNG
                </button>
              )}
              <button
                type="button"
                disabled={!promptModal.prompt}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(promptModal.prompt);
                    showToast("Copied text-to-image prompt to clipboard.");
                  } catch {
                    showToast("Select the text and copy with Ctrl/Cmd+C.");
                  }
                }}
                className="px-4 py-1.5 text-[12px] font-medium text-[#1A1C1E] border border-[#2F5D50] hover:bg-[#F4F8F6] disabled:opacity-40 cursor-pointer"
              >
                Copy Prompt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Guide Modal */}
      {showGuide && (
        <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
          <div className="bg-white border border-[#D8DBD6] w-full max-w-lg p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#ECECE8] pb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#1A1C1E]">
                  How ShopOne Works
                </h2>
                <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                  A simple 5-step workflow — no coding needed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="text-[12px] text-[#5F6368] hover:text-[#1A1C1E] cursor-pointer px-2 py-0.5"
              >
                Close
              </button>
            </div>

            <div className="space-y-3 text-[12px] text-[#2C3034]">
              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#F0F1EE]">
                <div>
                  <div className="font-semibold text-[#1A1C1E]">1. Upload or draw a floor plan</div>
                  <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                    Upload a JPG, PNG, or PDF and click <strong>Detect with Gemini</strong>, or draw directly with the Wall, Door, Window, and Room tools.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLeftTab("import");
                    setShowGuide(false);
                  }}
                  className="shrink-0 text-[11px] font-medium text-[#2F5D50] border border-[#C9D8D3] px-2 py-1 hover:bg-[#F3F7F5] cursor-pointer"
                >
                  Open Import
                </button>
              </div>

              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#F0F1EE]">
                <div>
                  <div className="font-semibold text-[#1A1C1E]">2. Set one known length for scale</div>
                  <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                    Choose the <strong>Scale</strong> tool, click two ends of a wall you know, and type its real length so every dimension matches reality.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWorkspaceSplit("split");
                    setTool("scale");
                    setShowGuide(false);
                  }}
                  className="shrink-0 text-[11px] font-medium text-[#2F5D50] border border-[#C9D8D3] px-2 py-1 hover:bg-[#F3F7F5] cursor-pointer"
                >
                  Use Scale
                </button>
              </div>

              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#F0F1EE]">
                <div>
                  <div className="font-semibold text-[#1A1C1E]">3. Place furniture & choose presets</div>
                  <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                    Drag sofas, kitchens, bath fixtures, and lights onto either the 2D plan or 3D room. Drag to move, use the handle to rotate, or edit sizes on the right.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLeftTab("library");
                    setShowGuide(false);
                  }}
                  className="shrink-0 text-[11px] font-medium text-[#2F5D50] border border-[#C9D8D3] px-2 py-1 hover:bg-[#F3F7F5] cursor-pointer"
                >
                  Open Library
                </button>
              </div>

              <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-[#F0F1EE]">
                <div>
                  <div className="font-semibold text-[#1A1C1E]">4. Restyle colors, finishes & lighting</div>
                  <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                    Use <strong>Materials</strong> (click an inspiration photo or upload one) or click <strong>Style & Prompt</strong> in the top bar to type your look and copy a render prompt.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLeftTab("materials");
                    setShowGuide(false);
                  }}
                  className="shrink-0 text-[11px] font-medium text-[#2F5D50] border border-[#C9D8D3] px-2 py-1 hover:bg-[#F3F7F5] cursor-pointer"
                >
                  Open Materials
                </button>
              </div>

              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#1A1C1E]">5. Track wall approvals & export</div>
                  <p className="text-[11.5px] text-[#5F6368] mt-0.5">
                    Review notes per wall (L1, L2…) in <strong>Wall Log</strong>, then download PNG, PDF sheet, SVG, DXF, GLB, CSV schedule, or JSON project files in <strong>Export</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRightTab("export");
                    setShowGuide(false);
                  }}
                  className="shrink-0 text-[11px] font-medium text-[#2F5D50] border border-[#C9D8D3] px-2 py-1 hover:bg-[#F3F7F5] cursor-pointer"
                >
                  Open Export
                </button>
              </div>
            </div>

            <div className="text-[11px] text-[#6A6E74] bg-[#F8F8F6] border border-[#ECECE8] px-3 py-2">
              <strong>Shortcuts:</strong> Ctrl/Cmd+Z to undo · Delete to remove selected object · Right-drag or hold Space to pan 2D plan · Drag in 3D to orbit (WASD in Walkthrough).
            </div>
          </div>
        </div>
      )}

      {/* Account & Role / Admin Setup Modal */}
      <AccountModal
        user={authUser}
        profile={userProfile}
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onCatalogSeeded={async () => {
          if (authUser) {
            await refreshSignedInData(authUser);
          }
        }}
        mode={workspaceMode}
        onModeChange={setWorkspaceMode}
      />

      {/* Subtle Toast Notice */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-[#1A1C1E] text-white px-3.5 py-2 text-[12px] shadow-md whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
