import { useEffect, useRef, useState } from 'react';
import { useStudioStore } from './store/useStudioStore';
import { useWorkspaceShortcuts } from './hooks/useWorkspaceShortcuts';
import {
  clearSession,
  hasRecoverableSession,
  loadSession,
  reconcileRecoveryWithProject,
} from './services/sessionRecovery';
import { getProject, setLastActiveProjectId } from './services/projectStorage';
import { scheduleProjectSave, startAutosaveCoordinator } from './services/autosaveCoordinator';
import { decodeRecipeFromHash } from './services/presetSharing';
import Header from './components/layout/Header';
import LeftRail from './components/layout/LeftRail';
import CenterStage from './components/layout/CenterStage';
import RightRail from './components/layout/RightRail';
import MobileSheet from './components/layout/MobileSheet';
import ExportQueueDrawer from './components/panels/ExportQueueDrawer';
import RecoveryPromptModal from './components/modals/RecoveryPromptModal';
import ProjectLibraryModal from './components/modals/ProjectLibraryModal';

/**
 * Apply a #recipe=... URL hash as a visual-only recipe (04-03, D-13).
 * Runs after startup media hydration so loaded media is preserved; corrupt
 * tokens surface the UI-SPEC banner without touching the workspace.
 */
function applyHashRecipe(hash: string): void {
  if (!hash.startsWith('#recipe=')) return;
  const store = useStudioStore.getState();
  let recipe: ReturnType<typeof decodeRecipeFromHash> = null;
  try {
    recipe = decodeRecipeFromHash(hash);
    if (recipe) store.applyRecipePreset(recipe);
  } catch {
    recipe = null;
  }
  if (!recipe) {
    store.setErrorBanner({
      title: 'Recipe link could not be loaded',
      detail: 'The shared #recipe= URL is incomplete or corrupted.',
      recovery: 'Request a fresh recipe link or import a .json preset file instead.',
    });
  }
}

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

  const [recoveryOpen, setRecoveryOpen] = useState<boolean>(false);
  const pendingHashRecipeRef = useRef(false);
  const [recoveryMeta, setRecoveryMeta] = useState<{ projectName: string | null; hasSavedProject: boolean }>({
    projectName: null,
    hasSavedProject: false,
  });
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  useEffect(() => {
    document.documentElement.dataset.theme = studioTheme;
  }, [studioTheme]);

  // Load the local project library list and reconcile crash recovery with
  // the saved project on mount (non-blocking, 04-01/04-02 D-07). The prompt
  // opens only via reconcileRecoveryWithProject — never synchronously.
  useEffect(() => {
    void useStudioStore.getState().refreshProjects();
    let cancelled = false;
    void (async () => {
      if (hasRecoverableSession()) {
        const recovered = await loadSession();
        if (recovered && !cancelled) {
          const savedProject = recovered.state.projectId
            ? await getProject(recovered.state.projectId)
            : null;
          if (!cancelled) {
            const decision = reconcileRecoveryWithProject(recovered.state, savedProject);
            if (decision === 'prompt') {
              setRecoveryMeta({ projectName: savedProject?.name ?? null, hasSavedProject: Boolean(savedProject) });
              setRecoveryOpen(true);
              // Defer any #recipe= until the user resolves Restore/Discard (review M-4).
              pendingHashRecipeRef.current = window.location.hash.startsWith('#recipe=');
            } else if (decision === 'discard_stale') {
              await clearSession();
            }
          }
        }
      }
      // #recipe= applies last, on top of hydrated media (Pitfall 4, D-13),
      // unless a recovery prompt is pending (deferred to modal resolution).
      if (!cancelled && !pendingHashRecipeRef.current) applyHashRecipe(window.location.hash);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  // Durable debounced project autosave + crash snapshot (04-02, PERSIST-02).
  useEffect(() => startAutosaveCoordinator(), []);

  useEffect(() => {
    const onHashChange = () => applyHashRecipe(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleRestoreSession = async () => {
    const store = useStudioStore.getState();
    const recovered = await loadSession();
    if (!recovered?.state) {
      store.setErrorBanner({
        title: 'Session could not be restored',
        detail: 'The saved session data was missing or corrupted.',
        recovery: 'Start a new workspace and re-upload your media.',
      });
      setRecoveryOpen(false);
      return;
    }

    const savedProject = recovered.state.projectId
      ? await getProject(recovered.state.projectId)
      : null;

    if (savedProject) {
      store.restoreWorkspaceState(recovered.state, {
        currentProjectId: savedProject.id,
        currentProjectName: savedProject.name,
        currentProjectRevision: savedProject.revision,
        projectSaveStatus: 'saved',
      });
      setLastActiveProjectId(savedProject.id);
    } else {
      store.restoreWorkspaceState(recovered.state, {
        currentProjectId: null,
        currentProjectName: 'Untitled Project',
        currentProjectRevision: 0,
        projectSaveStatus: 'idle',
      });
      setLastActiveProjectId(null);
    }

    const { missingMediaIds } = await store.restoreSessionMedia(
      recovered.state.layers,
      recovered.mediaMap
    );

    const allMissing = new Set<string>([
      ...(recovered.missingMediaIds ?? []),
      ...missingMediaIds,
    ]);

    if (allMissing.size > 0) {
      store.setErrorBanner({
        title: 'Project media could not be restored',
        detail: `${allMissing.size} media asset(s) were missing, expired, or unavailable in browser storage. Your effect stack and keyframes remain intact.`,
        recovery: 'Select the affected layer(s) and re-upload their media files.',
      });
    }

    // Restored unsaved edits that differ from the saved project stay dirty
    // and autosave on the normal debounce (never silently overwriting here).
    if (
      savedProject &&
      (recovered.state.timestamp > savedProject.updatedAt ||
        JSON.stringify(recovered.state.layers) !== JSON.stringify(savedProject.state.layers))
    ) {
      scheduleProjectSave();
    }

    setRecoveryOpen(false);
    if (pendingHashRecipeRef.current) {
      pendingHashRecipeRef.current = false;
      applyHashRecipe(window.location.hash);
    }
  };

  const handleDiscardSession = async () => {
    await clearSession();
    setRecoveryOpen(false);
    if (pendingHashRecipeRef.current) {
      pendingHashRecipeRef.current = false;
      applyHashRecipe(window.location.hash);
    }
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
        projectName={recoveryMeta.projectName}
        hasSavedProject={recoveryMeta.hasSavedProject}
        onRestore={handleRestoreSession}
        onDiscard={handleDiscardSession}
      />

      <ProjectLibraryModal />
    </div>
  );
}
