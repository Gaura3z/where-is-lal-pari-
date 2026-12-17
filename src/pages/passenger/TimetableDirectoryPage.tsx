import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  Clock,
  Info,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  extractPrimaryTelHref,
  getReferenceDatasetStats,
  MSRTC_REFERENCE_DIVISIONS,
  MSRTC_STATE_HELPLINES,
} from '../../services/referenceTimetableService';
import { getMsrtc31CatalogStats } from '../../data/msrtc31DivisionsAndDepots';
import { Msrtc31DivisionsDirectory } from '../../components/passenger/Msrtc31DivisionsDirectory';
import type {
  DirectoryContactType,
  ReferenceBusStandTimetable,
  ReferenceDepotContact,
  ReferenceDivisionData,
} from '../../types/referenceTimetable';

type SectionFilter = 'all' | 'timetables' | 'contacts' | 'stands';
type DirectoryViewMode = 'divisions31' | 'timetables';

const CONTACT_TYPE_LABELS: Record<DirectoryContactType, string> = {
  depot_manager: 'Depot Manager',
  bus_stand_enquiry: 'Bus Stand Enquiry',
  representative: 'Depot Representative',
  divisional_officer: 'Divisional Officer',
};

const COLLECTION_STATUS_LABELS: Record<
  ReferenceBusStandTimetable['collectionStatus'],
  { label: string; className: string }
> = {
  reference_timings: {
    label: 'Reference Timings',
    className: 'border-blue-200 bg-blue-50 text-navy-900',
  },
  partial_reference: {
    label: 'Partial Reference Timings',
    className: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  route_list_only: {
    label: 'Routes & Contacts Only (Timings Unverified)',
    className: 'border-slate-300 bg-slate-100 text-slate-800',
  },
};

function matchesSearchText(text: string | undefined, queryLower: string): boolean {
  if (!queryLower) return true;
  if (!text) return false;
  return text.toLowerCase().includes(queryLower);
}

function ContactDirectorySection({
  title,
  contacts,
  queryLower,
}: {
  title: string;
  contacts: ReferenceDepotContact[];
  queryLower: string;
}) {
  const filtered = useMemo(() => {
    if (!queryLower) return contacts;
    return contacts.filter(
      (c) =>
        matchesSearchText(c.name, queryLower) ||
        matchesSearchText(c.phone, queryLower) ||
        matchesSearchText(c.stdCode, queryLower) ||
        matchesSearchText(c.note, queryLower) ||
        matchesSearchText(CONTACT_TYPE_LABELS[c.contactType], queryLower)
    );
  }, [contacts, queryLower]);

  if (filtered.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold uppercase tracking-wide text-navy-900">
          {title} ({filtered.length})
        </h3>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-2.5">
                Depot / Stand
              </th>
              <th scope="col" className="px-4 py-2.5">
                Role
              </th>
              <th scope="col" className="px-4 py-2.5">
                Telephone Number
              </th>
              <th scope="col" className="px-4 py-2.5">
                Source
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {filtered.map((contact, idx) => {
              const telHref = extractPrimaryTelHref(contact.phone);
              return (
                <tr key={`${contact.name}-${contact.phone}-${idx}`}>
                  <td className="px-4 py-2.5 font-medium text-navy-900">
                    <div>{contact.name}</div>
                    {contact.note && (
                      <div className="mt-0.5 text-xs font-normal text-slate-500">
                        {contact.note}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {CONTACT_TYPE_LABELS[contact.contactType]}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold text-navy-900 tabular-nums">
                    {telHref ? (
                      <a
                        href={telHref}
                        className="inline-flex items-center gap-1.5 text-navy-800 hover:underline"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {contact.phone}
                      </a>
                    ) : (
                      contact.phone
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-xs">
                    {contact.provenance === 'official_msrtc_directory' ? (
                      <span className="inline-flex items-center gap-1 border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-900">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        Official MSRTC Directory
                      </span>
                    ) : (
                      <span className="inline-block border border-slate-200 bg-slate-50 px-2 py-0.5 font-medium text-slate-700">
                        Reference Listing
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StandTimetableCard({
  stand,
  queryLower,
}: {
  stand: ReferenceBusStandTimetable;
  queryLower: string;
}) {
  const standMatchesQuery = matchesSearchText(stand.standName, queryLower);

  const filteredDepartures = useMemo(() => {
    if (!queryLower || standMatchesQuery) {
      return stand.departures;
    }
    return stand.departures.filter(
      (dep) =>
        matchesSearchText(dep.destination, queryLower) ||
        matchesSearchText(dep.serviceType, queryLower) ||
        matchesSearchText(dep.frequencyNote, queryLower) ||
        matchesSearchText(dep.note, queryLower) ||
        (dep.viaStops?.some((stop) => matchesSearchText(stop, queryLower)) ?? false) ||
        dep.departureTimes.some((time) => matchesSearchText(time, queryLower))
    );
  }, [stand.departures, queryLower, standMatchesQuery]);

  const filteredUnverified = useMemo(() => {
    const routes = stand.unverifiedRoutesOnly ?? [];
    if (!queryLower || standMatchesQuery) {
      return routes;
    }
    return routes.filter(
      (item) =>
        matchesSearchText(item.route, queryLower) ||
        (item.viaStops?.some((stop) => matchesSearchText(stop, queryLower)) ?? false)
    );
  }, [stand.unverifiedRoutesOnly, queryLower, standMatchesQuery]);

  if (
    queryLower &&
    !standMatchesQuery &&
    filteredDepartures.length === 0 &&
    filteredUnverified.length === 0
  ) {
    return null;
  }

  const statusMeta = COLLECTION_STATUS_LABELS[stand.collectionStatus];

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-3.5 sm:px-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-navy-900">
                {stand.standName}
              </h3>
              <span
                className={`border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
            </div>

            {stand.summary && (
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                {stand.summary.firstDeparture && (
                  <span>First: {stand.summary.firstDeparture} · </span>
                )}
                {stand.summary.lastDeparture && (
                  <span>Last: {stand.summary.lastDeparture} · </span>
                )}
                {stand.summary.listedDepartures && (
                  <span>
                    {stand.summary.listedDepartures} listed departures
                    {stand.summary.listedDestinations
                      ? ` / ${stand.summary.listedDestinations} destinations`
                      : ''}
                    {' · '}
                  </span>
                )}
                {stand.summary.updatedLabel && (
                  <span>{stand.summary.updatedLabel}</span>
                )}
              </p>
            )}
          </div>

          {stand.enquiryPhones && stand.enquiryPhones.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {stand.enquiryPhones.map((phone, idx) => {
                const href = extractPrimaryTelHref(phone);
                return href ? (
                  <a
                    key={`${phone}-${idx}`}
                    href={href}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-mono font-semibold text-navy-900 tabular-nums hover:border-navy-700 hover:bg-blue-50"
                  >
                    <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {phone}
                  </a>
                ) : (
                  <span
                    key={`${phone}-${idx}`}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-mono font-semibold text-navy-900 tabular-nums"
                  >
                    {phone}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {filteredDepartures.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-white text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-4 py-2.5 sm:px-5">
                  Destination
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Service Type
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Departure Timings
                </th>
                <th scope="col" className="px-4 py-2.5 sm:px-5">
                  Via Stops / Notes
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredDepartures.map((dep, idx) => (
                <tr key={`${dep.destination}-${dep.serviceType ?? 'std'}-${idx}`}>
                  <td className="px-4 py-3 font-semibold text-navy-900 sm:px-5 whitespace-nowrap">
                    {dep.destination}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                    {dep.serviceType ? (
                      <span className="border border-blue-200 bg-blue-50 px-2 py-0.5 font-semibold text-navy-900">
                        {dep.serviceType}
                      </span>
                    ) : (
                      <span className="text-slate-500">Ordinary / ST</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {dep.departureTimes.map((time, tIdx) => (
                        <span
                          key={`${time}-${tIdx}`}
                          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-medium text-navy-900 tabular-nums"
                        >
                          {time}
                        </span>
                      ))}
                    </div>
                    {dep.frequencyNote && (
                      <p className="mt-1 text-xs text-slate-500">
                        {dep.frequencyNote}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 sm:px-5">
                    {dep.viaStops && dep.viaStops.length > 0 && (
                      <p>
                        <strong className="font-semibold text-slate-700">Via:</strong>{' '}
                        {dep.viaStops.join(' → ')}
                      </p>
                    )}
                    {dep.note && <p className="mt-0.5 text-slate-500">{dep.note}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {filteredUnverified.length > 0 && (
        <div className="p-4 sm:p-5">
          <p className="mb-3 text-xs text-slate-600">
            Exact departure timings for these routes are not published in this
            reference set. Call the depot enquiry number above to confirm departure
            slots.
          </p>
          <div className="overflow-x-auto rounded border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 font-semibold uppercase tracking-wide text-slate-600">
                <tr>
                  <th scope="col" className="px-3.5 py-2">
                    Operating Route
                  </th>
                  <th scope="col" className="px-3.5 py-2">
                    Via Stops
                  </th>
                  <th scope="col" className="px-3.5 py-2">
                    Schedule Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredUnverified.map((item, idx) => (
                  <tr key={`${item.route}-${idx}`}>
                    <td className="px-3.5 py-2 font-semibold text-navy-900">
                      {item.route}
                    </td>
                    <td className="px-3.5 py-2 text-slate-600">
                      {item.viaStops && item.viaStops.length > 0
                        ? item.viaStops.join(' → ')
                        : 'Direct / Confirm at stand'}
                    </td>
                    <td className="px-3.5 py-2 text-slate-500">
                      Confirm timing at depot
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="border-t border-slate-100 bg-slate-50/40 px-4 py-2 text-[11px] text-slate-500 sm:px-5">
        Source: {stand.sourceLabel}
      </div>
    </div>
  );
}

function DivisionPanel({
  division,
  queryLower,
  sectionFilter,
}: {
  division: ReferenceDivisionData;
  queryLower: string;
  sectionFilter: SectionFilter;
}) {
  const showTimetables = sectionFilter === 'all' || sectionFilter === 'timetables';
  const showContacts = sectionFilter === 'all' || sectionFilter === 'contacts';
  const showStands = sectionFilter === 'all' || sectionFilter === 'stands';

  const matchingListedStands = useMemo(() => {
    if (!queryLower) return division.listedBusStands;
    return division.listedBusStands.filter((stand) =>
      matchesSearchText(stand, queryLower)
    );
  }, [division.listedBusStands, queryLower]);

  return (
    <section
      aria-labelledby={`division-${division.id}`}
      className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      {/* Division Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-navy-900 bg-navy-900 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-white">
              {division.code}
            </span>
            {division.marathiName && (
              <span className="text-sm font-medium text-slate-600">
                {division.marathiName}
              </span>
            )}
          </div>
          <h2
            id={`division-${division.id}`}
            className="mt-1.5 text-xl font-bold text-navy-900 sm:text-2xl"
          >
            {division.name}
          </h2>
          <p className="mt-1 text-sm text-slate-600">{division.coverageSummary}</p>
        </div>

        <div className="flex flex-wrap gap-2 sm:justify-end">
          {division.helplines.map((line, idx) => {
            const href = extractPrimaryTelHref(line);
            return href ? (
              <a
                key={`${line}-${idx}`}
                href={href}
                className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-navy-900 tabular-nums hover:border-navy-700 hover:bg-blue-50"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {line}
              </a>
            ) : (
              <span
                key={`${line}-${idx}`}
                className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-navy-900 tabular-nums"
              >
                {line}
              </span>
            );
          })}
        </div>
      </div>

      {/* Verification & Provenance Notice */}
      <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>{division.verificationNotice}</p>
      </div>

      <div className="mt-6 space-y-6">
        {/* Stand Timetables */}
        {showTimetables && division.stands.length > 0 && (
          <div className="space-y-4">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-navy-900">
              <Clock className="h-4 w-4 text-navy-800" aria-hidden="true" />
              Bus Stand Departure Timetables
            </h3>
            <div className="space-y-4">
              {division.stands.map((stand) => (
                <StandTimetableCard
                  key={stand.id}
                  stand={stand}
                  queryLower={queryLower}
                />
              ))}
            </div>
          </div>
        )}

        {/* Official Depot & Bus Stand Contacts */}
        {showContacts && (
          <div className="space-y-5">
            {division.divisionalOfficers && division.divisionalOfficers.length > 0 && (
              <ContactDirectorySection
                title="Divisional Officers"
                contacts={division.divisionalOfficers}
                queryLower={queryLower}
              />
            )}
            {division.depots.length > 0 && (
              <ContactDirectorySection
                title="Depot Manager & Depot Enquiry Contacts"
                contacts={division.depots}
                queryLower={queryLower}
              />
            )}
            {division.busStandContacts && division.busStandContacts.length > 0 && (
              <ContactDirectorySection
                title="Bus Stand Enquiry Numbers"
                contacts={division.busStandContacts}
                queryLower={queryLower}
              />
            )}
          </div>
        )}

        {/* Listed Bus Stands & Priority Routes */}
        {showStands && (
          <div className="space-y-4">
            {matchingListedStands.length > 0 && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-navy-900">
                  <MapPin className="h-4 w-4 text-navy-800" aria-hidden="true" />
                  Division Bus Stand Directory ({matchingListedStands.length})
                </h3>
                <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {matchingListedStands.map((standName) => (
                    <div
                      key={standName}
                      className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-navy-900"
                    >
                      {standName}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {division.priorityRoutesToCollect &&
              division.priorityRoutesToCollect.length > 0 &&
              !queryLower && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Additional Priority Corridors Pending Depot Timing Verification
                  </h4>
                  <ul className="mt-2 grid grid-cols-1 gap-1.5 text-xs text-slate-600 sm:grid-cols-2">
                    {division.priorityRoutesToCollect.map((route) => (
                      <li key={route}>• {route}</li>
                    ))}
                  </ul>
                </div>
              )}
          </div>
        )}
      </div>
    </section>
  );
}

export function TimetableDirectoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') ?? '';
  const urlDivision = searchParams.get('division');
  const urlView = searchParams.get('view');
  const initialDivision = urlDivision ?? (initialQuery ? 'all' : 'pune');
  const initialMode: DirectoryViewMode =
    urlView === 'timetables' || Boolean(urlDivision) || Boolean(initialQuery)
      ? 'timetables'
      : 'divisions31';

  const [viewMode, setViewMode] = useState<DirectoryViewMode>(initialMode);
  const [selectedDivisionId, setSelectedDivisionId] = useState<string>(initialDivision);
  const [searchQuery, setSearchQuery] = useState<string>(initialQuery);
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('all');

  const stats = useMemo(() => getReferenceDatasetStats(), []);
  const catalog31Stats = useMemo(() => getMsrtc31CatalogStats(), []);
  const queryLower = searchQuery.trim().toLowerCase();

  const visibleDivisions = useMemo(() => {
    const base =
      selectedDivisionId === 'all'
        ? MSRTC_REFERENCE_DIVISIONS
        : MSRTC_REFERENCE_DIVISIONS.filter((d) => d.id === selectedDivisionId);

    if (!queryLower) {
      return base;
    }

    return base.filter((division) => {
      if (
        matchesSearchText(division.name, queryLower) ||
        matchesSearchText(division.marathiName, queryLower) ||
        matchesSearchText(division.coverageSummary, queryLower)
      ) {
        return true;
      }
      if (division.listedBusStands.some((s) => matchesSearchText(s, queryLower))) {
        return true;
      }
      if (
        division.depots.some(
          (c) =>
            matchesSearchText(c.name, queryLower) ||
            matchesSearchText(c.phone, queryLower)
        )
      ) {
        return true;
      }
      if (
        division.busStandContacts?.some(
          (c) =>
            matchesSearchText(c.name, queryLower) ||
            matchesSearchText(c.phone, queryLower)
        )
      ) {
        return true;
      }
      return division.stands.some(
        (stand) =>
          matchesSearchText(stand.standName, queryLower) ||
          stand.departures.some(
            (dep) =>
              matchesSearchText(dep.destination, queryLower) ||
              matchesSearchText(dep.serviceType, queryLower) ||
              (dep.viaStops?.some((v) => matchesSearchText(v, queryLower)) ?? false)
          ) ||
          (stand.unverifiedRoutesOnly?.some(
            (r) =>
              matchesSearchText(r.route, queryLower) ||
              (r.viaStops?.some((v) => matchesSearchText(v, queryLower)) ?? false)
          ) ??
            false)
      );
    });
  }, [selectedDivisionId, queryLower]);

  function handleSelectDivision(divisionId: string) {
    setSelectedDivisionId(divisionId);
    const next = new URLSearchParams(searchParams);
    next.set('division', divisionId);
    setSearchParams(next, { replace: true });
  }

  function handleSearchChange(value: string) {
    setSearchQuery(value);
    if (value.trim().length >= 2 && selectedDivisionId !== 'all') {
      // Automatically broaden to all 15 divisions when user types a search query
      setSelectedDivisionId('all');
    }
  }

  function handleSwitchViewMode(nextMode: DirectoryViewMode) {
    setViewMode(nextMode);
    const next = new URLSearchParams(searchParams);
    next.set('view', nextMode);
    setSearchParams(next, { replace: true });
  }

  function handleOpenTimetableFrom31Catalog(referenceDivisionId: string) {
    setSelectedDivisionId(referenceDivisionId);
    setViewMode('timetables');
    const next = new URLSearchParams(searchParams);
    next.set('view', 'timetables');
    next.set('division', referenceDivisionId);
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="bg-slate-50 pb-16">
      {/* Civic Navy Hero Band */}
      <section className="bg-navy-900 pb-16 pt-10 text-white sm:pt-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-200 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Live Bus Search
          </Link>

          <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-blue-200">
            Maharashtra State Road Transport Corporation · All {catalog31Stats.divisionCount} Divisions &amp; {catalog31Stats.depotCount} Depots
          </p>
          <h1 className="mt-2 max-w-3xl text-2xl font-bold tracking-tight text-white sm:text-4xl">
            Maharashtra 31-Division Directory, Depots &amp; Bus Timetables
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-200 sm:text-base">
            Explore all {catalog31Stats.divisionCount} official MSRTC divisions and their{' '}
            {catalog31Stats.depotCount} depots across Maharashtra&apos;s {catalog31Stats.regionCount}{' '}
            administrative regions, plus division-wise reference bus timetables and official depot
            enquiry numbers.
          </p>

          {/* Official State Helplines */}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {MSRTC_STATE_HELPLINES.map((helpline) => (
              <a
                key={helpline.number}
                href={`tel:${helpline.number.replace(/\s+/g, '')}`}
                className="inline-flex items-center gap-2 rounded-md border border-blue-400/40 bg-navy-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-700"
              >
                <Phone className="h-3.5 w-3.5 text-blue-200" aria-hidden="true" />
                <span className="text-blue-200">{helpline.label}:</span>
                <span className="font-mono tabular-nums">{helpline.number}</span>
              </a>
            ))}
          </div>

          {/* Structured Dataset KPI Strip */}
          <dl className="mt-7 grid grid-cols-2 gap-3 border-t border-navy-800 pt-6 sm:grid-cols-4">
            <div className="rounded-lg border border-navy-800 bg-navy-950/50 px-4 py-3">
              <dt className="text-xs text-slate-300">Official MSRTC Divisions</dt>
              <dd className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {catalog31Stats.divisionCount}
              </dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950/50 px-4 py-3">
              <dt className="text-xs text-slate-300">Official MSRTC Depots</dt>
              <dd className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {catalog31Stats.depotCount}
              </dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950/50 px-4 py-3">
              <dt className="text-xs text-slate-300">Depot &amp; Stand Contacts</dt>
              <dd className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {stats.depotContactCount}
              </dd>
            </div>
            <div className="rounded-lg border border-navy-800 bg-navy-950/50 px-4 py-3">
              <dt className="text-xs text-slate-300">Scheduled Route Listings</dt>
              <dd className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {stats.timetableRouteEntries}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Filter & Division Selection Workspace */}
      <div className="mx-auto -mt-8 max-w-6xl space-y-6 px-4 sm:px-6 lg:px-8">
        {/* Top Directory Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-xs">
          <button
            type="button"
            onClick={() => handleSwitchViewMode('divisions31')}
            className={`min-h-10 flex-1 rounded-lg px-4 py-2 text-xs font-bold transition-colors sm:flex-none sm:text-sm ${
              viewMode === 'divisions31'
                ? 'bg-navy-900 text-white'
                : 'text-slate-700 hover:bg-slate-100 hover:text-navy-900'
            }`}
          >
            All {catalog31Stats.divisionCount} Divisions &amp; {catalog31Stats.depotCount} Depots
          </button>
          <button
            type="button"
            onClick={() => handleSwitchViewMode('timetables')}
            className={`min-h-10 flex-1 rounded-lg px-4 py-2 text-xs font-bold transition-colors sm:flex-none sm:text-sm ${
              viewMode === 'timetables'
                ? 'bg-navy-900 text-white'
                : 'text-slate-700 hover:bg-slate-100 hover:text-navy-900'
            }`}
          >
            Reference Timetables &amp; Contacts ({stats.divisionCount} Divisions)
          </button>
        </div>

        {viewMode === 'divisions31' ? (
          <Msrtc31DivisionsDirectory
            onOpenTimetableForDivision={handleOpenTimetableFrom31Catalog}
          />
        ) : (
          <>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Search input */}
            <div className="lg:col-span-6">
              <label
                htmlFor="directory-search"
                className="block text-xs font-semibold uppercase tracking-wide text-navy-900"
              >
                Search Destination, Stand, Via Stop, Bus Type or Phone
              </label>
              <div className="relative mt-1.5">
                <Search
                  className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="directory-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="e.g. Kolhapur, Shivneri, Pandharpur, Vaijapur, Hyderabad..."
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-navy-800"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {/* Division selector */}
            <div className="lg:col-span-3">
              <label
                htmlFor="division-select"
                className="block text-xs font-semibold uppercase tracking-wide text-navy-900"
              >
                MSRTC Division
              </label>
              <select
                id="division-select"
                value={selectedDivisionId}
                onChange={(e) => handleSelectDivision(e.target.value)}
                className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-navy-900 focus:border-navy-800"
              >
                <option value="all">All 15 Maharashtra Divisions</option>
                {MSRTC_REFERENCE_DIVISIONS.map((div, index) => (
                  <option key={div.id} value={div.id}>
                    {index + 1}. {div.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Section View filter */}
            <div className="lg:col-span-3">
              <span className="block text-xs font-semibold uppercase tracking-wide text-navy-900">
                Section View
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'timetables', label: 'Timetables' },
                    { id: 'contacts', label: 'Contacts' },
                    { id: 'stands', label: 'Stands' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSectionFilter(tab.id)}
                    className={`min-h-10 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      sectionFilter === tab.id
                        ? 'border-navy-900 bg-navy-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Quick 15-Division Selector Strip */}
          <div className="mt-4 border-t border-slate-100 pt-3.5">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectDivision('all')}
                className={`rounded border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedDivisionId === 'all'
                    ? 'border-navy-900 bg-navy-900 text-white'
                    : 'border-slate-300 bg-slate-50 text-navy-900 hover:bg-blue-50'
                }`}
              >
                All 15 Divisions
              </button>
              {MSRTC_REFERENCE_DIVISIONS.map((div) => (
                <button
                  key={div.id}
                  type="button"
                  onClick={() => handleSelectDivision(div.id)}
                  className={`rounded border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    selectedDivisionId === div.id
                      ? 'border-navy-900 bg-navy-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-navy-700 hover:text-navy-900'
                  }`}
                >
                  {div.name.replace(' Division', '')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Data Provenance Policy Notice */}
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-700">
          <Building2
            className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold text-navy-900">
              Data Verification &amp; Source Transparency
            </p>
            <p className="mt-0.5">
              Division names, depot names, and entries marked{' '}
              <strong className="text-emerald-900">Official MSRTC Directory</strong>{' '}
              come from official MSRTC contact directories. Departure timetables are
              independent reference compilations provided to assist passenger journey
              planning; verify live platform availability, cancellations, or seasonal
              changes directly with the bus stand enquiry counter or MSRTC toll-free
              helpline (<span className="font-mono font-semibold">1800 22 1250</span>).
            </p>
          </div>
        </div>

        {/* Division Panels */}
        {visibleDivisions.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-base font-bold text-navy-900">
              No matching timetable or depot entry found
            </p>
            <p className="mt-1 text-sm text-slate-600">
              Try searching a major district hub (e.g. Pune, Kolhapur, Nashik,
              Solapur, Nanded, Amravati, Vaijapur) or switch to &ldquo;All 15
              Divisions&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedDivisionId('all');
                setSectionFilter('all');
              }}
              className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
            >
              Reset Directory Filters
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {visibleDivisions.map((division) => (
              <DivisionPanel
                key={division.id}
                division={division}
                queryLower={queryLower}
                sectionFilter={sectionFilter}
              />
            ))}
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
