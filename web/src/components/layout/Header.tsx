import { FolderOpen, Layers, Redo2, Undo2 } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import QualityTierBadge from '../ui/QualityTierBadge';

/**
 * Top studio status bar matching the homepage workspace specification:
 * dithr brand link, undo/redo history controls, WebGPU / WebGL2 fallback status,
 * pipeline metadata, export queue toggle, and quality tier control.
 */
export default function Header() {
  const gpuEngine = useStudioStore((s) => s.gpuEngine);
  const undoStack = useStudioStore((s) => s.undoStack);
  const redoStack = useStudioStore((s) => s.redoStack);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const queueJobs = useStudioStore((s) => s.queueJobs);
  const isQueueDrawerOpen = useStudioStore((s) => s.isQueueDrawerOpen);
  const setQueueDrawerOpen = useStudioStore((s) => s.setQueueDrawerOpen);
  const currentProjectName = useStudioStore((s) => s.currentProjectName);
  const projectSaveStatus = useStudioStore((s) => s.projectSaveStatus);
  const isProjectLibraryOpen = useStudioStore((s) => s.isProjectLibraryOpen);
  const setProjectLibraryOpen = useStudioStore((s) => s.setProjectLibraryOpen);

  const isFallback = gpuEngine === 'webgl2';
  const canUndo = undoStack.length > 0;
  const canRedo = redoStack.length > 0;
  const activeJobCount = queueJobs.filter(
    (j) => j.state === 'pending' || j.state === 'rendering' || j.state === 'transcoding'
  ).length;

  return (
    <header
      className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-hairline bg-base px-3 text-control text-dim select-none"
      role="banner"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <a
          href="/"
          title="Return to dithr overview"
          className="font-bold tracking-tight text-highlight hover:text-max transition-colors"
        >
          dithr
        </a>

        <div className="flex items-center gap-1 border-l border-hairline pl-2.5">
          <button
            type="button"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={() => undo()}
            className={`flex h-6 w-6 items-center justify-center border border-hairline bg-raised text-highlight transition-colors hover:border-border-strong hover:bg-active ${
              !canUndo ? 'opacity-40 pointer-events-none' : ''
            }`}
          >
            <Undo2 size={12} aria-hidden />
          </button>
          <button
            type="button"
            aria-label="Redo"
            title="Redo (Ctrl+Y)"
            disabled={!canRedo}
            onClick={() => redo()}
            className={`flex h-6 w-6 items-center justify-center border border-hairline bg-raised text-highlight transition-colors hover:border-border-strong hover:bg-active ${
              !canRedo ? 'opacity-40 pointer-events-none' : ''
            }`}
          >
            <Redo2 size={12} aria-hidden />
          </button>
        </div>

        <button
          type="button"
          aria-label="Open Project Library"
          aria-expanded={isProjectLibraryOpen}
          title={currentProjectName}
          onClick={() => setProjectLibraryOpen(!isProjectLibraryOpen)}
          className={`flex h-6 shrink-0 items-center gap-1.5 border px-2 text-[11px] transition-colors ${
            isProjectLibraryOpen
              ? 'border-highlight bg-active text-max'
              : 'border-hairline bg-raised text-highlight hover:border-border-strong hover:bg-active'
          }`}
        >
          <FolderOpen size={12} aria-hidden />
          <span className="max-w-[160px] truncate">{currentProjectName}</span>
          {projectSaveStatus === 'saving' && <span className="text-[10px] text-dim">Saving...</span>}
          {projectSaveStatus === 'saved' && <span className="text-[10px] text-dim">Saved</span>}
        </button>

        <span
          className="truncate border border-hairline bg-raised px-1.5 py-0.5 text-[11px] font-mono text-highlight"
          title={
            isFallback
              ? 'WebGPU is unavailable in this browser; running on WebGL2 fallback.'
              : 'Running native WebGPU compute and render pipeline.'
          }
        >
          {isFallback ? 'webgl2 fallback' : 'webgpu'}
        </span>
      </div>

      <div className="hidden lg:flex items-center gap-4 text-[11px] text-dim">
        <span>Three.js TSL</span>
        <span>Rec. 601 Linear</span>
        <span className="text-highlight">Local GPU Buffer</span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          aria-label="Toggle export queue"
          aria-pressed={isQueueDrawerOpen}
          title="Export Queue"
          onClick={() => setQueueDrawerOpen(!isQueueDrawerOpen)}
          className={`flex h-6 items-center gap-1.5 border px-2 text-[11px] transition-colors ${
            isQueueDrawerOpen
              ? 'border-highlight bg-active text-max'
              : 'border-hairline bg-raised text-highlight hover:border-border-strong hover:bg-active'
          }`}
        >
          <Layers size={12} aria-hidden />
          <span>Queue</span>
          {activeJobCount > 0 && (
            <span className="border border-hairline bg-panel px-1 text-[10px] tabular-nums text-max">
              {activeJobCount}
            </span>
          )}
        </button>

        <QualityTierBadge />
      </div>
    </header>
  );
}
