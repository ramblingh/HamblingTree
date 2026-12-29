import React, { useState } from 'react';
import { Download, Shield, X } from 'lucide-react';
import type { ArchiveRole, ArchiveState } from '../../types';
import { updateArchiveTitle } from '../../lib/archiveService';

interface OwnerAdminModalProps {
  archiveState: ArchiveState | null;
  role: ArchiveRole;
  displayName: string;
  onClose: () => void;
  onExportGedcom: () => void;
  onTitleUpdated: (nextTitle: string) => void;
  onRecoveryReset: () => Promise<void>;
}

export const OwnerAdminModal: React.FC<OwnerAdminModalProps> = ({
  archiveState,
  role,
  displayName,
  onClose,
  onExportGedcom,
  onTitleUpdated,
  onRecoveryReset,
}) => {
  const [title, setTitle] = useState(archiveState?.treeTitle || 'The Hambling Family Archive');
  const [resetPhrase, setResetPhrase] = useState('');
  const [showReset, setShowReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const isOwner = role === 'owner';

  const handleSaveTitle = async () => {
    setBusy(true);
    await updateArchiveTitle(title);
    onTitleUpdated(title.trim() || 'The Hambling Family Archive');
    setMessage('Archive title saved.');
    setBusy(false);
  };

  const handleReset = async () => {
    if (resetPhrase !== 'RESET ARCHIVE') return;
    setBusy(true);
    await onRecoveryReset();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-2xl pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-[#E5DEC9] dark:border-[#2F2A24] flex items-center justify-between sticky top-0 bg-[#FBF9F5] dark:bg-[#1E1B18]">
          <div className="flex items-center gap-2.5">
            <Shield className="w-4 h-4 text-[#78350F] dark:text-[#D4A373]" />
            <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
              Archive Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {message && (
            <p className="text-xs text-[#1B4332] dark:text-[#52B788] bg-[#1B4332]/10 dark:bg-[#52B788]/10 px-3 py-2 rounded-lg">
              {message}
            </p>
          )}

          <div className="text-xs text-[#57534E] dark:text-[#ADA59A]">
            Signed in as <strong className="text-[#1C1917] dark:text-[#F2ECE1]">{displayName}</strong>{' '}
            ({isOwner ? 'Owner — can edit all profiles, add relatives, and manage GEDCOM uploads' : 'Editor — can edit all profiles, wedding dates, and add relatives anywhere'}).
          </div>

          {/* Export GEDCOM */}
          <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E5DEC9] dark:border-[#2F2A24]">
            <div>
              <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                Export Updated GEDCOM
              </h3>
              <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-0.5">
                Download a portable GEDCOM 5.5.1 (.ged) snapshot with all latest edits.
              </p>
            </div>
            <button
              type="button"
              onClick={onExportGedcom}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download .ged
            </button>
          </section>

          {/* Archive Title (Owner only) */}
          {isOwner && (
            <section className="space-y-2 pb-6 border-b border-[#E5DEC9] dark:border-[#2F2A24]">
              <label className="block font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                Archive Title
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="flex-1 px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveTitle}
                  className="px-4 py-2.5 rounded-lg text-sm font-medium border border-[#DDD5C6] dark:border-[#332E29] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
                >
                  Save
                </button>
              </div>
            </section>
          )}

          {/* Owner-Only Recovery Reset (re-opens GEDCOM upload) */}
          {isOwner && (
            <section className="space-y-3">
              {!showReset ? (
                <button
                  type="button"
                  onClick={() => setShowReset(true)}
                  className="text-xs text-[#78716C] dark:text-[#8E867B] hover:text-[#9A3412] dark:hover:text-[#E07A5F] underline underline-offset-4 cursor-pointer"
                >
                  Upload a replacement GEDCOM file (admin only)…
                </button>
              ) : (
                <div className="rounded-xl border border-[#9A3412]/35 bg-[#9A3412]/5 p-4 space-y-3">
                  <p className="text-xs font-medium text-[#9A3412] dark:text-[#E07A5F]">
                    Recovery Reset: Unlock GEDCOM Upload
                  </p>
                  <p className="text-xs text-[#57534E] dark:text-[#ADA59A]">
                    This clears the current cloud tree and re-opens the `.gedcom` uploader for the <strong>admin</strong> account. Type <strong>RESET ARCHIVE</strong> to confirm.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={resetPhrase}
                      onChange={(e) => setResetPhrase(e.target.value)}
                      placeholder="RESET ARCHIVE"
                      className="flex-1 px-3 py-2.5 rounded-lg border border-[#9A3412]/35 bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm font-mono"
                    />
                    <button
                      type="button"
                      disabled={resetPhrase !== 'RESET ARCHIVE' || busy}
                      onClick={handleReset}
                      className="px-4 py-2.5 rounded-lg text-sm font-medium bg-[#9A3412] text-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Unlock &amp; Reset
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
