/**
 * Export Queue Type Definitions — Phase 03 Plan 06 (D-17, D-18, D-19, WORK-07).
 */

import type { ExportFormat } from '../../types/studio';

export type QueueExportFormat = ExportFormat | 'mp4';

export type ExportJobState =
  | 'pending'
  | 'paused'
  | 'rendering'
  | 'transcoding'
  | 'completed'
  | 'failed'
  | 'canceled';

export type ExportTarget = 'client' | 'server';

export interface ExportResolution {
  width: number;
  height: number;
}

export interface ExportJob {
  id: string;
  name: string;
  format: QueueExportFormat;
  target: ExportTarget;
  resolution: ExportResolution;
  state: ExportJobState;
  progress: number; // 0..100
  stageLabel: string;
  error?: string;
  downloadUrl?: string;
  isObjectUrl?: boolean;
  createdAt: number;
  serverJobId?: string;
  serverJobToken?: string;
}

export interface ExportWorkerHandle {
  terminate: () => void;
}

export interface ExportExecutionResult {
  downloadUrl: string;
  isObjectUrl?: boolean;
}

export interface ExportExecutionContext {
  job: ExportJob;
  signal: AbortSignal;
  updateProgress: (
    progress: number,
    stageLabel: string,
    state?: ExportJobState
  ) => void;
  registerCancelHandler: (handler: () => void | Promise<void>) => void;
  registerWorker: (worker: ExportWorkerHandle) => void;
  registerServerSession: (serverJobId: string, serverJobToken?: string) => void;
  waitIfPaused: () => Promise<void>;
}

export type ExportJobExecutor = (
  ctx: ExportExecutionContext
) => Promise<ExportExecutionResult>;

export interface EnqueueExportJobConfig {
  id?: string;
  name: string;
  format: QueueExportFormat;
  target?: ExportTarget;
  resolution: ExportResolution;
  execute?: ExportJobExecutor;
}
