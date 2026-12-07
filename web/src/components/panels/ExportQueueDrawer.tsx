import { Download, FileImage, FileText, Film, Pause, Play, Trash2, X, XCircle } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { ExportJob, QueueExportFormat } from '../../export/queue/types';

function FormatIcon({ format }: { format: QueueExportFormat }) {
  if (format === 'png' || format === 'jpeg') {
    return <FileImage size={13} className="shrink-0 text-highlight" aria-hidden />;
  }
  if (format === 'svg' || format === 'txt') {
    return <FileText size={13} className="shrink-0 text-highlight" aria-hidden />;
  }
  return <Film size={13} className="shrink-0 text-highlight" aria-hidden />;
}

function canPauseJob(job: ExportJob): boolean {
  return job.state === 'pending' || job.state === 'rendering' || job.state === 'transcoding';
}

export default function ExportQueueDrawer() {
  const queueJobs = useStudioStore((s) => s.queueJobs);
  const isQueueDrawerOpen = useStudioStore((s) => s.isQueueDrawerOpen);
  const setQueueDrawerOpen = useStudioStore((s) => s.setQueueDrawerOpen);
  const pauseJob = useStudioStore((s) => s.pauseJob);
  const resumeJob = useStudioStore((s) => s.resumeJob);
  const cancelJob = useStudioStore((s) => s.cancelJob);
  const removeJob = useStudioStore((s) => s.removeJob);
  const clearCompletedJobs = useStudioStore((s) => s.clearCompletedJobs);

  if (!isQueueDrawerOpen) return null;

  const completedCount = queueJobs.filter((j) => j.state === 'completed').length;
  const hasCompleted = queueJobs.some(
    (j) => j.state === 'completed' || j.state === 'failed' || j.state === 'canceled'
  );

  return (
    <aside
      aria-label="Export Queue"
      className="fixed bottom-4 right-4 z-40 flex max-h-[70vh] w-80 flex-col border border-hairline bg-panel text-default shadow-lg"
    >
      <header className="flex items-center justify-between border-b border-hairline bg-raised px-3 py-2">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-highlight">
          Export Queue ({completedCount}/{queueJobs.length})
        </h2>
        <div className="flex items-center gap-1.5">
          {hasCompleted && (
            <button
              type="button"
              onClick={() => clearCompletedJobs()}
              className="border border-hairline bg-panel px-2 py-0.5 text-[10px] uppercase tracking-wider text-dim hover:border-border-strong hover:text-highlight"
            >
              Clear Completed
            </button>
          )}
          <button
            type="button"
            aria-label="Close Export Queue"
            onClick={() => setQueueDrawerOpen(false)}
            className="flex h-6 w-6 items-center justify-center border border-transparent text-dim hover:border-hairline hover:text-highlight"
          >
            <X size={13} aria-hidden />
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-3">
        {queueJobs.length === 0 ? (
          <p className="py-6 text-center text-[11px] text-dim">
            No export jobs queued. Start an export to track progress here.
          </p>
        ) : (
          queueJobs.map((job) => {
            const canPause = canPauseJob(job);
            const isPaused = job.state === 'paused';
            const canCancel = canPause || isPaused;
            const workerBadge =
              job.target === 'server' ? 'Server Worker · Serialized' : 'Client Worker';

            return (
              <div
                key={job.id}
                data-testid={`export-job-${job.id}`}
                className="flex flex-col gap-1.5 border border-hairline bg-raised p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <FormatIcon format={job.format} />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-highlight">
                        {job.name}
                      </div>
                      <div className="text-[10px] text-dim">
                        {job.format.toUpperCase()} · {job.resolution.width}×{job.resolution.height}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isPaused && (
                      <span className="border border-highlight bg-active px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-max">
                        Paused
                      </span>
                    )}
                    <span className="border border-hairline bg-panel px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-dim">
                      {workerBadge}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <div className="h-1.5 w-full overflow-hidden border border-hairline bg-panel">
                    <div
                      className="h-full bg-highlight transition-all duration-150"
                      style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-dim">
                    <span className="truncate">{job.stageLabel}</span>
                    <span className="font-mono text-highlight">{job.progress}%</span>
                  </div>
                </div>

                {job.error && (
                  <p className="text-[10px] text-red-400" role="alert">
                    {job.error}
                  </p>
                )}

                <div className="flex items-center justify-end gap-1.5 pt-0.5">
                  {canPause && (
                    <button
                      type="button"
                      aria-label={`Pause ${job.name}`}
                      onClick={() => pauseJob(job.id)}
                      className="flex items-center gap-1 border border-hairline bg-panel px-2 py-0.5 text-[10px] text-dim hover:border-border-strong hover:text-highlight"
                    >
                      <Pause size={11} aria-hidden />
                      <span>Pause</span>
                    </button>
                  )}
                  {isPaused && (
                    <button
                      type="button"
                      aria-label={`Resume ${job.name}`}
                      onClick={() => resumeJob(job.id)}
                      className="flex items-center gap-1 border border-highlight bg-active px-2 py-0.5 text-[10px] font-medium text-max hover:opacity-90"
                    >
                      <Play size={11} aria-hidden />
                      <span>Resume</span>
                    </button>
                  )}
                  {canCancel && (
                    <button
                      type="button"
                      aria-label={`Cancel ${job.name}`}
                      onClick={() => void cancelJob(job.id)}
                      className="flex items-center gap-1 border border-hairline bg-panel px-2 py-0.5 text-[10px] text-dim hover:border-border-strong hover:text-highlight"
                    >
                      <XCircle size={11} aria-hidden />
                      <span>Cancel</span>
                    </button>
                  )}
                  {job.state === 'completed' && job.downloadUrl && (
                    <a
                      href={job.downloadUrl}
                      download={job.name}
                      aria-label={`Download ${job.name}`}
                      className="flex items-center gap-1 border border-highlight bg-active px-2 py-0.5 text-[10px] font-medium text-max hover:opacity-90"
                    >
                      <Download size={11} aria-hidden />
                      <span>Download</span>
                    </a>
                  )}
                  {!canCancel && (
                    <button
                      type="button"
                      aria-label={`Remove ${job.name}`}
                      onClick={() => removeJob(job.id)}
                      className="flex items-center gap-1 border border-hairline bg-panel px-2 py-0.5 text-[10px] text-dim hover:border-border-strong hover:text-highlight"
                    >
                      <Trash2 size={11} aria-hidden />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
