import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  Calendar,
  CheckCircle2,
  MapPin,
  Printer,
  QrCode,
  Radio,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import { PassengerBookingRecord } from '../../types/booking';
import { formatDateTime, formatTimeOnly } from '../corporation/corporationUi';
import {
  translateBookingStatus,
  translateGender,
  translatePassengerStatus,
  translatePaymentStatus,
  usePassengerTranslation,
} from '../../i18n';

interface DigitalTicketCardProps {
  booking: PassengerBookingRecord;
  onTrackLiveBus?: (booking: PassengerBookingRecord) => void;
  showPrintButton?: boolean;
}

function getBookingStatusStyle(status: PassengerBookingRecord['bookingStatus']) {
  switch (status) {
    case 'confirmed':
      return {
        className: 'border-emerald-200 bg-emerald-50 text-emerald-900',
        Icon: CheckCircle2,
      };
    case 'cancelled':
      return {
        className: 'border-red-200 bg-red-50 text-red-800',
        Icon: XCircle,
      };
    case 'completed':
      return {
        className: 'border-navy-200 bg-blue-50 text-navy-900',
        Icon: CheckCircle2,
      };
    case 'pending_payment':
      return {
        className: 'border-amber-300 bg-amber-50 text-amber-900',
        Icon: AlertTriangle,
      };
    case 'expired':
      return {
        className: 'border-slate-300 bg-slate-100 text-slate-700',
        Icon: XCircle,
      };
  }
}

export function DigitalTicketCard({
  booking,
  onTrackLiveBus,
  showPrintButton = true,
}: DigitalTicketCardProps) {
  const { language, t, localizeStand } = usePassengerTranslation();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setQrFailed(false);

    // QR code contains ONLY the opaque HMAC-signed verification reference
    // (`booking.qrPayload`), strictly zero personal passenger details, and is
    // NEVER mutated by UI language changes.
    void QRCode.toDataURL(booking.qrPayload, {
      width: 184,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f2744',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [booking.qrPayload]);

  const statusStyle = getBookingStatusStyle(booking.bookingStatus);
  const StatusIcon = statusStyle.Icon;
  const seatNumbers = booking.passengers.map((p) => p.seatNumber).join(', ');
  const isTestBooking =
    booking.paymentMode === 'development_test' || booking.paymentStatus === 'test_paid';

  return (
    <article className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
      {/* MSRTC Ticket Header Band */}
      <div className="bg-navy-900 px-6 py-4 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              {t('common.organization')}
            </p>
            <h3 className="mt-0.5 text-lg font-bold tracking-tight text-white">
              {t('ticket.title')}
            </h3>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[11px] uppercase tracking-wider text-blue-200">
              {t('ticket.pnrLabel')}
            </p>
            {/* Official PNR is NEVER altered by localization */}
            <p className="font-mono text-lg font-bold tracking-wide text-white">
              {booking.pnrNumber}
            </p>
          </div>
        </div>
      </div>

      {/* Development / Test Mode Banner */}
      {isTestBooking && (
        <div
          role="status"
          className="flex items-start gap-2.5 border-b border-amber-300 bg-amber-50 px-6 py-3 text-xs text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <p className="font-bold">{t('ticket.testBannerTitle')}</p>
            <p className="mt-0.5 text-amber-900">{t('ticket.testBannerBody')}</p>
          </div>
        </div>
      )}

      {/* Primary Body */}
      <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
        {/* Left: Journey, Bus & Passenger Details */}
        <div className="md:col-span-8 space-y-5">
          {/* Status Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs font-bold ${statusStyle.className}`}
            >
              <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {translateBookingStatus(language, booking.bookingStatus)}
            </span>
            <span className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800">
              {t('ticket.paymentPrefix', {
                status: translatePaymentStatus(language, booking.paymentStatus),
              })}
            </span>
            {/* Official Booking ID prefix remains immutable */}
            <span className="text-xs text-slate-500 font-mono">
              {t('ticket.bookingIdLabel', {
                id: booking.id.slice(0, 8).toUpperCase(),
              })}
            </span>
          </div>

          {/* Route & Bus Details */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {t('ticket.routeDepotLabel')}
              </p>
              <p className="mt-1 text-sm font-bold text-navy-900">{booking.routeName}</p>
              <p className="mt-0.5 text-xs text-slate-600">
                {booking.routeCode} · {booking.depotName}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {t('ticket.busRegLabel')}
              </p>
              {/* Official bus registration number remains verbatim */}
              <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-navy-900 tabular-nums">
                <Bus className="h-4 w-4 text-navy-700" aria-hidden="true" />
                {booking.busRegistrationNumber ?? t('ticket.busPending')}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                {booking.busTypeName ?? t('ticket.busTypePending')} ·{' '}
                {t('ticket.tripLabel', { code: booking.tripCode })}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {t('ticket.journeyDateDepLabel')}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-900 tabular-nums">
                <Calendar className="h-4 w-4 text-navy-700" aria-hidden="true" />
                {booking.journeyDate} · {formatTimeOnly(booking.scheduledDeparture)}
              </p>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                {t('ticket.scheduledArrLabel', {
                  time: formatTimeOnly(booking.scheduledArrival),
                })}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {t('ticket.boardingDroppingLabel')}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-navy-900">
                <MapPin className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
                <span>
                  {localizeStand(booking.boardingStandName)} →{' '}
                  {localizeStand(booking.droppingStandName)}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                {t('ticket.seatsCountLabel', { count: booking.seatCount })}{' '}
                <strong className="font-bold text-navy-900">{seatNumbers}</strong>
              </p>
            </div>
          </div>

          {/* Passengers Manifest Table */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">
              {t('ticket.manifestHeading')}
            </h4>
            <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">{t('ticket.colSeat')}</th>
                    <th className="px-3 py-2 font-semibold">{t('ticket.colName')}</th>
                    <th className="px-3 py-2 font-semibold">{t('ticket.colAge')}</th>
                    <th className="px-3 py-2 font-semibold">{t('ticket.colGender')}</th>
                    <th className="px-3 py-2 font-semibold">{t('ticket.colStatus')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white text-slate-800">
                  {booking.passengers.map((passenger) => (
                    <tr key={passenger.id}>
                      <td className="px-3 py-2 font-bold text-navy-900 tabular-nums">
                        {passenger.seatNumber}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {passenger.fullName}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{passenger.age}</td>
                      <td className="px-3 py-2">
                        {translateGender(language, passenger.gender)}
                      </td>
                      <td className="px-3 py-2 font-medium">
                        {translatePassengerStatus(language, passenger.passengerStatus)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Fare & Timestamps */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs text-slate-600">
            <div>
              <span>{t('ticket.totalAmountLabel')} </span>
              <strong className="text-sm font-bold text-navy-900 tabular-nums">
                {booking.fareVerified && typeof booking.totalAmountInr === 'number'
                  ? `₹${booking.totalAmountInr.toFixed(2)}`
                  : t('booking.fareNotVerified')}
              </strong>
            </div>
            <div className="tabular-nums">
              {t('ticket.bookedAtLabel', { time: formatDateTime(booking.bookedAt) })}
            </div>
          </div>

          {booking.cancellation && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              <p className="font-bold">{t('ticket.cancelSummaryTitle')}</p>
              <p className="mt-1 tabular-nums">
                {t('ticket.cancelSummaryBody', {
                  rule: booking.cancellation.ruleLabel,
                  pct: booking.cancellation.refundPercentage,
                  refund: booking.cancellation.refundAmountInr.toFixed(2),
                  fee: booking.cancellation.cancellationFeeInr.toFixed(2),
                })}
              </p>
              {booking.cancellation.isConfigurablePolicyPreview && (
                <p className="mt-1 text-[11px] text-red-800">
                  {t('ticket.cancelPolicyDisclaimer')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Right: Scannable QR Verification Block */}
        <div className="md:col-span-4 flex flex-col items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="w-full">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-navy-900">
              <QrCode className="h-4 w-4 text-navy-800" aria-hidden="true" />
              {t('ticket.qrHeading')}
            </div>

            <div className="mt-3 flex min-h-[196px] items-center justify-center rounded-lg border border-slate-200 bg-white p-2">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`${t('ticket.qrHeading')} — ${booking.pnrNumber}`}
                  className="h-[180px] w-[180px]"
                />
              ) : qrFailed ? (
                <p className="px-2 text-xs text-red-700">{t('ticket.qrError')}</p>
              ) : (
                <p className="text-xs text-slate-500">{t('ticket.qrGenerating')}</p>
              )}
            </div>

            {/* Ticket verification code remains verbatim */}
            <p className="mt-2 font-mono text-[11px] font-semibold text-navy-900 break-all">
              {booking.ticketVerificationCode}
            </p>
            <p className="mt-1.5 flex items-start justify-center gap-1 text-[11px] leading-snug text-slate-600">
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <span>{t('ticket.qrPrivacyCaption')}</span>
            </p>
          </div>

          <div className="mt-4 flex w-full flex-col gap-2 print:hidden">
            {onTrackLiveBus && booking.bookingStatus === 'confirmed' && (
              <button
                type="button"
                onClick={() => onTrackLiveBus(booking)}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
              >
                <Radio className="h-4 w-4" aria-hidden="true" />
                {t('ticket.trackLiveBus')}
              </button>
            )}
            {showPrintButton && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                {t('ticket.printTicket')}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
