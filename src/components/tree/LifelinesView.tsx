import React, { useMemo, useState } from 'react';
import type { Person } from '../../types';
import { getSurnameHex, normalizeSurnameKey } from '../../lib/surnameColors';
import { getLivingStatus } from './treeHelpers';

interface LifelinesViewProps {
  people: Person[];
  focusPersonId: string;
  highlightedSurname: string | null;
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  onSelectPerson: (personId: string) => void;
}

const PAGE_LIMIT = 200;

export const LifelinesView: React.FC<LifelinesViewProps> = ({
  people,
  focusPersonId,
  highlightedSurname,
  surnameColorMap,
  isDark,
  onSelectPerson,
}) => {
  const [visibleCount, setVisibleCount] = useState(PAGE_LIMIT);
  const currentYear = new Date().getFullYear();

  // Strictly include ONLY individuals who have a recorded numeric birth year
  const timeline = useMemo(() => {
    const dated = people
      .filter((p) => {
        if (typeof p.birthYear !== 'number' || !Number.isFinite(p.birthYear)) return false;
        if (highlightedSurname !== null && normalizeSurnameKey(p.surname) !== normalizeSurnameKey(highlightedSurname)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => (a.birthYear as number) - (b.birthYear as number));

    const minBirth = dated.length > 0 ? Math.min(...dated.map((p) => p.birthYear as number)) : 1850;
    const startYear = Math.floor(minBirth / 10) * 10 - 10;
    const endYear = Math.max(currentYear + 5, startYear + 100);
    const span = Math.max(20, endYear - startYear);

    const ticks: number[] = [];
    const step = span > 220 ? 30 : span > 150 ? 20 : 10;
    for (let y = startYear; y <= endYear; y += step) {
      ticks.push(y);
    }

    return { dated, startYear, endYear, span, ticks };
  }, [people, highlightedSurname, currentYear]);

  const displayed = timeline.dated.slice(0, visibleCount);
  const remaining = timeline.dated.length - displayed.length;

  return (
    <div className="w-full min-w-[680px] sm:min-w-[780px] p-4 sm:p-6 md:p-8 pb-24 lg:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4 text-xs text-[#57534E] dark:text-[#ADA59A] sticky left-0">
        <span className="tabular-nums">
          Showing {displayed.length} of {timeline.dated.length} individuals with a recorded birth year
        </span>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-2 rounded-full bg-[#1B4332] dark:bg-[#52B788]" />
            Living (age ≤105)
          </span>
          <span className="flex items-center gap-1.5 opacity-70">
            <span className="inline-block w-4 h-2 rounded-full bg-[#78716C] dark:bg-[#6E675F]" />
            Deceased
          </span>
          <span className="flex items-center gap-1.5 opacity-75">
            <span className="inline-block w-4 h-2 rounded-full border border-dashed border-[#78716C] dark:border-[#8E867B]" />
            Death date unknown
          </span>
        </div>
      </div>

      {/* Year scale header */}
      <div className="relative h-8 ml-[140px] sm:ml-[210px] mr-4 sm:mr-6 border-b border-[#DDD5C6] dark:border-[#332E29]">
        {timeline.ticks.map((year) => {
          const leftPct = ((year - timeline.startYear) / timeline.span) * 100;
          return (
            <div
              key={year}
              style={{ left: `${leftPct}%` }}
              className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center"
            >
              <span className="font-mono text-[10px] sm:text-[10.5px] tabular-nums text-[#57534E] dark:text-[#ADA59A] mb-1">
                {year}
              </span>
              <div className="w-px h-2 bg-[#C9BFAF] dark:bg-[#403932]" />
            </div>
          );
        })}
      </div>

      {/* Lifeline bars with sticky name column on mobile */}
      <div className="mt-2 space-y-1.5">
        {displayed.map((person) => {
          const birth = person.birthYear as number;
          const status = getLivingStatus(person);
          const isLiving = status === 'living';
          const isDeceased = status === 'deceased';
          const hasDeathYear = typeof person.deathYear === 'number' && Number.isFinite(person.deathYear);
          const leftPct = ((birth - timeline.startYear) / timeline.span) * 100;
          const color = getSurnameHex(person.surname, isDark, surnameColorMap);
          const isFocus = person.id === focusPersonId;

          // People without a recorded death year who are NOT living (e.g., >105 years old or non-numeric deathDate)
          // get a distinct marker tag anchored at their birth year instead of a long guessed bar.
          const hasUnknownDeathYear = !isLiving && !hasDeathYear;
          const end = hasDeathYear ? (person.deathYear as number) : currentYear;
          const age = Math.max(0, end - birth);
          const widthPct = Math.max(2, ((end - birth) / timeline.span) * 100);

          const deceasedBarColor = isDark ? '#5C564F' : '#8C847A';

          return (
            <button
              key={person.id}
              type="button"
              onClick={() => onSelectPerson(person.id)}
              className="w-full flex items-center text-left py-1.5 rounded-lg hover:bg-[#ECE6D9]/70 dark:hover:bg-[#24201C] transition-colors cursor-pointer group"
            >
              <div
                className={`w-[140px] sm:w-[210px] shrink-0 pr-3 truncate sticky left-0 z-10 bg-[#F4F0E7]/95 dark:bg-[#141210]/95 backdrop-blur-xs py-1 ${
                  isDeceased ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: isDeceased ? deceasedBarColor : color }}
                  />
                  <span
                    className={`font-serif text-sm sm:text-[15px] truncate ${
                      isFocus
                        ? 'font-bold text-[#1C1917] dark:text-[#F2ECE1]'
                        : isDeceased
                        ? 'font-normal text-[#57534E] dark:text-[#9A9288]'
                        : 'font-medium text-[#1C1917] dark:text-[#EAE3D5]'
                    }`}
                  >
                    {person.fullName}
                  </span>
                </div>
              </div>

              <div className="relative flex-1 mr-4 sm:mr-6 h-7 flex items-center">
                {timeline.ticks.map((y) => (
                  <div
                    key={y}
                    style={{ left: `${((y - timeline.startYear) / timeline.span) * 100}%` }}
                    className="absolute inset-y-0 w-px bg-[#E5DEC9]/65 dark:bg-[#2C2722]"
                  />
                ))}

                {hasUnknownDeathYear ? (
                  <div
                    style={{ left: `${leftPct}%` }}
                    className={`relative inline-flex items-center gap-1.5 h-5 px-2.5 rounded-full border border-dashed border-[#8C847A] dark:border-[#6E675F] bg-[#EFEAE0]/60 dark:bg-[#24201C]/60 opacity-75 whitespace-nowrap ${
                      isFocus ? 'ring-2 ring-offset-2 ring-[#78350F] dark:ring-[#D4A373] dark:ring-offset-[#141210]' : ''
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: deceasedBarColor }}
                    />
                    <span className="font-mono text-[9.5px] tabular-nums text-[#57534E] dark:text-[#ADA59A]">
                      b. {birth} · Death date unknown
                    </span>
                  </div>
                ) : (
                  <div
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: isDeceased ? deceasedBarColor : color,
                      opacity: isDeceased ? 0.58 : 1,
                    }}
                    className={`relative h-5 rounded-full flex items-center px-2.5 transition-transform group-hover:scale-y-110 ${
                      isFocus ? 'ring-2 ring-offset-2 ring-[#78350F] dark:ring-[#D4A373] dark:ring-offset-[#141210]' : ''
                    }`}
                  >
                    <span className="font-mono text-[9.5px] tabular-nums text-white whitespace-nowrap truncate">
                      {hasDeathYear
                        ? `${birth}–${person.deathYear} (${age}y)`
                        : `${birth}–Living (${age}y)`}
                    </span>
                  </div>
                )}
              </div>
            </button>
          );
        })}

        {displayed.length === 0 && (
          <p className="py-12 text-center text-sm text-[#57534E] dark:text-[#ADA59A] sticky left-0">
            No profiles with a recorded birth year match this filter.
          </p>
        )}
      </div>

      {remaining > 0 && (
        <div className="mt-6 text-center sticky left-0">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_LIMIT)}
            className="px-5 py-2.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
          >
            Load {Math.min(PAGE_LIMIT, remaining)} more ({remaining} remaining)
          </button>
        </div>
      )}
    </div>
  );
};
