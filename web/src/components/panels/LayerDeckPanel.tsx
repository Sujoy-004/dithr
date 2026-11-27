import React, { useState, useRef } from 'react';
import {
  GripVertical,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Copy,
  Trash2,
  Plus,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  Layers,
  Image as ImageIcon,
  Video,
  Webcam,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { QualityTier } from '../../engine/capabilities';
import type { WorkspaceLayer } from '../../types/workspace';

/**
 * Capability tier budget limits per D-20 and T-03-06.
 */
export const TIER_LAYER_BUDGETS: Record<QualityTier, number> = {
  low: 3,
  medium: 6,
  high: 16,
};

/**
 * Sanitizes layer names per T-03-05 to strip control characters and enforce max length 64.
 */
export function sanitizeLayerName(name: string): string {
  return name.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 64);
}

export default function LayerDeckPanel() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const activeTier = useStudioStore((s) => s.activeTier) ?? 'medium';
  const setSelectedLayer = useStudioStore((s) => s.setSelectedLayer);
  const addLayer = useStudioStore((s) => s.addLayer);
  const removeLayer = useStudioStore((s) => s.removeLayer);
  const reorderLayers = useStudioStore((s) => s.reorderLayers);
  const duplicateLayer = useStudioStore((s) => s.duplicateLayer);
  const toggleLayerVisibility = useStudioStore((s) => s.toggleLayerVisibility);
  const toggleLayerLock = useStudioStore((s) => s.toggleLayerLock);
  const updateLayerName = useStudioStore((s) => s.updateLayerName);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const editInputRef = useRef<HTMLInputElement | null>(null);

  const maxBudget = TIER_LAYER_BUDGETS[activeTier] ?? 6;
  const isBudgetReached = layers.length >= maxBudget;

  const handleStartRename = (layer: WorkspaceLayer) => {
    setEditingId(layer.id);
    setDraftName(layer.name);
    setTimeout(() => {
      editInputRef.current?.focus();
      editInputRef.current?.select();
    }, 10);
  };

  const handleCommitRename = (id: string, currentName: string) => {
    if (editingId === id) {
      const sanitized = sanitizeLayerName(draftName);
      if (sanitized.length > 0) {
        updateLayerName(id, sanitized);
      } else {
        updateLayerName(id, currentName);
      }
      setEditingId(null);
    }
  };

  const handleKeyDownRename = (
    e: React.KeyboardEvent<HTMLInputElement>,
    id: string,
    currentName: string
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCommitRename(id, currentName);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingId(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggingIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetIndex !== index) {
      setDropTargetIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggingIndex !== null && draggingIndex !== targetIndex) {
      reorderLayers(draggingIndex, targetIndex);
    }
    setDraggingIndex(null);
    setDropTargetIndex(null);
  };

  const handleDragEnd = () => {
    setDraggingIndex(null);
    setDropTargetIndex(null);
  };

  const renderMediaIcon = (layer: WorkspaceLayer) => {
    if (layer.mediaType === 'image') {
      return <ImageIcon size={12} className="shrink-0 text-dim" aria-label="image layer" />;
    }
    if (layer.mediaType === 'video') {
      return <Video size={12} className="shrink-0 text-dim" aria-label="video layer" />;
    }
    if (layer.mediaType === 'webcam') {
      return <Webcam size={12} className="shrink-0 text-dim" aria-label="camera layer" />;
    }
    return <Layers size={12} className="shrink-0 text-dim" aria-label="composite layer" />;
  };

  return (
    <div className="flex flex-col text-control">
      {/* Tier capability budget warning banner (D-20, T-03-06) */}
      {isBudgetReached && (
        <div
          role="alert"
          aria-live="polite"
          className="mx-3 my-2.5 flex items-start gap-2 border border-amber-500/40 bg-amber-500/10 p-2 text-amber-200"
        >
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-400" aria-hidden />
          <div className="flex flex-col text-[11px] leading-tight">
            <span className="font-semibold text-amber-300">
              Device capability limit reached: extra layers may impact performance
            </span>
            <span className="mt-0.5 text-[10px] text-amber-400/80">
              {activeTier} tier limit: {maxBudget} layers ({layers.length} active)
            </span>
          </div>
        </div>
      )}

      {/* Header with Layer Count and Add Layer Button */}
      <div className="flex h-10 items-center justify-between border-b border-hairline px-4">
        <div className="flex items-center gap-1.5 font-semibold text-highlight">
          <Layers size={13} aria-hidden />
          <span>Layer Deck</span>
          <span className="text-[10px] font-normal tabular-nums text-dim">
            ({layers.length}/{maxBudget})
          </span>
        </div>
        <button
          type="button"
          data-testid="add-layer-btn"
          aria-label="Add Layer"
          disabled={isBudgetReached}
          onClick={() => addLayer({ name: `Layer ${layers.length + 1}` })}
          title={
            isBudgetReached
              ? 'Device capability limit reached: extra layers may impact performance'
              : 'Add new layer'
          }
          className="flex h-7 items-center gap-1 border border-hairline bg-raised px-2 text-[10px] uppercase tracking-wider text-highlight transition-colors hover:border-border-strong hover:bg-active disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus size={11} strokeWidth={2} aria-hidden />
          <span>Add Layer</span>
        </button>
      </div>

      {/* Layer List */}
      <div className="p-3">
        {layers.length === 0 ? (
          <div className="flex flex-col items-center justify-center border border-dashed border-hairline p-6 text-center text-dim">
            <Layers size={20} className="mb-2 opacity-40" aria-hidden />
            <p className="text-[11px]">No layers created yet.</p>
            <button
              type="button"
              onClick={() => addLayer({ name: 'Layer 1' })}
              className="mt-3 flex h-7 items-center gap-1 border border-hairline bg-raised px-2.5 text-[10px] uppercase tracking-wider text-highlight hover:bg-active"
            >
              <Plus size={11} aria-hidden />
              <span>Create First Layer</span>
            </button>
          </div>
        ) : (
          <ul
            role="list"
            aria-label="Composition layers"
            className="flex flex-col gap-1.5"
          >
            {layers.map((layer, index) => {
              const isSelected = activeLayerId === layer.id;
              const isDragging = draggingIndex === index;
              const isDropTarget = dropTargetIndex === index && draggingIndex !== index;

              return (
                <li
                  key={layer.id}
                  role="listitem"
                  data-layer-id={layer.id}
                  data-selected={isSelected}
                  draggable={!layer.locked}
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDrop={(e) => handleDrop(e, index)}
                  onDragEnd={handleDragEnd}
                  onClick={() => setSelectedLayer(layer.id)}
                  className={`group relative flex flex-col border transition-colors cursor-pointer select-none ${
                    isSelected
                      ? 'border-[#e1ff00]/60 bg-[#181a1d] text-max shadow-sm'
                      : isDropTarget
                      ? 'border-highlight bg-raised'
                      : 'border-hairline bg-raised text-default hover:bg-active hover:border-border-strong'
                  } ${isDragging ? 'opacity-50' : 'opacity-100'} ${
                    !layer.visible ? 'opacity-60' : ''
                  }`}
                >
                  <div className="flex h-9 items-center gap-1 px-1.5">
                    {/* Drag Handle */}
                    <button
                      type="button"
                      aria-label="Reorder layer"
                      disabled={layer.locked}
                      onClick={(e) => e.stopPropagation()}
                      className="cursor-grab p-1 text-dim hover:text-highlight active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <GripVertical size={13} strokeWidth={1.75} aria-hidden />
                    </button>

                    {/* Order index badge */}
                    <span className="w-3.5 shrink-0 text-center text-[10px] tabular-nums text-dim">
                      {index + 1}
                    </span>

                    {/* Media Type Icon */}
                    {renderMediaIcon(layer)}

                    {/* Editable Layer Name */}
                    <div
                      className="flex min-w-0 flex-1 items-center px-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {editingId === layer.id ? (
                        <input
                          ref={editInputRef}
                          type="text"
                          maxLength={64}
                          value={draftName}
                          aria-label="Edit layer name"
                          onChange={(e) => setDraftName(e.target.value)}
                          onBlur={() => handleCommitRename(layer.id, layer.name)}
                          onKeyDown={(e) => handleKeyDownRename(e, layer.id, layer.name)}
                          className="h-6 w-full border border-hairline bg-active px-1.5 text-control text-max focus:outline-none focus:border-highlight"
                        />
                      ) : (
                        <span
                          onDoubleClick={() => handleStartRename(layer)}
                          title="Double-click to rename"
                          className="truncate text-[11px] font-medium hover:text-highlight"
                        >
                          {layer.name}
                        </span>
                      )}
                    </div>

                    {/* Stack passes badge if layer has shaders */}
                    {layer.stack.length > 0 && (
                      <span className="shrink-0 rounded border border-hairline bg-base px-1 py-0.2 text-[9px] text-dim tabular-nums">
                        {layer.stack.length} fx
                      </span>
                    )}

                    {/* Layer Actions */}
                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Reorder Up */}
                      <button
                        type="button"
                        aria-label="Move layer up"
                        title="Move up"
                        disabled={index === 0 || layer.locked}
                        onClick={() => reorderLayers(index, index - 1)}
                        className="p-1 text-dim hover:text-max disabled:opacity-20 disabled:pointer-events-none"
                      >
                        <ChevronUp size={12} />
                      </button>

                      {/* Reorder Down */}
                      <button
                        type="button"
                        aria-label="Move layer down"
                        title="Move down"
                        disabled={index === layers.length - 1 || layer.locked}
                        onClick={() => reorderLayers(index, index + 1)}
                        className="p-1 text-dim hover:text-max disabled:opacity-20 disabled:pointer-events-none"
                      >
                        <ChevronDown size={12} />
                      </button>

                      {/* Visibility Toggle */}
                      <button
                        type="button"
                        aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
                        title={layer.visible ? 'Hide layer' : 'Show layer'}
                        onClick={() => toggleLayerVisibility(layer.id)}
                        className={`p-1 transition-colors hover:text-max ${
                          layer.visible ? 'text-highlight' : 'text-dim'
                        }`}
                      >
                        {layer.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                      </button>

                      {/* Lock Toggle */}
                      <button
                        type="button"
                        aria-label={layer.locked ? 'Unlock layer' : 'Lock layer'}
                        title={layer.locked ? 'Unlock layer' : 'Lock layer'}
                        onClick={() => toggleLayerLock(layer.id)}
                        className={`p-1 transition-colors hover:text-max ${
                          layer.locked ? 'text-amber-400' : 'text-dim'
                        }`}
                      >
                        {layer.locked ? <Lock size={12} /> : <Unlock size={12} />}
                      </button>

                      {/* Duplicate Button */}
                      <button
                        type="button"
                        aria-label="Duplicate layer"
                        title="Duplicate layer"
                        disabled={isBudgetReached}
                        onClick={() => duplicateLayer(layer.id)}
                        className="p-1 text-dim hover:text-max disabled:opacity-20 disabled:pointer-events-none"
                      >
                        <Copy size={11} />
                      </button>

                      {/* Delete Button */}
                      <button
                        type="button"
                        aria-label="Delete layer"
                        title="Delete layer"
                        onClick={() => removeLayer(layer.id)}
                        className="p-1 text-dim hover:text-rose-400"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>

                  {/* Quick Metadata bar: Opacity & Blend Mode */}
                  <div className="flex h-5 items-center justify-between border-t border-hairline/60 px-2 text-[10px] text-dim">
                    <span className="capitalize">{layer.blendMode}</span>
                    <span className="tabular-nums">{Math.round(layer.opacity * 100)}%</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
