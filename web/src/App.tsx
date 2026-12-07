import { useEffect, useState } from 'react';
import { useStudioStore } from './store/useStudioStore';
import { useWorkspaceShortcuts } from './hooks/useWorkspaceShortcuts';
import {
  clearSession,
  hasRecoverableSession,
  loadSession,
  saveSession,
} from './services/sessionRecovery';
import Header from './components/layout/Header';
import LeftRail from './components/layout/LeftRail';
import CenterStage from './components/layout/CenterStage';
import RightRail from './components/layout/RightRail';
import MobileSheet from './components/layout/MobileSheet';
import ExportQueueDrawer from './components/panels/ExportQueueDrawer';
import RecoveryPromptModal from './components/modals/RecoveryPromptModal';

/**
 * Studio shell: desktop three-column workspace (LeftRail / CenterStage / RightRail),
 * mobile full-height canvas with frosted-glass bottom sheet, global shortcuts,
 * session crash recovery prompt, and floating export queue drawer.
 */
export default function App() {
  useWorkspaceShortcuts();

  const studioTheme = useStudioStore((s) => s.studioTheme);
  const zoom = useStudioStore((s) => s.zoom);
  const dimensions = useStudioStore((s) => s.dimensions);
  const activeTier = useStudioStore((s) => s.activeTier);
  const renderStatus = useStudioStore((s) => s.renderStatus);
  const setLeftCollapsed = useStudioStore((s) => s.setLeftCollapsed);
  const setRightCollapsed = useStudioStore((s) => s.setRightCollapsed);

  const [recoveryOpen, setRecoveryOpen] = useState<boolean>(() => hasRecoverableSession());
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    document.documentElement.dataset.theme = studioTheme;
  }, [studioTheme]);

  useEffect(() => {
    const handleResize = () => {
      const desktop = window.innerWidth >= 768;
      setIsDesktop(desktop);
      if (!desktop) {
        setLeftCollapsed(true);
        setRightCollapsed(true);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [setLeftCollapsed, setRightCollapsed]);

  // Persist active workspace snapshots to sessionStorage for crash recovery (D-03)
  useEffect(() => {
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = useStudioStore.subscribe((state) => {
      if (state.layers.length === 0 && state.activeStack.length === 0 && state.tracks.length === 0) {
        return;
      }
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const snapshot = useStudioStore.getState().getCurrentWorkspaceState();
        void saveSession(snapshot);
      }, 1000);
    });
    return () => {
      unsubscribe();
      if (saveTimer) clearTimeout(saveTimer);
    };
  }, []);

  const handleRestoreSession = async () => {
    const recovered = await loadSession();
    if (recovered?.state) {
      const store = useStudioStore.getState();
      store.restoreWorkspaceState(recovered.state);

      if (recovered.mediaMap && recovered.mediaMap.size > 0) {
        for (const layer of recovered.state.layers) {
          if (layer.mediaId && recovered.mediaMap.has(layer.mediaId)) {
            const blob = recovered.mediaMap.get(layer.mediaId)!;
            const file =
              blob instanceof File
                ? blob
                : new File([blob], layer.mediaName || 'recovered-media', {
                    type: blob.type || 'image/png',
                  });
            await store.loadMediaFile(file);
            break;
          }
        }
      }
    }
    setRecoveryOpen(false);
  };

  const handleDiscardSession = async () => {
    await clearSession();
    setRecoveryOpen(false);
  };

  const targetFps = activeTier === 'high' ? '60fps' : '30fps';
  const renderStatusText =
    renderStatus === 'active'
      ? `render: active (${targetFps})`
      : 'render: paused (idle standby)';

  return (
    <div className="flex h-full w-full flex-col bg-base text-default">
      <Header />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {isDesktop && <LeftRail />}
        <CenterStage />
        {isDesktop && <RightRail />}
        {!isDesktop && <MobileSheet />}
      </main>

      <footer
        className="hidden md:flex h-7 shrink-0 items-center justify-between border-t border-hairline px-3 text-[11px] text-dim select-none"
        role="contentinfo"
      >
        <span className="tabular-nums truncate">
          zoom {Math.round(zoom * 100)}%
          {dimensions ? ` / ${dimensions.width}x${dimensions.height}` : ''}
        </span>
        <span className="tabular-nums truncate text-highlight">{renderStatusText}</span>
        <span className="truncate">Rec. 601 Linear</span>
      </footer>

      <ExportQueueDrawer />

      <RecoveryPromptModal
        isOpen={recoveryOpen}
        onRestore={handleRestoreSession}
        onDiscard={handleDiscardSession}
      />
    </div>
  );
}
