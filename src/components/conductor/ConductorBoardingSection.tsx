import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Info,
  Loader2,
  QrCode,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ConductorAssignedTrip,
  ConductorBoardingPassenger,
  ConductorTicketVerificationResult,
  ConductorTripBoardingPayload,
  PassengerBoardingState,
} from '../../types/conductor';
import {
  fetchConductorTripBoarding,
  updateConductorPassengerBoarding,
  verifyConductorPassengerTicket,
} from '../../services/conductorService';
import { formatConductorTime, TripStatusTag } from './conductorUi';

type BoardingFilter = 'all' | 'not_boarded' | 'boarded';

interface ConductorBoardingSectionProps {
  trips: ConductorAssignedTrip[];
  selectedTrip: ConductorAssignedTrip | null;
  onSelectTrip: (tripId: string) => void;
  onBoardingCountChanged: () => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

export function ConductorBoardingSection({
  trips,
  selectedTrip,
  onSelectTrip,
  onBoardingCountChanged,
}: ConductorBoardingSectionProps) {
  const [manifest, setManifest] = useState<ConductorTripBoardingPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<BoardingFilter>('all');
  const [busyPassengerId, setBusyPassengerId] = useState<string | null>(null);

  const [ticketInput, setTicketInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifyResult, setVerifyResult] =
    useState<ConductorTicketVerificationResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const stopCameraScanner = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraScanner();
    };
  }, [stopCameraScanner]);

  const loadBoardingManifest = useCallback(async () => {
    if (!selectedTrip) {
      setManifest(null);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const payload = await fetchConductorTripBoarding(selectedTrip.id);
      setManifest(payload);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load passenger boarding list.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [selectedTrip]);

  useEffect(() => {
    setVerifyResult(null);
    setVerifyError(null);
    setTicketInput('');
    void loadBoardingManifest();
  }, [loadBoardingManifest]);

  const runVerification = useCallback(
    async (rawCode: string) => {
      if (!selectedTrip || !rawCode.trim()) return;
      setIsVerifying(true);
      setVerifyError(null);
      setVerifyResult(null);
      try {
        const result = await verifyConductorPassengerTicket(
          selectedTrip.id,
          rawCode.trim()
        );
        setVerifyResult(result);
      } catch (err) {
        setVerifyError(
          err instanceof Error ? err.message : 'Ticket verification failed.'
        );
      } finally {
        setIsVerifying(false);
      }
    },
    [selectedTrip]
  );

  function handleVerifySubmit(e: FormEvent) {
    e.preventDefault();
    void runVerification(ticketInput);
  }

  async function startCameraQrScan() {
    setCameraError(null);
    const detectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
      }
    ).BarcodeDetector;

    if (!detectorCtor || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'In-browser QR camera scanning is not supported on this device browser. Enter the PNR or QR ticket code manually above.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraOpen(true);

      // Attach stream after render
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);

      const detector = new detectorCtor({ formats: ['qr_code'] });
      scanTimerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const value = codes[0]?.rawValue?.trim();
          if (value) {
            setTicketInput(value);
            stopCameraScanner();
            void runVerification(value);
          }
        } catch {
          // Ignore individual frame decode failures
        }
      }, 500);
    } catch {
      setCameraError(
        'Camera permission was denied or unavailable. Enter the booking PNR or ticket code manually.'
      );
      stopCameraScanner();
    }
  }

  async function handleUpdateBoarding(
    passenger: ConductorBoardingPassenger,
    nextStatus: PassengerBoardingState
  ) {
    if (!selectedTrip) return;
    setBusyPassengerId(passenger.passengerId);
    setLoadError(null);
    try {
      const updated = await updateConductorPassengerBoarding(
        selectedTrip.id,
        passenger.passengerId,
        nextStatus
      );
      setManifest((prev) => {
        if (!prev) return prev;
        const nextPassengers = prev.passengers.map((p) =>
          p.passengerId === updated.passengerId
            ? {
                ...p,
                boardingStatus: updated.boardingStatus,
                boardedAt: updated.boardedAt,
              }
            : p
        );
        const boardedCount = nextPassengers.filter(
          (p) => p.boardingStatus === 'boarded'
        ).length;
        return {
          ...prev,
          passengers: nextPassengers,
          boardedCount,
          notBoardedCount: nextPassengers.length - boardedCount,
        };
      });
      setVerifyResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          passengers: prev.passengers.map((p) =>
            p.passengerId === updated.passengerId
              ? {
                  ...p,
                  boardingStatus: updated.boardingStatus,
                  boardedAt: updated.boardedAt,
                }
              : p
          ),
        };
      });
      onBoardingCountChanged();
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to update boarding status.'
      );
    } finally {
      setBusyPassengerId(null);
    }
  }

  const filteredPassengers = useMemo(() => {
    const list = manifest?.passengers ?? [];
    if (filterMode === 'boarded') {
      return list.filter((p) => p.boardingStatus === 'boarded');
    }
    if (filterMode === 'not_boarded') {
      return list.filter((p) => p.boardingStatus !== 'boarded');
    }
    return list;
  }, [manifest, filterMode]);

  if (!selectedTrip) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <h1 className="text-lg font-bold text-navy-900">Passenger Boarding</h1>
        <p className="mt-1 text-sm text-slate-600">
          Select an assigned trip to verify digital tickets and manage passenger boarding.
        </p>
      </div>
    );
  }

  const isTripLocked =
    selectedTrip.tripStatus === 'completed' || selectedTrip.tripStatus === 'cancelled';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-navy-900">Passenger Boarding</h1>
            <TripStatusTag status={selectedTrip.displayStatus} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {selectedTrip.routeName} · {selectedTrip.tripCode}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {trips.length > 1 && (
            <select
              aria-label="Select assigned trip for boarding"
              value={selectedTrip.id}
              onChange={(e) => onSelectTrip(e.target.value)}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.journeyDate} · {t.tripCode}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void loadBoardingManifest()}
            disabled={isLoading}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:bg-slate-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {loadError}
        </div>
      )}

      {isLoading && !manifest ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-navy-800" aria-hidden="true" />
          Loading verified reservation list…
        </div>
      ) : manifest && !manifest.bookingIntegrationAvailable ? (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-6">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-navy-900">
                Reservation Verification Not Connected Yet
              </h2>
              <p className="mt-1 text-sm text-slate-700">
                Official online booking tables are not connected in this Supabase
                environment yet. No fake passengers or sample bookings are shown.
                Apply the Phase 10 and Conductor migrations to activate digital ticket
                verification and passenger boarding lists.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Ticket PNR & QR Verification Tool */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
              <QrCode className="h-4 w-4 text-navy-800" aria-hidden="true" />
              Verify Digital Ticket QR or Booking Reference (PNR)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Scan a passenger&apos;s digital ticket QR code or enter their MSRTC PNR to
              verify authenticity and confirm boarding for this trip.
            </p>

            <form
              onSubmit={handleVerifySubmit}
              className="mt-4 flex flex-col gap-3 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={ticketInput}
                  onChange={(e) => setTicketInput(e.target.value)}
                  placeholder="Enter PNR (e.g. MSRTC-A1B2C3D4) or QR code payload"
                  className="min-h-12 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-navy-800"
                />
              </div>

              <button
                type="submit"
                disabled={isVerifying || !ticketInput.trim()}
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
              >
                {isVerifying ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                )}
                Verify Ticket
              </button>

              <button
                type="button"
                onClick={() =>
                  cameraOpen ? stopCameraScanner() : void startCameraQrScan()
                }
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 whitespace-nowrap"
              >
                {cameraOpen ? (
                  <>
                    <X className="h-4 w-4" aria-hidden="true" />
                    Close Camera
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4" aria-hidden="true" />
                    Scan QR
                  </>
                )}
              </button>
            </form>

            {cameraError && (
              <p className="mt-2.5 text-xs text-amber-800">{cameraError}</p>
            )}

            {cameraOpen && (
              <div className="mt-4 overflow-hidden rounded-lg border border-slate-300 bg-slate-950">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="mx-auto max-h-64 w-full object-cover"
                />
                <p className="bg-navy-900 px-3 py-2 text-center text-xs text-white">
                  Point camera at passenger&apos;s MSRTC Digital Ticket QR code
                </p>
              </div>
            )}

            {verifyError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{verifyError}</span>
              </div>
            )}

            {verifyResult && (
              <div
                className={`mt-4 rounded-lg border p-4 ${
                  verifyResult.verified
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-red-300 bg-red-50/70'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {verifyResult.verified ? (
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      className="mt-0.5 h-5 w-5 shrink-0 text-red-700"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-navy-900">
                      {verifyResult.verified
                        ? `Ticket Verified · ${verifyResult.pnrNumber}`
                        : 'Ticket Verification Failed'}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-700">
                      {verifyResult.reason}
                    </p>
                    {verifyResult.boardingStandName && (
                      <p className="mt-1 text-xs text-slate-600">
                        {verifyResult.boardingStandName} →{' '}
                        {verifyResult.droppingStandName}
                      </p>
                    )}

                    {verifyResult.verified && verifyResult.passengers.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-emerald-200 pt-3">
                        {verifyResult.passengers.map((pax) => (
                          <div
                            key={pax.passengerId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-white px-3 py-2 text-xs"
                          >
                            <div>
                              <span className="font-semibold text-navy-900">
                                {pax.passengerName}
                              </span>{' '}
                              · Seat{' '}
                              <span className="font-mono font-bold text-navy-900">
                                {pax.seatNumber}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={
                                isTripLocked ||
                                busyPassengerId === pax.passengerId ||
                                pax.boardingStatus === 'boarded'
                              }
                              onClick={() =>
                                void handleUpdateBoarding(pax, 'boarded')
                              }
                              className="min-h-9 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                            >
                              {pax.boardingStatus === 'boarded'
                                ? 'Boarded'
                                : 'Confirm Boarding'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Passenger Manifest List */}
          {manifest && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-bold text-navy-900">
                    Trip Passenger List ({manifest.totalPassengers})
                  </h2>
                  <p className="text-xs text-slate-600 tabular-nums">
                    Boarded: <strong className="text-emerald-800">{manifest.boardedCount}</strong>{' '}
                    · Not Boarded:{' '}
                    <strong className="text-amber-800">{manifest.notBoardedCount}</strong>
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Filter passengers by boarding status"
                  className="flex items-center gap-1 rounded-lg bg-slate-100 p-1"
                >
                  {(
                    [
                      { id: 'all', label: `All (${manifest.totalPassengers})` },
                      { id: 'not_boarded', label: `Not Boarded (${manifest.notBoardedCount})` },
                      { id: 'boarded', label: `Boarded (${manifest.boardedCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterMode(tab.id)}
                      className={`min-h-9 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                        filterMode === tab.id
                          ? 'bg-white text-navy-900 shadow-xs'
                          : 'text-slate-600 hover:text-navy-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {!manifest.boardingColumnAvailable && (
                <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  Run the Conductor Dashboard SQL migration in Supabase to save boarding
                  checkmarks persistently.
                </div>
              )}

              {filteredPassengers.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-600">
                  {manifest.totalPassengers === 0
                    ? 'No confirmed online seat reservations exist for this trip.'
                    : 'No passengers match the selected boarding filter.'}
                </p>
              ) : (
                <div className="mt-4 divide-y divide-slate-200">
                  {filteredPassengers.map((pax) => {
                    const isBoarded = pax.boardingStatus === 'boarded';
                    const isBusy = busyPassengerId === pax.passengerId;
                    return (
                      <div
                        key={pax.passengerId}
                        className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="border border-navy-900 bg-navy-900 px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
                              Seat {pax.seatNumber}
                            </span>
                            <span className="text-sm font-bold text-navy-900">
                              {pax.passengerName}
                            </span>
                            <span className="font-mono text-xs text-slate-500">
                              {pax.pnrNumber}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            {pax.boardingStandName} → {pax.droppingStandName} · Status:{' '}
                            <strong className="capitalize text-slate-800">
                              {pax.bookingStatus}
                            </strong>
                            {isBoarded && pax.boardedAt && (
                              <span className="font-mono text-emerald-800 tabular-nums">
                                {' '}
                                · Boarded at {formatConductorTime(pax.boardedAt)}
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isBoarded ? (
                            <button
                              type="button"
                              disabled={isTripLocked || isBusy}
                              onClick={() =>
                                void handleUpdateBoarding(pax, 'not_boarded')
                              }
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Boarded (Undo)
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isTripLocked || isBusy}
                              onClick={() => void handleUpdateBoarding(pax, 'boarded')}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-50 whitespace-nowrap"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              Mark Boarded
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
