/**
 * Automated UI Component & Interaction Tests — Phase 03 Plan 03 (D-07, D-08, D-20, T-03-05, T-03-06, WORK-03).
 * Verifies LayerDeckPanel rendering, selection, visibility/lock toggles, duplicate/delete,
 * reordering, RightRail contextual binding, and locked inspector suppression.
 */

import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useStudioStore } from '../store/useStudioStore';
import LayerDeckPanel, { sanitizeLayerName } from '../components/panels/LayerDeckPanel';
import LayerTransformPanel from '../components/panels/LayerTransformPanel';
import RightRail from '../components/layout/RightRail';
import LeftRail from '../components/layout/LeftRail';

describe('Layer Deck UI & Inspector Binding (Task 3: D-07, D-08, D-20, WORK-03)', () => {
  beforeEach(() => {
    act(() => {
      useStudioStore.setState({
        layers: [],
        activeLayerId: null,
        activeStack: [],
        selectedPassId: null,
        activeTier: 'medium',
        leftCollapsed: false,
        rightCollapsed: false,
      });
    });
  });

  describe('LayerDeckPanel Rendering & Interaction (D-07, UI-SPEC)', () => {
    it('renders empty state when no layers exist with an affordance to create one', () => {
      render(React.createElement(LayerDeckPanel));
      expect(screen.getByText('No layers created yet.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /create first layer/i })).toBeInTheDocument();
    });

    it('renders layer cards with names, order numbers, and action buttons', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Background' });
        useStudioStore.getState().addLayer({ name: 'Retro Grid' });
      });

      render(React.createElement(LayerDeckPanel));
      expect(screen.getByText('Background')).toBeInTheDocument();
      expect(screen.getByText('Retro Grid')).toBeInTheDocument();

      const items = screen.getAllByRole('listitem');
      expect(items).toHaveLength(2);
      expect(screen.getByText('1')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('highlights the selected layer with accent border styling (UI-SPEC)', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Base Art' });
        const l2 = useStudioStore.getState().addLayer({ name: 'Overlay' });
        useStudioStore.getState().setSelectedLayer(l2);
      });

      render(React.createElement(LayerDeckPanel));
      const items = screen.getAllByRole('listitem');
      expect(items[0]).toHaveAttribute('data-selected', 'false');
      expect(items[1]).toHaveAttribute('data-selected', 'true');
      expect(items[1].className).toContain('border-[#e1ff00]/60');
      expect(items[1].className).toContain('bg-[#181a1d]');
    });

    it('toggles visibility when eye icon is clicked', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Visual Layer', visible: true });
      });

      render(React.createElement(LayerDeckPanel));
      const hideBtn = screen.getByRole('button', { name: /hide layer/i });
      act(() => {
        fireEvent.click(hideBtn);
      });

      expect(useStudioStore.getState().layers[0].visible).toBe(false);
      expect(screen.getByRole('button', { name: /show layer/i })).toBeInTheDocument();
    });

    it('toggles lock state when lock icon is clicked', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Protected Layer', locked: false });
      });

      render(React.createElement(LayerDeckPanel));
      const lockBtn = screen.getByRole('button', { name: /lock layer/i });
      act(() => {
        fireEvent.click(lockBtn);
      });

      expect(useStudioStore.getState().layers[0].locked).toBe(true);
      expect(screen.getByRole('button', { name: /unlock layer/i })).toBeInTheDocument();
    });

    it('duplicates layer on duplicate button click with fresh ID and selects it', () => {
      let originalId = '';
      act(() => {
        originalId = useStudioStore.getState().addLayer({
          name: 'Original',
          stack: [
            {
              instanceId: 'dither-1',
              effectId: 'dither',
              enabled: true,
              intensity: 0.8,
              blendMode: 'normal',
              parameters: { steps: 4 },
            },
          ],
        });
      });

      render(React.createElement(LayerDeckPanel));
      const dupBtn = screen.getByRole('button', { name: /duplicate layer/i });
      act(() => {
        fireEvent.click(dupBtn);
      });

      const state = useStudioStore.getState();
      expect(state.layers).toHaveLength(2);
      expect(state.layers[1].name).toBe('Original Copy');
      expect(state.layers[1].id).not.toBe(originalId);
      expect(state.activeLayerId).toBe(state.layers[1].id);
      expect(state.layers[1].stack[0].instanceId).not.toBe('dither-1');
    });

    it('deletes layer on trash button click and shifts active selection fallback', () => {
      let l1 = '';
      let l2 = '';
      act(() => {
        l1 = useStudioStore.getState().addLayer({ name: 'Layer 1' });
        l2 = useStudioStore.getState().addLayer({ name: 'Layer 2' });
        useStudioStore.getState().setSelectedLayer(l2);
      });

      render(React.createElement(LayerDeckPanel));
      const deleteButtons = screen.getAllByRole('button', { name: /delete layer/i });
      act(() => {
        fireEvent.click(deleteButtons[1]); // Delete Layer 2
      });

      const state = useStudioStore.getState();
      expect(state.layers).toHaveLength(1);
      expect(state.layers[0].id).toBe(l1);
      expect(state.activeLayerId).toBe(l1);
    });

    it('reorders layers via Move Up / Move Down buttons', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'First' });
        useStudioStore.getState().addLayer({ name: 'Second' });
      });

      render(React.createElement(LayerDeckPanel));
      const moveDownBtns = screen.getAllByRole('button', { name: /move layer down/i });
      act(() => {
        fireEvent.click(moveDownBtns[0]); // Move First down
      });

      expect(useStudioStore.getState().layers.map((l) => l.name)).toEqual(['Second', 'First']);
    });

    it('sanitizes inline layer rename to max 64 chars and strips control characters (T-03-05)', () => {
      expect(sanitizeLayerName('   Clean Layer   ')).toBe('Clean Layer');
      expect(sanitizeLayerName('Layer\x00\x1F\x7FName')).toBe('LayerName');
      const longName = 'A'.repeat(80);
      expect(sanitizeLayerName(longName)).toHaveLength(64);

      act(() => {
        useStudioStore.getState().addLayer({ name: 'Initial Name' });
      });

      render(React.createElement(LayerDeckPanel));
      const nameSpan = screen.getByText('Initial Name');
      act(() => {
        fireEvent.doubleClick(nameSpan);
      });

      const input = screen.getByRole('textbox', { name: /edit layer name/i });
      act(() => {
        fireEvent.change(input, { target: { value: 'Renamed\x07 Layer' } });
        fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
      });

      expect(useStudioStore.getState().layers[0].name).toBe('Renamed Layer');
    });

    it('displays capability warning banner and disables Add Layer when tier budget is reached (D-20, T-03-06)', () => {
      act(() => {
        useStudioStore.setState({ activeTier: 'low' }); // Low tier budget = 3
        useStudioStore.getState().addLayer({ name: 'L1' });
        useStudioStore.getState().addLayer({ name: 'L2' });
        useStudioStore.getState().addLayer({ name: 'L3' });
      });

      render(React.createElement(LayerDeckPanel));
      expect(
        screen.getByText(/Device capability limit reached: extra layers may impact performance/i)
      ).toBeInTheDocument();
      const addBtn = screen.getByTestId('add-layer-btn');
      expect(addBtn).toBeDisabled();
    });
  });

  describe('LayerTransformPanel Controls & Parameter Tuning (D-05, D-08, UI-SPEC)', () => {
    it('renders transform sliders for Position, Scale, Rotation, Opacity, and Blend Mode', () => {
      act(() => {
        useStudioStore.getState().addLayer({
          name: 'Transform Test',
          transform: { position: { x: 0.25, y: -0.5 }, scale: { x: 1.5, y: 1.5 }, rotation: 0 },
          opacity: 0.85,
          blendMode: 'multiply',
        });
      });

      render(React.createElement(LayerTransformPanel));
      expect(screen.getByText('Transform Test')).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: 'position x' })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: 'position y' })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: /scale/i })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: /rotation angle/i })).toBeInTheDocument();
      expect(screen.getByRole('slider', { name: /layer opacity/i })).toBeInTheDocument();
      expect(screen.getByLabelText('blend mode')).toBeInTheDocument();
    });

    it('updates position X and position Y in store on slider change', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Position Layer' });
      });

      render(React.createElement(LayerTransformPanel));
      const posX = screen.getByRole('slider', { name: 'position x' });
      act(() => {
        fireEvent.change(posX, { target: { value: '0.45' } });
      });

      expect(useStudioStore.getState().layers[0].transform.position.x).toBeCloseTo(0.45);
    });

    it('toggles aspect ratio link and updates scale uniformly or independently', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Scale Layer' });
      });

      render(React.createElement(LayerTransformPanel));
      const uniformScale = screen.getByRole('slider', { name: 'scale (uniform)' });
      act(() => {
        fireEvent.change(uniformScale, { target: { value: '2.0' } });
      });

      const s1 = useStudioStore.getState().layers[0].transform.scale;
      expect(s1.x).toBe(2.0);
      expect(s1.y).toBe(2.0);

      // Unlink aspect ratio
      const linkBtn = screen.getByRole('button', { name: /unlink aspect ratio/i });
      act(() => {
        fireEvent.click(linkBtn);
      });

      const scaleY = screen.getByRole('slider', { name: 'scale y' });
      act(() => {
        fireEvent.change(scaleY, { target: { value: '3.5' } });
      });

      const s2 = useStudioStore.getState().layers[0].transform.scale;
      expect(s2.x).toBe(2.0);
      expect(s2.y).toBe(3.5);
    });

    it('updates rotation angle in degrees and stores as radians in store', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Rot Layer' });
      });

      render(React.createElement(LayerTransformPanel));
      const rotSlider = screen.getByRole('slider', { name: 'rotation angle' });
      act(() => {
        fireEvent.change(rotSlider, { target: { value: '90' } });
      });

      const rotRad = useStudioStore.getState().layers[0].transform.rotation;
      expect(rotRad).toBeCloseTo(Math.PI / 2, 2);
    });

    it('updates layer opacity and blend mode via dropdown and preview chips', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Blend Layer' });
      });

      render(React.createElement(LayerTransformPanel));
      const opacitySlider = screen.getByRole('slider', { name: 'layer opacity' });
      act(() => {
        fireEvent.change(opacitySlider, { target: { value: '0.6' } });
      });
      expect(useStudioStore.getState().layers[0].opacity).toBeCloseTo(0.6);

      // Blend Mode preview chip click
      const screenChip = screen.getByRole('button', { name: 'Screen' });
      act(() => {
        fireEvent.click(screenChip);
      });
      expect(useStudioStore.getState().layers[0].blendMode).toBe('screen');
    });

    it('resets transform to identity on reset button click', () => {
      act(() => {
        useStudioStore.getState().addLayer({
          name: 'Reset Layer',
          transform: { position: { x: 0.5, y: -0.2 }, scale: { x: 2, y: 2 }, rotation: 1.57 },
        });
      });

      render(React.createElement(LayerTransformPanel));
      const resetBtn = screen.getByRole('button', { name: /reset transform/i });
      act(() => {
        fireEvent.click(resetBtn);
      });

      const t = useStudioStore.getState().layers[0].transform;
      expect(t.position).toEqual({ x: 0, y: 0 });
      expect(t.scale).toEqual({ x: 1, y: 1 });
      expect(t.rotation).toBe(0);
    });
  });

  describe('RightRail Contextual Binding & Locked State Suppression (D-08, UI-SPEC)', () => {
    it('mounts LayerTransformPanel when a layer is selected and updates on layer change', () => {
      let l1 = '';
      let l2 = '';
      act(() => {
        l1 = useStudioStore.getState().addLayer({ name: 'Background Art' });
        l2 = useStudioStore.getState().addLayer({ name: 'Character Sprite' });
        useStudioStore.getState().setSelectedLayer(l1);
      });

      render(React.createElement(RightRail));
      expect(screen.getByText('Transform · Background Art')).toBeInTheDocument();

      // Switch selected layer to Character Sprite
      act(() => {
        useStudioStore.getState().setSelectedLayer(l2);
      });

      expect(screen.getByText('Transform · Character Sprite')).toBeInTheDocument();
    });

    it('binds EffectInspector to the selected layer stack and isolates effect edits to active layer', () => {
      let l1 = '';
      let l2 = '';
      act(() => {
        l1 = useStudioStore.getState().addLayer({
          name: 'Layer A',
          stack: [
            {
              instanceId: 'dither-pass',
              effectId: 'dither',
              enabled: true,
              intensity: 1.0,
              blendMode: 'normal',
              parameters: { steps: 4 },
            },
          ],
        });
        l2 = useStudioStore.getState().addLayer({
          name: 'Layer B',
          stack: [
            {
              instanceId: 'ascii-pass',
              effectId: 'ascii',
              enabled: true,
              intensity: 0.5,
              blendMode: 'multiply',
              parameters: { fontSize: 14 },
            },
          ],
        });
        useStudioStore.getState().setSelectedLayer(l1);
      });

      render(React.createElement(RightRail));
      expect(screen.getByText('Parameters · Layer A')).toBeInTheDocument();

      // Switch to Layer B
      act(() => {
        useStudioStore.getState().setSelectedLayer(l2);
      });
      expect(screen.getByText('Parameters · Layer B')).toBeInTheDocument();
      expect(useStudioStore.getState().activeStack[0].effectId).toBe('ascii');
    });

    it('suppresses editing and displays locked status banner when layer is locked', () => {
      let l1 = '';
      act(() => {
        l1 = useStudioStore.getState().addLayer({
          name: 'Locked Layer',
          locked: true,
          stack: [
            {
              instanceId: 'p-lock',
              effectId: 'dither',
              enabled: true,
              intensity: 1.0,
              blendMode: 'normal',
              parameters: { steps: 4 },
            },
          ],
        });
        useStudioStore.getState().setSelectedLayer(l1);
      });

      render(React.createElement(RightRail));
      expect(screen.getByText('Layer transform is locked. Unlock layer to modify.')).toBeInTheDocument();
      expect(
        screen.getByText('Layer is locked. Effect modifications are disabled.')
      ).toBeInTheDocument();

      // Transform inputs must be disabled
      const posX = screen.getByLabelText('position x');
      expect(posX).toBeDisabled();

      // Parameter sliders in EffectInspector must be disabled
      const intensity = screen.getByLabelText('intensity');
      expect(intensity).toBeDisabled();
    });
  });

  describe('LeftRail Docking & Tab Switching (D-07, UI-SPEC)', () => {
    it('provides Layers and Effects tabs and renders LayerDeckPanel when Layers tab is active', () => {
      act(() => {
        useStudioStore.getState().addLayer({ name: 'Docked Layer' });
      });

      render(React.createElement(LeftRail));
      const layersTab = screen.getByRole('tab', { name: /layers tab/i });
      const effectsTab = screen.getByRole('tab', { name: /effects tab/i });

      expect(layersTab).toBeInTheDocument();
      expect(effectsTab).toBeInTheDocument();
      expect(screen.getByText('Layer Deck')).toBeInTheDocument();

      // Switch to Effects tab
      act(() => {
        fireEvent.click(effectsTab);
      });
      expect(screen.getByText('Presets')).toBeInTheDocument();

      // Switch back to Layers tab
      act(() => {
        fireEvent.click(layersTab);
      });
      expect(screen.getByText('Docked Layer')).toBeInTheDocument();
    });
  });
});
