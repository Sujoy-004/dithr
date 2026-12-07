/**
 * Global Workspace Keyboard Shortcuts Hook — Phase 03 Plan 07 (D-21, T-03-13).
 *
 * Centralizes studio shortcuts (Undo, Redo, Play/Pause, Delete, Duplicate,
 * Hold-to-Compare) with strict DOM focus suppression when typing in inputs,
 * textareas, selects, contentEditable elements, or interacting with comboboxes
 * and sliders.
 */

import { useEffect } from 'react';
import { useStudioStore } from '../store/useStudioStore';

function isEditableElement(el: Element | EventTarget | null): boolean {
  if (!el || typeof (el as HTMLElement).tagName !== 'string') {
    return false;
  }
  const htmlEl = el as HTMLElement;
  const tag = htmlEl.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  if (htmlEl.isContentEditable) {
    return true;
  }
  const ce = htmlEl.getAttribute?.('contenteditable');
  if (ce === '' || ce === 'true' || ce === 'plaintext-only') {
    return true;
  }
  const role = htmlEl.getAttribute?.('role');
  if (role === 'combobox' || role === 'slider') {
    return true;
  }
  if (typeof htmlEl.closest === 'function') {
    const ancestor = htmlEl.closest(
      '[contenteditable="true"], [contenteditable=""], [role="combobox"], [role="slider"]'
    );
    if (ancestor) {
      return true;
    }
  }
  return false;
}

function isVideoElementFocused(event: KeyboardEvent): boolean {
  const targetTag =
    event.target && typeof (event.target as HTMLElement).tagName === 'string'
      ? (event.target as HTMLElement).tagName.toLowerCase()
      : '';
  if (targetTag === 'video') return true;
  if (
    typeof document !== 'undefined' &&
    document.activeElement &&
    document.activeElement.tagName.toLowerCase() === 'video'
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if the event target or currently active DOM element is an input,
 * textarea, select, contentEditable, combobox, or slider (D-21, T-03-13).
 */
export function isInputFocused(event: KeyboardEvent): boolean {
  if (isEditableElement(event.target)) {
    return true;
  }
  if (typeof document !== 'undefined' && isEditableElement(document.activeElement)) {
    return true;
  }
  return false;
}

export function useWorkspaceShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInputFocused(event)) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const lowerKey = event.key.toLowerCase();

      // Ctrl+Z / Cmd+Z -> Undo
      if (mod && !event.shiftKey && !event.altKey && lowerKey === 'z') {
        event.preventDefault();
        useStudioStore.getState().undo();
        return;
      }

      // Ctrl+Y / Ctrl+Shift+Z / Cmd+Shift+Z -> Redo
      if (
        mod &&
        !event.altKey &&
        ((lowerKey === 'y' && !event.shiftKey) || (lowerKey === 'z' && event.shiftKey))
      ) {
        event.preventDefault();
        useStudioStore.getState().redo();
        return;
      }

      // Ctrl+D / Cmd+D -> Duplicate active layer
      if (mod && !event.shiftKey && !event.altKey && lowerKey === 'd') {
        event.preventDefault();
        const state = useStudioStore.getState();
        if (state.activeLayerId) {
          state.duplicateLayer(state.activeLayerId);
        }
        return;
      }

      // Space -> Toggle timeline playback (suppressed when video element has focus)
      if (!mod && !event.altKey && (event.code === 'Space' || event.key === ' ')) {
        if (isVideoElementFocused(event)) {
          return;
        }
        event.preventDefault();
        const state = useStudioStore.getState();
        state.toggleTimelinePlay();
        if (state.mediaType === 'video') {
          state.togglePlay();
        }
        return;
      }

      // Delete / Backspace -> Delete selected keyframe diamond, else active unlocked layer
      if (!mod && !event.altKey && (event.key === 'Delete' || event.key === 'Backspace')) {
        const state = useStudioStore.getState();
        if (state.selectedKeyframeId) {
          event.preventDefault();
          state.removeKeyframe(state.selectedKeyframeId);
          return;
        }
        if (state.activeLayerId) {
          const activeLayer = state.layers.find((l) => l.id === state.activeLayerId);
          if (activeLayer && !activeLayer.locked) {
            event.preventDefault();
            state.removeLayer(activeLayer.id);
          }
        }
        return;
      }

      // '\' -> Hold to preview original media
      if (!mod && !event.altKey && (event.key === '\\' || event.code === 'Backslash')) {
        if (event.repeat) return;
        useStudioStore.getState().setHoldingCompare(true);
      }
    };

    const releaseHoldCompare = () => {
      if (useStudioStore.getState().isHoldingCompare) {
        useStudioStore.getState().setHoldingCompare(false);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === '\\' || event.code === 'Backslash') {
        releaseHoldCompare();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseHoldCompare);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseHoldCompare);
    };
  }, []);
}
