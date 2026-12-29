import React, { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, FileText, Loader2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ArchiveDocument, Person } from '../../types';
import { fetchDocumentFullDataUrl } from '../../lib/archiveService';

interface DocumentLightboxProps {
  document: ArchiveDocument;
  people: Person[];
  onClose: () => void;
  onSelectPerson?: (personId: string) => void;
}

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export const DocumentLightbox: React.FC<DocumentLightboxProps> = ({
  document: docMeta,
  people,
  onClose,
  onSelectPerson,
}) => {
  const [fullDataUrl, setFullDataUrl] = useState<string>(docMeta.thumbnailDataUrl || '');
  const [loadingFull, setLoadingFull] = useState<boolean>(docMeta.chunkCount > 0);
  const [zoomed, setZoomed] = useState(false);

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const isPdf = docMeta.mimeType === 'application/pdf' || fullDataUrl.startsWith('data:application/pdf');
  const safeExternal = isSafeHttpUrl(docMeta.externalUrl) ? docMeta.externalUrl : '';

  useEffect(() => {
    let active = true;
    if (!docMeta.chunkCount || docMeta.chunkCount <= 0) {
      setFullDataUrl(docMeta.thumbnailDataUrl || '');
      setLoadingFull(false);
      return;
    }
    setLoadingFull(true);
    fetchDocumentFullDataUrl(docMeta)
      .then((data) => {
        if (active && data) setFullDataUrl(data);
      })
      .catch(() => {
        if (active) setFullDataUrl(docMeta.thumbnailDataUrl || '');
      })
      .finally(() => {
        if (active) setLoadingFull(false);
      });
    return () => {
      active = false;
    };
  }, [docMeta]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const linkedPeople = docMeta.linkedPersonIds
    .map((id) => peopleMap.get(id))
    .filter((p): p is Person => Boolean(p));

  const handleDownload = () => {
    if (!fullDataUrl) return;
    const link = window.document.createElement('a');
    link.href = fullDataUrl;
    const ext = isPdf ? 'pdf' : 'jpg';
    const base = (docMeta.fileName || docMeta.title || 'document').replace(/[^a-zA-Z0-9._-]+/g, '-');
    link.download = base.includes('.') ? base : `${base}.${ext}`;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-[150] bg-black/88 backdrop-blur-xs flex flex-col"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      {/* Top Bar */}
      <div
        className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 bg-black/50 border-b border-white/10 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#D4A373]">
            <span className="font-medium uppercase tracking-wider">{docMeta.eventType}</span>
            {docMeta.dateLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-white/75">{docMeta.dateLabel}</span>
              </>
            )}
            {loadingFull && (
              <span className="inline-flex items-center gap-1 text-white/70">
                <Loader2 className="w-3 h-3 animate-spin" />
                Loading full copy…
              </span>
            )}
          </div>
          <h3 className="font-serif text-lg sm:text-xl font-semibold text-white truncate">
            {docMeta.title}
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isPdf && fullDataUrl && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              title={zoomed ? 'Fit to screen' : 'Zoom in'}
              aria-label={zoomed ? 'Fit to screen' : 'Zoom in'}
            >
              {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
            </button>
          )}
          {fullDataUrl && (
            <button
              type="button"
              onClick={handleDownload}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              title="Download copy"
              aria-label="Download copy"
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          {safeExternal && (
            <a
              href={safeExternal}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              title="Open external link"
              aria-label="Open external link"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            aria-label="Close document viewer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Full-Size Viewer */}
      <div
        className={`flex-1 overflow-auto flex items-center justify-center p-3 sm:p-6 ${zoomed ? 'cursor-zoom-out' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          if (zoomed) setZoomed(false);
          else onClose();
        }}
      >
        {isPdf && fullDataUrl ? (
          <div
            className="w-full max-w-4xl h-[74vh] bg-white rounded-lg overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <iframe
              src={fullDataUrl}
              title={docMeta.title}
              className="w-full flex-1 border-0"
            />
          </div>
        ) : fullDataUrl ? (
          <img
            src={fullDataUrl}
            alt={docMeta.title}
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
            className={`rounded-lg shadow-2xl transition-all ${
              zoomed
                ? 'max-w-none w-[160%] sm:w-auto cursor-zoom-out'
                : 'max-h-[76vh] max-w-full object-contain cursor-zoom-in'
            }`}
          />
        ) : (
          <div
            className="text-center text-white/80 space-y-3 p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <FileText className="w-12 h-12 mx-auto opacity-60" />
            <p className="text-sm">No embedded preview available for this record.</p>
            {safeExternal && (
              <a
                href={safeExternal}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#52B788] text-[#151311] text-xs font-medium"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open External Document
              </a>
            )}
          </div>
        )}
      </div>

      {/* Footer metadata */}
      {(linkedPeople.length > 0 || docMeta.notes) && (
        <div
          className="px-4 sm:px-6 py-3 bg-black/55 border-t border-white/10 shrink-0 space-y-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          {linkedPeople.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-white/60">Linked to:</span>
              {linkedPeople.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectPerson?.(p.id);
                  }}
                  className="px-2.5 py-0.5 rounded-full bg-white/12 hover:bg-white/22 text-white font-medium cursor-pointer"
                >
                  {p.fullName}
                </button>
              ))}
            </div>
          )}
          {docMeta.notes && (
            <p className="text-xs text-white/75 line-clamp-3">{docMeta.notes}</p>
          )}
        </div>
      )}
    </div>
  );
};
