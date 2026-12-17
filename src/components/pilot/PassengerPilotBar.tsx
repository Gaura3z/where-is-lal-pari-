import { useEffect, useState } from 'react';
import { CheckCircle2, Info, MessageSquarePlus, X } from 'lucide-react';
import { usePassengerTranslation } from '../../i18n';
import type { PilotFeedbackCategory, PilotPublicStatus } from '../../types/pilot';
import { fetchPilotPublicStatus, submitPilotFeedback } from '../../services/pilotService';

interface LocalizedPilotStrings {
  buttonLabel: string;
  modalTitle: string;
  modalSubtitle: string;
  categoryLabel: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
  busNumberLabel: string;
  routeLabel: string;
  contactLabel: string;
  submitLabel: string;
  submittingLabel: string;
  cancelLabel: string;
  successTitle: string;
  categories: Record<PilotFeedbackCategory, string>;
}

const PILOT_UI_STRINGS: Record<string, LocalizedPilotStrings> = {
  en: {
    buttonLabel: 'Report Pilot Feedback',
    modalTitle: 'Vaijapur Depot Pilot Feedback',
    modalSubtitle:
      'Report incorrect schedules, live GPS/ETA mismatches, booking issues, or suggestions to help improve the pilot.',
    categoryLabel: 'Issue Category',
    descriptionLabel: 'Details',
    descriptionPlaceholder: 'Describe what you observed (stop name, time, or issue)...',
    busNumberLabel: 'Bus Number (optional)',
    routeLabel: 'Route / Bus Stand (optional)',
    contactLabel: 'Mobile or Email for follow-up (optional)',
    submitLabel: 'Submit Feedback',
    submittingLabel: 'Submitting…',
    cancelLabel: 'Cancel',
    successTitle: 'Feedback recorded for depot review',
    categories: {
      incorrect_timetable: 'Incorrect timetable',
      incorrect_bus_location: 'Incorrect bus location',
      incorrect_eta: 'Incorrect ETA',
      gps_problem: 'GPS problem',
      booking_problem: 'Booking problem',
      application_error: 'Application error',
      general_suggestion: 'General suggestion',
    },
  },
  mr: {
    buttonLabel: 'पायलट अभिप्राय नोंदवा',
    modalTitle: 'वैजापूर आगार पायलट अभिप्राय',
    modalSubtitle:
      'चुकीचे वेळापत्रक, बसचे स्थान, ETA, GPS किंवा बुकिंग समस्या कळवा.',
    categoryLabel: 'समस्येचा प्रकार',
    descriptionLabel: 'सविस्तर माहिती',
    descriptionPlaceholder: 'थांब्याचे नाव, वेळ किंवा आलेली अडचण लिहा...',
    busNumberLabel: 'बस क्रमांक (ऐच्छिक)',
    routeLabel: 'मार्ग / बस स्थानक (ऐच्छिक)',
    contactLabel: 'संपर्क क्रमांक किंवा ईमेल (ऐच्छिक)',
    submitLabel: 'अभिप्राय पाठवा',
    submittingLabel: 'पाठवत आहे…',
    cancelLabel: 'रद्द करा',
    successTitle: 'तुमचा अभिप्राय आगार अधिकाऱ्यांकडे नोंदवला गेला आहे',
    categories: {
      incorrect_timetable: 'चुकीचे वेळापत्रक',
      incorrect_bus_location: 'चुकीचे बस स्थान',
      incorrect_eta: 'चुकीचा ETA',
      gps_problem: 'GPS समस्या',
      booking_problem: 'बुकिंग समस्या',
      application_error: 'अ‍ॅपमधील त्रुटी',
      general_suggestion: 'सामान्य सूचना',
    },
  },
  hi: {
    buttonLabel: 'पायलट फ़ीडबैक भेजें',
    modalTitle: 'वैजापुर डिपो पायलट फ़ीडबैक',
    modalSubtitle:
      'गलत समय-सारणी, बस लोकेशन, ETA, GPS या बुकिंग समस्या की जानकारी दें।',
    categoryLabel: 'समस्या की श्रेणी',
    descriptionLabel: 'विवरण',
    descriptionPlaceholder: 'बस स्टैंड, समय या समस्या का विवरण लिखें...',
    busNumberLabel: 'बस नंबर (वैकल्पिक)',
    routeLabel: 'मार्ग / बस स्टैंड (वैकल्पिक)',
    contactLabel: 'मोबाइल या ईमेल (वैकल्पिक)',
    submitLabel: 'फ़ीडबैक सबमिट करें',
    submittingLabel: 'भेज रहे हैं…',
    cancelLabel: 'रद्द करें',
    successTitle: 'आपका फ़ीडबैक डिपो समीक्षा के लिए दर्ज हो गया है',
    categories: {
      incorrect_timetable: 'गलत समय-सारणी',
      incorrect_bus_location: 'गलत बस लोकेशन',
      incorrect_eta: 'गलत ETA',
      gps_problem: 'GPS समस्या',
      booking_problem: 'बुकिंग समस्या',
      application_error: 'एप्लिकेशन त्रुटि',
      general_suggestion: 'सामान्य सुझाव',
    },
  },
  gu: {
    buttonLabel: 'પાયલટ પ્રતિસાદ મોકલો',
    modalTitle: 'વૈજાપુર ડેપો પાયલટ પ્રતિસાદ',
    modalSubtitle:
      'ખોટું સમયપત્રક, બસ સ્થાન, ETA, GPS અથવા બુકિંગ સમસ્યાની જાણ કરો.',
    categoryLabel: 'સમસ્યાનો પ્રકાર',
    descriptionLabel: 'વિગત',
    descriptionPlaceholder: 'બસ સ્ટેન્ડ, સમય અથવા સમસ્યા લખો...',
    busNumberLabel: 'બસ નંબર (વૈકલ્પિક)',
    routeLabel: 'રૂટ / બસ સ્ટેન્ડ (વૈકલ્પિક)',
    contactLabel: 'મોબાઇલ અથવા ઇમેઇલ (વૈકલ્પિક)',
    submitLabel: 'પ્રતિસાદ મોકલો',
    submittingLabel: 'મોકલી રહ્યું છે…',
    cancelLabel: 'રદ કરો',
    successTitle: 'તમારો પ્રતિસાદ ડેપો સમીક્ષા માટે નોંધાયો છે',
    categories: {
      incorrect_timetable: 'ખોટું સમયપત્રક',
      incorrect_bus_location: 'ખોટું બસ સ્થાન',
      incorrect_eta: 'ખોટો ETA',
      gps_problem: 'GPS સમસ્યા',
      booking_problem: 'બુકિંગ સમસ્યા',
      application_error: 'એપ્લિકેશન ભૂલ',
      general_suggestion: 'સામાન્ય સૂચન',
    },
  },
  kn: {
    buttonLabel: 'ಪೈಲಟ್ ಪ್ರತಿಕ್ರಿಯೆ ನೀಡಿ',
    modalTitle: 'ವೈಜಾಪುರ ಡಿಪೋ ಪೈಲಟ್ ಪ್ರತಿಕ್ರಿಯೆ',
    modalSubtitle:
      'ತಪ್ಪು ವೇಳಾಪಟ್ಟಿ, ಬಸ್ ಸ್ಥಳ, ETA, GPS ಅಥವಾ ಬುಕಿಂಗ್ ಸಮಸ್ಯೆಗಳನ್ನು ವರದಿ ಮಾಡಿ.',
    categoryLabel: 'ಸಮಸ್ಯೆಯ ವರ್ಗ',
    descriptionLabel: 'ವಿವರಗಳು',
    descriptionPlaceholder: 'ನಿಲ್ದಾಣದ ಹೆಸರು, ಸಮಯ ಅಥವಾ ಸಮಸ್ಯೆಯನ್ನು ವಿವರಿಸಿ...',
    busNumberLabel: 'ಬಸ್ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)',
    routeLabel: 'ಮಾರ್ಗ / ಬಸ್ ನಿಲ್ದಾಣ (ಐಚ್ಛಿಕ)',
    contactLabel: 'ಮೊಬೈಲ್ ಅಥವಾ ಇಮೇಲ್ (ಐಚ್ಛಿಕ)',
    submitLabel: 'ಪ್ರತಿಕ್ರಿಯೆ ಸಲ್ಲಿಸಿ',
    submittingLabel: 'ಸಲ್ಲಿಸಲಾಗುತ್ತಿದೆ…',
    cancelLabel: 'ರದ್ದುಮಾಡಿ',
    successTitle: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ಡಿಪೋ ಪರಿಶೀಲನೆಗೆ ದಾಖಲಿಸಲಾಗಿದೆ',
    categories: {
      incorrect_timetable: 'ತಪ್ಪು ವೇಳಾಪಟ್ಟಿ',
      incorrect_bus_location: 'ತಪ್ಪು ಬಸ್ ಸ್ಥಳ',
      incorrect_eta: 'ತಪ್ಪು ETA',
      gps_problem: 'GPS ಸಮಸ್ಯೆ',
      booking_problem: 'ಬುಕಿಂಗ್ ಸಮಸ್ಯೆ',
      application_error: 'ಅಪ್ಲಿಕೇಶನ್ ದೋಷ',
      general_suggestion: 'ಸಾಮಾನ್ಯ ಸಲಹೆ',
    },
  },
  te: {
    buttonLabel: 'పైలట్ ఫీడ్‌బ్యాక్ పంపండి',
    modalTitle: 'వైజాపూర్ డిపో పైలట్ ఫీడ్‌బ్యాక్',
    modalSubtitle:
      'తప్పు టైమ్‌టేబుల్, బస్సు లొకేషన్, ETA, GPS లేదా బుకింగ్ సమస్యలను తెలియజేయండి.',
    categoryLabel: 'సమస్య వర్గం',
    descriptionLabel: 'వివరాలు',
    descriptionPlaceholder: 'బస్ స్టాండ్, సమయం లేదా సమస్యను వివరించండి...',
    busNumberLabel: 'బస్సు నంబర్ (ఐచ్ఛికం)',
    routeLabel: 'రూట్ / బస్ స్టాండ్ (ఐచ్ఛికం)',
    contactLabel: 'మొబైల్ లేదా ఇమెయిల్ (ఐచ్ఛికం)',
    submitLabel: 'ఫీడ్‌బ్యాక్ సమర్పించండి',
    submittingLabel: 'పంపబడుతోంది…',
    cancelLabel: 'రద్దు చేయండి',
    successTitle: 'మీ ఫీడ్‌బ్యాక్ డిపో సమీక్ష కోసం నమోదైంది',
    categories: {
      incorrect_timetable: 'తప్పు టైమ్‌టేబుల్',
      incorrect_bus_location: 'తప్పు బస్సు స్థానం',
      incorrect_eta: 'తప్పు ETA',
      gps_problem: 'GPS సమస్య',
      booking_problem: 'బుకింగ్ సమస్య',
      application_error: 'అప్లికేషన్ లోపం',
      general_suggestion: 'సాధారణ సూచన',
    },
  },
};

export function PassengerPilotBar() {
  const { language } = usePassengerTranslation();
  const strings = PILOT_UI_STRINGS[language] ?? PILOT_UI_STRINGS.en;

  const [pilotStatus, setPilotStatus] = useState<PilotPublicStatus | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [category, setCategory] = useState<PilotFeedbackCategory>('incorrect_timetable');
  const [description, setDescription] = useState('');
  const [busNumber, setBusNumber] = useState('');
  const [routeLabel, setRouteLabel] = useState('');
  const [contact, setContact] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchPilotPublicStatus()
      .then((status) => {
        if (active) setPilotStatus(status);
      })
      .catch(() => {
        // Silent non-blocking fallback
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      const result = await submitPilotFeedback({
        category,
        description,
        relatedBusNumber: busNumber || undefined,
        routeLabel: routeLabel || undefined,
        reporterContact: contact || undefined,
        languageCode: language,
      });
      setSubmittedCode(result.feedbackCode);
      setDescription('');
      setBusNumber('');
      setRouteLabel('');
      setContact('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit pilot feedback.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const noticeText =
    pilotStatus?.passengerNotice ??
    'Controlled Pilot Preview for Vaijapur Depot (Informational Pilot Mode — awaiting formal MSRTC institutional authorization). This portal does not replace official MSRTC depot enquiry counters, dispatch, or ticketing systems.';

  return (
    <>
      <section
        aria-label="Pilot deployment informational notice"
        className="border-t border-slate-200 bg-white"
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-start gap-2.5 text-xs text-slate-700">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy-800" aria-hidden="true" />
            <div>
              <p className="font-medium text-navy-900">{noticeText}</p>
              {pilotStatus && pilotStatus.environmentMode !== 'pilot_production' && (
                <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                  Environment: {pilotStatus.environmentMode} · Pilot Depot: {pilotStatus.depotName} ({pilotStatus.depotCode})
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSubmittedCode(null);
              setError(null);
              setModalOpen(true);
            }}
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-lg border border-navy-900 bg-white px-3.5 py-1.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-navy-900 hover:text-white whitespace-nowrap sm:self-auto"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            {strings.buttonLabel}
          </button>
        </div>
      </section>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={strings.modalTitle}
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-navy-900">{strings.modalTitle}</h2>
                <p className="mt-0.5 text-xs text-slate-600">{strings.modalSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close feedback modal"
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {submittedCode ? (
              <div className="space-y-4 p-6 text-center">
                <CheckCircle2
                  className="mx-auto h-10 w-10 text-emerald-700"
                  aria-hidden="true"
                />
                <p className="text-sm font-bold text-navy-900">{strings.successTitle}</p>
                <p className="font-mono text-xs font-semibold text-navy-800">
                  Reference ID: {submittedCode}
                </p>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-10 rounded-lg bg-navy-900 px-5 text-xs font-semibold text-white hover:bg-navy-800"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5 text-xs">
                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-800"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-navy-900">
                    {strings.categoryLabel}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PilotFeedbackCategory)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3"
                  >
                    {(Object.keys(strings.categories) as PilotFeedbackCategory[]).map((key) => (
                      <option key={key} value={key}>
                        {strings.categories[key]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-navy-900">
                    {strings.descriptionLabel}
                  </label>
                  <textarea
                    required
                    minLength={5}
                    maxLength={2000}
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={strings.descriptionPlaceholder}
                    className="mt-1 w-full rounded-lg border border-slate-300 p-3"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold text-navy-900">
                      {strings.busNumberLabel}
                    </label>
                    <input
                      type="text"
                      maxLength={32}
                      value={busNumber}
                      onChange={(e) => setBusNumber(e.target.value)}
                      placeholder="MH-20-BL-..."
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-navy-900">
                      {strings.routeLabel}
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={routeLabel}
                      onChange={(e) => setRouteLabel(e.target.value)}
                      placeholder="Vaijapur → Pune"
                      className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-navy-900">
                    {strings.contactLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3"
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="min-h-9 rounded-lg border border-slate-300 px-4 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {strings.cancelLabel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="min-h-9 rounded-lg bg-navy-900 px-4 font-semibold text-white hover:bg-navy-800 disabled:opacity-50"
                  >
                    {isSubmitting ? strings.submittingLabel : strings.submitLabel}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
