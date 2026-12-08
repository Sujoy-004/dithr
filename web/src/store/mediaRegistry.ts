/**
 * Per-session in-memory media registry for layer Blobs and Object URLs.
 * Keeps Blobs out of Zustand/structuredClone history snapshots while ensuring
 * every layer's mediaId resolves to a live Object URL and Blob for autosave.
 * Revokes Object URLs only when no remaining layer references that mediaId.
 */

import type { WorkspaceLayer } from '../types/workspace';

const mediaBlobs = new Map<string, Blob>();
const mediaObjectUrls = new Map<string, string>();

export function generateMediaId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `media-${Math.random().toString(36).slice(2, 11)}`;
}

export function registerMediaBlob(mediaId: string, blob: Blob, existingUrl?: string): string {
  mediaBlobs.set(mediaId, blob);

  const cachedUrl = mediaObjectUrls.get(mediaId);
  if (cachedUrl) {
    return cachedUrl;
  }

  const url =
    existingUrl ??
    (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(blob)
      : '');

  if (url) {
    mediaObjectUrls.set(mediaId, url);
  }
  return url;
}

export function getMediaBlob(mediaId: string): Blob | undefined {
  return mediaBlobs.get(mediaId);
}

export function getMediaObjectUrl(mediaId: string): string | undefined {
  return mediaObjectUrls.get(mediaId);
}

export function getActiveMediaMap(layers: WorkspaceLayer[]): Map<string, Blob> {
  const activeMap = new Map<string, Blob>();
  for (const layer of layers) {
    if (!layer.mediaId) continue;
    const blob = mediaBlobs.get(layer.mediaId);
    if (blob) {
      activeMap.set(layer.mediaId, blob);
    }
  }
  return activeMap;
}

function safeRevokeObjectUrl(url: string): void {
  if (!url) return;
  try {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Ignore revoke errors in non-browser/test environments
  }
}

/**
 * Revokes Object URLs and drops Blobs for any mediaId no longer referenced by any layer.
 */
export function pruneUnreferencedMedia(
  layers: WorkspaceLayer[],
  preserveIds?: Iterable<string>
): void {
  const referenced = new Set<string>();
  for (const layer of layers) {
    if (layer.mediaId) {
      referenced.add(layer.mediaId);
    }
  }
  if (preserveIds) {
    for (const id of preserveIds) {
      if (id) referenced.add(id);
    }
  }

  for (const [id, url] of Array.from(mediaObjectUrls.entries())) {
    if (!referenced.has(id)) {
      safeRevokeObjectUrl(url);
      mediaObjectUrls.delete(id);
    }
  }

  for (const id of Array.from(mediaBlobs.keys())) {
    if (!referenced.has(id)) {
      mediaBlobs.delete(id);
    }
  }
}

export function clearMediaRegistry(): void {
  for (const url of mediaObjectUrls.values()) {
    safeRevokeObjectUrl(url);
  }
  mediaObjectUrls.clear();
  mediaBlobs.clear();
}
