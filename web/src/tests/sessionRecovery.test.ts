/**
 * Session Recovery Unit Tests — Phase 03 Plan 01 (D-03, D-04, T-03-01, WORK-02).
 * Verifies sessionStorage JSON serialization, IndexedDB blob caching, startup janitor, and RecoveryPromptModal.
 */

import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import {
  saveSession,
  loadSession,
  clearSession,
  hasRecoverableSession,
  runStartupJanitor,
  resetDbForTesting,
  SESSION_STORAGE_KEY,
  MAX_BLOB_AGE_MS,
  PROJECTS_STORE,
} from '../services/sessionRecovery';
import RecoveryPromptModal from '../components/modals/RecoveryPromptModal';
import type { WorkspaceProjectState_v1 } from '../types/workspace';
import { DEFAULT_TONE, DEFAULT_ASCII, DEFAULT_PROCESSING, DEFAULT_POST_PROCESSING } from '../store/defaults';

function createMockDb() {
  const records = new Map<string, any>();
  const objectStore = {
    put: vi.fn(async (record: any) => {
      records.set(record.id, record);
    }),
    get: vi.fn(async (id: string) => records.get(id)),
    delete: vi.fn(async (id: string) => {
      records.delete(id);
    }),
    clear: vi.fn(async () => {
      records.clear();
    }),
    getAll: vi.fn(async () => Array.from(records.values())),
  };

  return {
    transaction: vi.fn(() => ({
      objectStore: vi.fn(() => objectStore),
      done: Promise.resolve(),
    })),
    get: vi.fn(async (_store: string, id: string) => records.get(id)),
    _records: records,
    _store: objectStore,
  };
}

const mockProjectState: WorkspaceProjectState_v1 = {
  version: 1,
  timestamp: Date.now(),
  name: 'Test Project',
  layers: [
    {
      id: 'layer-1',
      name: 'Background Art',
      mediaId: 'media-uuid-1',
      mediaType: 'image',
      mediaName: 'art.png',
      transform: { position: { x: 0, y: 0 }, scale: { x: 1, y: 1 }, rotation: 0 },
      opacity: 1,
      blendMode: 'normal',
      visible: true,
      locked: false,
      stack: [],
    },
  ],
  activeLayerId: 'layer-1',
  tone: DEFAULT_TONE,
  processing: DEFAULT_PROCESSING,
  postProcessing: DEFAULT_POST_PROCESSING,
  ascii: DEFAULT_ASCII,
  timeline: {
    currentTimeMs: 0,
    durationMs: 5000,
    fps: 60,
    isLooping: true,
    tracks: [],
  },
  viewSettings: {
    zoom: 1,
    pan: { x: 0, y: 0 },
    splitCompareActive: false,
    splitPosition: 0.5,
    theme: 'default',
    themeMode: 'dark',
  },
};

describe('Session Recovery Service (D-03, D-04, T-03-01, WORK-02)', () => {
  let mockDb: ReturnType<typeof createMockDb>;

  beforeEach(() => {
    sessionStorage.clear();
    mockDb = createMockDb();
    resetDbForTesting(mockDb);
  });

  it('detects recoverable session correctly (hasRecoverableSession)', () => {
    expect(hasRecoverableSession()).toBe(false);

    // Write valid session
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(mockProjectState));
    expect(hasRecoverableSession()).toBe(true);

    // Corrupted JSON returns false
    sessionStorage.setItem(SESSION_STORAGE_KEY, 'not-valid-json');
    expect(hasRecoverableSession()).toBe(false);

    // Wrong schema version returns false (T-03-01)
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: 99 }));
    expect(hasRecoverableSession()).toBe(false);
  });

  it('persists state to sessionStorage and media blobs to IndexedDB', async () => {
    const fakeBlob = new Blob(['sample-image-data'], { type: 'image/png' });
    const mediaMap = new Map<string, Blob>([['media-uuid-1', fakeBlob]]);

    await saveSession(mockProjectState, mediaMap);

    // Check sessionStorage
    const stored = sessionStorage.getItem(SESSION_STORAGE_KEY);
    expect(stored).not.toBeNull();
    const parsed = JSON.parse(stored!);
    expect(parsed.version).toBe(1);
    expect(parsed.name).toBe('Test Project');
    expect(parsed.layers[0].mediaId).toBe('media-uuid-1');

    // Check IndexedDB
    expect(mockDb._store.put).toHaveBeenCalled();
    const cachedRecord = mockDb._records.get('media-uuid-1');
    expect(cachedRecord).toBeDefined();
    expect(cachedRecord.id).toBe('media-uuid-1');
    expect(cachedRecord.blob).toBe(fakeBlob);
  });

  it('hydrates project state and cached blobs on loadSession', async () => {
    const fakeBlob = new Blob(['sample-image-data'], { type: 'image/png' });
    mockDb._records.set('media-uuid-1', {
      id: 'media-uuid-1',
      blob: fakeBlob,
      name: 'art.png',
      type: 'image/png',
      updatedAt: Date.now(),
    });
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(mockProjectState));

    const result = await loadSession();
    expect(result).not.toBeNull();
    expect(result?.state.name).toBe('Test Project');
    expect(result?.state.layers[0].id).toBe('layer-1');
    expect(result?.mediaMap.get('media-uuid-1')).toBe(fakeBlob);
  });

  it('clears sessionStorage and wipes IndexedDB on clearSession (D-04, D-19)', async () => {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(mockProjectState));
    mockDb._records.set('media-uuid-1', { id: 'media-uuid-1', blob: new Blob() });

    await clearSession();

    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(mockDb._store.clear).toHaveBeenCalled();
    expect(hasRecoverableSession()).toBe(false);
  });

  it('startup janitor purges blobs older than 24 hours (D-03)', async () => {
    const now = Date.now();
    const freshBlobRecord = {
      id: 'fresh-1',
      blob: new Blob(),
      updatedAt: now - 1000 * 60, // 1 minute old
    };
    const expiredBlobRecord = {
      id: 'expired-1',
      blob: new Blob(),
      updatedAt: now - (MAX_BLOB_AGE_MS + 1000 * 60), // 24 hours and 1 minute old
    };

    mockDb._records.set('fresh-1', freshBlobRecord);
    mockDb._records.set('expired-1', expiredBlobRecord);

    const prunedCount = await runStartupJanitor();
    expect(prunedCount).toBe(1);
    expect(mockDb._store.delete).toHaveBeenCalledWith('expired-1');
    expect(mockDb._records.has('fresh-1')).toBe(true);
    expect(mockDb._records.has('expired-1')).toBe(false);
  });

  it('gracefully handles sessionStorage quota errors without throwing', async () => {
    vi.spyOn(sessionStorage, 'setItem').mockImplementationOnce(() => {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    });

    // Should not throw
    await expect(saveSession(mockProjectState)).resolves.not.toThrow();
  });

  it('gracefully handles IndexedDB write errors without crashing', async () => {
    mockDb.transaction.mockImplementationOnce(() => {
      throw new Error('IndexedDB Transaction Aborted');
    });

    const mediaMap = new Map<string, Blob>([['media-1', new Blob()]]);
    await expect(saveSession(mockProjectState, mediaMap)).resolves.not.toThrow();
  });

  it('mitigates tampering by falling back to clean state on invalid schema version (T-03-01)', async () => {
    // Session with unsupported version
    const tampered = { ...mockProjectState, version: 2 };
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(tampered));

    const result = await loadSession();
    expect(result).toBeNull();
    // Tampered payload was purged
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it('guarantees clearSession leaves zero dangling records across storage tiers (D-04, D-19)', async () => {
    // Add multiple items in sessionStorage and mockDb
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(mockProjectState));
    mockDb._records.set('blob-1', { id: 'blob-1', blob: new Blob() });
    mockDb._records.set('blob-2', { id: 'blob-2', blob: new Blob() });
    mockDb._records.set('blob-3', { id: 'blob-3', blob: new Blob() });

    expect(mockDb._records.size).toBe(3);
    expect(hasRecoverableSession()).toBe(true);

    await clearSession();

    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(mockDb._records.size).toBe(0);
    expect(hasRecoverableSession()).toBe(false);
    expect(await loadSession()).toBeNull();
  });
});

describe('RecoveryPromptModal Component (UI-SPEC, D-04)', () => {
  it('does not render when isOpen is false', () => {
    const { container } = render(
      React.createElement(RecoveryPromptModal, {
        isOpen: false,
        onRestore: vi.fn(),
        onDiscard: vi.fn(),
      })
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders conforming to UI-SPEC and triggers actions on click', async () => {
    const onRestore = vi.fn();
    const onDiscard = vi.fn();

    render(
      React.createElement(RecoveryPromptModal, {
        isOpen: true,
        onRestore,
        onDiscard,
      })
    );

    // Verify title and copy matching UI-SPEC
    expect(screen.getByText('Restore previous session?')).toBeDefined();
    expect(
      screen.getByText(/We detected an unsaved project from your previous browser session/i)
    ).toBeDefined();

    // Verify primary and secondary buttons
    const restoreBtn = screen.getByRole('button', { name: /Restore Unsaved Edits/i });
    const discardBtn = screen.getByRole('button', { name: /Discard Unsaved Edits/i });

    expect(restoreBtn).toBeDefined();
    expect(discardBtn).toBeDefined();

    // Trigger restore
    await act(async () => {
      fireEvent.click(restoreBtn);
    });
    expect(onRestore).toHaveBeenCalledTimes(1);

    // Trigger discard
    await act(async () => {
      fireEvent.click(discardBtn);
    });
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('hasSavedProject variant names the saved project and clarifies discard safety', () => {
    render(
      React.createElement(RecoveryPromptModal, {
        isOpen: true,
        onRestore: vi.fn(),
        onDiscard: vi.fn(),
        projectName: 'Mine',
        hasSavedProject: true,
      })
    );
    expect(screen.getByText('Restore unsaved edits?')).toBeDefined();
    expect(screen.getByText(/saved project "Mine" in the Project Library/i)).toBeDefined();
    expect(screen.getByText(/Any previously saved project in your local Project Library remains intact/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /Restore Unsaved Edits/i })).toBeDefined();
    expect(screen.getByRole('button', { name: /Discard Unsaved Edits/i })).toBeDefined();
  });
});
describe('Session Recovery v2 dual-store hardening (04-01 Task 2, D-02/D-03)', () => {
  function createMockV2Db() {
    const media = new Map<string, any>();
    const projects = new Map<string, any>();
    const mk = (map: Map<string, any>) => ({
      put: vi.fn(async (r: any) => { map.set(r.id, r); }),
      get: vi.fn(async (id: string) => map.get(id)),
      delete: vi.fn(async (id: string) => { map.delete(id); }),
      clear: vi.fn(async () => { map.clear(); }),
      getAll: vi.fn(async () => Array.from(map.values())),
    });
    const mediaStore = mk(media);
    const projectsStore = mk(projects);
    return {
      transaction: vi.fn((_names: any) => ({
        objectStore: vi.fn((n: string) => (n === PROJECTS_STORE ? projectsStore : mediaStore)),
        done: Promise.resolve(),
      })),
      get: vi.fn(async (s: string, id: string) => (s === PROJECTS_STORE ? projects.get(id) : media.get(id))),
      objectStoreNames: { contains: vi.fn((n: string) => n === 'media_blobs' || n === PROJECTS_STORE) },
      _media: media, _projects: projects, _mediaStore: mediaStore, _projectsStore: projectsStore,
    };
  }
  let v2db: ReturnType<typeof createMockV2Db>;
  const expired = () => Date.now() - (MAX_BLOB_AGE_MS + 60000);
  const addProject = (mediaId: string) =>
    v2db._projects.set('p1', { id: 'p1', name: 'P', mediaIds: [mediaId], state: { layers: [{ mediaId }] } });

  beforeEach(() => {
    sessionStorage.clear();
    v2db = createMockV2Db();
    resetDbForTesting(v2db);
  });

  it('janitor does NOT delete >24h blob referenced by a permanent project', async () => {
    addProject('media-proj');
    v2db._media.set('media-proj', { id: 'media-proj', blob: new Blob(), updatedAt: expired() });
    v2db._media.set('media-orphan', { id: 'media-orphan', blob: new Blob(), updatedAt: expired() });
    expect(await runStartupJanitor()).toBe(1);
    expect(v2db._media.has('media-proj')).toBe(true);
    expect(v2db._media.has('media-orphan')).toBe(false);
  });

  it('janitor does NOT delete >24h blob referenced by active recovery snapshot', async () => {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: 1, timestamp: Date.now(), layers: [{ mediaId: 'media-rec' }] }));
    v2db._media.set('media-rec', { id: 'media-rec', blob: new Blob(), updatedAt: expired() });
    expect(await runStartupJanitor()).toBe(0);
    expect(v2db._media.has('media-rec')).toBe(true);
  });

  it('janitor deletes expired unreferenced blobs on pass 1 and returns 0 on pass 2', async () => {
    v2db._media.set('media-old', { id: 'media-old', blob: new Blob(), updatedAt: expired() });
    expect(await runStartupJanitor()).toBe(1);
    expect(await runStartupJanitor()).toBe(0);
    expect(v2db._media.has('media-old')).toBe(false);
  });

  it('clearSession removes session + unreferenced blobs, preserves project blobs, never .clear()', async () => {
    addProject('media-proj');
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ version: 1, timestamp: 1, layers: [{ mediaId: 'media-free' }] }));
    v2db._media.set('media-proj', { id: 'media-proj', blob: new Blob(), updatedAt: Date.now() });
    v2db._media.set('media-free', { id: 'media-free', blob: new Blob(), updatedAt: Date.now() });
    await clearSession();
    expect(sessionStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(v2db._mediaStore.clear).not.toHaveBeenCalled();
    expect(v2db._media.has('media-proj')).toBe(true);
    expect(v2db._media.has('media-free')).toBe(false);
  });
});

