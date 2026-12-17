# MSRTC Email & Custom SMTP Configuration Guide

**Project:** Where Is My Lal Pari — MSRTC  
**Phase:** Phase 2 — Automatic Email Notifications & Staff Account Activation

---

## 1. How Email Delivery Works Today

The application uses a **two-layer, provider-independent notification architecture**:

1. **Account Activation Invitations & Password Resets (Supabase Auth):**
   - When an authorized senior officer approves a staff registration, the server calls `supabase.auth.admin.inviteUserByEmail(...)`.
   - When a staff member requests a password reset, Supabase Auth's `resetPasswordForEmail(...)` flow is used.
   - By default, Supabase's built-in mailer has **strict rate limits** (typically 2–4 emails/hour and restricted to authorized team emails on free/development tiers). It is **not** suitable for production MSRTC staff rollouts.
2. **Transactional Lifecycle Emails (Registration Submitted, Registration Rejected, Account Activated):**
   - Dispatched via the server-side `NotificationService` using branded responsive MSRTC HTML email templates.
   - Supports **Resend** (`RESEND_API_KEY`) or **Brevo** (`BREVO_API_KEY`) directly via server-side HTTPS APIs.
   - If neither `RESEND_API_KEY` nor `BREVO_API_KEY` is configured, the system **does not pretend** these lifecycle emails were sent: it logs `delivery_status = 'provider_not_configured'` in `public.email_delivery_logs` and surfaces an informative warning banner to the Corporation Admin.

---

## 2. Step-by-Step: Configure Custom SMTP in Supabase Auth (Required for Production Invitations)

To ensure `inviteUserByEmail` and password reset emails deliver reliably to all MSRTC staff emails without Supabase default rate limits:

### Option A: Resend SMTP (Recommended)
1. Create an account at [https://resend.com](https://resend.com) and verify your official sending domain (e.g., `notifications.msrtc-lal-pari.in` or `msrtc.gov.in`).
2. Generate an API key in Resend Dashboard -> **API Keys**.
3. Open your **Supabase Dashboard** -> **Project Settings** -> **Authentication** -> **SMTP Settings**.
4. Enable **Enable Custom SMTP** and enter:
   - **Sender email:** `no-reply@your-verified-domain.in`
   - **Sender name:** `MSRTC — Where Is My Lal Pari`
   - **Host:** `smtp.resend.com`
   - **Port:** `465` (SSL) or `587` (STARTTLS)
   - **Username:** `resend`
   - **Password:** `<YOUR_RESEND_API_KEY>`
5. Also verify **Supabase Dashboard** -> **Authentication** -> **URL Configuration**:
   - **Site URL:** Your production app URL (e.g. `https://your-app-domain.com`)
   - **Redirect URLs:** Include `https://your-app-domain.com/staff/activate-account` and `https://your-app-domain.com/staff/reset-password`
6. Save changes and click **Send Test Email** in Supabase.

### Option B: Brevo (Sendinblue) SMTP
1. Create an account at [https://www.brevo.com](https://www.brevo.com) and verify your sender domain/email.
2. Go to **SMTP & API** -> **SMTP** to retrieve your SMTP login and SMTP key.
3. In **Supabase Dashboard** -> **Authentication** -> **SMTP Settings**, enter:
   - **Host:** `smtp-relay.brevo.com`
   - **Port:** `587`
   - **Username:** Your Brevo account email
   - **Password:** Your Brevo SMTP key
4. Save and test.

---

## 3. Server-Side Secrets for Transactional Lifecycle Emails

Add the following **server-only** environment secrets (never prefix with `VITE_` and never expose in browser code):

| Secret Variable | Purpose | Example |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side Supabase Auth Admin API & DB logging | `sb_secret_...` |
| `EMAIL_PROVIDER` | Active transactional email provider (`resend`, `brevo`, or `supabase_only`) | `resend` |
| `EMAIL_FROM_ADDRESS` | Verified sender email address | `no-reply@msrtc.gov.in` |
| `EMAIL_FROM_NAME` | Official sender display name | `MSRTC — Where Is My Lal Pari` |
| `RESEND_API_KEY` | Server secret when `EMAIL_PROVIDER=resend` | `re_...` |
| `BREVO_API_KEY` | Server secret when `EMAIL_PROVIDER=brevo` | `xkeysib-...` |
| `SMTP_CONFIGURED_IN_SUPABASE` | Set to `true` once Custom SMTP is enabled in Supabase Auth | `true` |
| `APP_BASE_URL` | Canonical public URL for activation & login links | `https://your-app-domain.com` |

---

## 4. Customizing Supabase Email Templates (Optional)

In **Supabase Dashboard** -> **Authentication** -> **Email Templates**:
- **Invite user:** Ensure the confirmation link points to `{{ .ConfirmationURL }}` (which automatically preserves the `redirectTo=/staff/activate-account` route and token hash).
- **Reset password:** Ensure the link points to `{{ .ConfirmationURL }}` (which routes to `/staff/reset-password`).
- Never include plaintext passwords, internal database IDs, or access tokens in template copy.

---

## 5. Future Channel Extension (SMS / WhatsApp)

The backend notification architecture in `/server/notifications/` is channel-agnostic (`NotificationChannel = 'email' | 'in_app' | 'sms' | 'whatsapp'`).
To add SMS or WhatsApp in a future phase:
1. Implement `NotificationProvider` in `/server/notifications/providers.ts` (e.g., MSG91 / Twilio / Meta WhatsApp Cloud API).
2. Store provider credentials strictly as server-only environment secrets.
3. Register the provider in `NotificationService` without changing database tables (`email_delivery_logs.channel` and `user_notifications.channel` already support `'sms'` and `'whatsapp'`).
