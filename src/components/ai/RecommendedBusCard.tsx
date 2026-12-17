import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock,
  GitBranch,
  MapPin,
  Radio,
  Sparkles,
  Ticket,
} from 'lucide-react';
import type {
  AlternativeBusSuggestion,
  ConnectingJourneyOption,
  RecommendedBusOption,
} from '../../types/aiRecommendation';
import { formatTimeOnly } from '../corporation/corporationUi';
import { formatDurationMinutes } from '../../services/seatLayoutEngine';
import { translateDelayStatus, usePassengerTranslation } from '../../i18n';

function buildBookingLink(fromStand: string, toStand: string, journeyDate: string): string {
  const params = new URLSearchParams({
    from: fromStand,
    to: toStand,
    date: journeyDate,
  });
  return `/book?${params.toString()}`;
}

export function RecommendedBusCard({
  option,
  isTopPick,
}: {
  option: RecommendedBusOption;
  isTopPick: boolean;
}) {
  const { language, t, localizeStand } = usePassengerTranslation();
  const { service } = option;
  const bookingUrl = buildBookingLink(
    service.boardingStandName,
    service.droppingStandName,
    service.journeyDate
  );

  const formattedDuration =
    typeof service.durationMinutes === 'number' && service.durationMinutes > 0
      ? formatDurationMinutes(service.durationMinutes)
      : t('booking.durationUnavailable');

  return (
    <article
      className={`rounded-xl border bg-white p-5 transition-colors ${
        isTopPick
          ? 'border-navy-800 ring-1 ring-navy-800/15'
          : 'border-slate-200 hover:border-navy-300'
      }`}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1 space-y-2.5">
          {/* Rank & Bus Identifier Row */}
          <div className="flex flex-wrap items-center gap-2">
            {isTopPick ? (
              <span className="inline-flex items-center gap-1 rounded bg-navy-900 px-2.5 py-0.5 text-xs font-bold text-white">
                <Sparkles className="h-3.5 w-3.5 text-blue-200" aria-hidden="true" />
                {t('ai.topPickBadge')}
              </span>
            ) : (
              <span className="inline-flex items-center rounded border border-navy-200 bg-blue-50 px-2 py-0.5 text-xs font-bold text-navy-900 tabular-nums">
                {t('ai.rankBadge', { rank: option.rank })}
              </span>
            )}

            <span className="inline-flex items-center gap-1.5 text-base font-bold text-navy-900 tabular-nums">
              <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
              {service.busRegistrationNumber ?? t('booking.busAssignmentPending')}
            </span>

            {service.busTypeName && (
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700">
                {service.busTypeName}
              </span>
            )}

            <span className="font-mono text-xs text-slate-500">{service.tripCode}</span>

            {service.isLiveGpsActive && (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                <Radio className="h-3 w-3" aria-hidden="true" />
                {translateDelayStatus(language, service.delayStatus)}
              </span>
            )}

            {option.isSignificantlyDelayed && (
              <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-800">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                {service.estimatedDelayMinutes
                  ? `+${service.estimatedDelayMinutes} min`
                  : translateDelayStatus(language, 'DELAYED')}
              </span>
            )}
          </div>

          {/* Route & Depot */}
          <p className="text-sm font-semibold text-slate-800">
            {service.serviceName ? `${service.serviceName} · ` : ''}
            {service.routeName}{' '}
            <span className="font-normal text-slate-500">· {service.depotName}</span>
          </p>

          {/* Timings & Stands */}
          <div className="grid grid-cols-1 gap-2.5 pt-0.5 text-xs text-slate-600 sm:grid-cols-3">
            <div>
              <span className="block text-[11px] uppercase text-slate-500">
                {t('booking.depArrLabel')}
              </span>
              <strong className="font-bold text-slate-900 tabular-nums">
                {formatTimeOnly(service.scheduledDeparture)} →{' '}
                {formatTimeOnly(service.expectedArrival ?? service.scheduledArrival)}
              </strong>
              <span className="ml-1.5 text-slate-500">({formattedDuration})</span>
            </div>

            <div>
              <span className="block text-[11px] uppercase text-slate-500">
                {t('booking.boardingStandLabel')}
              </span>
              <strong className="font-semibold text-navy-900">
                {localizeStand(service.boardingStandName)}
              </strong>
            </div>

            <div>
              <span className="block text-[11px] uppercase text-slate-500">
                {t('booking.droppingStandLabel')}
              </span>
              <strong className="font-semibold text-navy-900">
                {localizeStand(service.droppingStandName)}
              </strong>
            </div>
          </div>

          {/* Grounded Recommendation Explanation */}
          <div className="rounded-lg border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-navy-900">
            <span className="font-semibold">{option.explanation}</span>
            <span className="ml-2 text-[11px] text-slate-500 tabular-nums">
              ({t('ai.scoreLabel', { score: option.score.toFixed(1) })})
            </span>
          </div>
        </div>

        {/* Right Column: Fare, Seats, Book CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 lg:w-60 lg:flex-col lg:items-end lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
          <div className="text-left lg:text-right">
            <p className="text-xs font-medium text-slate-500">
              {t('booking.verifiedFareLabel')}
            </p>
            <p className="text-lg font-bold text-navy-900 tabular-nums">
              {service.fareVerified && typeof service.baseFareInr === 'number'
                ? `₹${service.baseFareInr.toFixed(2)}`
                : t('booking.fareNotVerified')}
            </p>
            <p className="mt-0.5 text-xs font-semibold tabular-nums">
              {service.serviceMode === 'verified_timetable' ? (
                <span className="text-amber-800">{t('booking.timetableOnlyAwaiting')}</span>
              ) : typeof service.availableSeats === 'number' ? (
                <span
                  className={
                    service.availableSeats > 0 ? 'text-emerald-800' : 'text-red-700'
                  }
                >
                  {t('booking.seatsAvailableOf', {
                    available: service.availableSeats,
                    total: service.totalSeats ?? service.availableSeats,
                  })}
                </span>
              ) : (
                <span className="text-slate-500">{t('booking.capacityUnavailable')}</span>
              )}
            </p>
          </div>

          <Link
            to={bookingUrl}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
          >
            <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
            {service.serviceMode === 'daily_trip' && service.isBookable
              ? t('ai.bookRecommendedBtn')
              : t('ai.viewOnBookingBtn')}
          </Link>
        </div>
      </div>
    </article>
  );
}

export function AlternativeBusCard({
  alternative,
}: {
  alternative: AlternativeBusSuggestion;
}) {
  const { t, localizeStand } = usePassengerTranslation();
  const { service } = alternative;
  const bookingUrl = buildBookingLink(
    service.boardingStandName,
    service.droppingStandName,
    service.journeyDate
  );

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-navy-300">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-sm font-bold text-navy-900 tabular-nums">
              <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
              {service.busRegistrationNumber ?? service.tripCode}
            </span>
            {service.busTypeName && (
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                {service.busTypeName}
              </span>
            )}
            <span className="text-xs font-semibold text-slate-700 tabular-nums">
              {formatTimeOnly(service.scheduledDeparture)} →{' '}
              {formatTimeOnly(alternative.expectedArrival)}
            </span>
            {typeof alternative.availableSeats === 'number' && (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 tabular-nums">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                {t('booking.seatsAvailableOf', {
                  available: alternative.availableSeats,
                  total: service.totalSeats ?? alternative.availableSeats,
                })}
              </span>
            )}
          </div>

          <p className="text-xs text-slate-600">
            {localizeStand(service.boardingStandName)} →{' '}
            {localizeStand(service.droppingStandName)} · {service.routeName}
          </p>
          <p className="text-xs leading-relaxed text-navy-900">{alternative.explanation}</p>
        </div>

        <Link
          to={bookingUrl}
          className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-navy-900 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 sm:self-center"
        >
          {t('ai.bookRecommendedBtn')}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

export function ConnectingJourneyCard({
  journey,
}: {
  journey: ConnectingJourneyOption;
}) {
  const { t, localizeStand } = usePassengerTranslation();
  const leg1BookUrl = buildBookingLink(
    journey.firstLeg.fromStandName,
    journey.firstLeg.toStandName,
    journey.firstLeg.service.journeyDate
  );
  const leg2BookUrl = buildBookingLink(
    journey.secondLeg.fromStandName,
    journey.secondLeg.toStandName,
    journey.secondLeg.service.journeyDate
  );

  return (
    <article className="rounded-xl border border-blue-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded bg-blue-50 px-2.5 py-1 text-xs font-bold text-navy-900 border border-blue-200">
            <GitBranch className="h-3.5 w-3.5 text-navy-800" aria-hidden="true" />
            {t('ai.transferAtLabel', { stand: localizeStand(journey.transferStandName) })}
          </span>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 tabular-nums">
            <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            {t('ai.layoverLabel', { minutes: journey.layoverMinutes })}
          </span>
          <span className="text-xs font-semibold text-navy-900 tabular-nums">
            · {t('ai.totalJourneyLabel', { minutes: journey.totalTravelMinutes })}
          </span>
        </div>

        {journey.bothFaresVerified && typeof journey.combinedFareInr === 'number' && (
          <span className="text-sm font-bold text-navy-900 tabular-nums">
            ₹{journey.combinedFareInr.toFixed(2)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Leg 1 */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-navy-800">
              {t('ai.leg1Label')}
            </span>
            <span className="font-mono text-xs font-semibold text-slate-700">
              {journey.firstLeg.service.busRegistrationNumber ??
                journey.firstLeg.service.tripCode}
            </span>
          </div>
          <p className="flex items-center gap-1 text-xs font-semibold text-navy-900">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            {localizeStand(journey.firstLeg.fromStandName)} →{' '}
            {localizeStand(journey.firstLeg.toStandName)}
          </p>
          <p className="text-xs font-bold text-slate-800 tabular-nums">
            {formatTimeOnly(journey.firstLeg.departureTime)} →{' '}
            {formatTimeOnly(journey.firstLeg.arrivalTime)}
          </p>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] font-semibold text-emerald-800 tabular-nums">
              {typeof journey.firstLeg.availableSeats === 'number'
                ? t('booking.seatsAvailableOf', {
                    available: journey.firstLeg.availableSeats,
                    total:
                      journey.firstLeg.service.totalSeats ??
                      journey.firstLeg.availableSeats,
                  })
                : t('booking.capacityUnavailable')}
            </span>
            <Link
              to={leg1BookUrl}
              className="text-xs font-semibold text-navy-900 underline hover:text-navy-700"
            >
              {t('ai.bookRecommendedBtn')}
            </Link>
          </div>
        </div>

        {/* Leg 2 */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-navy-800">
              {t('ai.leg2Label')}
            </span>
            <span className="font-mono text-xs font-semibold text-slate-700">
              {journey.secondLeg.service.busRegistrationNumber ??
                journey.secondLeg.service.tripCode}
            </span>
          </div>
          <p className="flex items-center gap-1 text-xs font-semibold text-navy-900">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
            {localizeStand(journey.secondLeg.fromStandName)} →{' '}
            {localizeStand(journey.secondLeg.toStandName)}
          </p>
          <p className="text-xs font-bold text-slate-800 tabular-nums">
            {formatTimeOnly(journey.secondLeg.departureTime)} →{' '}
            {formatTimeOnly(journey.secondLeg.arrivalTime)}
          </p>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] font-semibold text-emerald-800 tabular-nums">
              {typeof journey.secondLeg.availableSeats === 'number'
                ? t('booking.seatsAvailableOf', {
                    available: journey.secondLeg.availableSeats,
                    total:
                      journey.secondLeg.service.totalSeats ??
                      journey.secondLeg.availableSeats,
                  })
                : t('booking.capacityUnavailable')}
            </span>
            <Link
              to={leg2BookUrl}
              className="text-xs font-semibold text-navy-900 underline hover:text-navy-700"
            >
              {t('ai.bookRecommendedBtn')}
            </Link>
          </div>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-slate-700">{journey.explanation}</p>
    </article>
  );
}
