import React, { useRef } from "react";
import {
  Copy,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  ApprovalStatus,
  FurnitureItem,
  LightingMood,
  MaterialFinish,
  Opening,
  Project,
  SelectionTarget,
  Wall,
} from "../types/studio";
import { WALL_FINISHES } from "../data/catalog";
import {
  displayInputToMeters,
  formatLength,
  metersToDisplayInput,
  wallLength,
} from "../utils/geometry";

export type RightTab = "inspector" | "walllog" | "export";

interface InspectorPanelProps {
  activeTab: RightTab;
  onTabChange: (tab: RightTab) => void;
  project: Project;
  selection: SelectionTarget;
  onSelect: (sel: SelectionTarget) => void;
  onFrameWallIn3D: (wallId: string) => void;
  onUpdateProject: (patch: Partial<Project>) => void;
  onApplyWallDefaultsToAll: () => void;
  onUpdateWall: (wallId: string, patch: Partial<Wall>) => void;
  onDeleteWall: (wallId: string) => void;
  onUpdateOpening: (openingId: string, patch: Partial<Opening>) => void;
  onDeleteOpening: (openingId: string) => void;
  onUpdateItem: (itemId: string, patch: Partial<FurnitureItem>) => void;
  onDuplicateItem: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onUpdateRoom: (roomId: string, name: string) => void;
  onDeleteRoom: (roomId: string) => void;
  onExportAction: (
    kind: "png2d" | "png3d" | "pdf" | "svg" | "dxf" | "glb" | "csv" | "json" | "prompt"
  ) => void;
  onImportJsonFile: (file: File) => void;
}

const APPROVAL_OPTIONS: ApprovalStatus[] = [
  "Draft",
  "Pending Review",
  "Approved",
  "Revision Needed",
];

const APPROVAL_COLOR: Record<ApprovalStatus, string> = {
  Draft: "text-[#5F6368]",
  "Pending Review": "text-[#92400E]",
  Approved: "text-[#2F5D50]",
  "Revision Needed": "text-[#9F2D20]",
};

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  activeTab,
  onTabChange,
  project,
  selection,
  onSelect,
  onFrameWallIn3D,
  onUpdateProject,
  onApplyWallDefaultsToAll,
  onUpdateWall,
  onDeleteWall,
  onUpdateOpening,
  onDeleteOpening,
  onUpdateItem,
  onDuplicateItem,
  onDeleteItem,
  onUpdateRoom,
  onDeleteRoom,
  onExportAction,
  onImportJsonFile,
}) => {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const unitSuffix = project.units === "imperial" ? "ft" : "m";

  const selectedWall =
    selection?.type === "wall" ? project.walls.find((w) => w.id === selection.id) || null : null;
  const selectedOpening =
    selection?.type === "opening"
      ? project.openings.find((o) => o.id === selection.id) || null
      : null;
  const selectedItem =
    selection?.type === "item" ? project.items.find((i) => i.id === selection.id) || null : null;
  const selectedRoom =
    selection?.type === "room" ? project.rooms.find((r) => r.id === selection.id) || null : null;

  return (
    <aside className="w-[280px] shrink-0 bg-white border-l border-[#E2E4E1] flex flex-col h-full overflow-hidden">
      {/* Tab Bar */}
      <div className="grid grid-cols-3 border-b border-[#E2E4E1] shrink-0">
        {(
          [
            ["inspector", "Inspector"],
            ["walllog", `Wall Log`],
            ["export", "Export"],
          ] as Array<[RightTab, string]>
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

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* INSPECTOR TAB */}
        {activeTab === "inspector" && (
          <>
            {selectedWall && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-[#5F6368] font-semibold">
                      Wall
                    </div>
                    <div className="text-[15px] font-semibold text-[#1A1C1E] font-mono">
                      {selectedWall.label} · {formatLength(wallLength(selectedWall), project.units)}
                    </div>
                  </div>
                  <button
                    type="button"
                    title="Delete wall"
                    onClick={() => onDeleteWall(selectedWall.id)}
                    className="p-1.5 text-[#8F3A2E] hover:bg-[#FDF3F2] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Label</span>
                    <input
                      type="text"
                      value={selectedWall.label}
                      onChange={(e) => onUpdateWall(selectedWall.id, { label: e.target.value })}
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Type</span>
                    <select
                      value={selectedWall.kind}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, { kind: e.target.value as Wall["kind"] })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] bg-white"
                    >
                      <option value="exterior">Exterior</option>
                      <option value="interior">Interior</option>
                      <option value="uncertain">Uncertain</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Height ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.1}
                      min={1}
                      max={8}
                      value={metersToDisplayInput(selectedWall.height, project.units)}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, {
                          height: Math.max(1, displayInputToMeters(Number(e.target.value) || 2.8, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Thickness ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.02}
                      min={0.05}
                      max={1.2}
                      value={metersToDisplayInput(selectedWall.thickness, project.units)}
                      onChange={(e) =>
                        onUpdateWall(selectedWall.id, {
                          thickness: Math.max(0.06, displayInputToMeters(Number(e.target.value) || 0.16, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Architectural Finish</span>
                  <select
                    value={selectedWall.finish}
                    onChange={(e) =>
                      onUpdateWall(selectedWall.id, { finish: e.target.value as MaterialFinish })
                    }
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] bg-white"
                  >
                    {WALL_FINISHES.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center justify-between border border-[#E2E4E1] px-2.5 py-1.5">
                  <span className="text-[11px] text-[#4A4E53]">Paint / Surface Tone</span>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono text-[#6A6E74]">
                      {selectedWall.color.toUpperCase()}
                    </span>
                    <input
                      type="color"
                      value={selectedWall.color}
                      onChange={(e) => onUpdateWall(selectedWall.id, { color: e.target.value })}
                      className="w-6 h-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                  </div>
                </label>

                <button
                  type="button"
                  onClick={() => onFrameWallIn3D(selectedWall.id)}
                  className="w-full border border-[#2F5D50] text-[#2F5D50] hover:bg-[#F3F7F5] py-1.5 text-[11px] font-medium cursor-pointer"
                >
                  Open Elevation View for {selectedWall.label}
                </button>
              </div>
            )}

            {selectedOpening && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-[14px] font-semibold text-[#1A1C1E] capitalize">
                    {selectedOpening.type} Opening
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteOpening(selectedOpening.id)}
                    className="p-1.5 text-[#8F3A2E] hover:bg-[#FDF3F2] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Position along wall</span>
                  <input
                    type="range"
                    min={0.08}
                    max={0.92}
                    step={0.01}
                    value={selectedOpening.t}
                    onChange={(e) => onUpdateOpening(selectedOpening.id, { t: Number(e.target.value) })}
                    className="w-full accent-[#2F5D50]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Width ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={5}
                      value={metersToDisplayInput(selectedOpening.width, project.units)}
                      onChange={(e) =>
                        onUpdateOpening(selectedOpening.id, {
                          width: Math.max(0.4, displayInputToMeters(Number(e.target.value) || 0.9, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Height ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.4}
                      max={3.5}
                      value={metersToDisplayInput(selectedOpening.height, project.units)}
                      onChange={(e) =>
                        onUpdateOpening(selectedOpening.id, {
                          height: Math.max(0.4, displayInputToMeters(Number(e.target.value) || 2.1, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Sill Height ({unitSuffix})</span>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={2.4}
                    value={metersToDisplayInput(selectedOpening.sillHeight, project.units)}
                    onChange={(e) =>
                      onUpdateOpening(selectedOpening.id, {
                        sillHeight: Math.max(0, displayInputToMeters(Number(e.target.value) || 0, project.units)),
                      })
                    }
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                  />
                </label>

                {selectedOpening.type === "door" && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#5F6368]">Hinge Side</span>
                      <select
                        value={selectedOpening.hinge}
                        onChange={(e) =>
                          onUpdateOpening(selectedOpening.id, {
                            hinge: e.target.value as "left" | "right",
                          })
                        }
                        className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] bg-white"
                      >
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#5F6368]">Swing</span>
                      <select
                        value={selectedOpening.swing}
                        onChange={(e) =>
                          onUpdateOpening(selectedOpening.id, {
                            swing: e.target.value as "in" | "out",
                          })
                        }
                        className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] bg-white"
                      >
                        <option value="in">Inward</option>
                        <option value="out">Outward</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}

            {selectedItem && (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-[#5F6368] font-semibold">
                      {selectedItem.category} · {selectedItem.sku || "CUSTOM"}
                    </div>
                    <div className="text-[14px] font-semibold text-[#1A1C1E] truncate">
                      {selectedItem.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title="Duplicate item"
                      onClick={() => onDuplicateItem(selectedItem.id)}
                      className="p-1.5 text-[#4A4E53] hover:bg-[#F2F2EF] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete item"
                      onClick={() => onDeleteItem(selectedItem.id)}
                      className="p-1.5 text-[#8F3A2E] hover:bg-[#FDF3F2] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Display Name</span>
                  <input
                    type="text"
                    value={selectedItem.name}
                    onChange={(e) => onUpdateItem(selectedItem.id, { name: e.target.value })}
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px]"
                  />
                </label>

                <div className="grid grid-cols-3 gap-1.5">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">W ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      value={metersToDisplayInput(selectedItem.width, project.units)}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          width: Math.max(0.1, displayInputToMeters(Number(e.target.value) || 0.5, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-1.5 py-1 text-[11px] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">D ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      value={metersToDisplayInput(selectedItem.depth, project.units)}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          depth: Math.max(0.05, displayInputToMeters(Number(e.target.value) || 0.5, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-1.5 py-1 text-[11px] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">H ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.02}
                      value={metersToDisplayInput(selectedItem.height, project.units)}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          height: Math.max(0.02, displayInputToMeters(Number(e.target.value) || 0.5, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-1.5 py-1 text-[11px] font-mono tabular-nums"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Rotation (°)</span>
                    <input
                      type="number"
                      step={15}
                      value={Math.round(selectedItem.rotation)}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { rotation: Number(e.target.value) || 0 })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Elevation ({unitSuffix})</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      max={4}
                      value={metersToDisplayInput(selectedItem.elevation, project.units)}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, {
                          elevation: Math.max(0, displayInputToMeters(Number(e.target.value) || 0, project.units)),
                        })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between border border-[#E2E4E1] px-2 py-1.5">
                    <span className="text-[10px] text-[#5F6368]">Primary</span>
                    <input
                      type="color"
                      value={selectedItem.color}
                      onChange={(e) => onUpdateItem(selectedItem.id, { color: e.target.value })}
                      className="w-5 h-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                  </label>
                  <label className="flex items-center justify-between border border-[#E2E4E1] px-2 py-1.5">
                    <span className="text-[10px] text-[#5F6368]">Accent</span>
                    <input
                      type="color"
                      value={selectedItem.accentColor || "#2E3033"}
                      onChange={(e) => onUpdateItem(selectedItem.id, { accentColor: e.target.value })}
                      className="w-5 h-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Material Spec</span>
                  <input
                    type="text"
                    value={selectedItem.material}
                    onChange={(e) => onUpdateItem(selectedItem.id, { material: e.target.value })}
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Schedule Notes</span>
                  <textarea
                    rows={2}
                    value={selectedItem.notes || ""}
                    onChange={(e) => onUpdateItem(selectedItem.id, { notes: e.target.value })}
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[11px] resize-none"
                  />
                </label>
              </div>
            )}

            {selectedRoom && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-[13px] font-semibold text-[#1A1C1E]">Room Zone</div>
                  <button
                    type="button"
                    onClick={() => onDeleteRoom(selectedRoom.id)}
                    className="p-1.5 text-[#8F3A2E] hover:bg-[#FDF3F2] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Room Name</span>
                  <input
                    type="text"
                    value={selectedRoom.name}
                    onChange={(e) => onUpdateRoom(selectedRoom.id, e.target.value)}
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px]"
                  />
                </label>
              </div>
            )}

            {!selection && (
              <div className="space-y-3">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                  Project Settings
                </h3>
                <label className="block space-y-1">
                  <span className="text-[10px] text-[#5F6368]">Project Name</span>
                  <input
                    type="text"
                    value={project.name}
                    onChange={(e) => onUpdateProject({ name: e.target.value })}
                    className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Client</span>
                    <input
                      type="text"
                      value={project.client}
                      onChange={(e) => onUpdateProject({ client: e.target.value })}
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Revision</span>
                    <input
                      type="text"
                      value={project.revision}
                      onChange={(e) => onUpdateProject({ revision: e.target.value })}
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px]"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[#ECECE8] space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                    Wall Defaults
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#5F6368]">Height ({unitSuffix})</span>
                      <input
                        type="number"
                        step={0.1}
                        min={1.5}
                        max={8}
                        value={metersToDisplayInput(project.defaultWallHeight, project.units)}
                        onChange={(e) =>
                          onUpdateProject({
                            defaultWallHeight: Math.max(
                              1.5,
                              displayInputToMeters(Number(e.target.value) || 2.8, project.units)
                            ),
                          })
                        }
                        className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#5F6368]">Thickness ({unitSuffix})</span>
                      <input
                        type="number"
                        step={0.02}
                        min={0.06}
                        max={1}
                        value={metersToDisplayInput(project.defaultWallThickness, project.units)}
                        onChange={(e) =>
                          onUpdateProject({
                            defaultWallThickness: Math.max(
                              0.06,
                              displayInputToMeters(Number(e.target.value) || 0.16, project.units)
                            ),
                          })
                        }
                        className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] font-mono tabular-nums"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={onApplyWallDefaultsToAll}
                    className="w-full border border-[#D4D7D2] hover:bg-[#F5F5F2] py-1.5 text-[11px] font-medium text-[#1A1C1E] cursor-pointer"
                  >
                    Apply height & thickness to all walls
                  </button>
                </div>

                <div className="pt-2 border-t border-[#ECECE8] space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                    3D Scene
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#5F6368]">Lighting Mood</span>
                    <select
                      value={project.lightingMood}
                      onChange={(e) =>
                        onUpdateProject({ lightingMood: e.target.value as LightingMood })
                      }
                      className="w-full border border-[#D8DBD6] px-2 py-1 text-[12px] bg-white"
                    >
                      <option value="daylight">Natural Daylight</option>
                      <option value="golden">Golden Hour</option>
                      <option value="studio">Clean Studio</option>
                      <option value="evening">Warm Evening</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between text-[12px] text-[#1A1C1E] cursor-pointer">
                    <span>Show Ceiling Slab</span>
                    <input
                      type="checkbox"
                      checked={project.ceilingVisible}
                      onChange={(e) => onUpdateProject({ ceilingVisible: e.target.checked })}
                      className="accent-[#2F5D50]"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[#ECECE8] text-[11px] text-[#6A6E74] leading-relaxed">
                  Click any wall, door, window, or piece of furniture in either viewport to inspect and edit its details.
                </div>
              </div>
            )}
          </>
        )}

        {/* WALL LOG TAB */}
        {activeTab === "walllog" && (
          <div className="space-y-2.5">
            <div className="text-[11px] text-[#5F6368]">
              {project.walls.length} labeled elevations · click to select or inspect in 3D.
            </div>
            {project.walls.map((w) => {
              const isSel = selection?.type === "wall" && selection.id === w.id;
              return (
                <div
                  key={w.id}
                  onClick={() => onSelect({ type: "wall", id: w.id })}
                  className={`border p-2.5 space-y-2 cursor-pointer transition-colors ${
                    isSel ? "border-[#2F5D50] bg-[#F7FAF8]" : "border-[#E2E4E1] bg-white hover:border-[#C7CBC6]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 border border-black/20 shrink-0"
                        style={{ backgroundColor: w.color }}
                      />
                      <span className="text-[12px] font-bold font-mono text-[#1A1C1E]">
                        {w.label}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-[#6A6E74]">
                        {formatLength(wallLength(w), project.units)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect({ type: "wall", id: w.id });
                        onFrameWallIn3D(w.id);
                      }}
                      className="text-[10px] text-[#2F5D50] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Elevate
                    </button>
                  </div>

                  <select
                    value={w.approvalStatus}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      onUpdateWall(w.id, { approvalStatus: e.target.value as ApprovalStatus })
                    }
                    className={`w-full border border-[#DDE0DB] px-1.5 py-1 text-[11px] font-medium bg-white ${APPROVAL_COLOR[w.approvalStatus]}`}
                  >
                    {APPROVAL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} className="text-[#1A1C1E]">
                        {opt}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    placeholder="Material note…"
                    value={w.materialNote}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateWall(w.id, { materialNote: e.target.value })}
                    className="w-full border border-[#E6E8E4] px-2 py-1 text-[11px] text-[#1A1C1E] placeholder:text-[#9AA0A6]"
                  />
                  <input
                    type="text"
                    placeholder="Lighting note…"
                    value={w.lightingNote}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateWall(w.id, { lightingNote: e.target.value })}
                    className="w-full border border-[#E6E8E4] px-2 py-1 text-[11px] text-[#1A1C1E] placeholder:text-[#9AA0A6]"
                  />
                  <input
                    type="text"
                    placeholder="Furniture / joinery note…"
                    value={w.furnitureNote}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => onUpdateWall(w.id, { furnitureNote: e.target.value })}
                    className="w-full border border-[#E6E8E4] px-2 py-1 text-[11px] text-[#1A1C1E] placeholder:text-[#9AA0A6]"
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* EXPORT TAB */}
        {activeTab === "export" && (
          <div className="space-y-4">
            <section className="space-y-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Images & Sheets
              </h3>
              <ExportBtn icon={<ImageIcon className="w-3.5 h-3.5" />} label="PNG — 2D Floor Plan" onClick={() => onExportAction("png2d")} />
              <ExportBtn icon={<ImageIcon className="w-3.5 h-3.5" />} label="PNG — 3D Camera View" onClick={() => onExportAction("png3d")} />
              <ExportBtn icon={<Sparkles className="w-3.5 h-3.5" />} label="Text-to-Image Render Prompt" onClick={() => onExportAction("prompt")} />
              <ExportBtn icon={<FileText className="w-3.5 h-3.5" />} label="PDF Sheet (Plan + Log + Scale)" onClick={() => onExportAction("pdf")} />
            </section>

            <section className="pt-3 border-t border-[#E2E4E1] space-y-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                CAD & 3D Interchange
              </h3>
              <ExportBtn icon={<FileCode2 className="w-3.5 h-3.5" />} label="SVG Vector Floor Plan" onClick={() => onExportAction("svg")} />
              <ExportBtn icon={<Layers className="w-3.5 h-3.5" />} label="DXF Drawing (CAD Layers)" onClick={() => onExportAction("dxf")} />
              <ExportBtn icon={<Download className="w-3.5 h-3.5" />} label="GLB 3D Model" onClick={() => onExportAction("glb")} />
            </section>

            <section className="pt-3 border-t border-[#E2E4E1] space-y-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5F6368]">
                Schedules & Project File
              </h3>
              <ExportBtn icon={<FileSpreadsheet className="w-3.5 h-3.5" />} label="Furniture Schedule (CSV)" onClick={() => onExportAction("csv")} />
              <ExportBtn icon={<Save className="w-3.5 h-3.5" />} label="Save Project File (JSON)" onClick={() => onExportAction("json")} />
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportJsonFile(file);
                  e.target.value = "";
                }}
              />
              <ExportBtn
                icon={<FolderOpen className="w-3.5 h-3.5" />}
                label="Open Project File (JSON)"
                onClick={() => jsonInputRef.current?.click()}
              />
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};

function ExportBtn({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-2.5 border border-[#E2E4E1] hover:border-[#2F5D50] hover:bg-[#F5F8F6] px-2.5 py-2 text-[11.5px] font-medium text-[#1A1C1E] cursor-pointer transition-colors text-left"
    >
      <span className="text-[#2F5D50] shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
