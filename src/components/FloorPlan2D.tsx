import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minus, Plus, RotateCw } from "lucide-react";
import {
  DrawTool,
  FurnitureItem,
  Opening,
  Point2D,
  Project,
  SelectionTarget,
  Wall,
} from "../types/studio";
import { CATALOG_ITEMS } from "../data/catalog";
import {
  formatArea,
  formatLength,
  getProjectBounds,
  nextWallLabel,
  projectPointOntoWall,
  snapPoint,
  uid,
  wallAngleRad,
  wallLength,
} from "../utils/geometry";

interface FloorPlan2DProps {
  project: Project;
  selection: SelectionTarget;
  tool: DrawTool;
  onSelect: (sel: SelectionTarget) => void;
  onCommitProject: (updater: (prev: Project) => Project) => void;
  onPreviewProject?: (updater: (prev: Project) => Project) => void;
  onScaleMeasured: (measuredMeters: number) => void;
  onFlagClick?: (flagId: string) => void;
  focusPoint?: Point2D | null;
}

const DEFAULT_PX_PER_M = 64;

export const FloorPlan2D: React.FC<FloorPlan2DProps> = ({
  project,
  selection,
  tool,
  onSelect,
  onCommitProject,
  onScaleMeasured,
  onFlagClick,
  focusPoint,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 80, y: 80 });
  const [cursorWorld, setCursorWorld] = useState<Point2D | null>(null);
  const [snapKind, setSnapKind] = useState<"endpoint" | "midpoint" | "angle" | "grid" | null>(null);

  // Active drawing state
  const [wallAnchor, setWallAnchor] = useState<Point2D | null>(null);
  const [roomStart, setRoomStart] = useState<Point2D | null>(null);
  const [scaleP1, setScaleP1] = useState<Point2D | null>(null);
  const [measureP1, setMeasureP1] = useState<Point2D | null>(null);
  const [measureP2, setMeasureP2] = useState<Point2D | null>(null);

  // Dragging state
  const dragRef = useRef<
    | null
    | { mode: "pan"; startX: number; startY: number; origPanX: number; origPanY: number }
    | { mode: "item"; itemId: string; offsetX: number; offsetY: number; snapshot: Project }
    | { mode: "rotate"; itemId: string; cx: number; cy: number; snapshot: Project }
    | {
        mode: "endpoint";
        origX: number;
        origY: number;
        attached: Array<{ wallId: string; end: 1 | 2 }>;
        snapshot: Project;
      }
  >(null);

  const [spaceDown, setSpaceDown] = useState(false);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        setSize({ width: Math.max(200, e.contentRect.width), height: Math.max(200, e.contentRect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Keyboard handlers (Esc cancels active chain, Space enables pan)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")) {
        return;
      }
      if (e.code === "Escape") {
        setWallAnchor(null);
        setRoomStart(null);
        setScaleP1(null);
        setMeasureP1(null);
        setMeasureP2(null);
      } else if (e.code === "Space") {
        setSpaceDown(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Reset active chains on tool change
  useEffect(() => {
    setWallAnchor(null);
    setRoomStart(null);
    setScaleP1(null);
    if (tool !== "measure") {
      setMeasureP1(null);
      setMeasureP2(null);
    }
  }, [tool]);

  const fitView = useCallback(() => {
    const b = getProjectBounds(project);
    const padPx = 76;
    const zx = (size.width - padPx * 2) / (b.width * DEFAULT_PX_PER_M);
    const zy = (size.height - padPx * 2) / (b.height * DEFAULT_PX_PER_M);
    const nextZoom = Math.max(0.25, Math.min(2.6, Math.min(zx, zy)));
    const pxPerM = DEFAULT_PX_PER_M * nextZoom;
    setZoom(nextZoom);
    setPan({
      x: size.width / 2 - b.cx * pxPerM,
      y: size.height / 2 - b.cy * pxPerM,
    });
  }, [project, size.height, size.width]);

  // Fit on initial mount once size is measured
  const didInitialFit = useRef(false);
  useEffect(() => {
    if (!didInitialFit.current && size.width > 240 && size.height > 240) {
      didInitialFit.current = true;
      fitView();
    }
  }, [fitView, size.height, size.width]);

  // Center on focusPoint (e.g. clicking a detection flag)
  useEffect(() => {
    if (!focusPoint) return;
    const pxPerM = DEFAULT_PX_PER_M * zoom;
    setPan({
      x: size.width / 2 - focusPoint.x * pxPerM,
      y: size.height / 2 - focusPoint.y * pxPerM,
    });
  }, [focusPoint, size.height, size.width, zoom]);

  const pxPerM = DEFAULT_PX_PER_M * zoom;

  const clientToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - pan.x) / pxPerM,
        y: (sy - pan.y) / pxPerM,
      };
    },
    [pan.x, pan.y, pxPerM]
  );

  // Closest wall preview when placing door/window
  const openingPreview = useMemo(() => {
    if ((tool !== "door" && tool !== "window") || !cursorWorld) return null;
    let best: { wall: Wall; t: number; point: Point2D; dist: number } | null = null;
    for (const w of project.walls) {
      const proj = projectPointOntoWall(cursorWorld, w);
      if (proj.dist < 0.7 && (!best || proj.dist < best.dist)) {
        best = { wall: w, t: Math.max(0.08, Math.min(0.92, proj.t)), point: proj.point, dist: proj.dist };
      }
    }
    return best;
  }, [cursorWorld, project.walls, tool]);

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.max(0.2, Math.min(4.5, zoom * factor));
    const wx = (mx - pan.x) / (DEFAULT_PX_PER_M * zoom);
    const wy = (my - pan.y) / (DEFAULT_PX_PER_M * zoom);
    setZoom(nextZoom);
    setPan({
      x: mx - wx * DEFAULT_PX_PER_M * nextZoom,
      y: my - wy * DEFAULT_PX_PER_M * nextZoom,
    });
  };

  const handlePointerDownSvg = (e: React.PointerEvent<SVGSVGElement>) => {
    // Middle click, right click, or spacebar drag = pan
    if (e.button === 1 || e.button === 2 || spaceDown) {
      e.preventDefault();
      dragRef.current = {
        mode: "pan",
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;

    const raw = clientToWorld(e.clientX, e.clientY);
    const snapped = snapPoint(raw, project.walls, tool === "wall" ? wallAnchor : null, 0.1, 0.28);

    if (tool === "select") {
      onSelect(null);
      return;
    }

    if (tool === "wall") {
      if (!wallAnchor) {
        setWallAnchor(snapped.point);
      } else {
        const len = Math.hypot(snapped.point.x - wallAnchor.x, snapped.point.y - wallAnchor.y);
        if (len > 0.12) {
          onCommitProject((prev) => {
            const newWall: Wall = {
              id: uid("w"),
              label: nextWallLabel(prev.walls),
              x1: wallAnchor.x,
              y1: wallAnchor.y,
              x2: snapped.point.x,
              y2: snapped.point.y,
              thickness: prev.defaultWallThickness,
              height: prev.defaultWallHeight,
              kind: "interior",
              color: "#EFECE6",
              finish: "matte_plaster",
              materialNote: "",
              lightingNote: "",
              furnitureNote: "",
              approvalStatus: "Draft",
            };
            return { ...prev, updatedAt: new Date().toISOString(), walls: [...prev.walls, newWall] };
          });
          setWallAnchor(snapped.point);
        }
      }
      return;
    }

    if (tool === "room") {
      setRoomStart(snapped.point);
      return;
    }

    if ((tool === "door" || tool === "window") && openingPreview) {
      const { wall, t } = openingPreview;
      const wLen = wallLength(wall);
      const defaultW = tool === "door" ? 0.9 : Math.min(1.6, Math.max(0.8, wLen * 0.4));
      const newOpening: Opening = {
        id: uid("o"),
        wallId: wall.id,
        type: tool,
        t,
        width: Math.min(defaultW, Math.max(0.5, wLen - 0.16)),
        height: tool === "door" ? 2.15 : 1.4,
        sillHeight: tool === "door" ? 0 : 0.85,
        hinge: "left",
        swing: "in",
        frameColor: "#26282A",
      };
      onCommitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        openings: [...prev.openings, newOpening],
      }));
      onSelect({ type: "opening", id: newOpening.id });
      return;
    }

    if (tool === "scale") {
      if (!scaleP1) {
        setScaleP1(raw);
      } else {
        const dist = Math.hypot(raw.x - scaleP1.x, raw.y - scaleP1.y);
        setScaleP1(null);
        if (dist > 0.05) {
          onScaleMeasured(dist);
        }
      }
      return;
    }

    if (tool === "measure") {
      if (!measureP1 || measureP2) {
        setMeasureP1(snapped.point);
        setMeasureP2(null);
      } else {
        setMeasureP2(snapped.point);
      }
    }
  };

  // Local transient drag overrides so dragging is 60fps without flooding undo history
  const [endpointPreview, setEndpointPreview] = useState<{
    origX: number;
    origY: number;
    x: number;
    y: number;
    attached: Array<{ wallId: string; end: 1 | 2 }>;
  } | null>(null);
  const [itemPreview, setItemPreview] = useState<{ id: string; x: number; y: number; rotation: number } | null>(null);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = clientToWorld(e.clientX, e.clientY);
    const activeDrag = dragRef.current;

    if (activeDrag?.mode === "pan") {
      setPan({
        x: activeDrag.origPanX + (e.clientX - activeDrag.startX),
        y: activeDrag.origPanY + (e.clientY - activeDrag.startY),
      });
      return;
    }

    if (activeDrag?.mode === "endpoint") {
      const otherWalls = project.walls.filter(
        (w) => !activeDrag.attached.some((a) => a.wallId === w.id)
      );
      const snapped = snapPoint(raw, otherWalls, null, 0.05, 0.24);
      setSnapKind(snapped.snappedTo);
      setCursorWorld(snapped.point);
      setEndpointPreview({
        origX: activeDrag.origX,
        origY: activeDrag.origY,
        x: snapped.point.x,
        y: snapped.point.y,
        attached: activeDrag.attached,
      });
      return;
    }

    if (activeDrag?.mode === "item") {
      const nx = Math.round((raw.x - activeDrag.offsetX) / 0.05) * 0.05;
      const ny = Math.round((raw.y - activeDrag.offsetY) / 0.05) * 0.05;
      const orig = project.items.find((i) => i.id === activeDrag.itemId);
      setItemPreview({ id: activeDrag.itemId, x: nx, y: ny, rotation: orig?.rotation ?? 0 });
      return;
    }

    if (activeDrag?.mode === "rotate") {
      const ang = (Math.atan2(raw.y - activeDrag.cy, raw.x - activeDrag.cx) * 180) / Math.PI + 90;
      const snappedDeg = e.shiftKey ? Math.round(ang / 15) * 15 : Math.round(ang);
      const orig = project.items.find((i) => i.id === activeDrag.itemId);
      if (orig) {
        setItemPreview({ id: activeDrag.itemId, x: orig.x, y: orig.y, rotation: snappedDeg });
      }
      return;
    }

    const snapped = snapPoint(raw, project.walls, tool === "wall" ? wallAnchor : null, 0.1, 0.28);
    setCursorWorld(tool === "scale" ? raw : snapped.point);
    setSnapKind(tool === "scale" ? null : snapped.snappedTo);
  };

  const handlePointerUp = () => {
    const activeDrag = dragRef.current;

    if (tool === "room" && roomStart && cursorWorld) {
      const minX = Math.min(roomStart.x, cursorWorld.x);
      const maxX = Math.max(roomStart.x, cursorWorld.x);
      const minY = Math.min(roomStart.y, cursorWorld.y);
      const maxY = Math.max(roomStart.y, cursorWorld.y);
      if (maxX - minX > 0.6 && maxY - minY > 0.6) {
        onCommitProject((prev) => {
          const baseWalls = [...prev.walls];
          const mkWall = (x1: number, y1: number, x2: number, y2: number): Wall => {
            const w: Wall = {
              id: uid("w"),
              label: nextWallLabel(baseWalls),
              x1,
              y1,
              x2,
              y2,
              thickness: prev.defaultWallThickness,
              height: prev.defaultWallHeight,
              kind: "interior",
              color: "#EFECE6",
              finish: "matte_plaster",
              materialNote: "",
              lightingNote: "",
              furnitureNote: "",
              approvalStatus: "Draft",
            };
            baseWalls.push(w);
            return w;
          };
          mkWall(minX, minY, maxX, minY);
          mkWall(maxX, minY, maxX, maxY);
          mkWall(maxX, maxY, minX, maxY);
          mkWall(minX, maxY, minX, minY);
          const room = {
            id: uid("r"),
            name: `Room ${prev.rooms.length + 1}`,
            cx: (minX + maxX) / 2,
            y: (minY + maxY) / 2,
            width: maxX - minX,
            depth: maxY - minY,
          };
          return { ...prev, updatedAt: new Date().toISOString(), walls: baseWalls, rooms: [...prev.rooms, room] };
        });
      }
      setRoomStart(null);
    }

    if (activeDrag?.mode === "endpoint" && endpointPreview) {
      const { x, y, attached } = endpointPreview;
      onCommitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        walls: prev.walls.map((w) => {
          const hit = attached.find((a) => a.wallId === w.id);
          if (!hit) return w;
          return hit.end === 1 ? { ...w, x1: x, y1: y } : { ...w, x2: x, y2: y };
        }),
      }));
      setEndpointPreview(null);
    }

    if ((activeDrag?.mode === "item" || activeDrag?.mode === "rotate") && itemPreview) {
      const snapItem = itemPreview;
      onCommitProject((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        items: prev.items.map((it) =>
          it.id === snapItem.id ? { ...it, x: snapItem.x, y: snapItem.y, rotation: snapItem.rotation } : it
        ),
      }));
      setItemPreview(null);
    }

    dragRef.current = null;
  };

  // Drag & drop from Design Sidebar catalog
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const catalogId = e.dataTransfer.getData("application/x-interior-studio-item");
    if (!catalogId) return;
    const def = CATALOG_ITEMS.find((c) => c.id === catalogId);
    if (!def) return;
    const world = clientToWorld(e.clientX, e.clientY);
    const newItem: FurnitureItem = {
      id: uid("item"),
      catalogId: def.id,
      archetype: def.archetype,
      category: def.category,
      name: def.name,
      x: Math.round(world.x * 20) / 20,
      y: Math.round(world.y * 20) / 20,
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

  // Compute displayed walls (with live endpoint preview)
  const displayWalls = useMemo(() => {
    if (!endpointPreview) return project.walls;
    return project.walls.map((w) => {
      const hit = endpointPreview.attached.find((a) => a.wallId === w.id);
      if (!hit) return w;
      return hit.end === 1
        ? { ...w, x1: endpointPreview.x, y1: endpointPreview.y }
        : { ...w, x2: endpointPreview.x, y2: endpointPreview.y };
    });
  }, [endpointPreview, project.walls]);

  // Unique shared vertex handles for selected wall or select mode
  const selectedWall =
    selection?.type === "wall" ? displayWalls.find((w) => w.id === selection.id) || null : null;

  const startEndpointDrag = (e: React.PointerEvent, x: number, y: number) => {
    e.stopPropagation();
    const attached: Array<{ wallId: string; end: 1 | 2 }> = [];
    for (const w of project.walls) {
      if (Math.hypot(w.x1 - x, w.y1 - y) < 0.08) attached.push({ wallId: w.id, end: 1 });
      if (Math.hypot(w.x2 - x, w.y2 - y) < 0.08) attached.push({ wallId: w.id, end: 2 });
    }
    dragRef.current = { mode: "endpoint", origX: x, origY: y, attached, snapshot: project };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const toSx = (x: number) => pan.x + x * pxPerM;
  const toSy = (y: number) => pan.y + y * pxPerM;

  // Grid spacing
  const gridStepM = zoom < 0.45 ? 2 : 1;
  const gridPx = gridStepM * pxPerM;
  const offsetX = ((pan.x % gridPx) + gridPx) % gridPx;
  const offsetY = ((pan.y % gridPx) + gridPx) % gridPx;

  const cursorStyle = spaceDown
    ? "grab"
    : tool === "select"
    ? "default"
    : tool === "wall" || tool === "room" || tool === "scale" || tool === "measure"
    ? "crosshair"
    : "pointer";

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="relative w-full h-full overflow-hidden bg-[#F7F7F5] select-none"
    >
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        className="block w-full h-full touch-none"
        style={{ cursor: cursorStyle }}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={handleWheel}
        onPointerDown={handlePointerDownSvg}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={() => {
          if (tool === "wall") setWallAnchor(null);
        }}
      >
        <defs>
          <pattern
            id="studioGridMinor"
            width={gridPx / 2}
            height={gridPx / 2}
            x={offsetX}
            y={offsetY}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${gridPx / 2} 0 L 0 0 0 ${gridPx / 2}`}
              fill="none"
              stroke="#ECECE8"
              strokeWidth="1"
            />
          </pattern>
          <pattern
            id="studioGridMajor"
            width={gridPx}
            height={gridPx}
            x={offsetX}
            y={offsetY}
            patternUnits="userSpaceOnUse"
          >
            <rect width={gridPx} height={gridPx} fill="url(#studioGridMinor)" />
            <path
              d={`M ${gridPx} 0 L 0 0 0 ${gridPx}`}
              fill="none"
              stroke="#E1E2DD"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect width={size.width} height={size.height} fill="url(#studioGridMajor)" />

        {/* Uploaded Underlay Floor Plan */}
        {project.underlay?.visible && (
          <image
            href={project.underlay.dataUrl}
            x={toSx(project.underlay.offsetX)}
            y={toSy(project.underlay.offsetY)}
            width={project.underlay.worldWidth * pxPerM}
            height={project.underlay.worldHeight * pxPerM}
            opacity={project.underlay.opacity}
            preserveAspectRatio="none"
            pointerEvents="none"
          />
        )}

        {/* Rooms */}
        {project.rooms.map((room) => {
          const isSel = selection?.type === "room" && selection.id === room.id;
          return (
            <g
              key={room.id}
              onPointerDown={(e) => {
                if (tool === "select" && e.button === 0 && !spaceDown) {
                  e.stopPropagation();
                  onSelect({ type: "room", id: room.id });
                }
              }}
              className={tool === "select" ? "cursor-pointer" : ""}
            >
              <rect
                x={toSx(room.cx - room.width / 2)}
                y={toSy(room.y - room.depth / 2)}
                width={room.width * pxPerM}
                height={room.depth * pxPerM}
                fill={project.underlay?.visible ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.58)"}
                stroke={isSel ? "#2F5D50" : "transparent"}
                strokeWidth={isSel ? 1.5 : 0}
                strokeDasharray="4 4"
              />
              <text
                x={toSx(room.cx)}
                y={toSy(room.y) - 4}
                textAnchor="middle"
                fontSize={10}
                fontWeight={600}
                letterSpacing="0.06em"
                fill="#5A5F65"
                className="pointer-events-none"
              >
                {room.name.toUpperCase()}
              </text>
              <text
                x={toSx(room.cx)}
                y={toSy(room.y) + 10}
                textAnchor="middle"
                fontSize={9}
                fill="#7B8188"
                className="pointer-events-none font-mono tabular-nums"
              >
                {formatArea(room.width * room.depth, project.units)}
              </text>
            </g>
          );
        })}

        {/* Furniture Items (rugs first so seating renders above) */}
        {[...project.items]
          .sort((a, b) => (a.archetype === "rug_rect" ? -1 : b.archetype === "rug_rect" ? 1 : 0))
          .map((item) => {
            const p = itemPreview?.id === item.id ? itemPreview : item;
            const cx = toSx(p.x);
            const cy = toSy(p.y);
            const w = item.width * pxPerM;
            const d = item.depth * pxPerM;
            const isSel = selection?.type === "item" && selection.id === item.id;
            const isRug = item.archetype === "rug_rect";

            return (
              <g
                key={item.id}
                transform={`translate(${cx} ${cy}) rotate(${p.rotation})`}
                onPointerDown={(e) => {
                  if (tool === "select" && e.button === 0 && !spaceDown) {
                    e.stopPropagation();
                    onSelect({ type: "item", id: item.id });
                    const world = clientToWorld(e.clientX, e.clientY);
                    dragRef.current = {
                      mode: "item",
                      itemId: item.id,
                      offsetX: world.x - item.x,
                      offsetY: world.y - item.y,
                      snapshot: project,
                    };
                    svgRef.current?.setPointerCapture(e.pointerId);
                  }
                }}
                className={tool === "select" ? "cursor-move" : ""}
              >
                <rect
                  x={-w / 2}
                  y={-d / 2}
                  width={w}
                  height={d}
                  rx={item.archetype === "bathtub" || item.archetype === "toilet" ? 8 : 2}
                  fill={isRug ? item.color : "#FFFFFF"}
                  fillOpacity={isRug ? 0.36 : 0.94}
                  stroke={isSel ? "#2F5D50" : isRug ? "#9EA39C" : "#6F7479"}
                  strokeWidth={isSel ? 2 : 1}
                />
                {/* Subtle orientation line on seating/appliances */}
                {!isRug && (
                  <line
                    x1={-w * 0.32}
                    y1={-d / 2 + 4}
                    x2={w * 0.32}
                    y2={-d / 2 + 4}
                    stroke={isSel ? "#2F5D50" : item.color}
                    strokeWidth={2.5}
                    strokeOpacity={0.7}
                  />
                )}
                {/* Color dot / plant canopy */}
                {item.archetype === "plant_tall" && (
                  <circle cx={0} cy={0} r={Math.min(w, d) * 0.36} fill={item.color} fillOpacity={0.6} />
                )}
                {!isRug && w > 34 && d > 18 && (
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fontSize={Math.max(7.5, Math.min(9.5, w / 9))}
                    fill="#34383C"
                    className="pointer-events-none"
                  >
                    {item.name.length > 14 ? `${item.name.slice(0, 12)}…` : item.name}
                  </text>
                )}

                {/* Rotation handle when selected */}
                {isSel && (
                  <g
                    transform={`translate(0 ${-d / 2 - 20})`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragRef.current = {
                        mode: "rotate",
                        itemId: item.id,
                        cx: p.x,
                        cy: p.y,
                        snapshot: project,
                      };
                      svgRef.current?.setPointerCapture(e.pointerId);
                    }}
                    className="cursor-grab"
                  >
                    <line x1={0} y1={20} x2={0} y2={0} stroke="#2F5D50" strokeWidth={1.2} />
                    <circle cx={0} cy={0} r={7} fill="#FFFFFF" stroke="#2F5D50" strokeWidth={1.5} />
                  </g>
                )}
              </g>
            );
          })}

        {/* Walls */}
        {displayWalls.map((w) => {
          const isSel = selection?.type === "wall" && selection.id === w.id;
          const x1 = toSx(w.x1);
          const y1 = toSy(w.y1);
          const x2 = toSx(w.x2);
          const y2 = toSy(w.y2);
          const strokeW = Math.max(5, w.thickness * pxPerM);
          const len = wallLength(w);
          const angle = wallAngleRad(w);
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const lx = mx - Math.sin(angle) * (strokeW / 2 + 16);
          const ly = my + Math.cos(angle) * (strokeW / 2 + 16);
          const strokeColor = isSel
            ? "#2F5D50"
            : w.kind === "uncertain" || w.flagged
            ? "#B45309"
            : "#1A1C1E";

          return (
            <g
              key={w.id}
              onPointerDown={(e) => {
                if (tool === "select" && e.button === 0 && !spaceDown) {
                  e.stopPropagation();
                  onSelect({ type: "wall", id: w.id });
                }
              }}
              className={tool === "select" ? "cursor-pointer" : ""}
            >
              {/* Invisible wide hit target */}
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={Math.max(18, strokeW + 10)} />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={strokeColor}
                strokeWidth={strokeW}
                strokeLinecap="square"
                strokeDasharray={w.kind === "uncertain" ? "8 5" : undefined}
              />
              {/* Interior color accent stripe */}
              {!isSel && (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={w.color}
                  strokeWidth={Math.max(1.5, strokeW - 4)}
                  strokeLinecap="square"
                  strokeOpacity={0.38}
                />
              )}
              {/* Label + live dimension */}
              <g className="pointer-events-none">
                <rect x={lx - 26} y={ly - 10} width={52} height={20} rx={2} fill="rgba(255,255,255,0.88)" />
                <text
                  x={lx}
                  y={ly - 1}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={700}
                  fill={isSel ? "#2F5D50" : "#1A1C1E"}
                  className="font-mono"
                >
                  {w.label}
                </text>
                <text
                  x={lx}
                  y={ly + 8}
                  textAnchor="middle"
                  fontSize={8}
                  fill="#5F6368"
                  className="font-mono tabular-nums"
                >
                  {formatLength(len, project.units)}
                </text>
              </g>
            </g>
          );
        })}

        {/* Openings (Doors & Windows) */}
        {project.openings.map((o) => {
          const wall = displayWalls.find((w) => w.id === o.wallId);
          if (!wall) return null;
          const isSel = selection?.type === "opening" && selection.id === o.id;
          const angle = wallAngleRad(wall);
          const deg = (angle * 180) / Math.PI;
          const ox = toSx(wall.x1 + (wall.x2 - wall.x1) * o.t);
          const oy = toSy(wall.y1 + (wall.y2 - wall.y1) * o.t);
          const ow = o.width * pxPerM;
          const ot = Math.max(7, wall.thickness * pxPerM + 2);

          return (
            <g
              key={o.id}
              transform={`translate(${ox} ${oy}) rotate(${deg})`}
              onPointerDown={(e) => {
                if (tool === "select" && e.button === 0 && !spaceDown) {
                  e.stopPropagation();
                  onSelect({ type: "opening", id: o.id });
                }
              }}
              className={tool === "select" ? "cursor-pointer" : ""}
            >
              {o.type === "window" ? (
                <>
                  <rect
                    x={-ow / 2}
                    y={-ot / 2}
                    width={ow}
                    height={ot}
                    fill="#E3F0F4"
                    stroke={isSel ? "#2F5D50" : "#3E6B78"}
                    strokeWidth={isSel ? 2 : 1.2}
                  />
                  <line x1={-ow / 2} y1={0} x2={ow / 2} y2={0} stroke="#3E6B78" strokeWidth={1.2} />
                </>
              ) : (
                (() => {
                  const signX = o.hinge === "right" ? -1 : 1;
                  const signY = o.swing === "out" ? -1 : 1;
                  const hx = (-ow / 2) * signX;
                  const arcEndX = hx + ow * signX;
                  const arcEndY = ow * signY;
                  return (
                    <>
                      <rect x={-ow / 2} y={-ot / 2} width={ow} height={ot} fill="#F7F7F5" />
                      <line
                        x1={hx}
                        y1={0}
                        x2={hx}
                        y2={arcEndY}
                        stroke={isSel ? "#2F5D50" : "#1A1C1E"}
                        strokeWidth={isSel ? 2.4 : 1.8}
                      />
                      <path
                        d={`M ${arcEndX} 0 A ${ow} ${ow} 0 0 ${signX * signY > 0 ? 1 : 0} ${hx} ${arcEndY}`}
                        fill="none"
                        stroke={isSel ? "#2F5D50" : "#6B7075"}
                        strokeWidth={1}
                        strokeDasharray="3 3"
                      />
                    </>
                  );
                })()
              )}
            </g>
          );
        })}

        {/* Endpoint drag handles for selected wall */}
        {selectedWall && tool === "select" && (
          <>
            <circle
              cx={toSx(selectedWall.x1)}
              cy={toSy(selectedWall.y1)}
              r={7}
              fill="#FFFFFF"
              stroke="#2F5D50"
              strokeWidth={2}
              className="cursor-grab"
              onPointerDown={(e) => startEndpointDrag(e, selectedWall.x1, selectedWall.y1)}
            />
            <circle
              cx={toSx(selectedWall.x2)}
              cy={toSy(selectedWall.y2)}
              r={7}
              fill="#FFFFFF"
              stroke="#2F5D50"
              strokeWidth={2}
              className="cursor-grab"
              onPointerDown={(e) => startEndpointDrag(e, selectedWall.x2, selectedWall.y2)}
            />
          </>
        )}

        {/* Detected verbatim labels */}
        {project.labels.map((lbl) => (
          <text
            key={lbl.id}
            x={toSx(lbl.x)}
            y={toSy(lbl.y)}
            textAnchor="middle"
            fontSize={lbl.isDimensionText ? 9 : 9.5}
            fill={lbl.isDimensionText ? "#686D73" : "#2F5D50"}
            className="pointer-events-none font-mono tabular-nums"
          >
            {lbl.text}
          </text>
        ))}

        {/* Detection Flags Overlay */}
        {project.flags
          .filter((f) => !f.resolved && f.x !== undefined && f.y !== undefined)
          .map((flag) => (
            <g
              key={flag.id}
              transform={`translate(${toSx(flag.x!)} ${toSy(flag.y!)})`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onFlagClick?.(flag.id);
              }}
              className="cursor-pointer"
            >
              <circle cx={0} cy={0} r={10} fill="#FEF3C7" stroke="#B45309" strokeWidth={1.6} />
              <text x={0} y={3.5} textAnchor="middle" fontSize={11} fontWeight={700} fill="#92400E">
                !
              </text>
            </g>
          ))}

        {/* Active Wall Draw Preview */}
        {tool === "wall" && wallAnchor && cursorWorld && (
          <g className="pointer-events-none">
            <line
              x1={toSx(wallAnchor.x)}
              y1={toSy(wallAnchor.y)}
              x2={toSx(cursorWorld.x)}
              y2={toSy(cursorWorld.y)}
              stroke="#2F5D50"
              strokeWidth={Math.max(4, project.defaultWallThickness * pxPerM)}
              strokeDasharray="6 4"
              strokeOpacity={0.75}
            />
            <rect
              x={(toSx(wallAnchor.x) + toSx(cursorWorld.x)) / 2 - 28}
              y={(toSy(wallAnchor.y) + toSy(cursorWorld.y)) / 2 - 22}
              width={56}
              height={16}
              rx={2}
              fill="#1A1C1E"
            />
            <text
              x={(toSx(wallAnchor.x) + toSx(cursorWorld.x)) / 2}
              y={(toSy(wallAnchor.y) + toSy(cursorWorld.y)) / 2 - 11}
              textAnchor="middle"
              fontSize={9}
              fill="#FFFFFF"
              className="font-mono tabular-nums"
            >
              {formatLength(Math.hypot(cursorWorld.x - wallAnchor.x, cursorWorld.y - wallAnchor.y), project.units)}
            </text>
          </g>
        )}

        {/* Active Room Drag Preview */}
        {tool === "room" && roomStart && cursorWorld && (
          <g className="pointer-events-none">
            <rect
              x={toSx(Math.min(roomStart.x, cursorWorld.x))}
              y={toSy(Math.min(roomStart.y, cursorWorld.y))}
              width={Math.abs(cursorWorld.x - roomStart.x) * pxPerM}
              height={Math.abs(cursorWorld.y - roomStart.y) * pxPerM}
              fill="rgba(47,93,80,0.08)"
              stroke="#2F5D50"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
            <text
              x={toSx((roomStart.x + cursorWorld.x) / 2)}
              y={toSy((roomStart.y + cursorWorld.y) / 2)}
              textAnchor="middle"
              fontSize={10}
              fontWeight={600}
              fill="#2F5D50"
              className="font-mono tabular-nums"
            >
              {formatLength(Math.abs(cursorWorld.x - roomStart.x), project.units)} ×{" "}
              {formatLength(Math.abs(cursorWorld.y - roomStart.y), project.units)}
            </text>
          </g>
        )}

        {/* Opening Placement Preview */}
        {openingPreview && (
          <circle
            cx={toSx(openingPreview.point.x)}
            cy={toSy(openingPreview.point.y)}
            r={8}
            fill="rgba(47,93,80,0.22)"
            stroke="#2F5D50"
            strokeWidth={2}
            className="pointer-events-none"
          />
        )}

        {/* Scale Calibration Line */}
        {tool === "scale" && scaleP1 && cursorWorld && (
          <g className="pointer-events-none">
            <line
              x1={toSx(scaleP1.x)}
              y1={toSy(scaleP1.y)}
              x2={toSx(cursorWorld.x)}
              y2={toSy(cursorWorld.y)}
              stroke="#B45309"
              strokeWidth={2}
              strokeDasharray="5 3"
            />
            <circle cx={toSx(scaleP1.x)} cy={toSy(scaleP1.y)} r={5} fill="#B45309" />
            <circle cx={toSx(cursorWorld.x)} cy={toSy(cursorWorld.y)} r={5} fill="#B45309" />
          </g>
        )}

        {/* Measure Tape */}
        {tool === "measure" && measureP1 && (measureP2 || cursorWorld) && (() => {
          const end = measureP2 || cursorWorld!;
          const dist = Math.hypot(end.x - measureP1.x, end.y - measureP1.y);
          return (
            <g className="pointer-events-none">
              <line
                x1={toSx(measureP1.x)}
                y1={toSy(measureP1.y)}
                x2={toSx(end.x)}
                y2={toSy(end.y)}
                stroke="#2F5D50"
                strokeWidth={1.8}
                strokeDasharray="4 3"
              />
              <circle cx={toSx(measureP1.x)} cy={toSy(measureP1.y)} r={4} fill="#2F5D50" />
              <circle cx={toSx(end.x)} cy={toSy(end.y)} r={4} fill="#2F5D50" />
              <rect
                x={(toSx(measureP1.x) + toSx(end.x)) / 2 - 28}
                y={(toSy(measureP1.y) + toSy(end.y)) / 2 - 20}
                width={56}
                height={16}
                rx={2}
                fill="#2F5D50"
              />
              <text
                x={(toSx(measureP1.x) + toSx(end.x)) / 2}
                y={(toSy(measureP1.y) + toSy(end.y)) / 2 - 9}
                textAnchor="middle"
                fontSize={9}
                fill="#FFFFFF"
                className="font-mono tabular-nums"
              >
                {formatLength(dist, project.units)}
              </text>
            </g>
          );
        })()}

        {/* Snap Cursor Reticle */}
        {cursorWorld && tool !== "select" && (
          <g transform={`translate(${toSx(cursorWorld.x)} ${toSy(cursorWorld.y)})`} className="pointer-events-none">
            <circle
              r={snapKind === "endpoint" ? 6 : snapKind === "midpoint" ? 5 : 3.5}
              fill="none"
              stroke={snapKind === "endpoint" || snapKind === "midpoint" ? "#2F5D50" : "#5F6368"}
              strokeWidth={1.5}
            />
          </g>
        )}
      </svg>

      {/* Tool instruction strip (only when a drawing tool is active) */}
      {tool !== "select" && (
        <div className="pointer-events-none absolute top-3 left-3 bg-white/95 border border-[#E2E4E1] px-2.5 py-1 text-[11px] text-[#1A1C1E] shadow-xs">
          {tool === "wall" &&
            (wallAnchor ? "Click next corner · Double-click or Esc to finish" : "Click start corner to draw a wall")}
          {tool === "room" && "Drag diagonally to create a 4-wall room"}
          {tool === "door" && "Click on any wall to insert a door"}
          {tool === "window" && "Click on any wall to insert a window"}
          {tool === "scale" &&
            (scaleP1 ? "Click the second point of the known length" : "Click the first point of a known wall length")}
          {tool === "measure" && "Click two points to measure distance"}
        </div>
      )}

      {/* Selected item quick rotate hint */}
      {selection?.type === "item" && tool === "select" && (
        <button
          type="button"
          onClick={() =>
            onCommitProject((prev) => ({
              ...prev,
              updatedAt: new Date().toISOString(),
              items: prev.items.map((it) =>
                it.id === selection.id ? { ...it, rotation: (it.rotation + 90) % 360 } : it
              ),
            }))
          }
          className="absolute bottom-3 left-3 flex items-center gap-1.5 bg-white border border-[#E2E4E1] px-2.5 py-1.5 text-[11px] font-medium text-[#1A1C1E] hover:bg-[#F2F2EF] cursor-pointer whitespace-nowrap shrink-0"
        >
          <RotateCw className="w-3.5 h-3.5 text-[#2F5D50]" />
          Rotate 90°
        </button>
      )}

      {/* Zoom / Fit Controls */}
      <div className="absolute bottom-3 right-3 flex items-center bg-white border border-[#E2E4E1] divide-x divide-[#E2E4E1]">
        <button
          type="button"
          title="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.25, z * 0.85))}
          className="p-1.5 text-[#4A4E53] hover:bg-[#F2F2EF] cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="px-2 text-[10px] font-mono tabular-nums text-[#5F6368]">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          title="Zoom in"
          onClick={() => setZoom((z) => Math.min(4.5, z * 1.18))}
          className="p-1.5 text-[#4A4E53] hover:bg-[#F2F2EF] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          title="Fit floor plan to view"
          onClick={fitView}
          className="p-1.5 text-[#4A4E53] hover:bg-[#F2F2EF] cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
