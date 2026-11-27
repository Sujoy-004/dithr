import { useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Lock,
  PanelLeftClose,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import { getEffectDefinition } from '../../engine/registry';
import EffectInspector from '../panels/EffectInspector';
import LayerTransformPanel from '../panels/LayerTransformPanel';
import AudioPanel from '../panels/AudioPanel';
import ThreeDPanel from '../panels/ThreeDPanel';
import ToneControls from '../panels/ToneControls';
import ProcessingPanel from '../panels/ProcessingPanel';
import PostProcessingPanel from '../panels/PostProcessingPanel';
import ExportDrawer from '../panels/ExportDrawer';

/**
 * Desktop right docked inspector rail (352px). Hidden on < 768px where
 * MobileSheet renders controls as a bottom sheet.
 * Contextually binds to the active layer: displays LayerTransformPanel at top
 * and bounds EffectInspector to the selected layer's effect stack (D-08).
 * Respects layer lock states by suppressing modifications when locked.
 */
export default function RightRail() {
  const rightCollapsed = useStudioStore((s) => s.rightCollapsed);
  const toggleRightRail = useStudioStore((s) => s.toggleRightRail);
  const toggleLeftRail = useStudioStore((s) => s.toggleLeftRail);
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const activeStack = useStudioStore((s) => s.activeStack);
  const selectedPassId = useStudioStore((s) => s.selectedPassId);
  const audioState = useStudioStore((s) => s.audioState);
  const threeDState = useStudioStore((s) => s.threeDState);
  const processing = useStudioStore((s) => s.processing);
  const post = useStudioStore((s) => s.postProcessing);
  const resetTone = useStudioStore((s) => s.resetTone);

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const isLayerLocked = activeLayer?.locked ?? false;

  const [openSections, setOpenSections] = useState({
    transform: true,
    params: true,
    settings: true,
    processing: false,
    post: false,
    export: true,
    audio: false,
    threeD: false,
  });

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectedPass = activeStack.find((p) => p.instanceId === selectedPassId);
  const def = selectedPass ? getEffectDefinition(selectedPass.effectId) : undefined;
  const effectTitle = def?.label || selectedPass?.effectId || 'none';

  const processingActive =
    processing.invert ||
    processing.brightnessMap > 0 ||
    processing.edgeEnhance > 0 ||
    processing.blur > 0 ||
    processing.quantizeColors > 1;
  const postActive = Object.values(post).some((stage: any) => stage.enabled);

  if (rightCollapsed) {
    return (
      <aside
        className="hidden md:flex w-12 shrink-0 flex-col items-center gap-1 border-l border-hairline bg-base py-2"
        aria-label="Right rail (collapsed)"
      >
        <button
          type="button"
          aria-label="expand right rail"
          title="Expand right rail"
          onClick={toggleRightRail}
          className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
        >
          <PanelRightOpen size={16} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          aria-label="toggle left rail"
          title="Toggle left rail"
          onClick={toggleLeftRail}
          className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
        >
          <PanelLeftClose size={16} strokeWidth={1.75} />
        </button>
        {isLayerLocked && (
          <div className="mt-2 text-amber-400" title="Selected layer is locked">
            <Lock size={14} />
          </div>
        )}
        <span className="mt-8 -rotate-90 whitespace-nowrap text-control text-dim">
          {activeLayer ? activeLayer.name : effectTitle}
        </span>
      </aside>
    );
  }

  return (
    <aside
      className="hidden md:flex w-[22rem] shrink-0 flex-col overflow-y-auto border-l border-hairline bg-base"
      aria-label="Right rail"
    >
      {/* Contextual Layer Transform Panel (D-08, UI-SPEC) */}
      {activeLayer && (
        <CollapsibleGroup
          title={`Transform · ${activeLayer.name}`}
          state={`${activeLayer.blendMode} ${Math.round(activeLayer.opacity * 100)}%`}
          open={openSections.transform}
          onToggle={() => toggleSection('transform')}
          action={
            isLayerLocked ? (
              <span
                role="status"
                aria-label="Layer locked"
                className="flex items-center gap-1 border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-400"
              >
                <Lock size={10} aria-hidden />
                <span>Locked</span>
              </span>
            ) : undefined
          }
        >
          <div className="px-4 pb-3">
            <LayerTransformPanel layer={activeLayer} />
          </div>
        </CollapsibleGroup>
      )}

      {/* Effect Pass Parameters (bound to selected layer stack per D-08) */}
      <CollapsibleGroup
        title={activeLayer ? `Parameters · ${activeLayer.name}` : 'Parameters'}
        state={effectTitle}
        open={openSections.params}
        onToggle={() => toggleSection('params')}
      >
        <div className="px-4 pb-3">
          {isLayerLocked ? (
            <div className="flex flex-col gap-2">
              <div
                role="status"
                className="flex items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300"
              >
                <Lock size={13} className="shrink-0 text-amber-400" aria-hidden />
                <span>Layer is locked. Effect modifications are disabled.</span>
              </div>
              <div className="pointer-events-none opacity-50">
                <EffectInspector disabled={true} />
              </div>
            </div>
          ) : (
            <EffectInspector />
          )}
        </div>
      </CollapsibleGroup>

      <CollapsibleGroup
        title="Settings"
        state="Rec. 601"
        open={openSections.settings}
        onToggle={() => toggleSection('settings')}
        action={
          <span
            role="button"
            tabIndex={0}
            onClick={(event) => {
              event.stopPropagation();
              resetTone();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                resetTone();
              }
            }}
            className="text-[10px] uppercase tracking-wider text-dim hover:text-highlight"
          >
            reset
          </span>
        }
      >
        <ToneControls />
      </CollapsibleGroup>

      <CollapsibleGroup
        title="Processing"
        state={processingActive ? 'global' : 'off'}
        open={openSections.processing}
        onToggle={() => toggleSection('processing')}
      >
        <ProcessingPanel />
      </CollapsibleGroup>

      <CollapsibleGroup
        title="Post-Processing"
        state={postActive ? 'global' : 'off'}
        open={openSections.post}
        onToggle={() => toggleSection('post')}
      >
        <PostProcessingPanel />
      </CollapsibleGroup>

      <CollapsibleGroup
        title="Export"
        state="on-device / api"
        open={openSections.export}
        onToggle={() => toggleSection('export')}
      >
        <ExportDrawer />
      </CollapsibleGroup>

      <CollapsibleGroup
        title="Audio reactivity"
        state={audioState.enabled && audioState.status === 'live' ? 'live' : 'off'}
        open={openSections.audio}
        onToggle={() => toggleSection('audio')}
      >
        <AudioPanel />
      </CollapsibleGroup>

      <CollapsibleGroup
        title="3D scene"
        state={threeDState.primitive}
        open={openSections.threeD}
        onToggle={() => toggleSection('threeD')}
      >
        <ThreeDPanel />
      </CollapsibleGroup>

      <div className="mt-auto flex justify-end border-t border-hairline p-2">
        <button
          type="button"
          aria-label="collapse right rail"
          title="Collapse right rail"
          onClick={toggleRightRail}
          className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
        >
          <PanelRightClose size={16} strokeWidth={1.75} />
        </button>
      </div>
    </aside>
  );
}

function CollapsibleGroup({
  title,
  state,
  open,
  onToggle,
  action,
  children,
}: {
  title: string;
  state: string;
  open: boolean;
  onToggle: () => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-hairline first:border-t-0">
      <div className="flex h-10 w-full items-center justify-between gap-2 px-4 hover:bg-raised transition-colors">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-control text-highlight"
        >
          <span className="flex items-center gap-1.5 font-semibold">
            {open ? (
              <ChevronDown size={13} strokeWidth={2} aria-hidden />
            ) : (
              <ChevronRight size={13} strokeWidth={2} aria-hidden />
            )}
            <span className="truncate">{title}</span>
          </span>
        </button>
        {action}
        <span className="max-w-[110px] truncate text-[11px] font-normal tabular-nums text-dim">
          {state}
        </span>
      </div>
      {open && children}
    </section>
  );
}
