import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Info,
  MapPin,
  Phone,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { ReferenceTimetableMatch } from '../../types/referenceTimetable';
import { extractPrimaryTelHref } from '../../services/referenceTimetableService';

interface ReferenceTimetableResultsProps {
  matches: ReferenceTimetableMatch[];
  fromStand: string;
  toStand: string;
}

const DEFAULT_VISIBLE_TIMES = 14;

function ReferenceMatchCard({ match }: { match: ReferenceTimetableMatch }) {
  const [showAllTimes, setShowAllTimes] = useState(false);

  const hasExtraTimes = match.departureTimes.length > DEFAULT_VISIBLE_TIMES;
  const visibleTimes = showAllTimes
    ? match.departureTimes
    : match.departureTimes.slice(0, DEFAULT_VISIBLE_TIMES);

  const primaryPhone = match.enquiryPhones[0];
  const primaryTelHref = primaryPhone ? extractPrimaryTelHref(primaryPhone) : null;

  return (
    <article className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <span className="border border-slate-300 bg-slate-50 px-2 py-0.5 text-navy-900">
              {match.divisionName}
            </span>
            <span className="border border-blue-200 bg-blue-50 px-2 py-0.5 text-navy-800">
              {match.serviceType}
            </span>
            {match.matchType === 'via_destination' && (
              <span className="border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">
                Stops via {match.viaStops.join(', ')}
              </span>
            )}
            {match.matchType === 'via_origin' && (
              <span className="border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">
                Boarding En-Route
              </span>
            )}
          </div>

          <h4 className="mt-2 flex flex-wrap items-center gap-2 text-base font-bold text-navy-900">
            <span>{match.originStand}</span>
            <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span>{match.destination}</span>
          </h4>

          {match.viaStops.length > 0 && (
            <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-600">
              <MapPin
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400"
                aria-hidden="true"
              />
              <span>
                <strong className="font-semibold text-slate-700">Via:</strong>{' '}
                {match.viaStops.join(' → ')}
              </span>
            </p>
          )}
        </div>

        {primaryPhone && (
          <div className="shrink-0 text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Depot Enquiry
            </p>
            {primaryTelHref ? (
              <a
                href={primaryTelHref}
                className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-semibold text-navy-800 tabular-nums hover:underline"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {primaryPhone}
              </a>
            ) : (
              <p className="mt-0.5 text-sm font-semibold text-navy-800 tabular-nums">
                {primaryPhone}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Departure Times */}
      <div className="mt-4 border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Clock className="h-3.5 w-3.5 text-navy-800" aria-hidden="true" />
            Scheduled Departures ({match.departureTimes.length})
          </p>
          {match.frequencyNote && (
            <span className="text-xs font-medium text-slate-600">
              {match.frequencyNote}
            </span>
          )}
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          {visibleTimes.map((time, index) => (
            <span
              key={`${time}-${index}`}
              className="rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs font-semibold text-navy-900 tabular-nums"
            >
              {time}
            </span>
          ))}
        </div>

        {hasExtraTimes && (
          <button
            type="button"
            onClick={() => setShowAllTimes((prev) => !prev)}
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-navy-800 hover:underline"
          >
            {showAllTimes ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                Show fewer departures
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                Show all {match.departureTimes.length} departures
              </>
            )}
          </button>
        )}

        {match.note && (
          <p className="mt-2 text-xs text-slate-600">{match.note}</p>
        )}
      </div>
    </article>
  );
}

export function ReferenceTimetableResults({
  matches,
  fromStand,
  toStand,
}: ReferenceTimetableResultsProps) {
  const [showAllMatches, setShowAllMatches] = useState(false);

  if (matches.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3.5 text-xs text-slate-700">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p>
            No matching entry found in the 15-division Maharashtra reference timetable
            for <strong className="text-navy-900">{fromStand}</strong> →{' '}
            <strong className="text-navy-900">{toStand}</strong>. Some divisions
            (such as Sangli) list depot contacts only.
          </p>
          <Link
            to="/timetables"
            className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-navy-800 hover:underline whitespace-nowrap"
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Browse 15-Division Directory
          </Link>
        </div>
      </div>
    );
  }

  const displayedMatches = showAllMatches ? matches : matches.slice(0, 6);

  return (
    <section
      aria-label="Maharashtra MSRTC Reference Timetable Results"
      className="space-y-3 border-t border-slate-200 pt-5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-navy-900">
            Maharashtra Reference Timetable ({matches.length}{' '}
            {matches.length === 1 ? 'service listing' : 'service listings'})
          </h3>
          <p className="text-xs text-slate-600">
            {fromStand} → {toStand} · Compiled from 15-division MSRTC bus stand
            schedules
          </p>
        </div>
        <Link
          to={`/timetables?q=${encodeURIComponent(toStand)}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-800 hover:underline whitespace-nowrap shrink-0"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          Open Full 15-Division Timetable Directory
        </Link>
      </div>

      {/* Honest Data Provenance Banner */}
      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-slate-700">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
        <p>
          <strong className="font-semibold text-navy-900">
            Reference Schedule — Confirm at Depot:
          </strong>{' '}
          Timings below are compiled from division-wise ST stand schedules for route
          planning and do not represent live GPS tracking or real-time seat
          availability. Confirm departure platform with depot enquiry or toll-free{' '}
          <a
            href="tel:1800221250"
            className="font-semibold text-navy-900 tabular-nums hover:underline"
          >
            1800 22 1250
          </a>
          .
        </p>
      </div>

      <div className="space-y-3">
        {displayedMatches.map((match) => (
          <ReferenceMatchCard key={match.matchId} match={match} />
        ))}
      </div>

      {matches.length > 6 && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowAllMatches((prev) => !prev)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            {showAllMatches
              ? 'Show top 6 reference listings'
              : `Show all ${matches.length} matching reference listings`}
          </button>
        </div>
      )}
    </section>
  );
}
