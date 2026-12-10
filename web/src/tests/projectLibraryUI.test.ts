/** Project Library UI Tests — 04-01 Task 3 (RTL, Header trigger + ProjectLibraryModal). */
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import Header from '../components/layout/Header';
import ProjectLibraryModal from '../components/modals/ProjectLibraryModal';
import { useStudioStore } from '../store/useStudioStore';
import { clearMediaRegistry, registerMediaBlob } from '../store/mediaRegistry';
import { DEFAULT_TONE, DEFAULT_ASCII, DEFAULT_PROCESSING, DEFAULT_POST_PROCESSING } from '../store/defaults';
import { resetDbForTesting, SESSION_STORAGE_KEY } from '../services/sessionRecovery';
import { createProject } from '../services/projectStorage';
import { isInputFocused } from '../hooks/useWorkspaceShortcuts';
import type { WorkspaceProjectState_v1 } from '../types/workspace';

function makeState(layerId: string, mediaId: string | null = null): WorkspaceProjectState_v1 {
  return {
    version: 1, timestamp: Date.now(), name: 'State', layers: [{
      id: layerId, name: 'Layer', mediaId, mediaType: mediaId ? 'image' : null, mediaName: mediaId ? 'art.png' : null,
      transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 }, opacity: 1, blendMode: 'normal', visible: true, locked: false, stack: [],
    }], activeLayerId: layerId, tone: DEFAULT_TONE, processing: DEFAULT_PROCESSING, postProcessing: DEFAULT_POST_PROCESSING, ascii: DEFAULT_ASCII,
    timeline: { currentTimeMs: 0, durationMs: 5000, fps: 60, isLooping: true, tracks: [] },
    viewSettings: { zoom: 1, pan: { x: 0, y: 0 }, splitCompareActive: false, splitPosition: 0.5, theme: 'default', themeMode: 'dark' },
  } as WorkspaceProjectState_v1;
}

function createMockV2Db() {
  const media = new Map<string, any>();
  const projects = new Map<string, any>();
  const mkStore = (map: Map<string, any>) => ({
    put: vi.fn(async (r: any) => { map.set(r.id, r); return r.id; }),
    get: vi.fn(async (id: string) => map.get(id)),
    delete: vi.fn(async (id: string) => { map.delete(id); }),
    clear: vi.fn(async () => { map.clear(); }),
    getAll: vi.fn(async () => Array.from(map.values())),
    createIndex: vi.fn(),
  });
  const mediaStore = mkStore(media);
  const projectsStore = mkStore(projects);
  const db: any = {
    transaction: vi.fn((_names: any) => ({
      objectStore: (n: string) => (n === 'projects' ? projectsStore : mediaStore),
      done: Promise.resolve(), commit: vi.fn(),
    })),
    get: vi.fn(async (s: string, id: string) => (s === 'projects' ? projects.get(id) : media.get(id))),
    objectStoreNames: { contains: vi.fn((n: string) => n === 'media_blobs' || n === 'projects') },
    _media: media, _projects: projects, _mediaStore: mediaStore, _projectsStore: projectsStore,
  };
  return db;
}

let mockDb: ReturnType<typeof createMockV2Db>;

function resetStore() {
  clearMediaRegistry();
  useStudioStore.setState({
    currentProjectId: null, currentProjectName: 'Untitled Project', currentProjectRevision: 0,
    projects: [], projectSaveStatus: 'idle', isProjectLibraryOpen: true,
    layers: [], activeLayerId: null, activeStack: [], undoStack: [], redoStack: [],
    mediaType: null, mediaUrl: null, mediaName: null, dimensions: null, errorBanner: null,
  } as any);
}

async function seedProject(name: string, updatedAt?: number, layerId = 'layer-1') {
  const res = await createProject(name, makeState(layerId), new Map());
  if (updatedAt !== undefined) mockDb._projects.get(res.record!.id).updatedAt = updatedAt;
  await useStudioStore.getState().refreshProjects();
  return res.record!;
}

function renderLib() {
  return render(React.createElement(React.Fragment, null, React.createElement(Header), React.createElement(ProjectLibraryModal)));
}

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  mockDb = createMockV2Db();
  resetDbForTesting(mockDb);
  resetStore();
});

describe('ProjectLibraryModal (04-UI-SPEC)', () => {
  it('renders empty state heading and exact body copy when no projects', () => {
    renderLib();
    expect(screen.getByText('No saved projects yet')).toBeDefined();
    expect(screen.getByText('Your workspace edits autosave automatically once a project is created. Select "Create Project" above to name and store your current stack, layers, and media locally.')).toBeDefined();
    expect(screen.getByRole('dialog')).toBeDefined();
  });

  it('Header trigger toggles library with aria-expanded; populated list sorted by updatedAt desc with Active badge', async () => {
    const older = await seedProject('Older', 1000);
    const newer = await seedProject('Newer', 2000);
    useStudioStore.setState({ currentProjectId: newer.id, currentProjectName: 'Newer' } as any);
    renderLib();
    const trigger = screen.getByRole('button', { name: /Open Project Library/i });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Active')).toBeDefined();
    const dialog = screen.getByRole('dialog');
    const newerEl = within(dialog).getByText('Newer');
    const olderEl = within(dialog).getByText('Older');
    // Newer (updatedAt desc first) precedes Older in document order.
    expect(newerEl.compareDocumentPosition(olderEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => { fireEvent.click(trigger); });
    expect(screen.queryByRole('dialog')).toBeNull();
    void older;
  });

  it('Create Project from empty state preserves unsaved stack/layers/media, updates Header text and Active badge', async () => {
    const blob = new Blob(['img'], { type: 'image/png' });
    registerMediaBlob('m1', blob);
    const st = makeState('layer-1', 'm1');
    useStudioStore.setState({ layers: st.layers, activeLayerId: 'layer-1', mediaType: 'image', mediaUrl: 'blob:live', mediaName: 'art.png', dimensions: { width: 10, height: 10 } } as any);
    renderLib();
    fireEvent.change(screen.getByLabelText('New project name'), { target: { value: 'My Project' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Create Project' })); });
    await screen.findByText('Active');
    const s = useStudioStore.getState();
    expect(s.currentProjectName).toBe('My Project');
    expect(s.layers[0].id).toBe('layer-1');
    expect(mockDb._media.get('m1')?.blob).toBe(blob);
    const trigger = screen.getByRole('button', { name: /Open Project Library/i });
    expect(trigger.textContent).toContain('My Project');
    expect(within(screen.getByRole('dialog')).getByText('My Project')).toBeDefined();
  });

  it('inline rename: Enter commits + Header updates, Escape cancels without closing, whitespace/blur reverts', async () => {
    const rec = await seedProject('Alpha');
    useStudioStore.setState({ currentProjectId: rec.id, currentProjectName: 'Alpha' } as any);
    renderLib();
    // Enter commits
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rename project Alpha' })); });
    const input = await screen.findByDisplayValue('Alpha');
    fireEvent.change(input, { target: { value: 'Beta' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    await within(screen.getByRole('dialog')).findByText('Beta');
    expect(useStudioStore.getState().currentProjectName).toBe('Beta');
    expect(screen.getByRole('button', { name: /Open Project Library/i }).textContent).toContain('Beta');
    // Escape cancels without closing
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rename project Beta' })); });
    const input2 = await screen.findByDisplayValue('Beta');
    fireEvent.change(input2, { target: { value: 'Nope' } });
    await act(async () => { fireEvent.keyDown(input2, { key: 'Escape' }); });
    expect(await within(screen.getByRole('dialog')).findByText('Beta')).toBeDefined();
    expect(screen.queryByDisplayValue('Nope')).toBeNull();
    expect(useStudioStore.getState().currentProjectName).toBe('Beta');
    expect(screen.getByRole('dialog')).toBeDefined();
    // Whitespace-only rejected on blur
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Rename project Beta' })); });
    const input3 = await screen.findByDisplayValue('Beta');
    fireEvent.change(input3, { target: { value: '   ' } });
    await act(async () => { fireEvent.blur(input3); });
    await waitFor(() => expect(screen.queryByDisplayValue('   ')).toBeNull());
    expect(useStudioStore.getState().currentProjectName).toBe('Beta');
  });

  it('Duplicate Project creates a copy in the list', async () => {
    await seedProject('Alpha');
    renderLib();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Duplicate project Alpha' })); });
    expect(await screen.findByText('Alpha Copy')).toBeDefined();
    expect(useStudioStore.getState().projects).toHaveLength(2);
  });

  it('Delete expands inline two-step confirmation; Keep cancels, Confirm Delete removes last project to empty state', async () => {
    const rec = await seedProject('Alpha');
    useStudioStore.setState({ currentProjectId: rec.id, currentProjectName: 'Alpha' } as any);
    renderLib();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete project Alpha' })); });
    expect(await screen.findByText('Delete "Alpha"? Media shared with other projects is kept.')).toBeDefined();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Keep Project' })); });
    expect(within(screen.getByRole('dialog')).getByText('Alpha')).toBeDefined();
    expect(useStudioStore.getState().projects).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete project Alpha' })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' })); });
    expect(await screen.findByText('No saved projects yet')).toBeDefined();
    expect(useStudioStore.getState().projects).toHaveLength(0);
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it('input focus inside modal suppresses global shortcuts via isInputFocused', () => {
    renderLib();
    const input = screen.getByLabelText('New project name') as HTMLInputElement;
    input.focus();
    expect(document.activeElement).toBe(input);
    expect(isInputFocused(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))).toBe(true);
  });
});
