import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowLeftRight } from 'lucide-react';
import type { Family, Person } from '../../types';
import { calculateKinship } from '../../lib/kinship';
import { getSurnameHex } from '../../lib/surnameColors';
import { getLifeSpanText } from '../tree/treeHelpers';

interface KinshipViewProps {
  people: Person[];
  families: Family[];
  focusPersonId: string;
  targetSelection?: { id: string; ts: number } | null;
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  onSelectPerson: (personId: string) => void;
}

function PersonFilterPicker({
  label,
  value,
  onChange,
  people,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  people: Person[];
}) {
  const [filter, setFilter] = useState('');
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q
      ? people.filter((p) => `${p.fullName} ${p.birthYear || ''} ${p.birthPlace}`.toLowerCase().includes(q))
      : people;
    return list.slice(0, 150);
  }, [filter, people]);

  const selected = people.find((p) => p.id === value);
  const options =
    selected && !filtered.some((p) => p.id === selected.id) ? [selected, ...filtered] : filtered;

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-[#57534E] dark:text-[#ADA59A]">{label}</label>
      {people.length > 60 && (
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by name or year…"
          className="w-full px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs text-[#1C1917] dark:text-[#F2ECE1]"
        />
      )}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-sm text-[#1C1917] dark:text-[#F2ECE1] focus:outline-none focus:ring-2 focus:ring-[#1B4332] dark:focus:ring-[#52B788]"
      >
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.fullName} {p.birthYear ? `(${p.birthYear})` : ''}
          </option>
        ))}
      </select>
    </div>
  );
}

export const KinshipView: React.FC<KinshipViewProps> = ({
  people,
  families,
  focusPersonId,
  targetSelection,
  surnameColorMap,
  isDark,
  onSelectPerson,
}) => {
  const sortedPeople = useMemo(
    () => [...people].sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [people]
  );

  const [personAId, setPersonAId] = useState<string>(() => focusPersonId || sortedPeople[0]?.id || '');
  const [personBId, setPersonBId] = useState<string>(
    () =>
      (targetSelection?.id && targetSelection.id !== focusPersonId ? targetSelection.id : '') ||
      sortedPeople.find((p) => p.id !== (focusPersonId || sortedPeople[0]?.id))?.id ||
      ''
  );

  // Automatically set the focused tree person as the first relative in Kinship
  useEffect(() => {
    if (focusPersonId && people.some((p) => p.id === focusPersonId)) {
      setPersonAId(focusPersonId);
      setPersonBId((prev) =>
        prev && prev !== focusPersonId
          ? prev
          : sortedPeople.find((p) => p.id !== focusPersonId)?.id || ''
      );
    }
  }, [focusPersonId, people, sortedPeople]);

  // When arriving from a profile's "Check Relationship" shortcut, keep First Person as tree focus and set Second Person to the clicked relative
  useEffect(() => {
    if (!targetSelection?.id || !people.some((p) => p.id === targetSelection.id)) return;
    if (focusPersonId && people.some((p) => p.id === focusPersonId)) {
      setPersonAId(focusPersonId);
    }
    setPersonBId(targetSelection.id);
  }, [targetSelection, focusPersonId, people]);

  const result = useMemo(() => {
    if (!personAId || !personBId) return null;
    return calculateKinship(personAId, personBId, people, families);
  }, [personAId, personBId, people, families]);

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const handleSwap = () => {
    setPersonAId(personBId);
    setPersonBId(personAId);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-6 sm:py-8 pb-24 lg:pb-10 space-y-6 sm:space-y-8">
      <div className="border-b border-[#DDD5C6] dark:border-[#332E29] pb-6">
        <p className="text-xs tracking-[0.14em] uppercase text-[#78350F] dark:text-[#D4A373]">
          Genealogical Graph Solver
        </p>
        <h1 className="font-serif text-4xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-1">
          Relationship Calculator
        </h1>
        <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-1.5">
          Select any two relatives to determine their exact kinship and trace the shortest path connecting them.
        </p>
      </div>

      {/* Selector panel */}
      <div className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6 grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-end gap-4">
        <PersonFilterPicker
          label="First Person"
          value={personAId}
          onChange={setPersonAId}
          people={sortedPeople}
        />

        <button
          type="button"
          onClick={handleSwap}
          className="h-10 w-10 mx-auto rounded-lg border border-[#DDD5C6] dark:border-[#332E29] flex items-center justify-center text-[#57534E] dark:text-[#ADA59A] hover:bg-[#EFEAE0] dark:hover:bg-[#26221E] cursor-pointer"
          aria-label="Swap selected relatives"
          title="Swap"
        >
          <ArrowLeftRight className="w-4 h-4" />
        </button>

        <PersonFilterPicker
          label="Second Person"
          value={personBId}
          onChange={setPersonBId}
          people={sortedPeople}
        />
      </div>

      {/* Kinship Result */}
      {result && (
        <div className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6 md:p-8 space-y-6">
          <div className="text-center max-w-xl mx-auto">
            <p className="text-xs tracking-[0.14em] uppercase text-[#78350F] dark:text-[#D4A373]">
              Relationship Result
            </p>
            <h2 className="font-serif text-4xl md:text-5xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-2">
              {result.label}
            </h2>
            <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-3 leading-relaxed">
              {result.description}
            </p>
          </div>

          {result.commonAncestorIds.length > 0 && (
            <div className="pt-5 border-t border-[#E5DEC9] dark:border-[#2D2823] text-center">
              <p className="text-xs text-[#78716C] dark:text-[#8E867B] mb-2">
                Closest Common Ancestor{result.commonAncestorIds.length > 1 ? 's' : ''}
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {result.commonAncestorIds.map((id) => {
                  const anc = peopleMap.get(id);
                  if (!anc) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelectPerson(id)}
                      className="font-serif text-lg font-semibold text-[#1B4332] dark:text-[#52B788] underline underline-offset-4 cursor-pointer"
                    >
                      {anc.fullName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {result.steps.length > 0 && (
            <div className="pt-5 border-t border-[#E5DEC9] dark:border-[#2D2823]">
              <p className="text-xs text-[#78716C] dark:text-[#8E867B] mb-4">
                Shortest Lineage Path (click any relative to open their profile):
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {result.steps.map((step, idx) => {
                  const p = peopleMap.get(step.personId);
                  if (!p) return null;
                  const color = getSurnameHex(p.surname, isDark, surnameColorMap);
                  return (
                    <React.Fragment key={`${step.personId}_${idx}`}>
                      {idx > 0 && (
                        <div className="flex flex-col items-center text-[10px] text-[#78716C] dark:text-[#8E867B]">
                          <span>{step.edgeLabel}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectPerson(p.id)}
                        className="px-4 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] hover:border-[#78350F] dark:hover:border-[#D4A373] transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                          <span className="font-serif text-base font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
                            {p.fullName}
                          </span>
                        </div>
                        <p className="font-mono text-[10px] tabular-nums text-[#57534E] dark:text-[#ADA59A] mt-0.5 pl-4">
                          {getLifeSpanText(p)}
                        </p>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
