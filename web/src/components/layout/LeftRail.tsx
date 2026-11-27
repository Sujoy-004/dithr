import { useState } from 'react';
import {
  Info,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  ScrollText,
  Sliders,
} from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import SourceAndShaderPanel from '../panels/SourceAndShaderPanel';
import PresetsPanel from '../panels/PresetsPanel';
import LayerDeckPanel from '../panels/LayerDeckPanel';
import StudioModals, { type StudioModalKind } from '../ui/StudioModals';

/**
 * Desktop left docked rail (288px). Hidden on viewports below 768px where
 * MobileSheet takes over so the canvas fills the viewport.
 * Features dedicated "Layers" and "Effects" tabs per D-07 and UI-SPEC.
 */
export default function LeftRail() {
  const layers = useStudioStore((s) => s.layers);
  const activeLayerId = useStudioStore((s) => s.activeLayerId);
  const setSelectedLayer = useStudioStore((s) => s.setSelectedLayer);
  const activeStack = useStudioStore((s) => s.activeStack);
  const selectedPassId = useStudioStore((s) => s.selectedPassId);
  const setSelectedPassId = useStudioStore((s) => s.setSelectedPassId);
  const leftCollapsed = useStudioStore((s) => s.leftCollapsed);
  const toggleLeftRail = useStudioStore((s) => s.toggleLeftRail);
  const toggleRightRail = useStudioStore((s) => s.toggleRightRail);
  const [activeTab, setActiveTab] = useState<'layers' | 'effects'>('layers');
  const [modal, setModal] = useState<StudioModalKind | null>(null);

  if (leftCollapsed) {
    return (
      <aside
        className="hidden md:flex w-12 shrink-0 flex-col items-center gap-1 border-r border-hairline bg-base py-2"
        aria-label="Left rail (collapsed)"
      >
        <button
          type="button"
          aria-label="expand left rail"
          title="Expand left rail"
          onClick={toggleLeftRail}
          className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
        >
          <PanelLeftOpen size={16} strokeWidth={1.75} />
        </button>

        {/* Tab switch button in collapsed rail */}
        <button
          type="button"
          aria-label={activeTab === 'layers' ? 'Switch to effects' : 'Switch to layers'}
          title={activeTab === 'layers' ? 'Showing Layers — Click for Effects' : 'Showing Effects — Click for Layers'}
          onClick={() => setActiveTab(activeTab === 'layers' ? 'effects' : 'layers')}
          className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
        >
          {activeTab === 'layers' ? <Layers size={15} /> : <Sliders size={15} />}
        </button>

        <div className="my-1 w-6 border-b border-hairline" />

        {activeTab === 'layers' &&
          layers.map((layer, idx) => {
            const isSelected = activeLayerId === layer.id;
            return (
              <button
                key={layer.id}
                type="button"
                aria-label={`select layer ${layer.name}`}
                title={layer.name}
                onClick={() => setSelectedLayer(layer.id)}
                className={`flex h-8 w-8 items-center justify-center text-[10px] font-bold uppercase transition-colors ${
                  isSelected
                    ? 'border border-[#e1ff00]/60 bg-[#181a1d] text-max'
                    : 'text-dim hover:bg-active hover:text-highlight'
                }`}
              >
                L{idx + 1}
              </button>
            );
          })}

        {activeTab === 'effects' &&
          activeStack.map((pass) => {
            const isSelected = selectedPassId === pass.instanceId;
            return (
              <button
                key={pass.instanceId}
                type="button"
                aria-label={`select ${pass.effectId}`}
                title={pass.effectId}
                onClick={() => setSelectedPassId(pass.instanceId)}
                className={`flex h-8 w-8 items-center justify-center text-[10px] font-bold uppercase transition-colors ${
                  isSelected ? 'bg-active text-max' : 'text-dim hover:bg-active hover:text-highlight'
                }`}
              >
                {pass.effectId.slice(0, 2)}
              </button>
            );
          })}

        <div className="mt-auto">
          <button
            type="button"
            aria-label="toggle right rail"
            title="Toggle right rail"
            onClick={toggleRightRail}
            className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
          >
            <PanelRightClose size={16} strokeWidth={1.75} />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="hidden md:flex w-72 shrink-0 flex-col overflow-y-auto border-r border-hairline bg-base"
      aria-label="Left rail"
    >
      {/* Top Tab Bar: Layers vs Effects (D-07, UI-SPEC) */}
      <div className="flex h-9 border-b border-hairline bg-base shrink-0" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'layers'}
          aria-label="Layers tab"
          onClick={() => setActiveTab('layers')}
          className={`flex-1 flex items-center justify-center gap-1.5 text-control uppercase tracking-wider font-medium transition-colors ${
            activeTab === 'layers'
              ? 'border-b-2 border-highlight text-highlight bg-raised'
              : 'text-dim hover:text-highlight hover:bg-raised'
          }`}
        >
          <Layers size={13} aria-hidden />
          <span>Layers</span>
          {layers.length > 0 && (
            <span className="text-[10px] tabular-nums text-dim">({layers.length})</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'effects'}
          aria-label="Effects tab"
          onClick={() => setActiveTab('effects')}
          className={`flex-1 flex items-center justify-center gap-1.5 text-control uppercase tracking-wider font-medium transition-colors ${
            activeTab === 'effects'
              ? 'border-b-2 border-highlight text-highlight bg-raised'
              : 'text-dim hover:text-highlight hover:bg-raised'
          }`}
        >
          <Sliders size={13} aria-hidden />
          <span>Effects</span>
          {activeStack.length > 0 && (
            <span className="text-[10px] tabular-nums text-dim">({activeStack.length})</span>
          )}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {activeTab === 'layers' ? (
          <LayerDeckPanel />
        ) : (
          <>
            <SourceAndShaderPanel section="all" />

            <section className="border-t border-hairline">
              <div className="flex h-9 items-center justify-between px-4 text-[10px] uppercase tracking-[0.16em] text-dim">
                <span>Presets</span>
                <span className="tabular-nums">built-in + custom</span>
              </div>
              <PresetsPanel />
            </section>
          </>
        )}
      </div>

      <div className="mt-auto flex items-center justify-between border-t border-hairline p-2">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setModal('about')}
            title="About dithr studio"
            className="flex h-7 items-center gap-1 px-1.5 text-[10px] uppercase tracking-wider text-dim hover:bg-active hover:text-highlight"
          >
            <Info size={11} aria-hidden />
            <span>About</span>
          </button>
          <button
            type="button"
            onClick={() => setModal('changelog')}
            title="Changelog"
            className="flex h-7 items-center gap-1 px-1.5 text-[10px] uppercase tracking-wider text-dim hover:bg-active hover:text-highlight"
          >
            <ScrollText size={11} aria-hidden />
            <span>Changelog</span>
          </button>
          <a
            href="/"
            title="Return to dithr overview"
            className="flex h-7 items-center px-1.5 text-[10px] uppercase tracking-wider text-dim hover:bg-active hover:text-highlight"
          >
            /
          </a>
        </div>
        <div className="flex items-center">
          <button
            type="button"
            aria-label="collapse left rail"
            title="Collapse left rail"
            onClick={toggleLeftRail}
            className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
          >
            <PanelLeftClose size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="toggle right rail"
            title="Toggle right rail"
            onClick={toggleRightRail}
            className="flex h-8 w-8 items-center justify-center text-dim hover:bg-active hover:text-highlight"
          >
            <PanelRightClose size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <StudioModals kind={modal} onClose={() => setModal(null)} />
    </aside>
  );
}
