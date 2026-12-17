import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  MapPin,
  Navigation,
} from 'lucide-react';
import { RouteProgressStopItem } from '../../types/liveEta';
import { formatTimeOnly } from '../corporation/corporationUi';
import {
  PassengerTranslationKey,
  useOptionalPassengerTranslation,
} from '../../i18n';

interface RouteProgressTimelineProps {
  stops: RouteProgressStopItem[];
  compact?: boolean;
  onConfirmStopArrival?: (stop: RouteProgressStopItem) => void;
  confirmingStopId?: string | null;
}

function getStopStatusKey(
  status: RouteProgressStopItem['status']
): PassengerTranslationKey {
  switch (status) {
    case 'completed':
      return 'timeline.statusCompleted';
    case 'current':
      return 'timeline.statusCurrent';
    case 'delayed':
      return 'timeline.statusDelayed';
    case 'upcoming':
      return 'timeline.statusUpcoming';
  }
}

function getStopStatusTextClass(status: RouteProgressStopItem['status']): string {
  switch (status) {
    case 'completed':
      return 'text-navy-800';
    case 'current':
      return 'text-red-700 font-semibold';
    case 'delayed':
      return 'text-red-700 font-semibold';
    case 'upcoming':
      return 'text-slate-600';
  }
}

export function RouteProgressTimeline({
  stops,
  compact = false,
  onConfirmStopArrival,
  confirmingStopId,
}: RouteProgressTimelineProps) {
  // Uses optional passenger translation hook so Staff Portal views remain English
  // while Passenger Portal views translate dynamically into the selected language.
  const { t, localizeStand } = useOptionalPassengerTranslation();

  if (stops.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
        {t('timeline.empty')}
      </div>
    );
  }

  return (
    <ol className="relative space-y-0" aria-label={t('timeline.ariaLabel')}>
      {stops.map((stop, index) => {
        const isLast = index === stops.length - 1;
        const connectorCompleted =
          stop.status === 'completed' || stop.status === 'current';

        return (
          <li key={stop.routeStopId} className="relative flex gap-3.5 pb-5 last:pb-0">
            {/* Vertical rail & stop node */}
            <div className="relative flex flex-col items-center">
              <div className="z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white">
                {stop.status === 'completed' ? (
                  <CheckCircle2
                    className="h-5 w-5 text-navy-800"
                    aria-hidden="true"
                  />
                ) : stop.status === 'current' ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-navy-900 bg-red-700 text-white">
                    <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                ) : stop.status === 'delayed' ? (
                  <AlertTriangle
                    className="h-5 w-5 text-red-700"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                )}
              </div>

              {!isLast && (
                <div
                  aria-hidden="true"
                  className={`mt-1 w-0.5 flex-1 ${
                    connectorCompleted ? 'bg-navy-800' : 'bg-slate-200'
                  }`}
                />
              )}
            </div>

            {/* Stop details */}
            <div
              className={`min-w-0 flex-1 rounded-lg border px-3.5 py-2.5 ${
                stop.isSelectedBoarding
                  ? 'border-navy-800 bg-blue-50/70'
                  : stop.status === 'current'
                    ? 'border-navy-700 bg-slate-50'
                    : stop.status === 'delayed'
                      ? 'border-red-200 bg-red-50/40'
                      : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 tabular-nums">
                      #{stop.stopSequence}
                    </span>
                    <span className="text-sm font-semibold text-navy-900">
                      {localizeStand(stop.standName)}
                    </span>
                    {stop.isSelectedBoarding && (
                      <span className="inline-flex items-center gap-1 rounded border border-navy-800 bg-navy-900 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        {t('timeline.boardingStand')}
                      </span>
                    )}
                    {stop.isSelectedDestination && (
                      <span className="inline-flex items-center rounded border border-navy-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-navy-900">
                        {t('timeline.destination')}
                      </span>
                    )}
                  </div>
                  {!compact && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      {localizeStand(stop.city)}
                      {typeof stop.distanceFromOriginKm === 'number'
                        ? ` · ${t('timeline.kmFromOrigin', {
                            km: stop.distanceFromOriginKm,
                          })}`
                        : ''}
                      {typeof stop.remainingDistanceKm === 'number' &&
                      stop.remainingDistanceKm > 0
                        ? ` · ${t('timeline.kmRemaining', {
                            km: stop.remainingDistanceKm,
                          })}`
                        : ''}
                    </p>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <span className={`text-xs ${getStopStatusTextClass(stop.status)}`}>
                    {t(getStopStatusKey(stop.status))}
                  </span>
                  {stop.isConfirmedStop && (
                    <p className="text-[11px] text-slate-500">
                      {t('timeline.stopConfirmed')}
                    </p>
                  )}
                </div>
              </div>

              {/* Scheduled vs Expected Times */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                  <span className="text-slate-600">
                    {t('timeline.scheduled')}{' '}
                    <strong className="font-semibold text-slate-900">
                      {formatTimeOnly(stop.scheduledArrivalTime)}
                    </strong>
                  </span>
                  <span className="text-slate-600">
                    {stop.status === 'completed'
                      ? t('timeline.arrived')
                      : t('timeline.expected')}{' '}
                    <strong className="font-semibold text-navy-900">
                      {stop.expectedArrivalTime
                        ? formatTimeOnly(stop.expectedArrivalTime)
                        : t('common.unavailable')}
                    </strong>
                  </span>
                  {stop.delayMinutes !== null && (
                    <span
                      className={
                        stop.delayMinutes > 5
                          ? 'font-semibold text-red-700'
                          : stop.delayMinutes < 0
                            ? 'font-semibold text-emerald-700'
                            : 'font-medium text-slate-700'
                      }
                    >
                      {stop.delayMinutes === 0
                        ? t('timeline.onTime')
                        : stop.delayMinutes > 0
                          ? t('timeline.lateBy', { mins: stop.delayMinutes })
                          : t('timeline.earlyBy', {
                              mins: Math.abs(stop.delayMinutes),
                            })}
                    </span>
                  )}
                </div>

                {onConfirmStopArrival && stop.status !== 'completed' && (
                  <button
                    type="button"
                    disabled={confirmingStopId === stop.routeStopId}
                    onClick={() => onConfirmStopArrival(stop)}
                    className="inline-flex items-center rounded border border-navy-800 bg-white px-2.5 py-1 text-xs font-semibold text-navy-900 transition-colors hover:bg-blue-50 disabled:opacity-50"
                  >
                    {confirmingStopId === stop.routeStopId
                      ? t('timeline.confirming')
                      : t('timeline.confirmArrival')}
                  </button>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
