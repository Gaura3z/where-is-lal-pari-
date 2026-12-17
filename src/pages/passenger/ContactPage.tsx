import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MapPin } from 'lucide-react';
import { usePassengerTranslation } from '../../i18n';

interface ContactErrorFlags {
  name?: boolean;
  contact?: boolean;
  message?: boolean;
}

export function ContactPage() {
  const { t } = usePassengerTranslation();
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<ContactErrorFlags>({});
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: ContactErrorFlags = {};
    if (!name.trim()) {
      nextErrors.name = true;
    }
    if (!contact.trim()) {
      nextErrors.contact = true;
    }
    if (!message.trim() || message.trim().length < 10) {
      nextErrors.message = true;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setSubmitted(false);
      return;
    }

    setErrors({});
    setSubmitted(true);
  }

  return (
    <div>
      <section className="bg-navy-900 py-12 text-white">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-blue-200 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {t('common.backToHome')}
          </Link>
          <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
            {t('contact.title')}
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-slate-200">
            {t('contact.subtitle', { pilotLocation: t('common.pilotLocation') })}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Depot Information */}
          <div className="lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-navy-800" aria-hidden="true" />
                <div>
                  <h2 className="text-lg font-bold text-navy-900">
                    {t('contact.depotOfficeTitle')}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-700">
                    {t('contact.depotOfficeName')}
                    <br />
                    {t('common.pilotDivision')}
                    <br />
                    {t('common.maharashtraIndia')}
                  </p>
                </div>
              </div>

              <div className="mt-6 border-t border-slate-200 pt-5 text-sm leading-relaxed text-slate-600">
                <p className="font-semibold text-navy-900">
                  {t('contact.passengerNoticeTitle')}
                </p>
                <p className="mt-1.5">{t('contact.passengerNoticeBody')}</p>
              </div>
            </div>
          </div>

          {/* Inquiry Form */}
          <div className="lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <h2 className="text-xl font-bold text-navy-900">
                {t('contact.formHeading')}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {t('contact.formSubheading')}
              </p>

              {submitted ? (
                <div
                  role="status"
                  className="mt-6 rounded-lg border border-blue-200 bg-blue-50 p-5"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-navy-800"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="text-base font-semibold text-navy-900">
                        {t('contact.submittedTitle')}
                      </h3>
                      <p className="mt-1 text-sm leading-relaxed text-slate-700">
                        {t('contact.submittedBody', { name: name.trim() })}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setName('');
                          setContact('');
                          setMessage('');
                          setSubmitted(false);
                        }}
                        className="mt-4 inline-flex min-h-10 items-center rounded-md border border-navy-800 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-blue-100/50"
                      >
                        {t('contact.composeAnother')}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      {t('contact.fullNameLabel')}
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      value={name}
                      onChange={(event) => {
                        setName(event.target.value);
                        if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                      }}
                      placeholder={t('contact.fullNamePlaceholder')}
                      aria-invalid={Boolean(errors.name)}
                      className={`mt-1.5 min-h-12 w-full rounded-lg border bg-white px-4 text-base text-slate-900 ${
                        errors.name ? 'border-red-600' : 'border-slate-300 focus:border-navy-800'
                      }`}
                    />
                    {errors.name && (
                      <p role="alert" className="mt-1.5 text-sm text-red-700">
                        {t('contact.errName')}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="contact-info"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      {t('contact.contactInfoLabel')}
                    </label>
                    <input
                      id="contact-info"
                      type="text"
                      value={contact}
                      onChange={(event) => {
                        setContact(event.target.value);
                        if (errors.contact) setErrors((prev) => ({ ...prev, contact: undefined }));
                      }}
                      placeholder={t('contact.contactInfoPlaceholder')}
                      aria-invalid={Boolean(errors.contact)}
                      className={`mt-1.5 min-h-12 w-full rounded-lg border bg-white px-4 text-base text-slate-900 ${
                        errors.contact
                          ? 'border-red-600'
                          : 'border-slate-300 focus:border-navy-800'
                      }`}
                    />
                    {errors.contact && (
                      <p role="alert" className="mt-1.5 text-sm text-red-700">
                        {t('contact.errContact')}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="contact-message"
                      className="block text-sm font-semibold text-navy-900"
                    >
                      {t('contact.messageLabel')}
                    </label>
                    <textarea
                      id="contact-message"
                      rows={4}
                      value={message}
                      onChange={(event) => {
                        setMessage(event.target.value);
                        if (errors.message) setErrors((prev) => ({ ...prev, message: undefined }));
                      }}
                      placeholder={t('contact.messagePlaceholder')}
                      aria-invalid={Boolean(errors.message)}
                      className={`mt-1.5 w-full rounded-lg border bg-white p-4 text-base text-slate-900 ${
                        errors.message
                          ? 'border-red-600'
                          : 'border-slate-300 focus:border-navy-800'
                      }`}
                    />
                    {errors.message && (
                      <p role="alert" className="mt-1.5 text-sm text-red-700">
                        {t('contact.errMessage')}
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="inline-flex min-h-12 items-center justify-center rounded-lg bg-navy-900 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-navy-800"
                  >
                    {t('contact.submitButton')}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
