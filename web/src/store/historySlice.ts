/**
 * Non-destructive History Stack Slice — Phase 03 Plan 01 (D-01, D-02, T-03-02, WORK-01).
 * Manages immutable undo/redo stacks bounded to MAX_HISTORY_DEPTH = 50 with FIFO pruning.
 * Implements 300ms continuous slider debounce grouping and structuredClone snapshotting.
 */

import type { WorkspaceProjectState_v1 } from '../types/workspace';

export const MAX_HISTORY_DEPTH = 50;
export const CONTINUOUS_DEBOUNCE_MS = 300;

export interface HistorySlice {
  undoStack: WorkspaceProjectState_v1[];
  redoStack: WorkspaceProjectState_v1[];
  isContinuousEditing: boolean;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  pendingSnapshot: WorkspaceProjectState_v1 | null;

  startContinuousAction: (current?: WorkspaceProjectState_v1) => void;
  updateContinuousAction: () => void;
  flushContinuousAction: () => void;
  commitDiscreteAction: (snapshot?: WorkspaceProjectState_v1) => void;
  undo: () => WorkspaceProjectState_v1 | null;
  redo: () => WorkspaceProjectState_v1 | null;
  canUndo: () => boolean;
  canRedo: () => boolean;
  clearHistory: () => void;
  getCurrentWorkspaceState: () => WorkspaceProjectState_v1;
  restoreWorkspaceState: (snapshot: WorkspaceProjectState_v1) => void;
}

export type HistorySliceCreator = (
  set: (partial: any | ((state: any) => any)) => void,
  get: () => any
) => HistorySlice;

export const createHistorySlice: HistorySliceCreator = (set, get) => ({
  undoStack: [],
  redoStack: [],
  isContinuousEditing: false,
  debounceTimer: null,
  pendingSnapshot: null,

  startContinuousAction: (current) => {
    const { isContinuousEditing, debounceTimer } = get();
    if (!isContinuousEditing) {
      const stateToSave = current ?? get().getCurrentWorkspaceState();
      set({
        isContinuousEditing: true,
        pendingSnapshot: structuredClone(stateToSave),
      });
    }

    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    const timer = setTimeout(() => {
      const { pendingSnapshot, undoStack } = get();
      if (pendingSnapshot) {
        const nextStack = [...undoStack, pendingSnapshot];
        while (nextStack.length > MAX_HISTORY_DEPTH) {
          nextStack.shift(); // FIFO eviction per D-02
        }
        set({
          undoStack: nextStack,
          redoStack: [],
          isContinuousEditing: false,
          pendingSnapshot: null,
          debounceTimer: null,
        });
      }
    }, CONTINUOUS_DEBOUNCE_MS);

    set({ debounceTimer: timer });
  },

  updateContinuousAction: () => {
    const { isContinuousEditing, debounceTimer, pendingSnapshot } = get();
    if (!isContinuousEditing || !pendingSnapshot) {
      get().startContinuousAction();
      return;
    }

    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    const timer = setTimeout(() => {
      const { pendingSnapshot: snapshot, undoStack } = get();
      if (snapshot) {
        const nextStack = [...undoStack, snapshot];
        while (nextStack.length > MAX_HISTORY_DEPTH) {
          nextStack.shift();
        }
        set({
          undoStack: nextStack,
          redoStack: [],
          isContinuousEditing: false,
          pendingSnapshot: null,
          debounceTimer: null,
        });
      }
    }, CONTINUOUS_DEBOUNCE_MS);

    set({ debounceTimer: timer });
  },

  flushContinuousAction: () => {
    const { debounceTimer, pendingSnapshot, undoStack } = get();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    if (pendingSnapshot) {
      const nextStack = [...undoStack, pendingSnapshot];
      while (nextStack.length > MAX_HISTORY_DEPTH) {
        nextStack.shift();
      }
      set({
        undoStack: nextStack,
        redoStack: [],
        isContinuousEditing: false,
        pendingSnapshot: null,
        debounceTimer: null,
      });
    }
  },

  commitDiscreteAction: (snapshot) => {
    const { undoStack, debounceTimer, pendingSnapshot } = get();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    // If a continuous action was in flight, ensure its pre-drag snapshot is preserved first
    const baseStack = pendingSnapshot ? [...undoStack, pendingSnapshot] : [...undoStack];
    const snapToCommit = snapshot ? structuredClone(snapshot) : structuredClone(get().getCurrentWorkspaceState());

    const nextStack = [...baseStack, snapToCommit];
    while (nextStack.length > MAX_HISTORY_DEPTH) {
      nextStack.shift(); // FIFO eviction per D-02
    }

    set({
      undoStack: nextStack,
      redoStack: [], // Discrete action invalidates redo branch per D-01
      isContinuousEditing: false,
      pendingSnapshot: null,
      debounceTimer: null,
    });
  },

  undo: () => {
    const { undoStack, redoStack, isContinuousEditing, pendingSnapshot, debounceTimer } = get();

    // If continuous editing is active when undo is pressed, revert directly to pre-drag snapshot
    if (isContinuousEditing && pendingSnapshot) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      const current = structuredClone(get().getCurrentWorkspaceState());
      const targetState = pendingSnapshot;

      set({
        redoStack: [current, ...redoStack],
        isContinuousEditing: false,
        pendingSnapshot: null,
        debounceTimer: null,
      });

      get().restoreWorkspaceState(targetState);
      return targetState;
    }

    if (undoStack.length === 0) {
      return null;
    }

    const targetState = undoStack[undoStack.length - 1];
    const newUndo = undoStack.slice(0, -1);
    const current = structuredClone(get().getCurrentWorkspaceState());

    set({
      undoStack: newUndo,
      redoStack: [current, ...redoStack],
    });

    get().restoreWorkspaceState(targetState);
    return targetState;
  },

  redo: () => {
    const { undoStack, redoStack, debounceTimer } = get();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      set({ debounceTimer: null, isContinuousEditing: false, pendingSnapshot: null });
    }

    if (redoStack.length === 0) {
      return null;
    }

    const targetState = redoStack[0];
    const newRedo = redoStack.slice(1);
    const current = structuredClone(get().getCurrentWorkspaceState());

    const nextUndo = [...undoStack, current];
    while (nextUndo.length > MAX_HISTORY_DEPTH) {
      nextUndo.shift();
    }

    set({
      undoStack: nextUndo,
      redoStack: newRedo,
    });

    get().restoreWorkspaceState(targetState);
    return targetState;
  },

  canUndo: () => {
    const { undoStack, isContinuousEditing, pendingSnapshot } = get();
    return (isContinuousEditing && pendingSnapshot !== null) || undoStack.length > 0;
  },

  canRedo: () => {
    const { redoStack } = get();
    return redoStack.length > 0;
  },

  clearHistory: () => {
    const { debounceTimer } = get();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    set({
      undoStack: [],
      redoStack: [],
      isContinuousEditing: false,
      pendingSnapshot: null,
      debounceTimer: null,
    });
  },

  getCurrentWorkspaceState: () => {
    // Default implementation if not overridden by root store
    const state = get();
    return {
      version: 1,
      timestamp: Date.now(),
      name: 'Untitled Project',
      layers: state.layers ?? [],
      activeLayerId: state.activeLayerId ?? null,
      tone: state.tone,
      processing: state.processing,
      postProcessing: state.postProcessing,
      ascii: state.ascii,
      timeline: state.timeline ?? {
        currentTimeMs: 0,
        durationMs: 5000,
        fps: 60,
        isLooping: true,
        tracks: [],
      },
      viewSettings: {
        zoom: state.zoom ?? 1,
        pan: state.pan ?? { x: 0, y: 0 },
        splitCompareActive: false,
        splitPosition: 0.5,
        theme: state.studioTheme ?? 'default',
        themeMode: state.theme ?? 'dark',
      },
    };
  },

  restoreWorkspaceState: (snapshot: WorkspaceProjectState_v1) => {
    // Default implementation if not overridden by root store
    set({
      tone: snapshot.tone,
      processing: snapshot.processing,
      postProcessing: snapshot.postProcessing,
      ascii: snapshot.ascii,
    });
  },
});
