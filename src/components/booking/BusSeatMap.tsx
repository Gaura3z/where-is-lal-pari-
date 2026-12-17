import { useEffect, useMemo, useState } from 'react';
import { Clock, Info, Lock, ShieldCheck } from 'lucide-react';
import {
  BusSeatConfigurationSpec,
  SeatCellDefinition,
  SeatOccupancyStatus,
} from '../../types/booking';
import { usePassengerTranslation } from '../../i18n';

interface BusSeatMapProps {
  seatConfig: BusSeatConfigurationSpec;
  bookedSeats: string[];
  lockedByOtherSeats: string[];
  lockedByMeSeats: string[];
  selectedSeats: string[];
  maxSelectableSeats?: number;
  lockExpiresAt: string | null;
  farePerSeatInr: number | null;
  reservationFeePerSeatInr: number | null;
  fareVerified: boolean;
  onToggleSeat: (seatNumber: string) => void;
  onLockExpired?: () => void;
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function BusSeatMap({
  seatConfig,
  bookedSeats,
  lockedByOtherSeats,
  lockedByMeSeats,
  selectedSeats,
  maxSelectableSeats = 6,
  lockExpiresAt,
  farePerSeatInr,
  reservationFeePerSeatInr,
  fareVerified,
  onToggleSeat,
  onLockExpired,
}: BusSeatMapProps) {
  const { t } = usePassengerTranslation();

  const [remainingMs, setRemainingMs] = useState<number>(() =>
    lockExpiresAt ? Math.max(0, Date.parse(lockExpiresAt) - Date.now()) : 0
  );

  useEffect(() => {
    if (!lockExpiresAt) {
      setRemainingMs(0);
      return;
    }

    const expiresMs = Date.parse(lockExpiresAt);
    if (!Number.isFinite(expiresMs)) {
      setRemainingMs(0);
      return;
    }

    const tick = () => {
      const diff = expiresMs - Date.now();
      if (diff <= 0) {
        setRemainingMs(0);
        onLockExpired?.();
      } else {
        setRemainingMs(diff);
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [lockExpiresAt, onLockExpired]);

  const bookedSet = useMemo(() => new Set(bookedSeats), [bookedSeats]);
  const lockedByOtherSet = useMemo(
    () => new Set(lockedByOtherSeats),
    [lockedByOtherSeats]
  );
  const lockedByMeSet = useMemo(() => new Set(lockedByMeSeats), [lockedByMeSeats]);
  const selectedSet = useMemo(() => new Set(selectedSeats), [selectedSeats]);

  // Group cells by row number preserving left / right / rear sides
  const groupedRows = useMemo(() => {
    const rowMap = new Map<number, SeatCellDefinition[]>();
    for (const seat of seatConfig.seats) {
      const existing = rowMap.get(seat.row) ?? [];
      existing.push(seat);
      rowMap.set(seat.row, existing);
    }

    return Array.from(rowMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([rowNumber, rowSeats]) => {
        const sorted = [...rowSeats].sort((a, b) => a.column - b.column);
        const isRearRow = sorted.every((s) => s.side === 'rear');
        const leftSeats = sorted.filter((s) => s.side === 'left');
        const rightSeats = sorted.filter((s) => s.side === 'right');
        return {
          rowNumber,
          isRearRow,
          allSeats: sorted,
          leftSeats,
          rightSeats,
        };
      });
  }, [seatConfig.seats]);

  const getSeatStatus = (seatNumber: string): SeatOccupancyStatus => {
    if (bookedSet.has(seatNumber)) return 'booked';
    if (lockedByOtherSet.has(seatNumber)) return 'locked_by_other';
    if (selectedSet.has(seatNumber)) return 'selected';
    return 'available';
  };

  const availableCount = useMemo(() => {
    let count = 0;
    for (const seat of seatConfig.seats) {
      if (!bookedSet.has(seat.seatNumber) && !lockedByOtherSet.has(seat.seatNumber)) {
        count += 1;
      }
    }
    return count;
  }, [seatConfig.seats, bookedSet, lockedByOtherSet]);

  const estimatedTotalInr = useMemo(() => {
    if (!fareVerified || typeof farePerSeatInr !== 'number') {
      return null;
    }
    const resFee =
      typeof reservationFeePerSeatInr === 'number' ? reservationFeePerSeatInr : 0;
    return Math.round(selectedSeats.length * (farePerSeatInr + resFee) * 100) / 100;
  }, [fareVerified, farePerSeatInr, reservationFeePerSeatInr, selectedSeats.length]);

  const renderSeatButton = (seat: SeatCellDefinition) => {
    const status = getSeatStatus(seat.seatNumber);
    const isLockedByMe = lockedByMeSet.has(seat.seatNumber);
    const isDisabled = status === 'booked' || status === 'locked_by_other';
    const isAtMaxLimit =
      status === 'available' && selectedSeats.length >= maxSelectableSeats;
    const isSleeper =
      seat.seatType === 'sleeper_lower' || seat.seatType === 'sleeper_upper';

    let styleClass =
      'border-slate-300 bg-white text-navy-900 hover:border-navy-800 hover:bg-blue-50';
    let statusLabel = t('seatMap.statusAvailable');

    if (status === 'booked') {
      styleClass =
        'border-slate-200 bg-slate-200 text-slate-500 cursor-not-allowed';
      statusLabel = t('seatMap.statusBooked');
    } else if (status === 'locked_by_other') {
      styleClass =
        'border-amber-400 bg-amber-50 text-amber-800 cursor-not-allowed';
      statusLabel = t('seatMap.statusLockedOther');
    } else if (status === 'selected') {
      styleClass =
        'border-navy-900 bg-navy-900 text-white shadow-xs hover:bg-navy-800';
      statusLabel = isLockedByMe
        ? t('seatMap.statusSelectedLocked')
        : t('seatMap.statusSelected');
    } else if (isAtMaxLimit) {
      styleClass =
        'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed';
      statusLabel = t('booking.maxSeatsError');
    }

    const ariaLabel = t('seatMap.seatAria', {
      seat: seat.seatNumber,
      status: statusLabel,
    });

    return (
      <button
        key={seat.seatNumber}
        type="button"
        disabled={isDisabled || isAtMaxLimit}
        onClick={() => onToggleSeat(seat.seatNumber)}
        aria-pressed={status === 'selected'}
        aria-label={ariaLabel}
        title={ariaLabel}
        className={`relative flex flex-col items-center justify-center rounded-md border font-semibold transition-colors tabular-nums ${
          isSleeper ? 'h-14 w-12 text-xs' : 'h-11 w-11 text-xs'
        } ${styleClass}`}
      >
        <span>{seat.seatNumber}</span>
        {status === 'locked_by_other' && (
          <Lock className="mt-0.5 h-3 w-3 text-amber-700" aria-hidden="true" />
        )}
        {seat.isWindow && status !== 'locked_by_other' && (
          <span
            className={`text-[9px] font-medium leading-none ${
              status === 'selected' ? 'text-blue-200' : 'text-slate-400'
            }`}
          >
            W
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Coach layout frame */}
      <div className="lg:col-span-7">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-bold text-navy-900">
                {seatConfig.configName}
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                {t('seatMap.layoutSummary', {
                  pattern: seatConfig.layoutPattern.replace('_', ' ').toUpperCase(),
                  total: seatConfig.totalSeats,
                  available: availableCount,
                })}
              </p>
            </div>
            {seatConfig.isVerifiedConfig ? (
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                {t('seatMap.verifiedLayout')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
                {t('seatMap.derivedLayout')}
              </span>
            )}
          </div>

          {/* Seat status legend */}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-100 pb-4 text-xs text-slate-700">
            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-4 w-4 rounded border border-slate-300 bg-white" />
              {t('seatMap.legendAvailable')}
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-4 w-4 rounded border border-navy-900 bg-navy-900" />
              {t('seatMap.legendSelected')}
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-4 w-4 rounded border border-slate-200 bg-slate-200" />
              {t('seatMap.legendBooked')}
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-4 w-4 rounded border border-amber-400 bg-amber-50" />
              {t('seatMap.legendHeld')}
            </span>
          </div>

          {/* Bus interior cabin */}
          <div className="mt-5 overflow-x-auto">
            <div className="mx-auto w-fit min-w-[270px] rounded-xl border-2 border-slate-300 bg-slate-50/70 p-4">
              {/* Front of bus: Door (left) & Driver Cabin (right) */}
              <div className="mb-4 flex items-center justify-between gap-2 border-b border-dashed border-slate-300 pb-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <span className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-600">
                  {t('seatMap.entryDoor')}
                </span>
                <span className="rounded border border-navy-200 bg-blue-50 px-2.5 py-1 text-navy-900">
                  {t('seatMap.driverCabin')}
                </span>
              </div>

              {/* Seat rows */}
              <div className="space-y-2.5">
                {groupedRows.map((row) =>
                  row.isRearRow ? (
                    <div
                      key={row.rowNumber}
                      className="mt-3 flex items-center justify-center gap-1.5 border-t border-dashed border-slate-300 pt-3"
                    >
                      {row.allSeats.map((seat) => renderSeatButton(seat))}
                    </div>
                  ) : (
                    <div
                      key={row.rowNumber}
                      className="flex items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-1.5">
                        {row.leftSeats.map((seat) => renderSeatButton(seat))}
                      </div>
                      <div
                        className="w-6 shrink-0 text-center text-[10px] font-medium text-slate-400 select-none"
                        aria-hidden="true"
                      >
                        R{row.rowNumber}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {row.rightSeats.map((seat) => renderSeatButton(seat))}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>

          <p className="mt-3 text-center text-xs text-slate-500">
            {t('seatMap.windowNote', { max: maxSelectableSeats })}
          </p>
        </div>
      </div>

      {/* Live Selection & Lock Summary */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h4 className="text-sm font-bold uppercase tracking-wide text-navy-900">
            {t('seatMap.summaryHeading')}
          </h4>

          {lockExpiresAt && remainingMs > 0 && (
            <div
              role="status"
              className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-navy-900"
            >
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Clock className="h-4 w-4 text-navy-800" aria-hidden="true" />
                {t('seatMap.holdActive')}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-navy-900">
                {formatCountdown(remainingMs)}
              </span>
            </div>
          )}

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-600">{t('seatMap.selectedSeatsLabel')}</dt>
              <dd className="font-bold text-navy-900 tabular-nums">
                {selectedSeats.length > 0
                  ? selectedSeats.join(', ')
                  : t('seatMap.noneSelected')}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-600">{t('seatMap.seatCountLabel')}</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {selectedSeats.length} / {maxSelectableSeats}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-600">{t('seatMap.baseFarePerSeat')}</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {fareVerified && typeof farePerSeatInr === 'number'
                  ? `₹${farePerSeatInr.toFixed(2)}`
                  : t('booking.fareNotVerified')}
              </dd>
            </div>
            {fareVerified &&
              typeof reservationFeePerSeatInr === 'number' &&
              reservationFeePerSeatInr > 0 && (
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
                  <dt className="text-slate-600">
                    {t('seatMap.reservationFeePerSeat')}
                  </dt>
                  <dd className="font-semibold text-slate-900 tabular-nums">
                    ₹{reservationFeePerSeatInr.toFixed(2)}
                  </dd>
                </div>
              )}
            <div className="flex items-center justify-between gap-3 pt-1">
              <dt className="font-semibold text-navy-900">
                {t('seatMap.estimatedTotal')}
              </dt>
              <dd className="text-base font-bold text-navy-900 tabular-nums">
                {estimatedTotalInr !== null
                  ? `₹${estimatedTotalInr.toFixed(2)}`
                  : t('seatMap.verifiedFareUnavailable')}
              </dd>
            </div>
          </dl>

          {!fareVerified && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
              <p>{t('seatMap.unverifiedFareNotice')}</p>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
          <p className="font-semibold text-navy-900">
            {t('seatMap.doubleBookingTitle')}
          </p>
          <p className="mt-1">{t('seatMap.doubleBookingDesc')}</p>
        </div>
      </div>
    </div>
  );
}
