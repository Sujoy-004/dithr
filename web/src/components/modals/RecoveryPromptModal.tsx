/**
 * RecoveryPromptModal — Phase 03 Plan 01 (D-04, WORK-02, UI-SPEC).
 * Non-intrusive dialog offering to restore or discard previous crashed/refreshed session.
 * Conforms to Grainrad monochrome aesthetic standards.
 */

import { useState } from 'react';
import { RotateCcw, Trash2, History } from 'lucide-react';

export interface RecoveryPromptModalProps {
  isOpen: boolean;
  onRestore: () => void | Promise<void>;
  onDiscard: () => void | Promise<void>;
}

export default function RecoveryPromptModal({
  isOpen,
  onRestore,
  onDiscard,
}: RecoveryPromptModalProps) {
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);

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
      <div className="w-full max-w-md bg-[#0c0d0e] border border-[#24272b] shadow-2xl p-6 font-mono text-[#f2f4f7] selection:bg-[#e1ff00] selection:text-[#0c0d0e]">
        {/* Terminal Header */}
        <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[#24272b]">
          <div className="p-1.5 bg-[#181a1d] border border-[#24272b] text-[#e1ff00]">
            <History className="w-4 h-4" />
          </div>
          <div>
            <h2
              id="recovery-modal-title"
              className="text-sm font-semibold tracking-wide text-[#f2f4f7]"
            >
              Restore previous session?
            </h2>
            <span className="text-[11px] text-[#8b949e]">dithr recovery engine v1</span>
          </div>
        </div>

        {/* Modal Description */}
        <p className="text-xs text-[#8b949e] leading-relaxed mb-6">
          We detected an unsaved project from your previous browser session. Would you like to restore your layers and keyframes?
        </p>

        {/* Action Controls */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={handleDiscard}
            disabled={isRestoring || isDiscarding}
            className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs border border-[#24272b] bg-[#121417] text-[#8b949e] hover:text-[#f2f4f7] hover:border-[#8b949e] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{isDiscarding ? 'Discarding...' : 'Discard and Start New'}</span>
          </button>

          <button
            type="button"
            onClick={handleRestore}
            disabled={isRestoring || isDiscarding}
            className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#e1ff00] text-[#0c0d0e] hover:bg-[#d4f000] border border-[#e1ff00] transition-colors cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
            <span>{isRestoring ? 'Restoring...' : 'Restore Session'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
