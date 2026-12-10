/**
 * RecoveryPromptModal — crash-recovery dialog (04-02, PERSIST-02, D-07).
 * Separates unsaved recovery edits from the saved Project Library project:
 * restoring applies only the unsaved crash snapshot, discarding leaves any
 * saved project intact. Semantic Grainrad tokens only (04-UI-SPEC).
 */

import { useState } from 'react';
import { RotateCcw, Trash2, History } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface RecoveryPromptModalProps {
  isOpen: boolean;
  onRestore: () => void | Promise<void>;
  onDiscard: () => void | Promise<void>;
  projectName?: string | null;
  hasSavedProject?: boolean;
}

export default function RecoveryPromptModal({
  isOpen,
  onRestore,
  onDiscard,
  projectName,
  hasSavedProject = false,
}: RecoveryPromptModalProps) {
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  // Review L-4: initial focus, Tab trap, and focus restoration for aria-modal.
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen);

  if (!isOpen) return null;

  const handleRestore = async () => {
    setIsRestoring(true);
    try {
      await onRestore();
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDiscard = async () => {
    setIsDiscarding(true);
    try {
      await onDiscard();
    } finally {
      setIsDiscarding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-modal-title"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="studio-glass w-full max-w-md border border-hairline shadow-2xl p-6 font-mono text-default selection:bg-active selection:text-max"
      >
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-hairline">
          <div className="p-1.5 bg-raised border border-hairline text-highlight">
            <History className="w-4 h-4" />
          </div>
          <div>
            <h2 id="recovery-modal-title" className="text-base font-semibold text-max">
              {hasSavedProject ? 'Restore unsaved edits?' : 'Restore previous session?'}
            </h2>
            <span className="text-[11px] text-dim">dithr recovery engine v1</span>
          </div>
        </div>

        <p className="text-xs text-dim leading-relaxed mb-6">
          {hasSavedProject
            ? projectName
              ? `We found unsaved edits from your previous session that differ from your saved project "${projectName}" in the Project Library. Restoring applies only the unsaved edits; your saved project stays intact unless you save again.`
              : 'We found unsaved edits from your previous session that differ from your saved project in the Project Library. Restoring applies only the unsaved edits; your saved project stays intact unless you save again.'
            : 'We detected an unsaved project from your previous browser session. Would you like to restore your layers and keyframes?'}
        </p>
        {hasSavedProject && (
          <p className="text-xs text-dim leading-relaxed mb-6 -mt-4">
            Discard unsaved recovery edits? Any previously saved project in your local Project Library remains intact.
          </p>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handleDiscard}
            disabled={isRestoring || isDiscarding}
            className="flex items-center justify-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-0 text-xs border border-border-strong bg-raised text-dim hover:text-max hover:border-hairline transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isDiscarding ? 'Discarding...' : 'Discard Unsaved Edits'}</span>
          </button>

          <button
            type="button"
            onClick={handleRestore}
            disabled={isRestoring || isDiscarding}
            className="flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] sm:min-h-0 text-xs font-semibold border border-highlight bg-active text-max transition-colors cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
            <span>{isRestoring ? 'Restoring...' : 'Restore Unsaved Edits'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
