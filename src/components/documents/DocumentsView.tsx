import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Contrast,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RotateCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ArchiveDocument, Person } from '../../types';
import {
  deleteArchiveDocument,
  updateArchiveDocumentMeta,
  uploadArchiveDocument,
} from '../../lib/archiveService';
import { DocumentLightbox } from './DocumentLightbox';

interface DocumentsViewProps {
  documents: ArchiveDocument[];
  people: Person[];
  canEdit: boolean;
  currentUid?: string;
  onDocumentsChange: (next: ArchiveDocument[]) => void;
  onSelectPerson: (personId: string) => void;
}

const EVENT_TYPE_PRESETS = [
  'Marriage Certificate',
  'Birth Certificate',
  'Death Certificate',
  'Census Record',
  'Photograph',
  'Handwritten Letter',
  'Will / Probate',
  'Immigration Record',
  'Military Record',
  'Burial Record',
  'Other',
];

const THUMB_MAX_DIM = 420;
const THUMB_MAX_CHARS = 85000;
const FULL_MAX_DIM = 1600;
const FULL_MAX_CHARS = 2100000; // safely fits within 5 chunks of 440k chars
const PDF_MAX_RAW_BYTES = 1400000;

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderImageVariant(
  dataUrl: string,
  maxDim: number,
  rotation: number,
  enhanceScan: boolean,
  startQuality: number,
  maxChars: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const swap = rotation % 180 !== 0;
      const srcW = swap ? img.height : img.width;
      const srcH = swap ? img.width : img.height;
      const ratio = Math.min(1, maxDim / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * ratio));
      const targetH = Math.max(1, Math.round(srcH * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);

      if (enhanceScan) {
        ctx.filter = 'grayscale(1) contrast(1.38) brightness(1.06)';
      }
      ctx.translate(targetW / 2, targetH / 2);
      ctx.rotate((rotation * Math.PI) / 180);
      const drawW = swap ? targetH : targetW;
      const drawH = swap ? targetW : targetH;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);

      let quality = startQuality;
      let out = canvas.toDataURL('image/jpeg', quality);
      while (out.length > maxChars && quality > 0.32) {
        quality -= 0.1;
        out = canvas.toDataURL('image/jpeg', quality);
      }
      resolve(out.length <= maxChars ? out : canvas.toDataURL('image/jpeg', 0.25));
    };
    img.onerror = () => reject(new Error('Could not process this image file.'));
    img.src = dataUrl;
  });
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  documents,
  people,
  canEdit,
  currentUid,
  onDocumentsChange,
  onSelectPerson,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [eventFilter, setEventFilter] = useState('all');
  const [lightboxDoc, setLightboxDoc] = useState<ArchiveDocument | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ArchiveDocument | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const availableEventTypes = useMemo(() => {
    const set = new Set<string>();
    documents.forEach((d) => {
      if (d.eventType) set.add(d.eventType);
    });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (eventFilter !== 'all' && d.eventType !== eventFilter) return false;
      if (!q) return true;
      const linkedNames = d.linkedPersonIds
        .map((id) => peopleMap.get(id)?.fullName || '')
        .join(' ');
      const hay = `${d.title} ${d.eventType} ${d.dateLabel} ${d.notes} ${linkedNames}`.toLowerCase();
      return hay.includes(q);
    });
  }, [documents, eventFilter, searchQuery, peopleMap]);

  const handleDelete = async (docItem: ArchiveDocument) => {
    setDeletingId(docItem.id);
    try {
      await deleteArchiveDocument(docItem);
      onDocumentsChange(documents.filter((d) => d.id !== docItem.id));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 sm:py-8 pb-24 lg:pb-12 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DDD5C6] dark:border-[#332E29] pb-6">
        <div>
          <p className="text-xs tracking-[0.14em] uppercase text-[#78350F] dark:text-[#D4A373]">
            Family Certificates, Photos &amp; Records
          </p>
          <h1 className="font-serif text-4xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-1">
            Documents
          </h1>
          <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-1.5">
            {documents.length} archived document{documents.length === 1 ? '' : 's'} linked to family members.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] text-sm font-medium hover:opacity-90 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            Upload Document
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18]">
          <Search className="w-4 h-4 text-[#78716C] shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by title, event, year, or linked person…"
            className="w-full bg-transparent text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1] placeholder:text-[#8C847A] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F2ECE1] cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <select
          aria-label="Filter by event type"
          value={eventFilter}
          onChange={(e) => setEventFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1]"
        >
          <option value="all">All Event Types</option>
          {availableEventTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Document Grid */}
      {filteredDocs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D6CCBC] dark:border-[#3A342E] bg-[#FBF9F5]/60 dark:bg-[#1A1714] px-6 py-14 text-center space-y-3">
          <FileText className="w-10 h-10 mx-auto text-[#A89F91] dark:text-[#665F57]" />
          <p className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
            {documents.length === 0 ? 'No documents uploaded yet' : 'No documents match your filter'}
          </p>
          <p className="text-sm text-[#57534E] dark:text-[#ADA59A] max-w-md mx-auto">
            {documents.length === 0
              ? 'Upload certificates, photographs, or family letters here and link each one to 1, 2, or 3 people so they appear right inside their profiles.'
              : 'Try clearing your search text or selecting a different event type.'}
          </p>
          {canEdit && documents.length === 0 && (
            <button
              type="button"
              onClick={() => setShowUploadModal(true)}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] text-sm font-medium cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Upload First Document
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredDocs.map((docItem) => {
            const linkedPeople = docItem.linkedPersonIds
              .map((id) => peopleMap.get(id))
              .filter((p): p is Person => Boolean(p));
            const safeExternal = isSafeHttpUrl(docItem.externalUrl) ? docItem.externalUrl : '';

            return (
              <article
                key={docItem.id}
                className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] overflow-hidden flex flex-col shadow-xs hover:shadow-md transition-shadow"
              >
                <button
                  type="button"
                  onClick={() => setLightboxDoc(docItem)}
                  className="relative h-48 w-full bg-[#ECE6D9] dark:bg-[#24201C] overflow-hidden cursor-pointer group"
                >
                  {docItem.thumbnailDataUrl ? (
                    <img
                      src={docItem.thumbnailDataUrl}
                      alt={docItem.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-[#78716C] dark:text-[#8E867B]">
                      <FileText className="w-10 h-10" />
                      <span className="text-xs font-medium">
                        {docItem.mimeType === 'application/pdf' ? 'PDF Document' : 'External Link'}
                      </span>
                    </div>
                  )}
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[11px] font-medium">
                    View full size
                  </span>
                </button>

                <div className="p-4 flex-1 flex flex-col gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#78350F] dark:text-[#D4A373]">
                      <span className="font-medium">{docItem.eventType}</span>
                      {docItem.dateLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[#78716C] dark:text-[#9A9288]">
                            {docItem.dateLabel}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] leading-snug mt-0.5">
                      {docItem.title}
                    </h2>
                    {docItem.notes && (
                      <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-1 line-clamp-2">
                        {docItem.notes}
                      </p>
                    )}
                  </div>

                  {linkedPeople.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {linkedPeople.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onSelectPerson(p.id)}
                          className="px-2 py-0.5 rounded-md bg-[#EFEAE0] dark:bg-[#2A2521] hover:bg-[#E4DCCB] dark:hover:bg-[#342E29] text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1] cursor-pointer"
                        >
                          {p.fullName}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto pt-2.5 border-t border-[#E5DEC9] dark:border-[#2C2722] flex items-center justify-between gap-2 text-xs">
                    {safeExternal ? (
                      <a
                        href={safeExternal}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1B4332] dark:text-[#52B788] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Link
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setLightboxDoc(docItem)}
                        className="text-[#1B4332] dark:text-[#52B788] hover:underline cursor-pointer"
                      >
                        Open full size
                      </button>
                    )}

                    {canEdit && (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setEditingDoc(docItem)}
                          className="inline-flex items-center gap-1 text-[#57534E] dark:text-[#ADA59A] hover:text-[#1C1917] dark:hover:text-[#F2ECE1] cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === docItem.id}
                          onClick={() => handleDelete(docItem)}
                          className="inline-flex items-center gap-1 text-[#9A3412] dark:text-[#E07A5F] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          {deletingId === docItem.id ? 'Removing…' : 'Delete'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Upload Document Modal */}
      {showUploadModal && currentUid && (
        <DocumentUploadModal
          people={people}
          currentUid={currentUid}
          onClose={() => setShowUploadModal(false)}
          onUploaded={(created) => {
            onDocumentsChange([created, ...documents]);
            setShowUploadModal(false);
          }}
        />
      )}

      {/* Edit Metadata / Links Modal */}
      {editingDoc && currentUid && (
        <EditDocumentMetaModal
          docItem={editingDoc}
          people={people}
          currentUid={currentUid}
          onClose={() => setEditingDoc(null)}
          onUpdated={(updated) => {
            onDocumentsChange(documents.map((d) => (d.id === updated.id ? updated : d)));
            setEditingDoc(null);
          }}
        />
      )}

      {/* Full-Size Lightbox */}
      {lightboxDoc && (
        <DocumentLightbox
          document={lightboxDoc}
          people={people}
          onClose={() => setLightboxDoc(null)}
          onSelectPerson={onSelectPerson}
        />
      )}
    </div>
  );
};

interface PersonMultiPickerProps {
  people: Person[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
}

const PersonMultiPicker: React.FC<PersonMultiPickerProps> = ({
  people,
  selectedIds,
  onChange,
}) => {
  const [queryText, setQueryText] = useState('');
  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const matches = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return [];
    return people
      .filter((p) => {
        if (selectedIds.includes(p.id)) return false;
        const hay = `${p.fullName} ${p.birthYear || ''} ${p.deathYear || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [people, queryText, selectedIds]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {selectedIds.map((id) => {
          const p = peopleMap.get(id);
          if (!p) return null;
          return (
            <span
              key={id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1B4332]/12 dark:bg-[#52B788]/20 text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1]"
            >
              {p.fullName}
              <button
                type="button"
                onClick={() => onChange(selectedIds.filter((x) => x !== id))}
                className="text-[#57534E] dark:text-[#ADA59A] hover:text-[#9A3412] cursor-pointer"
                aria-label={`Remove ${p.fullName}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          );
        })}
        {selectedIds.length === 0 && (
          <span className="text-xs text-[#8C847A]">No people linked yet. Search below to add 1–3 people.</span>
        )}
      </div>

      {selectedIds.length < 10 && (
        <div className="relative">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311]">
            <Search className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search person name to link…"
              className="w-full bg-transparent text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1] focus:outline-none"
            />
          </div>
          {queryText.trim().length > 0 && (
            <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-lg divide-y divide-[#E5DEC9] dark:divide-[#2B2621]">
              {matches.length > 0 ? (
                matches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onChange([...selectedIds, p.id]);
                      setQueryText('');
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] flex items-center justify-between gap-2 text-sm cursor-pointer"
                  >
                    <span className="font-medium text-[#1C1917] dark:text-[#F2ECE1] truncate">
                      {p.fullName}
                    </span>
                    <span className="text-xs font-mono text-[#78716C] shrink-0">
                      {p.birthYear || '?'}–{p.deathYear || ''}
                    </span>
                  </button>
                ))
              ) : (
                <p className="px-3 py-2 text-xs text-[#78716C]">No matching relatives.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface DocumentUploadModalProps {
  people: Person[];
  currentUid: string;
  onClose: () => void;
  onUploaded: (created: ArchiveDocument) => void;
}

const DocumentUploadModal: React.FC<DocumentUploadModalProps> = ({
  people,
  currentUid,
  onClose,
  onUploaded,
}) => {
  const [title, setTitle] = useState('');
  const [eventType, setEventType] = useState('Marriage Certificate');
  const [customEventType, setCustomEventType] = useState('');
  const [dateLabel, setDateLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [linkedPersonIds, setLinkedPersonIds] = useState<string[]>([]);
  const [externalUrl, setExternalUrl] = useState('');

  const [sourceDataUrl, setSourceDataUrl] = useState<string>('');
  const [mimeType, setMimeType] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [rotation, setRotation] = useState(0);
  const [enhanceScan, setEnhanceScan] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const handleFilePicked = (file?: File) => {
    if (!file) return;
    setError(null);
    if (file.type === 'application/pdf') {
      if (file.size > PDF_MAX_RAW_BYTES) {
        setError('PDF must be under 1.4 MB to store directly, or paste a Google Drive / external link below.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setSourceDataUrl(reader.result);
          setMimeType('application/pdf');
          setFileName(file.name);
          setRotation(0);
        }
      };
      reader.readAsDataURL(file);
      return;
    }

    if (!file.type.startsWith('image/')) {
      setError('Please select a photo (JPG, PNG, WebP) or a small PDF, or paste an external document URL.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceDataUrl(reader.result);
        setMimeType('image/jpeg');
        setFileName(file.name);
        setRotation(0);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedEventType = (eventType === 'Other' ? customEventType.trim() : eventType.trim()) || 'Document';
    if (!title.trim()) {
      setError('Please enter a document name.');
      return;
    }
    if (linkedPersonIds.length === 0) {
      setError('Please link this document to at least one person.');
      return;
    }
    const trimmedExt = externalUrl.trim();
    if (!sourceDataUrl && !trimmedExt) {
      setError('Please upload a photo/PDF or provide an external document link.');
      return;
    }
    if (trimmedExt && !isSafeHttpUrl(trimmedExt)) {
      setError('External URL must start with https:// or http://');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let thumbnailDataUrl = '';
      let fullDataUrl = '';
      let resolvedMime = mimeType || 'external';

      if (sourceDataUrl) {
        if (mimeType === 'application/pdf') {
          fullDataUrl = sourceDataUrl;
          thumbnailDataUrl = '';
          resolvedMime = 'application/pdf';
        } else {
          thumbnailDataUrl = await renderImageVariant(
            sourceDataUrl,
            THUMB_MAX_DIM,
            rotation,
            enhanceScan,
            0.7,
            THUMB_MAX_CHARS
          );
          fullDataUrl = await renderImageVariant(
            sourceDataUrl,
            FULL_MAX_DIM,
            rotation,
            enhanceScan,
            0.85,
            FULL_MAX_CHARS
          );
          resolvedMime = 'image/jpeg';
        }
      }

      const id = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const created = await uploadArchiveDocument({
        id,
        title: title.trim(),
        eventType: resolvedEventType,
        dateLabel: dateLabel.trim(),
        notes: notes.trim(),
        linkedPersonIds,
        externalUrl: trimmedExt,
        thumbnailDataUrl,
        fullDataUrl,
        mimeType: resolvedMime,
        fileName: fileName.trim(),
        uid: currentUid,
      });
      onUploaded(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload document.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-xl flex flex-col sm:rounded-2xl border-0 sm:border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-[#E5DEC9] dark:border-[#2F2A24] flex items-center justify-between shrink-0">
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[#78350F] dark:text-[#D4A373]">
              Archive Upload
            </p>
            <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
              Upload Document
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            aria-label="Close upload modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* File / Camera Picker */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-2 py-3 px-3 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-sm font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:border-[#78350F] dark:hover:border-[#D4A373] cursor-pointer"
            >
              <Upload className="w-4 h-4 shrink-0" />
              Choose File
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex items-center justify-center gap-2 py-3 px-3 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-sm font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:border-[#78350F] dark:hover:border-[#D4A373] cursor-pointer"
            >
              <Camera className="w-4 h-4 shrink-0" />
              Take Photo
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />
          </div>

          {/* Preview */}
          {sourceDataUrl && (
            <div className="rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#ECE6D9]/50 dark:bg-black/30 p-3 space-y-2.5">
              {mimeType === 'application/pdf' ? (
                <div className="flex items-center justify-between gap-2 text-sm text-[#1C1917] dark:text-[#F2ECE1]">
                  <span className="inline-flex items-center gap-2 truncate">
                    <FileText className="w-4 h-4 text-[#78350F] shrink-0" />
                    <span className="truncate">{fileName}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSourceDataUrl('');
                      setMimeType('');
                      setFileName('');
                    }}
                    className="text-xs text-[#9A3412] dark:text-[#E07A5F] hover:underline cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex justify-center overflow-hidden rounded max-h-56 bg-white dark:bg-[#151311]">
                    <img
                      src={sourceDataUrl}
                      alt="Document preview"
                      style={{
                        transform: `rotate(${rotation}deg)`,
                        filter: enhanceScan ? 'grayscale(1) contrast(1.38) brightness(1.06)' : undefined,
                      }}
                      className="max-h-56 object-contain transition-all"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRotation((r) => (r + 90) % 360)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                        Rotate
                      </button>
                      <button
                        type="button"
                        onClick={() => setEnhanceScan((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded border cursor-pointer ${
                          enhanceScan
                            ? 'bg-[#1B4332] text-white border-[#1B4332] dark:bg-[#52B788] dark:text-[#151311]'
                            : 'border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18]'
                        }`}
                      >
                        <Contrast className="w-3.5 h-3.5" />
                        Enhance Scan
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceDataUrl('');
                        setMimeType('');
                        setFileName('');
                      }}
                      className="text-[#9A3412] dark:text-[#E07A5F] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Optional external link */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
              <Link2 className="w-3.5 h-3.5" />
              External Link (optional, e.g. Google Drive)
            </label>
            <input
              type="url"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
            />
          </div>

          {/* Document Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Document Name *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Marriage Certificate of Moseh & Rachel"
                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Event / Document Type *
              </label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              >
                {EVENT_TYPE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Date / Year (optional)
              </label>
              <input
                type="text"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                placeholder="e.g., 25 May 1651"
                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
              />
            </div>

            {eventType === 'Other' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                  Custom Event Label *
                </label>
                <input
                  type="text"
                  required
                  value={customEventType}
                  onChange={(e) => setCustomEventType(e.target.value)}
                  placeholder="e.g., Naturalization Paper"
                  className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                />
              </div>
            )}
          </div>

          {/* Link to 1, 2, or 3+ People */}
          <div>
            <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1.5">
              Link to People * (select 1, 2, 3, or more)
            </label>
            <PersonMultiPicker
              people={people}
              selectedIds={linkedPersonIds}
              onChange={setLinkedPersonIds}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
              Notes (optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Where it was found, transcription, or details…"
              className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
            />
          </div>

          {error && (
            <p className="text-xs text-[#9A3412] dark:text-[#E07A5F] bg-[#9A3412]/10 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-3 border-t border-[#E5DEC9] dark:border-[#2F2A24]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 sm:py-2 rounded-lg text-sm text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 sm:py-2 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving ? 'Uploading…' : 'Save Document'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditDocumentMetaModalProps {
  docItem: ArchiveDocument;
  people: Person[];
  currentUid: string;
  onClose: () => void;
  onUpdated: (updated: ArchiveDocument) => void;
}

const EditDocumentMetaModal: React.FC<EditDocumentMetaModalProps> = ({
  docItem,
  people,
  currentUid,
  onClose,
  onUpdated,
}) => {
  const isPreset = EVENT_TYPE_PRESETS.includes(docItem.eventType);
  const [title, setTitle] = useState(docItem.title);
  const [eventType, setEventType] = useState(isPreset ? docItem.eventType : 'Other');
  const [customEventType, setCustomEventType] = useState(isPreset ? '' : docItem.eventType);
  const [dateLabel, setDateLabel] = useState(docItem.dateLabel || '');
  const [notes, setNotes] = useState(docItem.notes || '');
  const [linkedPersonIds, setLinkedPersonIds] = useState<string[]>(docItem.linkedPersonIds || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Document name is required.');
      return;
    }
    if (linkedPersonIds.length === 0) {
      setError('Link at least one person.');
      return;
    }
    const resolvedEvent = (eventType === 'Other' ? customEventType.trim() : eventType.trim()) || 'Document';
    setSaving(true);
    setError(null);
    try {
      const updated = await updateArchiveDocumentMeta(
        docItem,
        {
          title: title.trim(),
          eventType: resolvedEvent,
          dateLabel: dateLabel.trim(),
          notes: notes.trim(),
          linkedPersonIds,
        },
        currentUid
      );
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E5DEC9] dark:border-[#2F2A24] flex items-center justify-between">
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
            Edit Document Details
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-[#57534E] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
              Document Name *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Event Type *
              </label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              >
                {EVENT_TYPE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Date / Year
              </label>
              <input
                type="text"
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
              />
            </div>
          </div>

          {eventType === 'Other' && (
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Custom Event Label *
              </label>
              <input
                type="text"
                required
                value={customEventType}
                onChange={(e) => setCustomEventType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1.5">
              Linked People *
            </label>
            <PersonMultiPicker
              people={people}
              selectedIds={linkedPersonIds}
              onChange={setLinkedPersonIds}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
            />
          </div>

          {error && (
            <p className="text-xs text-[#9A3412] dark:text-[#E07A5F] bg-[#9A3412]/10 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm text-[#57534E] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
