import { useMemo, useState } from 'react';
import { Building2, ChevronDown, ChevronUp, Clock, MapPin, Search, X } from 'lucide-react';
import {
  MSRTC_31_DIVISIONS_CATALOG,
  MSRTC_REGIONS_ORDER,
  type MsrtcOfficialDivisionSeed,
  type MsrtcRegionName,
} from '../../data/msrtc31DivisionsAndDepots';

interface Msrtc31DivisionsDirectoryProps {
  onOpenTimetableForDivision: (referenceDivisionId: string) => void;
}

export function Msrtc31DivisionsDirectory({
  onOpenTimetableForDivision,
}: Msrtc31DivisionsDirectoryProps) {
  const [search, setSearch] = useState('');
  const [selectedRegion, setSelectedRegion] = useState<'all' | MsrtcRegionName>('all');
  const [collapsedCodes, setCollapsedCodes] = useState<Set<string>>(() => new Set());

  const query = search.trim().toLowerCase();

  const regionCounts = useMemo(() => {
    const counts = new Map<MsrtcRegionName, { divisions: number; depots: number }>();
    for (const region of MSRTC_REGIONS_ORDER) {
      counts.set(region, { divisions: 0, depots: 0 });
    }
    for (const div of MSRTC_31_DIVISIONS_CATALOG) {
      const entry = counts.get(div.region);
      if (entry) {
        entry.divisions += 1;
        entry.depots += div.depots.length;
      }
    }
    return counts;
  }, []);

  const filteredByRegion = useMemo(() => {
    const groups: Array<{
      region: MsrtcRegionName;
      divisions: Array<{
        division: MsrtcOfficialDivisionSeed;
        visibleDepots: MsrtcOfficialDivisionSeed['depots'];
      }>;
    }> = [];

    for (const region of MSRTC_REGIONS_ORDER) {
      if (selectedRegion !== 'all' && selectedRegion !== region) continue;

      const regionDivisions = MSRTC_31_DIVISIONS_CATALOG.filter((d) => d.region === region);
      const matchedDivisions: Array<{
        division: MsrtcOfficialDivisionSeed;
        visibleDepots: MsrtcOfficialDivisionSeed['depots'];
      }> = [];

      for (const div of regionDivisions) {
        if (!query) {
          matchedDivisions.push({ division: div, visibleDepots: div.depots });
          continue;
        }

        const divisionMatches =
          div.name.toLowerCase().includes(query) ||
          div.code.toLowerCase().includes(query) ||
          div.region.toLowerCase().includes(query) ||
          (div.legacyNames ?? []).some((n) => n.toLowerCase().includes(query));

        const matchingDepots = div.depots.filter(
          (dep) =>
            dep.name.toLowerCase().includes(query) ||
            dep.code.toLowerCase().includes(query) ||
            dep.city.toLowerCase().includes(query) ||
            dep.district.toLowerCase().includes(query)
        );

        if (divisionMatches) {
          matchedDivisions.push({ division: div, visibleDepots: div.depots });
        } else if (matchingDepots.length > 0) {
          matchedDivisions.push({ division: div, visibleDepots: matchingDepots });
        }
      }

      if (matchedDivisions.length > 0) {
        groups.push({ region, divisions: matchedDivisions });
      }
    }

    return groups;
  }, [selectedRegion, query]);

  const totalVisibleDivisions = filteredByRegion.reduce((sum, g) => sum + g.divisions.length, 0);
  const totalVisibleDepots = filteredByRegion.reduce(
    (sum, g) => sum + g.divisions.reduce((dSum, item) => dSum + item.visibleDepots.length, 0),
    0
  );

  const toggleCollapse = (code: string) => {
    setCollapsedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      {/* Search & Region Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex-1 max-w-xl">
            <label
              htmlFor="msrtc-31-search"
              className="block text-xs font-semibold uppercase tracking-wide text-navy-900"
            >
              Search Any of 31 Divisions, 260 Depots, City, District, or Code
            </label>
            <div className="relative mt-1.5">
              <Search
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="msrtc-31-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="e.g. CIDCO, Vaijapur, Swargate, Ratnagiri, Nagpur, Gadchiroli, DEP-CSN…"
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-800 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono font-semibold text-navy-900 tabular-nums">
              Showing {totalVisibleDivisions} Divisions · {totalVisibleDepots} Depots
            </span>
          </div>
        </div>

        {/* 6 Maharashtra Region Filter Buttons */}
        <div className="mt-4 border-t border-slate-100 pt-3.5">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedRegion('all')}
              className={`min-h-9 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedRegion === 'all'
                  ? 'border-navy-900 bg-navy-900 text-white'
                  : 'border-slate-300 bg-slate-50 text-navy-900 hover:bg-blue-50'
              }`}
            >
              All 6 Regions (31 Divisions)
            </button>
            {MSRTC_REGIONS_ORDER.map((region) => {
              const rc = regionCounts.get(region);
              return (
                <button
                  key={region}
                  type="button"
                  onClick={() => setSelectedRegion(region)}
                  className={`min-h-9 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    selectedRegion === region
                      ? 'border-navy-900 bg-navy-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-navy-700 hover:text-navy-900'
                  }`}
                >
                  {region.replace(' Region', '')} ({rc?.divisions ?? 0})
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Region-Grouped 31 Divisions & Their Depots */}
      {filteredByRegion.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <p className="text-base font-bold text-navy-900">
            No matching MSRTC division or depot found
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Try clearing your search or switching back to All 6 Regions.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSelectedRegion('all');
            }}
            className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {filteredByRegion.map((group) => {
            const groupDepotTotal = group.divisions.reduce(
              (sum, d) => sum + d.visibleDepots.length,
              0
            );
            return (
              <section key={group.region} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-navy-900 pb-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-navy-900" aria-hidden="true" />
                    <h2 className="text-base font-bold text-navy-900 sm:text-lg">
                      {group.region}
                    </h2>
                  </div>
                  <p className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                    {group.divisions.length} Division{group.divisions.length === 1 ? '' : 's'} ·{' '}
                    {groupDepotTotal} Depot{groupDepotTotal === 1 ? '' : 's'}
                  </p>
                </div>

                <div className="space-y-4">
                  {group.divisions.map(({ division, visibleDepots }) => {
                    const isCollapsed = collapsedCodes.has(division.code) && !query;
                    return (
                      <div
                        key={division.code}
                        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                      >
                        <div className="flex flex-col gap-3 border-b border-slate-100 bg-slate-50/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-navy-900 sm:text-base">
                                {division.name}
                              </h3>
                              <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                                {division.code}
                              </span>
                              <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-navy-900 tabular-nums">
                                {visibleDepots.length} Depot
                                {visibleDepots.length === 1 ? '' : 's'}
                              </span>
                            </div>
                            {division.legacyNames && division.legacyNames.length > 0 && (
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                Formerly {division.legacyNames[0]}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {division.referenceDivisionId ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenTimetableForDivision(division.referenceDivisionId!)
                                }
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-navy-800 whitespace-nowrap"
                              >
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                View Timetable &amp; Contacts
                              </button>
                            ) : (
                              <span className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
                                Official Depot Directory · Timetable pending depot verification
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleCollapse(division.code)}
                              aria-label={isCollapsed ? 'Show depots' : 'Hide depots'}
                              className="inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              {isCollapsed ? (
                                <>
                                  Show Depots
                                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                </>
                              ) : (
                                <>
                                  Hide
                                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        {!isCollapsed && (
                          <div className="p-4">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {visibleDepots.map((depot, index) => (
                                <div
                                  key={depot.code}
                                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/30"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-navy-900">
                                      <span className="mr-1.5 font-mono text-[11px] text-slate-400 tabular-nums">
                                        {index + 1}.
                                      </span>
                                      {depot.name}
                                    </p>
                                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                                      <MapPin className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                                      <span className="truncate">
                                        {depot.city}
                                        {depot.district !== depot.city
                                          ? `, ${depot.district}`
                                          : ''}
                                      </span>
                                    </p>
                                  </div>
                                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                                    {depot.code}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
