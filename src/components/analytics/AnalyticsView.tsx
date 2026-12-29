import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Family, Person } from '../../types';
import { getSurnameHex } from '../../lib/surnameColors';
import { getLivingStatus } from '../tree/treeHelpers';

interface AnalyticsViewProps {
  people: Person[];
  families: Family[];
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  onSelectPerson: (personId: string) => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  people,
  families,
  surnameColorMap,
  isDark,
  onSelectPerson,
}) => {
  const stats = useMemo(() => {
    const lifespans: { person: Person; age: number }[] = [];
    const surnameCounts = new Map<string, number>();
    const decadeCounts = new Map<number, number>();
    const placeCounts = new Map<string, number>();

    let earliestYear: number | undefined;
    let latestYear: number | undefined;
    let livingCount = 0;

    for (const p of people) {
      if (p.surname) {
        surnameCounts.set(p.surname, (surnameCounts.get(p.surname) || 0) + 1);
      }
      if (p.birthYear) {
        earliestYear = earliestYear === undefined ? p.birthYear : Math.min(earliestYear, p.birthYear);
        latestYear = latestYear === undefined ? p.birthYear : Math.max(latestYear, p.birthYear);
        const dec = Math.floor(p.birthYear / 20) * 20;
        decadeCounts.set(dec, (decadeCounts.get(dec) || 0) + 1);
      }
      if (getLivingStatus(p) === 'living') {
        livingCount++;
      }
      if (p.birthYear && p.deathYear && p.deathYear >= p.birthYear) {
        const age = p.deathYear - p.birthYear;
        if (age <= 125) lifespans.push({ person: p, age });
      }
      if (p.birthPlace) {
        const city = p.birthPlace.split(',').slice(0, 2).join(',').trim();
        if (city) placeCounts.set(city, (placeCounts.get(city) || 0) + 1);
      }
    }

    const avgLifespan =
      lifespans.length > 0
        ? Math.round((lifespans.reduce((sum, x) => sum + x.age, 0) / lifespans.length) * 10) / 10
        : null;

    const longestLived = [...lifespans].sort((a, b) => b.age - a.age).slice(0, 6);

    const topSurnames = [...surnameCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([name, count]) => ({
        name,
        count,
        color: getSurnameHex(name, isDark, surnameColorMap),
      }));

    // Longevity buckets
    const buckets = [
      { range: '0–29', count: 0 },
      { range: '30–49', count: 0 },
      { range: '50–64', count: 0 },
      { range: '65–74', count: 0 },
      { range: '75–84', count: 0 },
      { range: '85+', count: 0 },
    ];
    for (const { age } of lifespans) {
      if (age < 30) buckets[0].count++;
      else if (age < 50) buckets[1].count++;
      else if (age < 65) buckets[2].count++;
      else if (age < 75) buckets[3].count++;
      else if (age < 85) buckets[4].count++;
      else buckets[5].count++;
    }

    const birthsByEra = [...decadeCounts.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([dec, count]) => ({ era: `${dec}–${dec + 19}`, count }));

    const topPlaces = [...placeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([place, count]) => ({ place, count }));

    return {
      avgLifespan,
      longestLived,
      topSurnames,
      uniqueSurnames: surnameCounts.size,
      buckets,
      birthsByEra,
      topPlaces,
      earliestYear,
      latestYear,
      livingCount,
      deceasedCount: lifespans.length,
    };
  }, [people, isDark, surnameColorMap]);

  const axisColor = isDark ? '#ADA59A' : '#57534E';
  const gridColor = isDark ? '#2D2823' : '#E5DEC9';
  const tooltipBg = isDark ? '#1E1B18' : '#FBF9F5';
  const tooltipBorder = isDark ? '#332E29' : '#DDD5C6';
  const accentBar = isDark ? '#52B788' : '#1B4332';
  const bronzeBar = isDark ? '#D4A373' : '#78350F';

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 sm:py-8 pb-24 lg:pb-10 space-y-8 sm:space-y-10">
      <div className="border-b border-[#DDD5C6] dark:border-[#332E29] pb-6">
        <p className="text-xs tracking-[0.14em] uppercase text-[#78350F] dark:text-[#D4A373]">
          Demographic Ledger
        </p>
        <h1 className="font-serif text-4xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mt-1">
          Archive Statistics &amp; Insights
        </h1>
        <p className="text-sm text-[#57534E] dark:text-[#ADA59A] mt-1.5">
          Longevity, surname distribution, birth eras, and ancestral roots across the recorded tree.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#DDD5C6] dark:bg-[#332E29] border border-[#DDD5C6] dark:border-[#332E29] rounded-xl overflow-hidden">
        {[
          {
            label: 'Total Individuals',
            value: String(people.length),
            sub: `${families.length} family unions`,
          },
          {
            label: 'Average Lifespan',
            value: stats.avgLifespan !== null ? `${stats.avgLifespan} yrs` : '—',
            sub: `${stats.deceasedCount} complete lifespans`,
          },
          {
            label: 'Distinct Surnames',
            value: String(stats.uniqueSurnames),
            sub: stats.topSurnames[0] ? `Most common: ${stats.topSurnames[0].name}` : 'None recorded',
          },
          {
            label: 'Recorded Span',
            value:
              stats.earliestYear && stats.latestYear
                ? `${stats.earliestYear}–${stats.latestYear}`
                : '—',
            sub: `${stats.livingCount} living / recent`,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-[#FBF9F5] dark:bg-[#1E1B18] p-5">
            <p className="text-xs text-[#57534E] dark:text-[#ADA59A]">{kpi.label}</p>
            <p className="font-mono text-2xl md:text-3xl font-medium tabular-nums text-[#1C1917] dark:text-[#F2ECE1] mt-1">
              {kpi.value}
            </p>
            <p className="text-xs text-[#78716C] dark:text-[#8E867B] mt-1">{kpi.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Surname Distribution (matching Map & Tree colors!) */}
        <section className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6">
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
            Common Surnames
          </h2>
          <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-0.5 mb-5">
            Colors match family group cards on the Tree and Lifelines views.
          </p>
          <div className="h-[290px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.topSurnames} layout="vertical" margin={{ left: 16, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                <XAxis type="number" stroke={axisColor} fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="name" stroke={axisColor} fontSize={12} width={96} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                  {stats.topSurnames.map((entry, idx) => (
                    <Cell key={`cell_${idx}`} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Longevity Histogram */}
        <section className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6">
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
            Longevity Distribution
          </h2>
          <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-0.5 mb-5">
            Age at passing for ancestors with both birth and death years recorded.
          </p>
          <div className="h-[290px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.buckets} margin={{ left: -12, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="range" stroke={axisColor} fontSize={11} />
                <YAxis stroke={axisColor} fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill={accentBar} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Births by 20-Year Era */}
        <section className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6 lg:col-span-2">
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1]">
            Births Across Historical Eras
          </h2>
          <p className="text-xs text-[#57534E] dark:text-[#ADA59A] mt-0.5 mb-5">
            Grouped into twenty-year generational bands.
          </p>
          <div className="h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.birthsByEra} margin={{ left: -12, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="era" stroke={axisColor} fontSize={11} />
                <YAxis stroke={axisColor} fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" fill={bronzeBar} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Longest-Lived Ancestors & Top Places */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6">
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mb-4">
            Longest-Lived Ancestors
          </h2>
          <div className="divide-y divide-[#E5DEC9] dark:divide-[#2D2823]">
            {stats.longestLived.map(({ person, age }) => (
              <button
                key={person.id}
                type="button"
                onClick={() => onSelectPerson(person.id)}
                className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-[#EFEAE0]/50 dark:hover:bg-[#26221E] px-2 -mx-2 rounded-lg transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="font-serif text-lg font-semibold text-[#1C1917] dark:text-[#F2ECE1] truncate">
                    {person.fullName}
                  </p>
                  <p className="font-mono text-xs tabular-nums text-[#57534E] dark:text-[#ADA59A]">
                    {person.birthYear}–{person.deathYear}
                  </p>
                </div>
                <span className="font-mono text-sm font-medium tabular-nums text-[#1B4332] dark:text-[#52B788] shrink-0">
                  {age} yrs
                </span>
              </button>
            ))}
            {stats.longestLived.length === 0 && (
              <p className="text-sm text-[#57534E] dark:text-[#ADA59A] py-4">
                Add both birth and death years to see longevity records.
              </p>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] p-6">
          <h2 className="font-serif text-2xl font-semibold text-[#1C1917] dark:text-[#F2ECE1] mb-4">
            Ancestral Origin Hotspots
          </h2>
          <div className="divide-y divide-[#E5DEC9] dark:divide-[#2D2823]">
            {stats.topPlaces.map((item) => (
              <div key={item.place} className="py-3 flex items-center justify-between gap-4">
                <span className="text-sm text-[#1C1917] dark:text-[#F2ECE1] truncate">
                  {item.place}
                </span>
                <span className="font-mono text-xs tabular-nums text-[#57534E] dark:text-[#ADA59A] shrink-0">
                  {item.count} birth{item.count === 1 ? '' : 's'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
