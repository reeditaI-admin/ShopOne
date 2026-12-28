import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Home,
  Loader2,
  Ruler,
  ScanLine,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  CatalogCategory,
  DetectionFlag,
  FloorMaterial,
  MaterialFinish,
  Project,
  SelectionTarget,
} from "../types/studio";
import {
  CATALOG_ITEMS,
  ColorPalette,
  DESIGN_PALETTES,
  FLOOR_MATERIALS,
  INSPIRATION_PHOTOS,
  InspirationPhoto,
  LAYOUT_PRESETS,
  PAINT_SWATCHES,
  PresetKey,
  WALL_FINISHES,
} from "../data/catalog";
import { formatLength } from "../utils/geometry";

export type LeftTab = "import" | "library" | "materials";

interface DesignSidebarProps {
  activeTab: LeftTab;
  onTabChange: (tab: LeftTab) => void;
  project: Project;
  selection: SelectionTarget;
  detecting: boolean;
  detectError: string | null;
  detectSummary: string | null;
  onUploadFile: (file: File) => void;
  onDetectPlan: () => void;
  onStartScalePick: () => void;
  onScaleSelectedWall: () => void;
  onToggleUnderlayVisible: () => void;
  onUnderlayOpacity: (opacity: number) => void;
  onFocusFlag: (flag: DetectionFlag) => void;
  onResolveFlag: (flagId: string) => void;
  onLoadSample: () => void;
  onAddCatalogItem: (catalogId: string) => void;
  onApplyPreset: (key: PresetKey) => void;
  onApplyWallColor: (hex: string, scope: "selected" | "all") => void;
  onApplyWallFinish: (finish: MaterialFinish, scope: "selected" | "all") => void;
  onApplyPalette: (palette: ColorPalette) => void;
  onApplyFloorMaterial: (mat: FloorMaterial) => void;
  restyling: boolean;
  restyleSummary: string | null;
  restyleError: string | null;
  onRestyleFromPhoto: (photo: InspirationPhoto) => void;
  onRestyleFromFile: (file: File, note: string) => void;
  onRestyleFromPrompt: (prompt: string) => void;
}

const CATEGORIES: Array<{ id: "all" | CatalogCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "furniture", label: "Furniture" },
  { id: "kitchen", label: "Kitchen" },
  { id: "bathroom", label: "Bath" },
  { id: "lighting", label: "Lighting" },
  { id: "decor", label: "Decor" },
];

export const DesignSidebar: React.FC<DesignSidebarProps> = ({
  activeTab,
  onTabChange,
  project,
  selection,
  detecting,
  detectError,
  detectSummary,
  onUploadFile,
  onDetectPlan,
  onStartScalePick,
  onScaleSelectedWall,
  onToggleUnderlayVisible,
  onUnderlayOpacity,
  onFocusFlag,
  onResolveFlag,
  onLoadSample,
  onAddCatalogItem,
  onApplyPreset,
  onApplyWallColor,
  onApplyWallFinish,
  onApplyPalette,
  onApplyFloorMaterial,
  restyling,
  restyleSummary,
  restyleError,
  onRestyleFromPhoto,
  onRestyleFromFile,
  onRestyleFromPrompt,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const styleFileRef = useRef<HTMLInputElement>(null);
  const [stylePrompt, setStylePrompt] = useState("");
  const [catFilter, setCatFilter] = useState<"all" | CatalogCategory>("all");
  const [applyScope, setApplyScope] = useState<"selected" | "all">(
    selection?.type === "wall" ? "selected" : "all"
  );

  const selectedWall =
    selection?.type === "wall" ? project.walls.find((w) => w.id === selection.id) || null : null;

  const filteredItems =
    catFilter === "all" ? CATALOG_ITEMS : CATALOG_ITEMS.filter((i) => i.category === catFilter);

  const openFlags = project.flags.filter((f) => !f.resolved);

  return (
    <aside className="w-[264px] shrink-0 bg-white border-r border-[#E2E4E1] flex flex-col h-full overflow-hidden">
      {/* Tab Bar */}
      <div className="grid grid-cols-3 border-b border-[#E2E4E1] shrink-0">
        {(
          [
            ["import", "Import"],
            ["library", "Library"],
            ["materials", "Materials"],
          ] as Array<[LeftTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onTabChange(id)}
            className={`py-2.5 text-[11px] font-medium tracking-wide cursor-pointer whitespace-nowrap border-b-2 transition-colors ${
              activeTab === id
                ? "border-[#2F5D50] text-[#1A1C1E]"
                : "border-transparent text-[#6A6E74] hover:text-[#1A1C1E]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {activeTab === "import" && (
          <>
            <section className="space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Floor Plan Source
              </h3>
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onUploadFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 border border-dashed border-[#BFC3BD] bg-[#F8F8F6] hover:bg-[#F0F1EE] py-4 px-3 text-[12px] font-medium text-[#1A1C1E] cursor-pointer transition-colors"
              >
                <Upload className="w-4 h-4 text-[#2F5D50]" />
                <span>Upload JPG, PNG, or PDF</span>
              </button>

              {project.underlay && (
                <div className="border border-[#E2E4E1] bg-[#FAFAF8] p-2.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#1A1C1E] truncate">
                      {project.underlay.name}
                    </span>
                    <button
                      type="button"
                      onClick={onToggleUnderlayVisible}
                      title={project.underlay.visible ? "Hide underlay" : "Show underlay"}
                      className="text-[#5F6368] hover:text-[#1A1C1E] cursor-pointer shrink-0"
                    >
                      {project.underlay.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[10px] text-[#5F6368]">
                      <span>Underlay opacity</span>
                      <span className="font-mono tabular-nums">
                        {Math.round(project.underlay.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={project.underlay.opacity}
                      onChange={(e) => onUnderlayOpacity(Number(e.target.value))}
                      className="w-full accent-[#2F5D50]"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={detecting}
                    onClick={onDetectPlan}
                    className="w-full flex items-center justify-center gap-1.5 bg-[#2F5D50] hover:bg-[#264C41] disabled:opacity-60 text-white py-2 px-3 text-[12px] font-medium cursor-pointer transition-colors"
                  >
                    {detecting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Reading floor plan…
                      </>
                    ) : (
                      <>
                        <ScanLine className="w-3.5 h-3.5" />
                        Detect with Gemini
                      </>
                    )}
                  </button>
                </div>
              )}

              {detectError && (
                <div className="border border-[#F0D0CA] bg-[#FDF5F3] p-2.5 text-[11px] text-[#8E2A1B]">
                  {detectError}
                </div>
              )}
              {detectSummary && (
                <div className="border border-[#DCE6E1] bg-[#F4F8F6] p-2.5 text-[11px] text-[#264A40]">
                  {detectSummary}
                </div>
              )}
            </section>

            {/* Scale Calibration */}
            <section className="pt-3 border-t border-[#E2E4E1] space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Scale Calibration
              </h3>
              <p className="text-[11px] leading-relaxed text-[#5F6368]">
                {project.underlay && !project.underlay.scaleCalibrated
                  ? "Scale is uncalibrated. Enter one known length so 2D and 3D dimensions match reality."
                  : "Pick two points on the plan or use a selected wall to calibrate the exact scale."}
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  onClick={onStartScalePick}
                  className="flex items-center justify-center gap-1.5 border border-[#D4D7D2] hover:bg-[#F5F5F2] py-1.5 px-2.5 text-[11px] font-medium text-[#1A1C1E] cursor-pointer"
                >
                  <Ruler className="w-3.5 h-3.5 text-[#2F5D50]" />
                  Pick 2 Points on Plan
                </button>
                {selectedWall && (
                  <button
                    type="button"
                    onClick={onScaleSelectedWall}
                    className="flex items-center justify-center gap-1.5 border border-[#D4D7D2] hover:bg-[#F5F5F2] py-1.5 px-2.5 text-[11px] font-medium text-[#1A1C1E] cursor-pointer"
                  >
                    Set Known Length for {selectedWall.label}
                  </button>
                )}
              </div>
            </section>

            {/* Honest Detection Flags */}
            {openFlags.length > 0 && (
              <section className="pt-3 border-t border-[#E2E4E1] space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#92400E] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Needs Review ({openFlags.length})
                </h3>
                <div className="space-y-1.5">
                  {openFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className="border border-[#EED9AE] bg-[#FFFBF2] p-2 text-[11px] space-y-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => onFocusFlag(flag)}
                        className="text-left w-full text-[#5C3A08] hover:underline cursor-pointer"
                      >
                        {flag.message}
                      </button>
                      <div className="flex items-center justify-between text-[10px] text-[#8F6524]">
                        <span>{flag.category.replace(/_/g, " ")}</span>
                        <button
                          type="button"
                          onClick={() => onResolveFlag(flag.id)}
                          className="flex items-center gap-0.5 text-[#2F5D50] hover:underline cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Dismiss
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Sample Apartment */}
            <section className="pt-3 border-t border-[#E2E4E1] space-y-2">
              <button
                type="button"
                onClick={onLoadSample}
                className="w-full flex items-center justify-center gap-1.5 border border-[#D4D7D2] hover:bg-[#F5F5F2] py-1.5 px-2.5 text-[11px] font-medium text-[#1A1C1E] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 text-[#2F5D50]" />
                Reset to Sample Apartment
              </button>
            </section>
          </>
        )}

        {activeTab === "library" && (
          <>
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Layout Presets
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                {LAYOUT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onApplyPreset(preset.id)}
                    className="text-left border border-[#E2E4E1] hover:border-[#2F5D50] hover:bg-[#F6F8F7] p-2 cursor-pointer transition-colors"
                  >
                    <div className="text-[11px] font-semibold text-[#1A1C1E]">{preset.name}</div>
                    <div className="text-[10px] text-[#6A6E74] leading-tight mt-0.5">
                      {preset.dimensions}
                    </div>
                  </button>
                ))}
              </div>
            </section>

            <section className="pt-3 border-t border-[#E2E4E1] space-y-2.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Objects · Drag or Click
              </h3>
              <div className="flex flex-wrap gap-x-2.5 gap-y-1 border-b border-[#ECECE8] pb-2">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCatFilter(c.id)}
                    className={`text-[11px] cursor-pointer whitespace-nowrap pb-0.5 border-b ${
                      catFilter === c.id
                        ? "border-[#2F5D50] text-[#1A1C1E] font-medium"
                        : "border-transparent text-[#6A6E74] hover:text-[#1A1C1E]"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                {filteredItems.map((item) => (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-interior-studio-item", item.id);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onClick={() => onAddCatalogItem(item.id)}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 border border-[#ECECE8] hover:border-[#2F5D50] hover:bg-[#F7F9F8] cursor-grab active:cursor-grabbing transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3.5 h-3.5 shrink-0 border border-black/15"
                        style={{ backgroundColor: item.color }}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-[#1A1C1E] truncate">
                          {item.name}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-[#74787E]">
                          {formatLength(item.width, project.units, 1)} ×{" "}
                          {formatLength(item.depth, project.units, 1)}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] text-[#2F5D50] shrink-0">Add</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {activeTab === "materials" && (
          <>
            <section className="space-y-2.5 pb-3 border-b border-[#E2E4E1]">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#2F5D50] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Restyle from Photo / Style
                </h3>
              </div>
              <p className="text-[10.5px] leading-snug text-[#5F6368]">
                Click a real interior photo, upload any web image, or describe a style to recolor walls, floors, furniture, and lighting while keeping exact geometry.
              </p>

              <div className="grid grid-cols-2 gap-1.5">
                {INSPIRATION_PHOTOS.map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    disabled={restyling}
                    onClick={() => onRestyleFromPhoto(photo)}
                    className="group relative border border-[#E2E4E1] hover:border-[#2F5D50] disabled:opacity-60 overflow-hidden cursor-pointer text-left bg-[#F4F4F1]"
                  >
                    <img
                      src={photo.src}
                      alt={photo.label}
                      className="w-full h-16 object-cover group-hover:scale-105 transition-transform"
                    />
                    <div className="px-1.5 py-1 text-[10px] font-medium text-[#1A1C1E] truncate bg-white">
                      {photo.label}
                    </div>
                  </button>
                ))}
              </div>

              <input
                ref={styleFileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onRestyleFromFile(file, stylePrompt);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={restyling}
                onClick={() => styleFileRef.current?.click()}
                className="w-full flex items-center justify-center gap-1.5 border border-dashed border-[#BFC3BD] bg-[#F8F8F6] hover:bg-[#F0F1EE] disabled:opacity-60 py-2 px-2.5 text-[11px] font-medium text-[#1A1C1E] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#2F5D50]" />
                Match Any Uploaded Photo
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (stylePrompt.trim()) onRestyleFromPrompt(stylePrompt.trim());
                }}
                className="space-y-1.5"
              >
                <textarea
                  rows={2}
                  value={stylePrompt}
                  onChange={(e) => setStylePrompt(e.target.value)}
                  placeholder="Or describe: e.g. Warm Japandi oak, sage plaster & brass"
                  className="w-full border border-[#D8DBD6] px-2 py-1.5 text-[11px] resize-none focus:outline-none focus:border-[#2F5D50]"
                />
                <button
                  type="submit"
                  disabled={restyling || !stylePrompt.trim()}
                  className="w-full flex items-center justify-center gap-1.5 bg-[#2F5D50] hover:bg-[#264C41] disabled:opacity-50 text-white py-1.5 px-3 text-[11px] font-medium cursor-pointer"
                >
                  {restyling ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Restyling room…
                    </>
                  ) : (
                    "Apply Style Colors & Finishes"
                  )}
                </button>
              </form>

              {restyleError && (
                <div className="border border-[#F0D0CA] bg-[#FDF5F3] p-2 text-[10.5px] text-[#8E2A1B]">
                  {restyleError}
                </div>
              )}
              {restyleSummary && (
                <div className="border border-[#DCE6E1] bg-[#F4F8F6] p-2 text-[10.5px] text-[#264A40]">
                  {restyleSummary}
                </div>
              )}
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                  Apply Target
                </h3>
                <div className="flex items-center gap-2 text-[10px]">
                  <button
                    type="button"
                    disabled={!selectedWall}
                    onClick={() => setApplyScope("selected")}
                    className={`cursor-pointer disabled:opacity-40 ${
                      applyScope === "selected" && selectedWall
                        ? "text-[#2F5D50] font-semibold underline"
                        : "text-[#6A6E74]"
                    }`}
                  >
                    {selectedWall ? selectedWall.label : "No wall"}
                  </button>
                  <span className="text-[#C8CBC6]">·</span>
                  <button
                    type="button"
                    onClick={() => setApplyScope("all")}
                    className={`cursor-pointer ${
                      applyScope === "all" || !selectedWall
                        ? "text-[#2F5D50] font-semibold underline"
                        : "text-[#6A6E74]"
                    }`}
                  >
                    All walls
                  </button>
                </div>
              </div>

              <div className="text-[11px] font-medium text-[#1A1C1E] pt-1">Paint Colours</div>
              <div className="grid grid-cols-6 gap-1.5">
                {PAINT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.name}
                    onClick={() =>
                      onApplyWallColor(sw.hex, selectedWall ? applyScope : "all")
                    }
                    className="h-7 w-full border border-black/15 hover:scale-105 transition-transform cursor-pointer"
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </section>

            <section className="pt-3 border-t border-[#E2E4E1] space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Wall Finish
              </h3>
              <div className="space-y-1">
                {WALL_FINISHES.map((fin) => {
                  const isActive = selectedWall?.finish === fin.id;
                  return (
                    <button
                      key={fin.id}
                      type="button"
                      onClick={() =>
                        onApplyWallFinish(fin.id, selectedWall ? applyScope : "all")
                      }
                      className={`w-full text-left px-2.5 py-1.5 border cursor-pointer transition-colors ${
                        isActive
                          ? "border-[#2F5D50] bg-[#F4F8F6]"
                          : "border-[#ECECE8] hover:border-[#C7CBC6]"
                      }`}
                    >
                      <div className="text-[11px] font-medium text-[#1A1C1E]">{fin.label}</div>
                      <div className="text-[10px] text-[#6A6E74]">{fin.description}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="pt-3 border-t border-[#E2E4E1] space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Curated Palettes
              </h3>
              <div className="space-y-1.5">
                {DESIGN_PALETTES.map((pal) => (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => onApplyPalette(pal)}
                    className="w-full text-left border border-[#E2E4E1] hover:border-[#2F5D50] p-2 space-y-1.5 cursor-pointer"
                  >
                    <div className="flex gap-1">
                      {pal.swatches.map((hex) => (
                        <span
                          key={hex}
                          className="h-3.5 flex-1 border border-black/10"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                    <div className="text-[11px] font-medium text-[#1A1C1E]">{pal.name}</div>
                    <div className="text-[10px] text-[#6A6E74]">{pal.subtitle}</div>
                  </button>
                ))}
              </div>
            </section>

            <section className="pt-3 border-t border-[#E2E4E1] space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Floor Surface
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                {FLOOR_MATERIALS.map((fm) => (
                  <button
                    key={fm.id}
                    type="button"
                    onClick={() => onApplyFloorMaterial(fm.id)}
                    className={`flex items-center gap-1.5 px-2 py-1.5 border text-left cursor-pointer ${
                      project.floorMaterial === fm.id
                        ? "border-[#2F5D50] bg-[#F4F8F6]"
                        : "border-[#E2E4E1] hover:border-[#C7CBC6]"
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 shrink-0 border border-black/15"
                      style={{ backgroundColor: fm.color }}
                    />
                    <span className="text-[10px] font-medium text-[#1A1C1E] leading-tight">
                      {fm.label}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
};
