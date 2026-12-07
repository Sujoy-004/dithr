import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useStudioStore } from '../store/useStudioStore';
import { useWorkspaceShortcuts, isInputFocused } from '../hooks/useWorkspaceShortcuts';
import { createKeyframe } from '../types/timeline';

function ShortcutHarness() {
  useWorkspaceShortcuts();
  return React.createElement('div', { 'data-testid': 'shortcut-harness' });
}

function resetStore() {
  useStudioStore.getState().clearHistory();
  useStudioStore.setState({
    layers: [],
    activeLayerId: null,
    activeStack: [],
    selectedPassId: null,
    tracks: [],
    selectedKeyframeId: null,
    timelineIsPlaying: false,
    isHoldingCompare: false,
    isComparisonActive: false,
    mediaType: null,
  });
}

describe('useWorkspaceShortcuts (D-21, T-03-13)', () => {
  beforeEach(() => {
    resetStore();
  });

  afterEach(() => {
    cleanup();
    resetStore();
  });

  it('dispatches Ctrl+Z (undo) and Ctrl+Y / Ctrl+Shift+Z (redo) with preventDefault', () => {
    render(React.createElement(ShortcutHarness));

    const store = useStudioStore.getState();
    store.addLayer({ name: 'Layer A' });
    const layerBId = store.addLayer({ name: 'Layer B' });
    expect(useStudioStore.getState().layers).toHaveLength(2);
    expect(useStudioStore.getState().undoStack.length).toBeGreaterThan(0);

    // Ctrl+Z -> undo
    const undoEvent = new KeyboardEvent('keydown', {
      key: 'z',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(undoEvent);
    });
    expect(undoEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(1);

    // Ctrl+Y -> redo
    const redoEvent = new KeyboardEvent('keydown', {
      key: 'y',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(redoEvent);
    });
    expect(redoEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(2);
    expect(useStudioStore.getState().layers[1].id).toBe(layerBId);

    // Undo again then Ctrl+Shift+Z -> redo
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true })
      );
    });
    expect(useStudioStore.getState().layers).toHaveLength(1);

    const shiftRedoEvent = new KeyboardEvent('keydown', {
      key: 'Z',
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(shiftRedoEvent);
    });
    expect(shiftRedoEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(2);
  });

  it('toggles timeline playback on Space and prevents default page scroll', () => {
    render(React.createElement(ShortcutHarness));
    expect(useStudioStore.getState().timelineIsPlaying).toBe(false);

    const spaceDown = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(spaceDown);
    });
    expect(spaceDown.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().timelineIsPlaying).toBe(true);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', code: 'Space', cancelable: true })
      );
    });
    expect(useStudioStore.getState().timelineIsPlaying).toBe(false);
  });

  it('duplicates active layer on Ctrl+D and prevents browser bookmark default', () => {
    render(React.createElement(ShortcutHarness));
    const layerId = useStudioStore.getState().addLayer({ name: 'Base Layer' });
    useStudioStore.getState().setActiveLayerId(layerId);

    const dupEvent = new KeyboardEvent('keydown', {
      key: 'd',
      ctrlKey: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(dupEvent);
    });

    expect(dupEvent.defaultPrevented).toBe(true);
    expect(useStudioStore.getState().layers).toHaveLength(2);
  });

  it('deletes selected keyframe first, otherwise deletes unlocked active layer on Delete/Backspace', () => {
    render(React.createElement(ShortcutHarness));
    const store = useStudioStore.getState();
    const layerId = store.addLayer({ name: 'Target Layer' });
    const track = store.addTrack({
      layerId,
      target: 'opacity',
      paramKey: 'opacity',
      keyframes: [],
    });
    expect(track).not.toBeNull();

    const kf = createKeyframe(500, 0.5, 'linear');
    store.addKeyframe(track!.id, kf);
    store.selectKeyframe(kf.id);

    // First Delete removes the selected keyframe, keeping the layer
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
    });
    expect(useStudioStore.getState().selectedKeyframeId).toBeNull();
    expect(useStudioStore.getState().tracks[0].keyframes).toHaveLength(0);
    expect(useStudioStore.getState().layers).toHaveLength(1);

    // Locked layer is protected from Delete
    useStudioStore.getState().toggleLayerLock(layerId);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', cancelable: true }));
    });
    expect(useStudioStore.getState().layers).toHaveLength(1);

    // Unlock and Delete removes the layer
    useStudioStore.getState().toggleLayerLock(layerId);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true }));
    });
    expect(useStudioStore.getState().layers).toHaveLength(0);
  });

  it('activates hold-to-compare on backslash keydown and releases on keyup', () => {
    render(React.createElement(ShortcutHarness));
    expect(useStudioStore.getState().isHoldingCompare).toBe(false);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '\\', code: 'Backslash' }));
    });
    expect(useStudioStore.getState().isHoldingCompare).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: '\\', code: 'Backslash' }));
    });
    expect(useStudioStore.getState().isHoldingCompare).toBe(false);
  });

  it('suppresses shortcuts when typing in inputs, textareas, selects, contentEditable, combobox, or slider', () => {
    render(React.createElement(ShortcutHarness));
    const store = useStudioStore.getState();
    const layerId = store.addLayer({ name: 'Protected Layer' });
    store.setActiveLayerId(layerId);

    const elements: HTMLElement[] = [];
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const select = document.createElement('select');
    const editableDiv = document.createElement('div');
    editableDiv.setAttribute('contenteditable', 'true');
    const combobox = document.createElement('div');
    combobox.setAttribute('role', 'combobox');
    combobox.tabIndex = 0;
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    slider.tabIndex = 0;

    elements.push(input, textarea, select, editableDiv, combobox, slider);
    for (const el of elements) {
      document.body.appendChild(el);
      el.focus();

      const event = new KeyboardEvent('keydown', {
        key: 'Delete',
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(event);
      expect(isInputFocused(event)).toBe(true);
      expect(useStudioStore.getState().layers).toHaveLength(1);

      const spaceEvent = new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(spaceEvent);
      expect(useStudioStore.getState().timelineIsPlaying).toBe(false);
      expect(spaceEvent.defaultPrevented).toBe(false);

      const undoEvent = new KeyboardEvent('keydown', {
        key: 'z',
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(undoEvent);
      expect(useStudioStore.getState().layers).toHaveLength(1);

      el.remove();
    }
  });
});
