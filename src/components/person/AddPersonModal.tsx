import React, { useMemo, useState } from 'react';
import { Loader2, UserPlus, X } from 'lucide-react';
import type { Family, Person, PersonSex } from '../../types';
import { hasValidFirstName, normalizePersonName } from '../../lib/nameFormat';

export interface NewPersonPayload {
  givenName: string;
  surname: string;
  sex: PersonSex;
  birthDate: string;
  birthPlace: string;
  deathDate: string;
  deathPlace: string;
  occupation: string;
  relationType: 'parent' | 'spouse' | 'child';
  anchorPersonId: string;
  secondParentId?: string;
  marriageDate: string;
  marriagePlace: string;
}

interface AddPersonModalProps {
  people: Person[];
  families: Family[];
  defaultAnchorId?: string;
  onClose: () => void;
  onAdd: (payload: NewPersonPayload) => Promise<void>;
}

export const AddPersonModal: React.FC<AddPersonModalProps> = ({
  people,
  families,
  defaultAnchorId = '',
  onClose,
  onAdd,
}) => {
  const sortedPeople = useMemo(
    () => [...people].sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [people]
  );

  const primarySpouseByPerson = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of families) {
      if (f.husbandId && f.wifeId) {
        if (!map.has(f.husbandId)) map.set(f.husbandId, f.wifeId);
        if (!map.has(f.wifeId)) map.set(f.wifeId, f.husbandId);
      }
    }
    return map;
  }, [families]);

  const initialAnchor = defaultAnchorId && sortedPeople.some((p) => p.id === defaultAnchorId)
    ? defaultAnchorId
    : sortedPeople[0]?.id || '';

  const [givenName, setGivenName] = useState('');
  const [surname, setSurname] = useState('');
  const [sex, setSex] = useState<PersonSex>('U');
  const [birthDate, setBirthDate] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [deathDate, setDeathDate] = useState('');
  const [deathPlace, setDeathPlace] = useState('');
  const [occupation, setOccupation] = useState('');
  const [relationType, setRelationType] = useState<'parent' | 'spouse' | 'child'>('child');
  const [anchorPersonId, setAnchorPersonId] = useState(initialAnchor);
  const [secondParentId, setSecondParentId] = useState<string>(
    () => primarySpouseByPerson.get(initialAnchor) || ''
  );
  const [anchorFilter, setAnchorFilter] = useState('');
  const [secondParentFilter, setSecondParentFilter] = useState('');
  const [marriageDate, setMarriageDate] = useState('');
  const [marriagePlace, setMarriagePlace] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredAnchors = useMemo(() => {
    const q = anchorFilter.trim().toLowerCase();
    const list = q
      ? sortedPeople.filter((p) => `${p.fullName} ${p.birthYear || ''}`.toLowerCase().includes(q))
      : sortedPeople;
    const sliced = list.slice(0, 120);
    const selected = sortedPeople.find((p) => p.id === anchorPersonId);
    return selected && !sliced.some((p) => p.id === selected.id) ? [selected, ...sliced] : sliced;
  }, [anchorFilter, anchorPersonId, sortedPeople]);

  const filteredSecondParents = useMemo(() => {
    const q = secondParentFilter.trim().toLowerCase();
    const pool = sortedPeople.filter((p) => p.id !== anchorPersonId);
    const suggestedSpouseId = primarySpouseByPerson.get(anchorPersonId);
    const list = q
      ? pool.filter((p) => `${p.fullName} ${p.birthYear || ''}`.toLowerCase().includes(q))
      : pool;

    // Put the first parent's spouse at the top for quick picking
    const prioritized: Person[] = [];
    const seen = new Set<string>();
    const addUnique = (p?: Person) => {
      if (p && p.id !== anchorPersonId && !seen.has(p.id)) {
        seen.add(p.id);
        prioritized.push(p);
      }
    };
    if (secondParentId) addUnique(pool.find((p) => p.id === secondParentId));
    if (suggestedSpouseId) addUnique(pool.find((p) => p.id === suggestedSpouseId));
    for (const p of list) {
      if (prioritized.length >= 120) break;
      addUnique(p);
    }
    return prioritized;
  }, [secondParentFilter, sortedPeople, anchorPersonId, primarySpouseByPerson, secondParentId]);

  const handleAnchorChange = (nextId: string) => {
    setAnchorPersonId(nextId);
    const suggestedSpouse = primarySpouseByPerson.get(nextId) || '';
    setSecondParentId(suggestedSpouse === nextId ? '' : suggestedSpouse);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasValidFirstName(givenName)) {
      setError('Please enter a valid first name.');
      return;
    }
    if (!anchorPersonId) {
      setError('Please select a relative to link this person to.');
      return;
    }
    const norm = normalizePersonName(givenName, surname);
    setSaving(true);
    setError(null);
    try {
      await onAdd({
        givenName: norm.givenName,
        surname: norm.surname,
        sex,
        birthDate: birthDate.trim(),
        birthPlace: birthPlace.trim(),
        deathDate: deathDate.trim(),
        deathPlace: deathPlace.trim(),
        occupation: occupation.trim(),
        relationType,
        anchorPersonId,
        secondParentId:
          relationType === 'child' && secondParentId && secondParentId !== anchorPersonId
            ? secondParentId
            : undefined,
        marriageDate: marriageDate.trim(),
        marriagePlace: marriagePlace.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add person.');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full h-full sm:h-auto sm:max-h-[92vh] sm:max-w-xl flex flex-col sm:rounded-2xl border-0 sm:border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 sm:px-6 py-4 border-b border-[#E5DEC9] dark:border-[#2F2A24] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <UserPlus className="w-4 h-4 text-[#1B4332] dark:text-[#52B788]" />
            <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
              Add New Person
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-2 rounded-lg text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Given Name(s) *
              </label>
              <input
                type="text"
                required
                value={givenName}
                onChange={(e) => setGivenName(e.target.value)}
                placeholder="e.g., Clara"
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Surname
              </label>
              <input
                type="text"
                value={surname}
                onChange={(e) => setSurname(e.target.value)}
                placeholder="e.g., Hambling"
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Gender
              </label>
              <select
                value={sex}
                onChange={(e) => setSex(e.target.value as PersonSex)}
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
                value={occupation}
                onChange={(e) => setOccupation(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Birth Date
              </label>
              <input
                type="text"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                placeholder="e.g., 14 MAR 1952"
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Birth Place
              </label>
              <input
                type="text"
                value={birthPlace}
                onChange={(e) => setBirthPlace(e.target.value)}
                placeholder="Town, County, Country"
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Death Date (blank if living)
              </label>
              <input
                type="text"
                value={deathDate}
                onChange={(e) => setDeathDate(e.target.value)}
                placeholder="e.g., 02 NOV 2018"
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                Death Place
              </label>
              <input
                type="text"
                value={deathPlace}
                onChange={(e) => setDeathPlace(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#E5DEC9] dark:border-[#2F2A24] space-y-3">
            <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A]">
              Link in Family Tree *
            </label>
            <select
              value={relationType}
              onChange={(e) => setRelationType(e.target.value as NewPersonPayload['relationType'])}
              className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
            >
              <option value="child">Add as Child of…</option>
              <option value="parent">Add as Parent of…</option>
              <option value="spouse">Add as Spouse / Partner of…</option>
            </select>

            <div className="space-y-3">
              {/* Primary relative / First Parent */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-[#57534E] dark:text-[#ADA59A]">
                  {relationType === 'child'
                    ? 'First Parent *'
                    : relationType === 'parent'
                    ? 'Child *'
                    : 'Spouse / Partner *'}
                </label>
                {people.length > 40 && (
                  <input
                    type="text"
                    value={anchorFilter}
                    onChange={(e) => setAnchorFilter(e.target.value)}
                    placeholder="Filter relatives by name…"
                    className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs"
                  />
                )}
                <select
                  required
                  value={anchorPersonId}
                  onChange={(e) => handleAnchorChange(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                >
                  {filteredAnchors.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} {p.birthYear ? `(${p.birthYear})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Second Parent selector when adding a Child */}
              {relationType === 'child' && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-[#57534E] dark:text-[#ADA59A]">
                    Second Parent (optional)
                  </label>
                  {people.length > 40 && (
                    <input
                      type="text"
                      value={secondParentFilter}
                      onChange={(e) => setSecondParentFilter(e.target.value)}
                      placeholder="Filter second parent by name…"
                      className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs"
                    />
                  )}
                  <select
                    value={secondParentId}
                    onChange={(e) => setSecondParentId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                  >
                    <option value="">None / Not recorded</option>
                    {filteredSecondParents.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} {p.birthYear ? `(${p.birthYear})` : ''}
                        {primarySpouseByPerson.get(anchorPersonId) === p.id ? ' — Spouse' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {relationType === 'spouse' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Wedding Date (optional)
                    </label>
                    <input
                      type="text"
                      value={marriageDate}
                      onChange={(e) => setMarriageDate(e.target.value)}
                      placeholder="e.g., 12 JUN 1980"
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A] mb-1">
                      Wedding Place (optional)
                    </label>
                    <input
                      type="text"
                      value={marriagePlace}
                      onChange={(e) => setMarriagePlace(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {error && (
            <p className="text-xs text-[#9A3412] dark:text-[#E07A5F] bg-[#9A3412]/10 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="pt-3 border-t border-[#E5DEC9] dark:border-[#2F2A24] flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-3 sm:py-2 rounded-lg text-sm text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || sortedPeople.length === 0}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 sm:py-2 rounded-lg text-sm font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Adding…
                </>
              ) : (
                'Add Person'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
