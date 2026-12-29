import React, { useMemo, useState } from 'react';
import { CalendarDays, MapPin, X } from 'lucide-react';
import type { Family, Person, TimelineEntry } from '../../types';
import { getSurnameHex } from '../../lib/surnameColors';
import { getLivingStatus } from '../tree/treeHelpers';

interface TimelineViewProps {
  people: Person[];
  families: Family[];
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  onSelectPerson: (personId: string) => void;
}

const MONTH_LABELS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MAX_INITIAL_EVENTS = 250;

function hasExactDate(year?: number, month?: number, day?: number): boolean {
  return (
    typeof year === 'number' &&
    Number.isFinite(year) &&
    typeof month === 'number' &&
    month >= 1 &&
    month <= 12 &&
    typeof day === 'number' &&
    day >= 1 &&
    day <= 31
  );
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  people,
  families,
  surnameColorMap,
  isDark,
  onSelectPerson,
}) => {
  const today = new Date();
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();

  const [filterType, setFilterType] = useState<'all' | 'birth' | 'marriage' | 'death'>('all');
  const [spotMonth, setSpotMonth] = useState<number>(todayMonth);
  const [spotDay, setSpotDay] = useState<number>(todayDay);
  const [filterYear, setFilterYear] = useState<string>('');
  const [filterMonth, setFilterMonth] = useState<string>('');
  const [visibleLimit, setVisibleLimit] = useState(MAX_INITIAL_EVENTS);

  const peopleMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  // Strictly include ONLY births, marriages (from families), and deaths
  // with exact day + month + year for people with a recorded birth year.
  // Excludes custom events, MARR duplicates, and burial dates.
  const entries = useMemo<TimelineEntry[]>(() => {
    const out: TimelineEntry[] = [];
    const hasBirthYear = (p?: Person) =>
      Boolean(p && typeof p.birthYear === 'number' && Number.isFinite(p.birthYear));

    for (const p of people) {
      if (!hasBirthYear(p)) continue;

      if (hasExactDate(p.birthYear, p.birthMonth, p.birthDay)) {
        out.push({
          id: `tl_b_${p.id}`,
          personId: p.id,
          personName: p.fullName,
          surname: p.surname,
          type: 'birth',
          title: `${p.fullName} born`,
          dateLabel: p.birthDate,
          year: p.birthYear!,
          month: p.birthMonth!,
          day: p.birthDay!,
          place: p.birthPlace,
          detail: p.occupation || '',
        });
      }
      if (hasExactDate(p.deathYear, p.deathMonth, p.deathDay)) {
        const age = p.deathYear! - p.birthYear!;
        const deathPlaceClean = (p.deathPlace || '').trim();
        const burialPlaceClean = (p.burialPlace || '').trim();
        const eventDeathPlace = (p.events || []).find(
          (ev) => ev.type.trim().toLowerCase() === 'death' && ev.place && ev.place.trim()
        )?.place?.trim() || '';
        // Always favor the dedicated Death section place over recorded events or burial place
        const preferredPlace = deathPlaceClean || (eventDeathPlace && eventDeathPlace.toLowerCase() !== burialPlaceClean.toLowerCase() ? eventDeathPlace : '');
        out.push({
          id: `tl_d_${p.id}`,
          personId: p.id,
          personName: p.fullName,
          surname: p.surname,
          type: 'death',
          title: `${p.fullName} passed away`,
          dateLabel: p.deathDate,
          year: p.deathYear!,
          month: p.deathMonth!,
          day: p.deathDay!,
          place: preferredPlace,
          detail: age >= 0 ? `Aged ${age}` : '',
        });
      }
    }

    for (const f of families) {
      if (!hasExactDate(f.marriageYear, f.marriageMonth, f.marriageDay)) continue;
      const h = f.husbandId ? peopleMap.get(f.husbandId) : undefined;
      const w = f.wifeId ? peopleMap.get(f.wifeId) : undefined;
      if ((h && !hasBirthYear(h)) || (w && !hasBirthYear(w))) continue;
      const primary = h || w;
      if (primary) {
        out.push({
          id: `tl_m_${f.id}`,
          personId: primary.id,
          personName: [h?.fullName, w?.fullName].filter(Boolean).join(' & '),
          surname: primary.surname,
          type: 'marriage',
          title: `Marriage of ${[h?.givenName, w?.givenName].filter(Boolean).join(' & ') || 'Couple'}`,
          dateLabel: f.marriageDate,
          year: f.marriageYear!,
          month: f.marriageMonth!,
          day: f.marriageDay!,
          place: f.marriagePlace,
          detail: f.notes,
        });
      }
    }

    // Deduplicate passing-away records by person ID and by normalized name + exact date,
    // strictly favoring the entry whose place matches the person's Death section (not Burial).
    const scoreDeathEntry = (entry: TimelineEntry): number => {
      const p = peopleMap.get(entry.personId);
      const place = (entry.place || '').trim().toLowerCase();
      const burial = (p?.burialPlace || '').trim().toLowerCase();
      const death = (p?.deathPlace || '').trim().toLowerCase();
      let score = 0;
      if (place) score += 2;
      if (death && place === death) score += 4;
      if (burial && place === burial && place !== death) score -= 3;
      return score;
    };

    const bestDeathByPerson = new Map<string, TimelineEntry>();
    const bestDeathByNameDate = new Map<string, TimelineEntry>();
    const deduped: TimelineEntry[] = [];

    for (const entry of out) {
      if (entry.type !== 'death') {
        deduped.push(entry);
        continue;
      }
      const existingById = bestDeathByPerson.get(entry.personId);
      if (existingById) {
        if (scoreDeathEntry(entry) > scoreDeathEntry(existingById)) {
          bestDeathByPerson.set(entry.personId, entry);
        }
        continue;
      }
      const nameDateKey = `${entry.personName.trim().toLowerCase()}|${entry.year}|${entry.month || 0}|${entry.day || 0}`;
      const existingByNameDate = bestDeathByNameDate.get(nameDateKey);
      if (existingByNameDate) {
        if (scoreDeathEntry(entry) > scoreDeathEntry(existingByNameDate)) {
          bestDeathByPerson.delete(existingByNameDate.personId);
          bestDeathByPerson.set(entry.personId, entry);
          bestDeathByNameDate.set(nameDateKey, entry);
        }
        continue;
      }
      bestDeathByPerson.set(entry.personId, entry);
      bestDeathByNameDate.set(nameDateKey, entry);
    }

    for (const deathEntry of bestDeathByPerson.values()) {
      deduped.push(deathEntry);
    }

    return deduped.sort(
      (a, b) => a.year - b.year || (a.month || 0) - (b.month || 0) || (a.day || 0) - (b.day || 0)
    );
  }, [people, families, peopleMap]);

  const availableYears = useMemo(() => {
    const yrs = new Set<number>();
    for (const e of entries) yrs.add(e.year);
    return [...yrs].sort((a, b) => b - a);
  }, [entries]);

  const isViewingToday = spotMonth === todayMonth && spotDay === todayDay;

  const daySpotlight = useMemo(() => {
    const exact = entries.filter((e) => e.month === spotMonth && e.day === spotDay);
    const label = `${MONTH_LABELS[spotMonth - 1]} ${spotDay}`;
    return {
      items: exact,
      heading: isViewingToday ? `On This Day · ${label}` : `Events on ${label}`,
    };
  }, [entries, spotMonth, spotDay, isViewingToday]);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (filterType !== 'all' && e.type !== filterType) return false;
      if (filterYear && String(e.year) !== filterYear) return false;
      if (filterMonth && String(e.month) !== filterMonth) return false;
      return true;
    });
  }, [entries, filterType, filterYear, filterMonth]);

  const displayed = filtered.slice(0, visibleLimit);
  const remaining = filtered.length - displayed.length;

  const decades = useMemo(() => {
    const map = new Map<number, TimelineEntry[]>();
    for (const item of displayed) {
      const dec = Math.floor(item.year / 10) * 10;
      const arr = map.get(dec) || [];
      arr.push(item);
      map.set(dec, arr);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [displayed]);

  const hasLedgerDateFilter = Boolean(filterYear || filterMonth);

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 sm:py-8 pb-24 lg:pb-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#DDD5C6] dark:border-[#332E29] pb-6">
        <div>
          <p className="text-xs tracking-[0.14em] uppercase text-[#78350F] dark:text-[#D4A373]">
            Births, Marriages &amp; Deaths
          </p>
          <h1 className="font-serif text-4xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-1">
            Family Timeline
          </h1>
          <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-1.5">
            {entries.length} records with an exact day, month, and year.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EFEAE0] dark:bg-[#24201C] overflow-x-auto">
          {(['all', 'birth', 'marriage', 'death'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setFilterType(t);
                setVisibleLimit(MAX_INITIAL_EVENTS);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                filterType === t
                  ? 'bg-[#FBF9F5] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1] shadow-sm'
                  : 'text-[#57534E] dark:text-[#ADA59A] hover:text-[#1C1917] dark:hover:text-[#F2ECE1]'
              }`}
            >
              {t === 'all' ? 'All' : `${t}s`}
            </button>
          ))}
        </div>
      </div>

      {/* On This Day / Pick Any Day Spotlight */}
      <section className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[#78350F] dark:text-[#D4A373]">
            <CalendarDays className="w-4 h-4 shrink-0" />
            <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
              {daySpotlight.heading}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Spotlight month"
              value={spotMonth}
              onChange={(e) => setSpotMonth(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs text-[#1C1917] dark:text-[#F2ECE1]"
            >
              {MONTH_LABELS.map((label, idx) => (
                <option key={label} value={idx + 1}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="Spotlight day"
              value={spotDay}
              onChange={(e) => setSpotDay(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] text-base sm:text-xs font-mono text-[#1C1917] dark:text-[#F2ECE1]"
            >
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            {!isViewingToday && (
              <button
                type="button"
                onClick={() => {
                  setSpotMonth(todayMonth);
                  setSpotDay(todayDay);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] text-xs font-medium text-[#1B4332] dark:text-[#52B788] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
              >
                Today
              </button>
            )}
          </div>
        </div>

        {daySpotlight.items.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {daySpotlight.items.map((item) => {
              const yearsAgo = today.getFullYear() - item.year;
              const person = peopleMap.get(item.personId);
              const isDeceased = person ? getLivingStatus(person) === 'deceased' : false;
              const color = getSurnameHex(item.surname, isDark, surnameColorMap);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectPerson(item.personId)}
                  className={`text-left p-4 rounded-lg border border-[#E5DEC9] dark:border-[#2F2A24] bg-[#F7F4EE] dark:bg-[#181512] hover:border-[#78350F] dark:hover:border-[#D4A373] transition-all cursor-pointer ${
                    isDeceased ? 'opacity-60 hover:opacity-90' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#ADA59A]">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: isDeceased ? (isDark ? '#6B645C' : '#9C948A') : color }}
                    />
                    <span className="font-mono tabular-nums">{item.dateLabel}</span>
                    {yearsAgo > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{yearsAgo} yrs ago</span>
                      </>
                    )}
                  </div>
                  <p className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-1.5">
                    {item.title}
                  </p>
                  {item.place && (
                    <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-1 truncate">
                      {item.place}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-[#57534E] dark:text-[#ADA59A] py-2">
            No births, marriages, or deaths recorded on {MONTH_LABELS[spotMonth - 1]} {spotDay}.
          </p>
        )}
      </section>

      {/* Filter main timeline by Year and/or Month */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-[#E5DEC9] dark:border-[#2D2823]">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="font-medium text-[#57534E] dark:text-[#ADA59A]">Filter by date:</span>
          <select
            aria-label="Filter by year"
            value={filterYear}
            onChange={(e) => {
              setFilterYear(e.target.value);
              setVisibleLimit(MAX_INITIAL_EVENTS);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-base sm:text-xs font-mono text-[#1C1917] dark:text-[#F2ECE1]"
          >
            <option value="">All Years</option>
            {availableYears.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by month"
            value={filterMonth}
            onChange={(e) => {
              setFilterMonth(e.target.value);
              setVisibleLimit(MAX_INITIAL_EVENTS);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-base sm:text-xs text-[#1C1917] dark:text-[#F2ECE1]"
          >
            <option value="">All Months</option>
            {MONTH_LABELS.map((label, idx) => (
              <option key={label} value={String(idx + 1)}>
                {label}
              </option>
            ))}
          </select>
          {hasLedgerDateFilter && (
            <button
              type="button"
              onClick={() => {
                setFilterYear('');
                setFilterMonth('');
                setVisibleLimit(MAX_INITIAL_EVENTS);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-[#9A3412] dark:text-[#E07A5F] hover:bg-[#9A3412]/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
        <span className="text-xs text-[#78716C] dark:text-[#8E867B] tabular-nums">
          {filtered.length} matching record{filtered.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Chronological Decade Ledger */}
      <div className="space-y-8">
        {decades.map(([decade, items]) => (
          <section key={decade} className="grid grid-cols-1 md:grid-cols-[120px_1fr] gap-4 md:gap-8">
            <div className="md:sticky md:top-20 self-start">
              <span className="font-mono text-2xl font-medium tabular-nums text-[#78350F] dark:text-[#D4A373]">
                {decade}s
              </span>
              <p className="text-xs text-[#78716C] dark:text-[#8E867B] mt-0.5 tabular-nums">
                {items.length} record{items.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="divide-y divide-[#E5DEC9] dark:divide-[#2D2823] border-t md:border-t-0 border-[#E5DEC9] dark:border-[#2D2823]">
              {items.map((item) => {
                const person = peopleMap.get(item.personId);
                const isDeceased = person ? getLivingStatus(person) === 'deceased' : false;
                const color = getSurnameHex(item.surname, isDark, surnameColorMap);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectPerson(item.personId)}
                    className={`w-full py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-[#EFEAE0]/50 dark:hover:bg-[#1E1B18] px-3 -mx-3 rounded-lg transition-all cursor-pointer ${
                      isDeceased ? 'opacity-58 hover:opacity-85' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#ADA59A]">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: isDeceased ? (isDark ? '#6B645C' : '#9C948A') : color }}
                        />
                        <span className="font-mono tabular-nums">{item.dateLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{item.type}</span>
                      </div>
                      <h3 className="font-serif text-xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-0.5">
                        {item.title}
                      </h3>
                      {item.detail && (
                        <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-0.5">
                          {item.detail}
                        </p>
                      )}
                    </div>
                    {item.place && (
                      <div className="flex items-center gap-1.5 text-xs text-[#78716C] dark:text-[#9A9288] sm:text-right shrink-0 max-w-xs truncate">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{item.place}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        {decades.length === 0 && (
          <p className="text-center py-12 text-sm text-[#57534E] dark:text-[#ADA59A]">
            No births, marriages, or deaths match this filter.
          </p>
        )}

        {remaining > 0 && (
          <div className="text-center pt-4">
            <button
              type="button"
              onClick={() => setVisibleLimit((n) => n + MAX_INITIAL_EVENTS)}
              className="px-5 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
            >
              Show {Math.min(MAX_INITIAL_EVENTS, remaining)} more ({remaining} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
