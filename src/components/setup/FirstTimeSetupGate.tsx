import React, { useRef, useState } from 'react';
import { CheckCircle2, FileUp, Loader2, Lock, Sparkles } from 'lucide-react';
import { parseGedcomFile, type GedcomParseResult } from '../../lib/gedcom';
import { createSampleHeritageData } from '../../lib/sampleData';
import type { ArchiveRole } from '../../types';
import welcomeCoverImg from '../../assets/images/archive_welcome_cover_1798521762654.jpg';
import bookplateEmblemImg from '../../assets/images/archive_bookplate_emblem_1798521762137.jpg';

interface FirstTimeSetupGateProps {
  role: ArchiveRole;
  onRequestSignIn: () => void;
  onImportAndLock: (parsed: GedcomParseResult, treeTitle: string) => Promise<void>;
}

export const FirstTimeSetupGate: React.FC<FirstTimeSetupGateProps> = ({
  role,
  onRequestSignIn,
  onImportAndLock,
}) => {
  const [parsed, setParsed] = useState<GedcomParseResult | null>(null);
  const [treeTitle, setTreeTitle] = useState('The Hambling Family Archive');
  const [fileName, setFileName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isOwner = role === 'owner';

  const handleFile = async (file?: File) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const result = parseGedcomFile(text);
      if (result.people.length === 0) {
        setError('No individual (INDI) records found. Check that this is a standard .ged or .gedcom file.');
        return;
      }
      setParsed(result);
      setTreeTitle(result.suggestedTitle || 'The Hambling Family Archive');
      setFileName(file.name);
    } catch {
      setError('Could not read the selected file. Please try again.');
    }
  };

  const handleUseSample = () => {
    const sample = createSampleHeritageData('pending');
    const surnameCounts = new Map<string, number>();
    sample.people.forEach((p) => {
      if (p.surname) surnameCounts.set(p.surname, (surnameCounts.get(p.surname) || 0) + 1);
    });
    setParsed({
      people: sample.people,
      families: sample.families,
      warnings: [],
      suggestedTitle: sample.treeTitle,
      rootPersonId: sample.rootPersonId,
      surnameCounts: [...surnameCounts.entries()]
        .map(([surname, count]) => ({ surname, count }))
        .sort((a, b) => b.count - a.count),
      earliestYear: 1848,
      latestYear: 1984,
    });
    setTreeTitle(sample.treeTitle);
    setFileName('Sample Heritage Archive (21 individuals)');
  };

  const handleConfirm = async () => {
    if (!isOwner) {
      onRequestSignIn();
      return;
    }
    if (!parsed) return;
    setBusy(true);
    setError(null);
    try {
      await onImportAndLock(parsed, treeTitle.trim() || parsed.suggestedTitle || 'The Hambling Family Archive');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed. Please sign in as admin and try again.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-[calc(100dvh-64px)] flex items-center justify-center px-4 py-6 sm:py-10">
      <div className="w-full max-w-5xl rounded-2xl overflow-hidden border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-xl grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Editorial Cover Column */}
        <div className="relative lg:col-span-5 min-h-[210px] lg:min-h-[540px] bg-[#1C1917] overflow-hidden">
          <img
            src={welcomeCoverImg}
            alt="Antique family ledger on a sunlit desk"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#151311]/90 via-[#151311]/45 to-[#151311]/20" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7 text-[#F7F4EE]">
            <p className="text-xs tracking-[0.16em] uppercase text-[#D4A373]">
              Founding Edition
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl md:text-4xl font-semibold leading-tight mt-1.5 text-balance">
              Establish Your Family Archive
            </h1>
            <p className="text-xs sm:text-sm text-[#EAE3D5]/85 mt-2 sm:mt-3 leading-relaxed">
              Sign in as <strong>admin</strong> to import the founding `.gedcom` file. Once published, this initial upload prompt locks permanently.
            </p>
          </div>
        </div>

        {/* Setup Action Column */}
        <div className="lg:col-span-7 p-5 sm:p-8 md:p-10 flex flex-col justify-between gap-6">
          <div className="space-y-5 sm:space-y-6">
            <div className="flex items-center gap-3.5 sm:gap-4">
              <img
                src={bookplateEmblemImg}
                alt="Heritage oak emblem"
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg object-cover border border-[#DDD5C6] dark:border-[#332E29] shrink-0"
              />
              <div>
                <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                  One-Time GEDCOM Import
                </h2>
                <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-0.5">
                  Only the <strong>admin</strong> account can upload or publish the initial GEDCOM file.
                </p>
              </div>
            </div>

            {!isOwner ? (
              <div className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] p-6 text-center space-y-4">
                <Lock className="w-7 h-7 mx-auto text-[#78350F] dark:text-[#D4A373]" />
                <div className="space-y-1">
                  <p className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                    Admin Sign-In Required
                  </p>
                  <p className="text-xs text-[#57534E] dark:text-[#ADA59A] max-w-sm mx-auto leading-relaxed">
                    {role === 'editor'
                      ? 'You are signed in as Hambling. Only the main admin account can upload the initial GEDCOM file.'
                      : 'Sign in with the admin username and password to upload and publish the founding family tree.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRequestSignIn}
                  className="inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 cursor-pointer"
                >
                  Sign In as admin
                </button>
              </div>
            ) : !parsed ? (
              <div className="space-y-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    handleFile(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => inputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-6 sm:p-8 text-center transition-colors cursor-pointer ${
                    dragging
                      ? 'border-[#1B4332] dark:border-[#52B788] bg-[#1B4332]/5'
                      : 'border-[#C9BFAF] dark:border-[#3D362F] bg-[#F7F4EE] dark:bg-[#151311] hover:border-[#78350F] dark:hover:border-[#D4A373]'
                  }`}
                >
                  <FileUp className="w-8 h-8 mx-auto text-[#78350F] dark:text-[#D4A373] mb-3" />
                  <p className="font-serif text-lg sm:text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                    Select or Drop a .ged / .gedcom File
                  </p>
                  <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-1.5">
                    Parsed in your browser before publishing to cloud storage.
                  </p>
                  <input
                    ref={inputRef}
                    type="file"
                    accept=".ged,.gedcom,text/plain"
                    className="hidden"
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#78716C] dark:text-[#8E867B]">
                  <span>Don&apos;t have a file handy right now?</span>
                  <button
                    type="button"
                    onClick={handleUseSample}
                    className="inline-flex items-center gap-1 font-medium text-[#1B4332] dark:text-[#52B788] underline underline-offset-4 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Preview Sample Heritage Tree
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-[#1B4332] dark:text-[#52B788]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Ready to Publish</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setParsed(null)}
                      className="text-xs text-[#57534E] dark:text-[#ADA59A] hover:underline cursor-pointer"
                    >
                      Choose different file
                    </button>
                  </div>
                  <p className="text-xs text-[#57534E] dark:text-[#ADA59A] truncate">{fileName}</p>

                  <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#E5DEC9] dark:border-[#2D2823]">
                    <div>
                      <p className="font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#1C1917] dark:text-[#F2ECE1]">
                        {parsed.people.length}
                      </p>
                      <p className="text-[11px] text-[#78716C] dark:text-[#8E867B]">Individuals</p>
                    </div>
                    <div>
                      <p className="font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#1C1917] dark:text-[#F2ECE1]">
                        {parsed.families.length}
                      </p>
                      <p className="text-[11px] text-[#78716C] dark:text-[#8E867B]">Unions</p>
                    </div>
                    <div>
                      <p className="font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#1C1917] dark:text-[#F2ECE1]">
                        {parsed.surnameCounts.length}
                      </p>
                      <p className="text-[11px] text-[#78716C] dark:text-[#8E867B]">Surnames</p>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                    Archive Title
                  </label>
                  <input
                    type="text"
                    value={treeTitle}
                    onChange={(e) => setTreeTitle(e.target.value)}
                    placeholder="e.g., The Hambling Family Archive"
                    className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1]"
                  />
                </div>
              </div>
            )}

            {error && (
              <p className="text-xs text-[#9A3412] dark:text-[#E07A5F] bg-[#9A3412]/10 rounded-lg px-3 py-2">
                {error}
              </p>
            )}
          </div>

          {isOwner && (
            <div className="pt-4 border-t border-[#E5DEC9] dark:border-[#2F2A24] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="flex items-center gap-1.5 text-xs text-[#78716C] dark:text-[#8E867B]">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                Upload permanently locks after publishing.
              </p>
              <button
                type="button"
                disabled={!parsed || busy}
                onClick={handleConfirm}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 sm:py-2.5 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {busy ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Publishing &amp; Locking…
                  </>
                ) : (
                  'Import & Lock Archive'
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
