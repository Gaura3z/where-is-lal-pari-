import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bus,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Clock,
  MapPin,
  Navigation,
  Radio,
  ShieldCheck,
  Ticket,
} from 'lucide-react';
import { DelayStatus, LiveTripEtaEvaluation } from '../../types/liveEta';
import { LIVE_LOCATION_UNAVAILABLE_MESSAGE } from '../../services/liveEtaEngine';
import { RouteProgressTimeline } from '../live/RouteProgressTimeline';
import { formatDateTime, formatTimeOnly } from '../corporation/corporationUi';
import {
  translateDelayMinutesSummary,
  translateDelayStatus,
  usePassengerTranslation,
} from '../../i18n';

interface PassengerLiveTripCardProps {
  evaluation: LiveTripEtaEvaluation;
  defaultExpanded?: boolean;
}

function getDelayStatusBorderClass(status: DelayStatus): string {
  switch (status) {
    case 'ON_TIME':
      return 'border-navy-800 bg-navy-900 text-white';
    case 'AHEAD_OF_SCHEDULE':
      return 'border-emerald-700 bg-emerald-700 text-white';
    case 'DELAYED':
      return 'border-red-700 bg-red-700 text-white';
    case 'CANCELLED':
      return 'border-red-800 bg-red-800 text-white';
    case 'LOCATION_UNAVAILABLE':
    case 'SCHEDULE_UNAVAILABLE':
      return 'border-slate-300 bg-slate-100 text-slate-800';
  }
}

export function PassengerLiveTripCard({
  evaluation,
  defaultExpanded = false,
}: PassengerLiveTripCardProps) {
  const { language, t, localizeStand } = usePassengerTranslation();
  const [timelineExpanded, setTimelineExpanded] =
    useState<boolean>(defaultExpanded);

  const isLiveGps = evaluation.gpsValidation.isValidLive;
  const isVerifiedTimetableOnly =
    !isLiveGps && evaluation.serviceMode === 'verified_timetable';

  const operatingDaysLabel =
    !evaluation.operatingDays || evaluation.operatingDays.length === 0
      ? null
      : evaluation.operatingDays.length === 7
        ? t('live.dailyMonSun')
        : evaluation.operatingDays.join(', ');

  const intermediateStopsCount = Math.max(0, evaluation.routeProgress.length - 2);

  const localizedPublicGpsMessage =
    evaluation.gpsValidation.publicMessage === LIVE_LOCATION_UNAVAILABLE_MESSAGE
      ? t('live.locationTemporarilyUnavailable')
      : evaluation.gpsValidation.publicMessage;

  const localizedCurrentLocation =
    evaluation.currentLocationLabel === LIVE_LOCATION_UNAVAILABLE_MESSAGE
      ? t('live.locationTemporarilyUnavailable')
      : localizeStand(evaluation.currentLocationLabel);

  return (
    <article className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      {/* Top summary band */}
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* Official bus registration number and trip code are NEVER translated */}
            <span className="inline-flex items-center gap-1.5 text-base font-bold text-navy-900 tabular-nums">
              <Bus className="h-4 w-4 text-navy-800" aria-hidden="true" />
              {evaluation.busRegistrationNumber}
            </span>
            {evaluation.busTypeName && (
              <span className="text-xs font-medium text-slate-600">
                · {evaluation.busTypeName}
              </span>
            )}
            <span className="text-xs text-slate-500 font-mono">
              ({evaluation.tripCode})
            </span>
          </div>
          <p className="mt-0.5 text-sm font-semibold text-slate-800">
            {evaluation.serviceName ? `${evaluation.serviceName} · ` : ''}
            {evaluation.routeName}
            {evaluation.depotName ? (
              <span className="font-normal text-slate-500">
                {' '}
                · {evaluation.depotName}
              </span>
            ) : null}
          </p>
          {(operatingDaysLabel || evaluation.isVerifiedTimetable) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              {evaluation.isVerifiedTimetable && (
                <span className="inline-flex items-center gap-1 font-semibold text-navy-800">
                  <ShieldCheck className="h-3.5 w-3.5 text-navy-700" aria-hidden="true" />
                  {t('live.verifiedTimetable')}
                  {evaluation.timetableCode ? (
                    <span className="font-mono font-normal text-slate-500">
                      ({evaluation.timetableCode})
                    </span>
                  ) : null}
                </span>
              )}
              {operatingDaysLabel && (
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <CalendarDays className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  {t('live.operates')}{' '}
                  <strong className="font-semibold text-slate-800">
                    {operatingDaysLabel}
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isLiveGps ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900">
              <Radio className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              {t('live.badgeLiveGps')}
            </span>
          ) : isVerifiedTimetableOnly ? (
            <span className="inline-flex items-center gap-1.5 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-navy-900">
              <CalendarDays className="h-3.5 w-3.5 text-navy-800" aria-hidden="true" />
              {t('live.badgeTimetableOnly')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
              <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              {t('live.badgeScheduledNoGps')}
            </span>
          )}
          <span
            className={`inline-flex items-center rounded border px-2.5 py-1 text-xs font-bold tracking-wide ${getDelayStatusBorderClass(
              evaluation.delayStatus
            )}`}
          >
            {translateDelayStatus(language, evaluation.delayStatus)}
          </span>
        </div>
      </div>

      {/* Warning banner for cancelled, route deviation, or GPS unavailability */}
      {(evaluation.warnings.length > 0 || !isLiveGps) && (
        <div
          className={`flex items-start gap-2.5 border-b px-5 py-3 text-xs ${
            evaluation.delayStatus === 'CANCELLED' ||
            evaluation.gpsValidation.isRouteDeviated
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-blue-200 bg-blue-50 text-navy-900'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            {!isLiveGps && (
              <p className="font-semibold">{localizedPublicGpsMessage}</p>
            )}
            {evaluation.warnings.map((warning) => (
              <p key={warning}>
                {warning === LIVE_LOCATION_UNAVAILABLE_MESSAGE
                  ? t('live.locationTemporarilyUnavailable')
                  : warning}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Required Passenger ETA Data Grid */}
      <div className="grid grid-cols-1 gap-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('live.selectedBoardingStand')}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-navy-900">
            <MapPin className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
            <span>
              {evaluation.selectedBoardingStandName
                ? localizeStand(evaluation.selectedBoardingStandName)
                : t('live.originStand')}
            </span>
          </p>
          {evaluation.selectedDestinationStandName && (
            <p className="mt-0.5 text-xs text-slate-500">
              {t('live.destination', {
                stand: localizeStand(evaluation.selectedDestinationStandName),
              })}
            </p>
          )}
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('live.currentBusLocation')}
          </p>
          <p className="mt-1 flex items-start gap-1.5 text-sm font-semibold text-slate-900">
            <Navigation
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                isLiveGps ? 'text-navy-800' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>{localizedCurrentLocation}</span>
          </p>
          {typeof evaluation.remainingDistanceToBoardingKm === 'number' &&
            evaluation.remainingDistanceToBoardingKm > 0 &&
            isLiveGps && (
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {t('live.kmAway', {
                  km: evaluation.remainingDistanceToBoardingKm,
                })}
              </p>
            )}
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('live.estimatedDelay')}
          </p>
          <p
            className={`mt-1 text-sm font-bold tabular-nums ${
              evaluation.delayStatus === 'DELAYED' ||
              evaluation.delayStatus === 'CANCELLED'
                ? 'text-red-700'
                : evaluation.delayStatus === 'AHEAD_OF_SCHEDULE'
                  ? 'text-emerald-700'
                  : 'text-navy-900'
            }`}
          >
            {translateDelayMinutesSummary(
              language,
              evaluation.estimatedDelayMinutes,
              evaluation.delayStatus
            )}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('live.scheduledDepArr')}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-base font-bold text-slate-900 tabular-nums">
            <Clock className="h-4 w-4 text-slate-400" aria-hidden="true" />
            {evaluation.scheduledBoardingArrivalTime
              ? formatTimeOnly(evaluation.scheduledBoardingArrivalTime)
              : evaluation.scheduledDepartureTime
                ? formatTimeOnly(evaluation.scheduledDepartureTime)
                : t('common.unavailable')}
            {evaluation.scheduledDestinationArrivalTime && (
              <span className="text-xs font-semibold text-slate-500">
                → {formatTimeOnly(evaluation.scheduledDestinationArrivalTime)}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {t('live.boardingDestScheduled')}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('live.expectedArrivalEta')}
          </p>
          <p className="mt-1 text-base font-bold text-navy-900 tabular-nums">
            {evaluation.expectedBoardingArrivalTime
              ? formatTimeOnly(evaluation.expectedBoardingArrivalTime)
              : t('common.unavailable')}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t('live.lastGpsUpdate')}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-800 tabular-nums">
            <Radio
              className={`h-4 w-4 shrink-0 ${
                isLiveGps ? 'text-emerald-700' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>
              {evaluation.lastGpsUpdateTime
                ? formatDateTime(evaluation.lastGpsUpdateTime)
                : t('live.noGpsReceived')}
            </span>
          </p>
        </div>
      </div>

      {/* Route progress toggle & vertical timeline */}
      <div className="border-t border-slate-200 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-medium text-slate-600 tabular-nums">
            {t('live.routeProgressSummary', {
              total: evaluation.routeProgress.length,
            })}
            {intermediateStopsCount > 0
              ? t('live.intermediateCount', { count: intermediateStopsCount })
              : ''}{' '}
            ·{' '}
            {isLiveGps
              ? t('live.journeyProgressPct', {
                  pct: evaluation.completionPercentage,
                })
              : t('live.scheduledStopsView')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {evaluation.serviceMode !== 'verified_timetable' &&
              (evaluation.tripStatus === 'scheduled' ||
                evaluation.tripStatus === 'boarding') && (
                <Link
                  to={`/book?from=${encodeURIComponent(
                    evaluation.selectedBoardingStandName ?? ''
                  )}&to=${encodeURIComponent(
                    evaluation.selectedDestinationStandName ?? ''
                  )}&date=${encodeURIComponent(
                    evaluation.scheduledDepartureTime
                      ? evaluation.scheduledDepartureTime.slice(0, 10)
                      : ''
                  )}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
                >
                  <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('live.bookSeats')}
                </Link>
              )}
            <button
              type="button"
              onClick={() => setTimelineExpanded((prev) => !prev)}
              aria-expanded={timelineExpanded}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50"
            >
              {timelineExpanded ? (
                <>
                  {t('live.hideRouteProgress')}
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </>
              ) : (
                <>
                  {t('live.viewRouteProgress')}
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>

        {timelineExpanded && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <RouteProgressTimeline stops={evaluation.routeProgress} />
          </div>
        )}
      </div>
    </article>
  );
}
