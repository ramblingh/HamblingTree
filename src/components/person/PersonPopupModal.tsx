import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  FileText,
  GitFork,
  Pencil,
  Save,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { ArchiveDocument, Family, LifeEvent, Person, PersonSex } from '../../types';
import { getSurnameHex } from '../../lib/surnameColors';
import { parseGedcomDate } from '../../lib/gedcom';
import { normalizePersonName } from '../../lib/nameFormat';
import {
  getChildren,
  getGenderLabel,
  getLifeSpanText,
  getLivingStatus,
  getParents,
  getSpouses,
} from '../tree/treeHelpers';
import { DocumentLightbox } from '../documents/DocumentLightbox';

export interface RelativeInput {
  givenName: string;
  surname: string;
  sex: PersonSex;
  birthDate: string;
  birthPlace: string;
  deathDate: string;
  marriageDate: string;
  marriagePlace: string;
}

interface PersonPopupModalProps {
  personId: string;
  canGoBack: boolean;
  people: Person[];
  families: Family[];
  documents: ArchiveDocument[];
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  canEdit: boolean;
  onClose: () => void;
  onBack: () => void;
  onNavigatePerson: (personId: string) => void;
  onCenterTree: (personId: string) => void;
  onCheckRelationship: (personId: string) => void;
  onSavePerson: (updated: Person) => Promise<void>;
  onSaveFamily: (updated: Family) => Promise<void>;
  onDeletePerson: (personId: string) => Promise<void>;
  onAddRelative: (
    anchorPerson: Person,
    relation: 'child' | 'spouse' | 'parent',
    input: RelativeInput
  ) => Promise<void>;
}

export const PersonPopupModal: React.FC<PersonPopupModalProps> = ({
  personId,
  canGoBack,
  people,
  families,
  documents,
  surnameColorMap,
  isDark,
  canEdit,
  onClose,
  onBack,
  onNavigatePerson,
  onCenterTree,
  onCheckRelationship,
  onSavePerson,
  onSaveFamily,
  onDeletePerson,
  onAddRelative,
}) => {
  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const familyMap = useMemo(() => new Map(families.map((f) => [f.id, f])), [families]);
  const person = peopleMap.get(personId);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Person | null>(null);
  const [familyDrafts, setFamilyDrafts] = useState<Record<string, Family>>({});
  const [saving, setSaving] = useState(false);
  const [lightboxDoc, setLightboxDoc] = useState<ArchiveDocument | null>(null);
  const [newEvent, setNewEvent] = useState<{ type: string; date: string; place: string; description: string }>({
    type: 'Residence',
    date: '',
    place: '',
    description: '',
  });
  const [showAddRel, setShowAddRel] = useState<'child' | 'spouse' | 'parent' | null>(null);
  const [relForm, setRelForm] = useState<RelativeInput>({
    givenName: '',
    surname: '',
    sex: 'U',
    birthDate: '',
    birthPlace: '',
    deathDate: '',
    marriageDate: '',
    marriagePlace: '',
  });

  useEffect(() => {
    setEditing(false);
    setDraft(null);
    setFamilyDrafts({});
    setShowAddRel(null);
    setLightboxDoc(null);
  }, [personId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxDoc) setLightboxDoc(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxDoc, onClose]);

  const linkedDocuments = useMemo(
    () => documents.filter((d) => d.linkedPersonIds.includes(personId)),
    [documents, personId]
  );

  if (!person) return null;

  const parents = getParents(person, peopleMap, familyMap);
  const spouses = getSpouses(person, peopleMap, familyMap);
  const children = getChildren(person, peopleMap, familyMap);
  const accent = getSurnameHex(person.surname, isDark, surnameColorMap);
  const livingStatus = getLivingStatus(person);

  const startEdit = () => {
    setDraft({ ...person, events: [...(person.events || [])] });
    const fDrafts: Record<string, Family> = {};
    for (const { family } of spouses) {
      fDrafts[family.id] = { ...family };
    }
    setFamilyDrafts(fDrafts);
    setEditing(true);
  };

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const bParsed = parseGedcomDate(draft.birthDate);
      const dParsed = parseGedcomDate(draft.deathDate);
      const norm = normalizePersonName(draft.givenName, draft.surname);
      const fullName = norm.fullName || draft.fullName || 'Unknown';
      const updated: Person = {
        ...draft,
        givenName: norm.givenName,
        surname: norm.surname,
        fullName,
        birthYear: bParsed.year,
        birthMonth: bParsed.month,
        birthDay: bParsed.day,
        deathYear: dParsed.year,
        deathMonth: dParsed.month,
        deathDay: dParsed.day,
      };
      await onSavePerson(updated);

      // Persist any edited wedding / divorce details for linked spouse unions
      for (const famDraft of Object.values(familyDrafts)) {
        const orig = familyMap.get(famDraft.id);
        if (
          !orig ||
          orig.marriageDate !== famDraft.marriageDate ||
          orig.marriagePlace !== famDraft.marriagePlace ||
          orig.divorceDate !== famDraft.divorceDate
        ) {
          const mParsed = parseGedcomDate(famDraft.marriageDate);
          await onSaveFamily({
            ...famDraft,
            marriageYear: mParsed.year,
            marriageMonth: mParsed.month,
            marriageDay: mParsed.day,
          });
        }
      }

      setEditing(false);
      setDraft(null);
      setFamilyDrafts({});
    } finally {
      setSaving(false);
    }
  };

  const handleAddEventToDraft = () => {
    if (!draft || (!newEvent.date && !newEvent.place && !newEvent.description)) return;
    const parsed = parseGedcomDate(newEvent.date);
    const ev: LifeEvent = {
      id: `ev_${person.id}_${Date.now()}`,
      type: newEvent.type.trim() || 'Event',
      date: newEvent.date.trim(),
      ...(parsed.year ? { year: parsed.year } : {}),
      ...(parsed.month ? { month: parsed.month } : {}),
      ...(parsed.day ? { day: parsed.day } : {}),
      place: newEvent.place.trim(),
      description: newEvent.description.trim(),
    };
    setDraft({ ...draft, events: [...draft.events, ev] });
    setNewEvent({ type: 'Residence', date: '', place: '', description: '' });
  };

  const handleAddRelativeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!showAddRel || !relForm.givenName.trim()) return;
    const norm = normalizePersonName(
      relForm.givenName,
      relForm.surname.trim() || (showAddRel === 'spouse' ? '' : person.surname)
    );
    await onAddRelative(person, showAddRel, {
      ...relForm,
      givenName: norm.givenName,
      surname: norm.surname,
    });
    setShowAddRel(null);
    setRelForm({
      givenName: '',
      surname: '',
      sex: 'U',
      birthDate: '',
      birthPlace: '',
      deathDate: '',
      marriageDate: '',
      marriagePlace: '',
    });
  };

  const age =
    person.birthYear && person.deathYear && person.deathYear >= person.birthYear
      ? person.deathYear - person.birthYear
      : person.birthYear && livingStatus === 'living'
      ? new Date().getFullYear() - person.birthYear
      : null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-0 sm:p-4 md:p-6"
      onClick={onClose}
    >
      <div
        className="w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-3xl flex flex-col sm:rounded-2xl border-0 sm:border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 md:px-7 py-4 sm:py-5 border-b border-[#E5DEC9] dark:border-[#2F2A24] flex items-start justify-between gap-3 shrink-0 bg-[#FBF9F5] dark:bg-[#1E1B18]">
          <div className="flex items-start gap-3 min-w-0">
            {canGoBack && (
              <button
                type="button"
                onClick={onBack}
                className="mt-1 p-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer shrink-0"
                title="Back to previous relative"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#57534E] dark:text-[#ADA59A]">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: accent }} />
                <span>{person.surname || 'Unassigned Line'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{getLifeSpanText(person)}</span>
                {age !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {person.deathYear ? `Died age ${age}` : `Age ${age}`}
                    </span>
                  </>
                )}
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl md:text-4xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] leading-tight mt-0.5 break-words">
                {person.fullName}
              </h2>
              {person.occupation && !editing && (
                <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-0.5 italic font-serif">
                  {person.occupation}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canEdit && !editing && (
              <button
                type="button"
                onClick={startEdit}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer min-h-[38px]"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer min-h-[38px] min-w-[38px] flex items-center justify-center"
              aria-label="Close popup"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 md:px-7 py-5 sm:py-6 space-y-6 sm:space-y-7">
          {!editing ? (
            <>
              {/* Quick Action Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onCenterTree(person.id);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 cursor-pointer min-h-[38px]"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Center Tree Here
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCheckRelationship(person.id);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[#DDD5C6] dark:border-[#332E29] text-[#1C1917] dark:text-[#F2ECE1] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer min-h-[38px]"
                >
                  <GitFork className="w-3.5 h-3.5" />
                  Check Relationship
                </button>
              </div>

              {/* Vital Records Ledger */}
              <div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                  <div>
                    <dt className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B]">
                      Birth
                    </dt>
                    <dd className="text-[#1C1917] dark:text-[#F2ECE1] mt-0.5">
                      {person.birthDate || 'Date unknown'}
                    </dd>
                    {person.birthPlace && (
                      <dd className="text-xs text-[#57534E] dark:text-[#ADA59A]">{person.birthPlace}</dd>
                    )}
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B]">
                      Death
                    </dt>
                    <dd className="text-[#1C1917] dark:text-[#F2ECE1] mt-0.5">
                      {person.deathDate?.trim()
                        ? person.deathDate
                        : livingStatus === 'deceased'
                        ? 'Not living'
                        : livingStatus === 'living'
                        ? 'Living'
                        : 'Date unknown'}
                    </dd>
                    {person.deathPlace && (
                      <dd className="text-xs text-[#57534E] dark:text-[#ADA59A]">{person.deathPlace}</dd>
                    )}
                  </div>
                  {person.burialPlace && (
                    <div>
                      <dt className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B]">
                        Burial
                      </dt>
                      <dd className="text-[#1C1917] dark:text-[#F2ECE1] mt-0.5">{person.burialPlace}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B]">
                      Gender
                    </dt>
                    <dd className="text-[#1C1917] dark:text-[#F2ECE1] mt-0.5">
                      {getGenderLabel(person.sex)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Family Connections */}
              <section className="pt-5 border-t border-[#E5DEC9] dark:border-[#2F2A24] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                    Immediate Family
                  </h3>
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {(['parent', 'spouse', 'child'] as const).map((rel) => (
                        <button
                          key={rel}
                          type="button"
                          onClick={() => setShowAddRel(showAddRel === rel ? null : rel)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] text-[#1B4332] dark:text-[#52B788] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer capitalize min-h-[34px]"
                        >
                          <UserPlus className="w-3 h-3" /> {rel}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {showAddRel && (
                  <form
                    onSubmit={handleAddRelativeSubmit}
                    className="p-4 rounded-xl bg-[#EFEAE0] dark:bg-[#24201C] space-y-3"
                  >
                    <p className="text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1] capitalize">
                      Add New {showAddRel}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={relForm.givenName}
                        onChange={(e) => setRelForm({ ...relForm, givenName: e.target.value })}
                        placeholder="Given name(s)"
                        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm"
                      />
                      <input
                        type="text"
                        value={relForm.surname}
                        onChange={(e) => setRelForm({ ...relForm, surname: e.target.value })}
                        placeholder={showAddRel === 'spouse' ? 'Surname' : `Surname (default: ${person.surname})`}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm"
                      />
                      <select
                        value={relForm.sex}
                        onChange={(e) => setRelForm({ ...relForm, sex: e.target.value as PersonSex })}
                        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm"
                      >
                        <option value="U">Gender: Unknown</option>
                        <option value="F">Female</option>
                        <option value="M">Male</option>
                        <option value="X">Other</option>
                      </select>
                      <input
                        type="text"
                        value={relForm.birthDate}
                        onChange={(e) => setRelForm({ ...relForm, birthDate: e.target.value })}
                        placeholder="Birth date (e.g. 14 MAR 1952)"
                        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm font-mono"
                      />
                      <input
                        type="text"
                        value={relForm.birthPlace}
                        onChange={(e) => setRelForm({ ...relForm, birthPlace: e.target.value })}
                        placeholder="Birth place (optional)"
                        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm"
                      />
                      <input
                        type="text"
                        value={relForm.deathDate}
                        onChange={(e) => setRelForm({ ...relForm, deathDate: e.target.value })}
                        placeholder="Death date (optional)"
                        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm font-mono"
                      />
                      {showAddRel === 'spouse' && (
                        <>
                          <input
                            type="text"
                            value={relForm.marriageDate}
                            onChange={(e) => setRelForm({ ...relForm, marriageDate: e.target.value })}
                            placeholder="Wedding date (optional)"
                            className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm font-mono"
                          />
                          <input
                            type="text"
                            value={relForm.marriagePlace}
                            onChange={(e) => setRelForm({ ...relForm, marriagePlace: e.target.value })}
                            placeholder="Wedding place (optional)"
                            className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#151311] text-base sm:text-sm"
                          />
                        </>
                      )}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddRel(null)}
                        className="px-3.5 py-2 rounded-lg text-xs text-[#57534E] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] cursor-pointer"
                      >
                        Add {showAddRel}
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B] mb-2">
                      Parents
                    </p>
                    <div className="space-y-1.5">
                      {parents.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onNavigatePerson(p.id)}
                          className="block text-left py-0.5 font-serif text-base font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:text-[#1B4332] dark:hover:text-[#52B788] underline decoration-transparent hover:decoration-current underline-offset-4 cursor-pointer"
                        >
                          {p.fullName}
                        </button>
                      ))}
                      {parents.length === 0 && <span className="text-xs text-[#8C847A]">None linked</span>}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B] mb-2">
                      Spouse / Partners
                    </p>
                    <div className="space-y-2">
                      {spouses.map(({ spouse, family }) => (
                        <div key={family.id}>
                          <button
                            type="button"
                            onClick={() => onNavigatePerson(spouse.id)}
                            className="block text-left py-0.5 font-serif text-base font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:text-[#1B4332] dark:hover:text-[#52B788] underline decoration-transparent hover:decoration-current underline-offset-4 cursor-pointer"
                          >
                            {spouse.fullName}
                          </button>
                          {(family.marriageDate || family.marriagePlace) && (
                            <p className="font-mono text-[10.5px] text-[#78716C] dark:text-[#8E867B]">
                              m. {family.marriageDate || 'date unknown'}
                              {family.marriagePlace ? ` · ${family.marriagePlace}` : ''}
                            </p>
                          )}
                          {family.divorceDate && (
                            <p className="font-mono text-[10px] text-[#9A3412] dark:text-[#E07A5F]">
                              div. {family.divorceDate}
                            </p>
                          )}
                        </div>
                      ))}
                      {spouses.length === 0 && <span className="text-xs text-[#8C847A]">None linked</span>}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#8E867B] mb-2">
                      Children
                    </p>
                    <div className="space-y-1.5">
                      {children.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => onNavigatePerson(c.id)}
                          className="block text-left py-0.5 font-serif text-base font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:text-[#1B4332] dark:hover:text-[#52B788] underline decoration-transparent hover:decoration-current underline-offset-4 cursor-pointer"
                        >
                          {c.fullName}
                        </button>
                      ))}
                      {children.length === 0 && <span className="text-xs text-[#8C847A]">None linked</span>}
                    </div>
                  </div>
                </div>
              </section>

              {/* Biography & Notes (Citations removed) */}
              {(person.biography || person.notes) && (
                <section className="pt-5 border-t border-[#E5DEC9] dark:border-[#2F2A24] space-y-4">
                  {person.biography && (
                    <div>
                      <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mb-1.5">
                        Biography
                      </h3>
                      <p className="text-sm text-[#3A352F] dark:text-[#D9D1C4] leading-relaxed whitespace-pre-wrap">
                        {person.biography}
                      </p>
                    </div>
                  )}
                  {person.notes && (
                    <div>
                      <h4 className="text-xs uppercase tracking-wider text-[#78716C] dark:text-[#8E867B] mb-1">
                        Archival Notes
                      </h4>
                      <p className="text-sm text-[#57534E] dark:text-[#ADA59A] leading-relaxed whitespace-pre-wrap">
                        {person.notes}
                      </p>
                    </div>
                  )}
                </section>
              )}

              {/* Life Events */}
              {person.events && person.events.length > 0 && (
                <section className="pt-5 border-t border-[#E5DEC9] dark:border-[#2F2A24]">
                  <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mb-3">
                    Recorded Events
                  </h3>
                  <div className="divide-y divide-[#E5DEC9] dark:divide-[#2D2823]">
                    {person.events.map((ev) => (
                      <div key={ev.id} className="py-2.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 text-sm">
                        <div>
                          <span className="font-medium text-[#1C1917] dark:text-[#F2ECE1]">{ev.type}</span>
                          {ev.place && <span className="text-[#57534E] dark:text-[#ADA59A]"> · {ev.place}</span>}
                          {ev.description && (
                            <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-0.5">{ev.description}</p>
                          )}
                        </div>
                        {ev.date && (
                          <span className="font-mono text-xs tabular-nums text-[#78716C] dark:text-[#8E867B] shrink-0">
                            {ev.date}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Linked Documents (uploaded & managed in the Documents tab) */}
              <section className="pt-5 border-t border-[#E5DEC9] dark:border-[#2F2A24]">
                <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mb-3">
                  Linked Documents
                </h3>
                {linkedDocuments.length === 0 ? (
                  <p className="text-xs text-[#78716C] dark:text-[#8E867B]">
                    No documents are linked to {person.fullName} yet. Documents can be uploaded and linked from the Documents tab.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {linkedDocuments.map((docItem) => (
                      <button
                        key={docItem.id}
                        type="button"
                        onClick={() => setLightboxDoc(docItem)}
                        className="text-left rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] overflow-hidden flex flex-col hover:border-[#78350F] dark:hover:border-[#D4A373] transition-colors cursor-pointer group"
                      >
                        {docItem.thumbnailDataUrl ? (
                          <div className="h-36 w-full bg-[#ECE6D9] dark:bg-[#24201C] overflow-hidden">
                            <img
                              src={docItem.thumbnailDataUrl}
                              alt={docItem.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          </div>
                        ) : (
                          <div className="h-24 w-full bg-[#ECE6D9] dark:bg-[#24201C] flex flex-col items-center justify-center gap-1 text-[#78716C]">
                            <FileText className="w-7 h-7" />
                            <span className="text-[11px]">
                              {docItem.mimeType === 'application/pdf' ? 'PDF Document' : 'Open Document'}
                            </span>
                          </div>
                        )}
                        <div className="p-3 w-full">
                          <p className="text-xs font-medium text-[#78350F] dark:text-[#D4A373]">
                            {docItem.eventType}
                            {docItem.dateLabel ? ` · ${docItem.dateLabel}` : ''}
                          </p>
                          <p className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F2ECE1] leading-snug">
                            {docItem.title}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            draft && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Given Name(s)
                    </label>
                    <input
                      type="text"
                      value={draft.givenName}
                      onChange={(e) => setDraft({ ...draft, givenName: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Surname
                    </label>
                    <input
                      type="text"
                      value={draft.surname}
                      onChange={(e) => setDraft({ ...draft, surname: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Gender
                    </label>
                    <select
                      value={draft.sex}
                      onChange={(e) => setDraft({ ...draft, sex: e.target.value as PersonSex })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    >
                      <option value="U">Unknown</option>
                      <option value="F">Female</option>
                      <option value="M">Male</option>
                      <option value="X">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Occupation
                    </label>
                    <input
                      type="text"
                      value={draft.occupation}
                      onChange={(e) => setDraft({ ...draft, occupation: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Birth Date
                    </label>
                    <input
                      type="text"
                      value={draft.birthDate}
                      onChange={(e) => setDraft({ ...draft, birthDate: e.target.value })}
                      placeholder="e.g., 14 MAR 1848"
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Birth Place
                    </label>
                    <input
                      type="text"
                      value={draft.birthPlace}
                      onChange={(e) => setDraft({ ...draft, birthPlace: e.target.value })}
                      placeholder="City, Region, Country"
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Death Date
                    </label>
                    <input
                      type="text"
                      value={draft.deathDate}
                      onChange={(e) => setDraft({ ...draft, deathDate: e.target.value })}
                      placeholder="Leave blank if living"
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Death Place
                    </label>
                    <input
                      type="text"
                      value={draft.deathPlace}
                      onChange={(e) => setDraft({ ...draft, deathPlace: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Burial Place
                    </label>
                    <input
                      type="text"
                      value={draft.burialPlace}
                      onChange={(e) => setDraft({ ...draft, burialPlace: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Biography
                    </label>
                    <textarea
                      rows={3}
                      value={draft.biography}
                      onChange={(e) => setDraft({ ...draft, biography: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Archival Notes
                    </label>
                    <textarea
                      rows={2}
                      value={draft.notes}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                </div>

                {/* Wedding / Marriage Details Editor */}
                {spouses.length > 0 && (
                  <div className="pt-4 border-t border-[#E5DEC9] dark:border-[#2F2A24] space-y-4">
                    <p className="text-xs font-medium text-[#57534E] dark:text-[#ADA59A]">
                      Marriage &amp; Wedding Details
                    </p>
                    {spouses.map(({ spouse, family }) => {
                      const fd = familyDrafts[family.id] || family;
                      return (
                        <div
                          key={family.id}
                          className="p-4 rounded-xl border border-[#E5DEC9] dark:border-[#2F2A24] bg-[#F7F4EE] dark:bg-[#151311] space-y-3"
                        >
                          <p className="font-serif text-base font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                            With {spouse.fullName}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-[11px] text-[#57534E] dark:text-[#ADA59A] mb-1">
                                Wedding Date
                              </label>
                              <input
                                type="text"
                                value={fd.marriageDate}
                                onChange={(e) =>
                                  setFamilyDrafts({
                                    ...familyDrafts,
                                    [family.id]: { ...fd, marriageDate: e.target.value },
                                  })
                                }
                                placeholder="e.g., 14 JUN 1952"
                                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-base sm:text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#57534E] dark:text-[#ADA59A] mb-1">
                                Wedding Place
                              </label>
                              <input
                                type="text"
                                value={fd.marriagePlace}
                                onChange={(e) =>
                                  setFamilyDrafts({
                                    ...familyDrafts,
                                    [family.id]: { ...fd, marriagePlace: e.target.value },
                                  })
                                }
                                placeholder="Church, Town"
                                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-base sm:text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-[#57534E] dark:text-[#ADA59A] mb-1">
                                Divorce Date
                              </label>
                              <input
                                type="text"
                                value={fd.divorceDate}
                                onChange={(e) =>
                                  setFamilyDrafts({
                                    ...familyDrafts,
                                    [family.id]: { ...fd, divorceDate: e.target.value },
                                  })
                                }
                                placeholder="Optional"
                                className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-base sm:text-xs font-mono"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add custom life event */}
                <div className="pt-4 border-t border-[#E5DEC9] dark:border-[#2F2A24] space-y-3">
                  <p className="text-xs font-medium text-[#57534E] dark:text-[#ADA59A]">
                    Life Events ({draft.events.length})
                  </p>
                  {draft.events.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between gap-2 text-xs bg-[#F7F4EE] dark:bg-[#151311] px-3 py-2 rounded border border-[#E5DEC9] dark:border-[#2F2A24]">
                      <span className="min-w-0 truncate">
                        <strong>{ev.type}</strong> · {ev.date || 'No date'} · {ev.place}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDraft({ ...draft, events: draft.events.filter((x) => x.id !== ev.id) })}
                        className="text-[#9A3412] dark:text-[#E07A5F] cursor-pointer shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={newEvent.type}
                      onChange={(e) => setNewEvent({ ...newEvent, type: e.target.value })}
                      placeholder="Type (e.g., Census)"
                      className="px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs"
                    />
                    <input
                      type="text"
                      value={newEvent.date}
                      onChange={(e) => setNewEvent({ ...newEvent, date: e.target.value })}
                      placeholder="Date (DD MMM YYYY)"
                      className="px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={newEvent.place}
                      onChange={(e) => setNewEvent({ ...newEvent, place: e.target.value })}
                      placeholder="Place"
                      className="px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddEventToDraft}
                      className="px-3 py-2 rounded-lg border border-[#1B4332] dark:border-[#52B788] text-xs font-medium text-[#1B4332] dark:text-[#52B788] cursor-pointer"
                    >
                      + Add Event
                    </button>
                  </div>
                </div>

                {/* Edit Footer Actions */}
                <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-[#E5DEC9] dark:border-[#2F2A24]">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeletePerson(person.id);
                      onClose();
                    }}
                    className="flex items-center justify-center sm:justify-start gap-1.5 text-xs text-[#9A3412] dark:text-[#E07A5F] hover:underline cursor-pointer py-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Profile
                  </button>
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(false);
                        setDraft(null);
                        setFamilyDrafts({});
                      }}
                      className="w-full sm:w-auto px-4 py-3 sm:py-2 rounded-lg text-sm text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSave}
                      className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-5 py-3 sm:py-2 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 disabled:opacity-60 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              </div>
            )
          )}
        </div>
      </div>

      {lightboxDoc && (
        <DocumentLightbox
          document={lightboxDoc}
          people={people}
          onClose={() => setLightboxDoc(null)}
          onSelectPerson={(id) => {
            setLightboxDoc(null);
            onNavigatePerson(id);
          }}
        />
      )}
    </div>
  );
};
