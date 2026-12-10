/**
 * ProjectLibraryModal — Phase 04 Plan 01 Task 3 (PERSIST-01, 04-UI-SPEC).
 * Grainrad-semantic local project library: create/open/rename/duplicate/delete
 * named projects in IndexedDB. No hardcoded hex colors (5 themes).
 */
import { useEffect, useRef, useState } from 'react';
import { Copy, FolderOpen, Pencil, Trash2, X } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore';
import type { ProjectListItem } from '../../services/projectStorage';
import { useFocusTrap } from '../../hooks/useFocusTrap';

const EMPTY_BODY =
  'Your workspace edits autosave automatically once a project is created. Select "Create Project" above to name and store your current stack, layers, and media locally.';

export default function ProjectLibraryModal() {
  const isOpen = useStudioStore((s) => s.isProjectLibraryOpen);
  const projects = useStudioStore((s) => s.projects);
  const currentProjectId = useStudioStore((s) => s.currentProjectId);
  const setProjectLibraryOpen = useStudioStore((s) => s.setProjectLibraryOpen);
  const createNewProject = useStudioStore((s) => s.createNewProject);
  const openProject = useStudioStore((s) => s.openProject);
  const renameProjectById = useStudioStore((s) => s.renameProjectById);
  const duplicateProjectById = useStudioStore((s) => s.duplicateProjectById);
  const deleteProjectById = useStudioStore((s) => s.deleteProjectById);

  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  // Review L-4: initial focus, Tab trap, and focus restoration for aria-modal.
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen);

  const close = () => setProjectLibraryOpen(false);

  // Escape closes, except it cancels an inline rename first (04-UI-SPEC).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (renamingId) { setRenamingId(null); return; }
      close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, renamingId]);

  if (!isOpen) return null;

  const sorted = [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
  const isBusy = busy !== null;

  const run = async (op: string, fn: () => Promise<void>) => {
    setBusy(op);
    try { await fn(); } finally { setBusy(null); }
  };

  const handleCreate = () => {
    const name = newName.trim() ? newName.trim() : 'Untitled Project';
    void run('create', async () => {
      await createNewProject(name);
      setNewName('');
    });
  };

  const commitRename = (project: ProjectListItem) => {
    const trimmed = renameValue.trim();
    setRenamingId(null);
    if (!trimmed || trimmed === project.name) return;
    void run(`rename-${project.id}`, async () => { await renameProjectById(project.id, trimmed); });
  };

  const rowClass = (p: ProjectListItem) =>
    p.id === currentProjectId
      ? 'border border-highlight bg-active text-max' 
      : 'border border-hairline bg-raised text-default';
  const actionClass =
    'flex min-h-[44px] md:min-h-0 items-center justify-center gap-1 border border-hairline bg-raised px-2 py-1 text-[11px] text-highlight transition-colors hover:border-border-strong hover:bg-active disabled:opacity-40';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="absolute inset-0 bg-black/60" aria-hidden onMouseDown={close} />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-library-title"
        aria-busy={isBusy}
        className="studio-glass relative flex max-h-[85vh] w-full max-w-lg flex-col gap-4 p-5 text-control"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="project-library-title" className="text-base font-semibold text-max">Project Library</h2>
          <button
            type="button"
            onClick={close}
            aria-label="Close Library"
            title="Close Library"
            className="flex h-7 w-7 shrink-0 items-center justify-center border border-hairline text-dim transition-colors hover:border-border-strong hover:text-max"
          >
            <X size={13} aria-hidden />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            maxLength={80}
            placeholder="New project name"
            aria-label="New project name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); }}
            className="min-h-[44px] md:min-h-0 min-w-0 flex-1 border border-hairline bg-base px-2 py-1 text-[12px] text-default placeholder:text-dim"
          />
          <button
            type="button"
            onClick={handleCreate}
            disabled={isBusy}
            aria-busy={busy === 'create'}
            className="min-h-[44px] md:min-h-0 shrink-0 border border-highlight bg-active px-3 py-1 text-[12px] font-semibold text-max transition-colors hover:border-border-strong disabled:opacity-40"
          >
            Create Project
          </button>
        </div>

        {sorted.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-[20px] font-semibold text-max">No saved projects yet</p>
            <p className="mx-auto mt-2 max-w-sm text-[12px] leading-relaxed text-dim">{EMPTY_BODY}</p>
          </div>
        ) : (
          <ul aria-busy={isBusy} className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto pr-1">
            {sorted.map((project) => {
              const isActive = project.id === currentProjectId;
              const isRenaming = renamingId === project.id;
              const isDeleteOpen = deleteId === project.id;
              return (
                <li key={project.id} className={`flex flex-col gap-2 px-3 py-2 ${rowClass(project)}`}>
                  <div className="flex items-center gap-2">
                    {isRenaming ? (
                      <input
                        ref={renameInputRef}
                        type="text"
                        maxLength={80}
                        aria-label="Rename project"
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(project);
                          if (e.key === 'Escape') { e.stopPropagation(); setRenamingId(null); }
                        }}
                        onBlur={() => { if (renamingId === project.id) commitRename(project); }}
                        className="min-h-[44px] md:min-h-0 min-w-0 flex-1 border border-hairline bg-base px-2 py-1 text-[12px] text-default"
                      />
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold" title={project.name}>{project.name}</span>
                    )}
                    {isActive && !isRenaming && (
                      <span className="shrink-0 border border-highlight bg-active px-1.5 py-0.5 text-[10px] font-semibold text-max">Active</span>
                    )}
                    <span className="shrink-0 text-[11px] text-dim">
                      {project.layerCount} {project.layerCount === 1 ? 'layer' : 'layers'}
                    </span>
                    <span className="shrink-0 text-[11px] text-dim tabular-nums">
                      {new Date(project.updatedAt).toLocaleString()}
                    </span>
                  </div>
                  {isDeleteOpen ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-[12px] text-default">
                        {`Delete "${project.name}"? Media shared with other projects is kept.`}
                      </span>
                      <button
                        type="button"
                        autoFocus
                        onClick={() => setDeleteId(null)}
                        disabled={isBusy}
                        className="min-h-[44px] md:min-h-0 border border-hairline bg-raised px-2 py-1 text-[11px] text-highlight transition-colors hover:border-border-strong hover:bg-active disabled:opacity-40"
                      >
                        Keep Project
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => { setDeleteId(null); void run(`delete-${project.id}`, async () => { await deleteProjectById(project.id); }); }}
                        className="min-h-[44px] md:min-h-0 border border-red-500/70 px-2 py-1 text-[11px] text-red-400 transition-colors disabled:opacity-40"
                      >
                        Confirm Delete
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || isActive}
                        title="Open Project"
                        onClick={() => { void run(`open-${project.id}`, async () => { await openProject(project.id); close(); }); }}
                        className={`${actionClass} ${isActive ? 'border-highlight bg-active text-max' : ''}`}
                      >
                        <FolderOpen size={12} aria-hidden /> Open Project
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Rename project ${project.name}`}
                        title="Rename Project"
                        onClick={() => { setRenamingId(project.id); setRenameValue(project.name); }}
                        className={actionClass}
                      >
                        <Pencil size={12} aria-hidden />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Duplicate project ${project.name}`}
                        title="Duplicate Project"
                        onClick={() => { void run(`duplicate-${project.id}`, async () => { await duplicateProjectById(project.id); }); }}
                        className={actionClass}
                      >
                        <Copy size={12} aria-hidden />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Delete project ${project.name}`}
                        title="Delete Project"
                        onClick={() => setDeleteId(project.id)}
                        className={actionClass}
                      >
                        <Trash2 size={12} aria-hidden />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
