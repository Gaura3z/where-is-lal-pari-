// =============================================================================
// WHERE IS MY LAL PARI — OFFICIAL GOVERNMENT-STYLE MSRTC EMAIL TEMPLATES
//
// Format:
//   - Formal Maharashtra State Government / MSRTC official dispatch style.
//   - Every dynamic string is HTML-escaped to prevent injection/XSS in email clients.
//   - NEVER transmits plaintext passwords, access tokens, or internal secrets.
//   - Only safe, verified HTTPS/HTTP URLs are rendered as action links.
// =============================================================================

import type { EmailNotificationEventType, RenderedEmailTemplate } from './types.ts';

function escapeHtml(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeSafeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function formatOfficialIstTimestamp(isoDate?: string | null): string {
  const parsed = isoDate ? new Date(isoDate) : new Date();
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(safeDate) + ' IST'
    );
  } catch {
    return safeDate.toUTCString();
  }
}

interface TemplateFrameOptions {
  preheader: string;
  referenceCode: string;
  timestampIso?: string | null;
  badgeText: string;
  heading: string;
  greeting: string;
  introParagraph: string;
  detailRows: Array<{ label: string; value: string }>;
  noticeTitle?: string;
  noticeBody?: string;
  noticeTone?: 'info' | 'warning' | 'success' | 'danger';
  ctaLabel?: string;
  ctaUrl?: string | null;
  closingOfficialLine?: string;
  footerNote: string;
}

function renderMsrtcEmailShell(options: TemplateFrameOptions): string {
  const safeUrl = sanitizeSafeUrl(options.ctaUrl);
  const formattedDate = formatOfficialIstTimestamp(options.timestampIso);
  const tonePalette = {
    info: { bg: '#EFF6FF', border: '#BFDBFE', text: '#1E3A8A' },
    warning: { bg: '#FFFBEB', border: '#FDE68A', text: '#92400E' },
    success: { bg: '#ECFDF5', border: '#A7F3D0', text: '#065F46' },
    danger: { bg: '#FEF2F2', border: '#FECACA', text: '#991B1B' },
  }[options.noticeTone ?? 'info'];

  const detailsHtml = options.detailRows
    .map(
      (row) => `
      <tr>
        <td style="padding:10px 14px;border-bottom:1px solid #CBD5E1;font-size:13px;font-weight:600;color:#334155;width:38%;vertical-align:top;background-color:#F1F5F9;">
          ${escapeHtml(row.label)}
        </td>
        <td style="padding:10px 14px;border-bottom:1px solid #CBD5E1;font-size:13px;font-weight:500;color:#0F172A;vertical-align:top;background-color:#FFFFFF;">
          ${escapeHtml(row.value)}
        </td>
      </tr>`
    )
    .join('');

  const noticeBlock =
    options.noticeTitle && options.noticeBody
      ? `
      <div style="margin:20px 0;padding:14px 16px;border-radius:6px;background-color:${tonePalette.bg};border:1px solid ${tonePalette.border};border-left:4px solid ${tonePalette.text};color:${tonePalette.text};">
        <div style="font-size:13px;font-weight:700;margin-bottom:5px;text-transform:uppercase;letter-spacing:0.03em;">${escapeHtml(options.noticeTitle)}</div>
        <div style="font-size:13px;line-height:1.6;">${escapeHtml(options.noticeBody)}</div>
      </div>`
      : '';

  const ctaBlock =
    options.ctaLabel && safeUrl
      ? `
      <div style="margin:24px 0 12px 0;">
        <a href="${escapeHtml(safeUrl)}" style="display:inline-block;background-color:#0F1F3D;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;padding:13px 26px;border-radius:6px;letter-spacing:0.01em;">
          ${escapeHtml(options.ctaLabel)}
        </a>
        <p style="margin:12px 0 0 0;font-size:12px;color:#475569;word-break:break-all;line-height:1.5;">
          If the button above does not open directly, copy and paste this official link into your browser:<br />
          <a href="${escapeHtml(safeUrl)}" style="color:#1E3A8A;text-decoration:underline;">${escapeHtml(safeUrl)}</a>
        </p>
      </div>`
      : '';

  const closingLineBlock = options.closingOfficialLine
    ? `
      <p style="margin:20px 0 0 0;padding:12px 14px;background-color:#F8FAFC;border:1px solid #CBD5E1;border-radius:6px;font-size:13px;font-weight:700;color:#0F1F3D;line-height:1.55;">
        ${escapeHtml(options.closingOfficialLine)}
      </p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(options.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#EEF2F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(options.preheader)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#EEF2F6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" cellpadding="0" cellspacing="0" width="620" style="max-width:620px;width:100%;background-color:#FFFFFF;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;">
          <!-- MSRTC Official Crimson Stripe -->
          <tr>
            <td style="height:6px;background-color:#B91C1C;font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <!-- Official Government / MSRTC Letterhead -->
          <tr>
            <td style="background-color:#0F1F3D;padding:22px 28px;color:#FFFFFF;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:#FCA5A5;">
                Government of Maharashtra Undertaking
              </div>
              <div style="margin-top:4px;font-size:17px;font-weight:700;color:#FFFFFF;letter-spacing:0.01em;">
                Maharashtra State Road Transport Corporation (MSRTC)
              </div>
              <div style="margin-top:3px;font-size:13px;font-weight:500;color:#CBD5E1;">
                Where Is My Lal Pari — Official Staff Operations &amp; Onboarding Directorate
              </div>
            </td>
          </tr>
          <!-- Official Reference & Timestamp Strip -->
          <tr>
            <td style="background-color:#F8FAFC;border-bottom:1px solid #CBD5E1;padding:10px 28px;font-size:11px;color:#475569;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="left" style="font-weight:700;color:#0F1F3D;">
                    Ref. No.: ${escapeHtml(options.referenceCode)}
                  </td>
                  <td align="right" style="color:#475569;">
                    Date: ${escapeHtml(formattedDate)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Main Official Body -->
          <tr>
            <td style="padding:26px 28px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#B91C1C;margin-bottom:6px;">
                ${escapeHtml(options.badgeText)}
              </div>
              <h1 style="margin:0 0 14px 0;font-size:20px;line-height:1.35;font-weight:700;color:#0F1F3D;">
                ${escapeHtml(options.heading)}
              </h1>
              <p style="margin:0 0 12px 0;font-size:14px;line-height:1.65;color:#1E293B;font-weight:600;">
                ${escapeHtml(options.greeting)}
              </p>
              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.65;color:#334155;">
                ${escapeHtml(options.introParagraph)}
              </p>

              <!-- Official Particulars Table -->
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#475569;margin-bottom:6px;">
                Recorded Staff Particulars
              </div>
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid #CBD5E1;border-collapse:collapse;">
                ${detailsHtml}
              </table>

              ${noticeBlock}
              ${ctaBlock}
              ${closingLineBlock}

              <!-- Official Signature -->
              <div style="margin-top:24px;padding-top:16px;border-top:1px solid #E2E8F0;font-size:13px;line-height:1.55;color:#334155;">
                <div style="font-weight:700;color:#0F1F3D;">Central Staff Onboarding &amp; Operations Office</div>
                <div>Maharashtra State Road Transport Corporation (MSRTC)</div>
                <div style="font-size:12px;color:#64748B;">Where Is My Lal Pari — Official Digital Transit System</div>
              </div>
            </td>
          </tr>
          <!-- Official Statutory Footer -->
          <tr>
            <td style="background-color:#F8FAFC;border-top:1px solid #CBD5E1;padding:16px 28px;font-size:11.5px;line-height:1.55;color:#64748B;">
              <p style="margin:0 0 6px 0;">${escapeHtml(options.footerNote)}</p>
              <p style="margin:0;color:#64748B;">
                <strong>Official Security Advisory:</strong> This is a system-generated official government portal communication. Do not forward single-use activation links or share your personal portal credentials with anyone.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface RegistrationSubmittedTemplateInput {
  employeeName: string;
  employeeCode: string;
  email?: string | null;
  phone?: string | null;
  designation: string;
  roleName: string;
  department?: string | null;
  divisionName?: string | null;
  depotName?: string | null;
  requestSource?: string | null;
  submittedAt?: string | null;
  approverLabel?: string | null;
  statusPageUrl?: string | null;
}

export function buildRegistrationSubmittedEmail(
  input: RegistrationSubmittedTemplateInput
): RenderedEmailTemplate {
  const subject = `MSRTC Official Notice: Staff Registration Received — ${input.employeeName} (${input.employeeCode})`;
  const submittedStamp = formatOfficialIstTimestamp(input.submittedAt);
  const sourceLabel =
    input.requestSource === 'officer_created'
      ? 'Officer-Initiated Onboarding Request'
      : 'Official Staff Self-Registration';

  const detailRows: Array<{ label: string; value: string }> = [
    { label: 'Full Name', value: input.employeeName },
    { label: 'MSRTC Employee ID', value: input.employeeCode },
    ...(input.email ? [{ label: 'Official Email Address', value: input.email }] : []),
    ...(input.phone ? [{ label: 'Registered Mobile Number', value: input.phone }] : []),
    { label: 'Assigned Role', value: input.roleName },
    { label: 'Designation', value: input.designation || input.roleName },
    ...(input.department ? [{ label: 'Department', value: input.department }] : []),
    ...(input.divisionName ? [{ label: 'MSRTC Division', value: input.divisionName }] : []),
    ...(input.depotName ? [{ label: 'MSRTC Depot', value: input.depotName }] : []),
    { label: 'Registration Channel', value: sourceLabel },
    { label: 'Registration Date & Time', value: submittedStamp },
    {
      label: 'Reviewing Authority',
      value: input.approverLabel || 'MSRTC Head Office / Designated Senior Officer',
    },
    { label: 'Current Application Status', value: 'Pending Head Office / Senior Officer Approval' },
  ];

  const html = renderMsrtcEmailShell({
    preheader: `You have successfully registered for Where Is My Lal Pari (${input.employeeCode}). Your approval request has been forwarded to the Head Office.`,
    referenceCode: `MSRTC/WIMLP/REG/${input.employeeCode}`,
    timestampIso: input.submittedAt,
    badgeText: 'Official Staff Registration Confirmation',
    heading: 'You Have Successfully Registered for Where Is My Lal Pari',
    greeting: `Dear ${input.employeeName},`,
    introParagraph:
      'You have successfully registered for the Where Is My Lal Pari — MSRTC Staff Operations Portal. All particulars submitted by you have been recorded in the official MSRTC registry as detailed below.',
    detailRows,
    noticeTitle: 'Approval & Credential Issuance Procedure',
    noticeBody:
      'Your application has been routed to your designated Senior Officer / Head Office for verification against official MSRTC personnel records. Once approved, our system will send you an official Account Activation email containing a secure one-time link where you can generate or set your unique individual staff password.',
    noticeTone: 'info',
    ctaLabel: input.statusPageUrl ? 'Track Official Registration Status' : undefined,
    ctaUrl: input.statusPageUrl,
    closingOfficialLine:
      'Your approval request has been forwarded to the Head Office / Senior Approving Officer for verification and approval.',
    footerNote:
      'Issued electronically by the MSRTC Where Is My Lal Pari Staff Onboarding System. No physical signature is required.',
  });

  const text = [
    `GOVERNMENT OF MAHARASHTRA UNDERTAKING`,
    `MAHARASHTRA STATE ROAD TRANSPORT CORPORATION (MSRTC)`,
    `Where Is My Lal Pari — Official Staff Operations Portal`,
    `Ref. No.: MSRTC/WIMLP/REG/${input.employeeCode}`,
    `Date: ${submittedStamp}`,
    ``,
    `Dear ${input.employeeName},`,
    ``,
    `You have successfully registered for Where Is My Lal Pari (MSRTC Staff Operations Portal).`,
    ``,
    `RECORDED STAFF PARTICULARS:`,
    `- Full Name: ${input.employeeName}`,
    `- MSRTC Employee ID: ${input.employeeCode}`,
    input.email ? `- Official Email: ${input.email}` : null,
    input.phone ? `- Mobile Number: ${input.phone}` : null,
    `- Role: ${input.roleName}`,
    `- Designation: ${input.designation || input.roleName}`,
    input.department ? `- Department: ${input.department}` : null,
    input.divisionName ? `- Division: ${input.divisionName}` : null,
    input.depotName ? `- Depot: ${input.depotName}` : null,
    `- Reviewing Authority: ${input.approverLabel || 'MSRTC Head Office / Senior Approving Officer'}`,
    `- Status: Pending Head Office / Senior Officer Approval`,
    ``,
    `Once your Senior Officer approves your registration, you will receive an official Account Activation email with a secure link to generate or set your unique staff password.`,
    input.statusPageUrl ? `Track Status: ${input.statusPageUrl}` : null,
    ``,
    `Your approval request has been forwarded to the Head Office / Senior Approving Officer for verification and approval.`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { eventType: 'registration_submitted', subject, html, text };
}

export interface RegistrationApprovedTemplateInput {
  employeeName: string;
  employeeCode: string;
  email?: string | null;
  phone?: string | null;
  designation: string;
  roleName: string;
  department?: string | null;
  divisionName?: string | null;
  depotName?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  activationUrl: string;
}

export function buildRegistrationApprovedEmail(
  input: RegistrationApprovedTemplateInput
): RenderedEmailTemplate {
  const subject = `MSRTC Official Approval: Activate Your Staff Account — ${input.employeeName} (${input.employeeCode})`;
  const approvedStamp = formatOfficialIstTimestamp(input.approvedAt);

  const detailRows: Array<{ label: string; value: string }> = [
    { label: 'Full Name', value: input.employeeName },
    { label: 'MSRTC Employee ID', value: input.employeeCode },
    ...(input.email ? [{ label: 'Official Login Email', value: input.email }] : []),
    ...(input.phone ? [{ label: 'Registered Mobile Number', value: input.phone }] : []),
    { label: 'Approved Role', value: input.roleName },
    { label: 'Approved Designation', value: input.designation || input.roleName },
    ...(input.department ? [{ label: 'Department', value: input.department }] : []),
    ...(input.divisionName ? [{ label: 'Division Scope', value: input.divisionName }] : []),
    ...(input.depotName ? [{ label: 'Depot Scope', value: input.depotName }] : []),
    ...(input.approvedByName ? [{ label: 'Approved By (Senior Officer)', value: input.approvedByName }] : []),
    { label: 'Approval Date & Time', value: approvedStamp },
    { label: 'Account Status', value: 'Approved — Account Activation Pending' },
  ];

  const html = renderMsrtcEmailShell({
    preheader: `Official Approval: Your MSRTC staff account (${input.employeeCode}) has been approved. Open your secure link to generate/set your unique password.`,
    referenceCode: `MSRTC/WIMLP/APR/${input.employeeCode}`,
    timestampIso: input.approvedAt,
    badgeText: 'Official Approval & Account Activation Dispatch',
    heading: 'Your MSRTC Staff Registration Has Been Approved',
    greeting: `Dear ${input.employeeName},`,
    introParagraph:
      'Your official staff registration for Where Is My Lal Pari has been verified and approved by the authorized MSRTC Senior Approving Officer. Please open the official secure activation link below to generate or set your unique personal staff password and activate portal access.',
    detailRows,
    noticeTitle: 'Unique Staff Password & Security Protocol',
    noticeBody:
      'To comply with government cybersecurity standards, every staff member must have a unique individual password that is never transmitted in plain email. On the secure activation page, you may click "Generate Unique Strong Password" for an automatically created unique password or enter your own strong password. This activation link is single-use and expires automatically.',
    noticeTone: 'success',
    ctaLabel: 'Activate Account & Generate / Set Password',
    ctaUrl: input.activationUrl,
    closingOfficialLine:
      'After activating your account, sign in to Where Is My Lal Pari using your MSRTC Employee ID or Official Email and your newly activated unique password.',
    footerNote:
      'Confidential official dispatch intended solely for the named MSRTC staff member. If this link expires, request a fresh activation dispatch from your Senior Approving Officer.',
  });

  const text = [
    `GOVERNMENT OF MAHARASHTRA UNDERTAKING`,
    `MAHARASHTRA STATE ROAD TRANSPORT CORPORATION (MSRTC)`,
    `Where Is My Lal Pari — Official Approval & Account Activation`,
    `Ref. No.: MSRTC/WIMLP/APR/${input.employeeCode}`,
    `Date: ${approvedStamp}`,
    ``,
    `Dear ${input.employeeName},`,
    ``,
    `Your official MSRTC staff registration has been approved by your Senior Approving Officer.`,
    ``,
    `APPROVED STAFF PARTICULARS:`,
    `- Full Name: ${input.employeeName}`,
    `- MSRTC Employee ID: ${input.employeeCode}`,
    input.email ? `- Official Email: ${input.email}` : null,
    `- Approved Role: ${input.roleName}`,
    `- Designation: ${input.designation || input.roleName}`,
    input.divisionName ? `- Division: ${input.divisionName}` : null,
    input.depotName ? `- Depot: ${input.depotName}` : null,
    input.approvedByName ? `- Approved By: ${input.approvedByName}` : null,
    ``,
    `ACTIVATE YOUR ACCOUNT & GENERATE/SET YOUR UNIQUE PASSWORD:`,
    `${input.activationUrl}`,
    ``,
    `Security Notice: For your protection, passwords are never sent in plain email. Open the secure single-use link above to generate a unique system-generated strong password or set your own.`,
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { eventType: 'registration_approved', subject, html, text };
}

export interface RegistrationRejectedTemplateInput {
  employeeName: string;
  employeeCode: string;
  designation: string;
  roleName: string;
  rejectionReason: string;
  divisionName?: string | null;
  depotName?: string | null;
  contactGuidance?: string | null;
}

export function buildRegistrationRejectedEmail(
  input: RegistrationRejectedTemplateInput
): RenderedEmailTemplate {
  const subject = `MSRTC Official Notice: Staff Registration Decision (${input.employeeCode})`;
  const detailRows = [
    { label: 'Full Name', value: input.employeeName },
    { label: 'MSRTC Employee ID', value: input.employeeCode },
    { label: 'Requested Role', value: input.roleName },
    { label: 'Requested Designation', value: input.designation || input.roleName },
    ...(input.divisionName ? [{ label: 'Division', value: input.divisionName }] : []),
    ...(input.depotName ? [{ label: 'Depot', value: input.depotName }] : []),
    { label: 'Official Decision', value: 'Not Approved / Rejected' },
  ];

  const guidance =
    input.contactGuidance ||
    'If you believe this decision was recorded in error or your posting details have been updated, please contact your Division Office or Depot Manager with your Employee ID for official verification.';

  const html = renderMsrtcEmailShell({
    preheader: `Official decision regarding your MSRTC staff registration request (${input.employeeCode}).`,
    referenceCode: `MSRTC/WIMLP/DEC/${input.employeeCode}`,
    badgeText: 'Official Staff Registration Decision',
    heading: 'Registration Request Not Approved',
    greeting: `Dear ${input.employeeName},`,
    introParagraph:
      'Your MSRTC staff registration request for Where Is My Lal Pari was reviewed by the designated Senior Approving Officer and could not be approved at this time.',
    detailRows,
    noticeTitle: 'Recorded Official Remark',
    noticeBody: `${input.rejectionReason} — ${guidance}`,
    noticeTone: 'danger',
    footerNote:
      'No staff account was activated for this request. Contact your Depot Manager or Division Office for clarification.',
  });

  const text = [
    `MAHARASHTRA STATE ROAD TRANSPORT CORPORATION (MSRTC)`,
    `Where Is My Lal Pari — Official Registration Decision (${input.employeeCode})`,
    ``,
    `Dear ${input.employeeName},`,
    `Your MSRTC staff registration request could not be approved.`,
    `Employee ID: ${input.employeeCode}`,
    `Recorded Reason: ${input.rejectionReason}`,
    `Guidance: ${guidance}`,
  ].join('\n');

  return { eventType: 'registration_rejected', subject, html, text };
}

export interface AccountActivatedTemplateInput {
  employeeName: string;
  employeeCode: string;
  designation: string;
  roleName: string;
  divisionName?: string | null;
  depotName?: string | null;
  staffLoginUrl?: string | null;
}

export function buildAccountActivatedEmail(
  input: AccountActivatedTemplateInput
): RenderedEmailTemplate {
  const subject = `MSRTC Official Confirmation: Staff Account Activated (${input.employeeCode})`;
  const detailRows = [
    { label: 'Full Name', value: input.employeeName },
    { label: 'MSRTC Employee ID', value: input.employeeCode },
    { label: 'Approved Role', value: input.roleName },
    { label: 'Designation', value: input.designation || input.roleName },
    ...(input.divisionName ? [{ label: 'Division', value: input.divisionName }] : []),
    ...(input.depotName ? [{ label: 'Depot', value: input.depotName }] : []),
    { label: 'Account Status', value: 'Active & Authorized' },
  ];

  const html = renderMsrtcEmailShell({
    preheader: `Your official MSRTC staff account (${input.employeeCode}) is now active.`,
    referenceCode: `MSRTC/WIMLP/ACT/${input.employeeCode}`,
    badgeText: 'Official Account Activation Confirmation',
    heading: 'Your MSRTC Staff Account Is Now Active',
    greeting: `Dear ${input.employeeName},`,
    introParagraph:
      'Your unique personal password has been securely registered and your official MSRTC staff account is now active. You may sign in to Where Is My Lal Pari using your MSRTC Employee ID or registered official email address.',
    detailRows,
    noticeTitle: 'Security Confirmation',
    noticeBody:
      'If you did not perform this activation, immediately notify your Division Office or MSRTC Corporation Head Office so your account can be secured.',
    noticeTone: 'success',
    ctaLabel: input.staffLoginUrl ? 'Sign In to MSRTC Staff Portal' : undefined,
    ctaUrl: input.staffLoginUrl,
    footerNote:
      'Access permissions are enforced automatically based on your assigned MSRTC role and organizational scope.',
  });

  const text = [
    `MAHARASHTRA STATE ROAD TRANSPORT CORPORATION (MSRTC)`,
    `Where Is My Lal Pari — Official Staff Account Activated (${input.employeeCode})`,
    ``,
    `Dear ${input.employeeName},`,
    `Your MSRTC staff account is now active.`,
    `Employee ID: ${input.employeeCode}`,
    `Role: ${input.roleName}`,
    input.staffLoginUrl ? `Staff Portal Sign In: ${input.staffLoginUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return { eventType: 'account_activated', subject, html, text };
}

export interface PasswordResetTemplateInput {
  employeeName: string;
  employeeCode: string;
  resetUrl: string;
}

export function buildPasswordResetEmail(
  input: PasswordResetTemplateInput
): RenderedEmailTemplate {
  const subject = `MSRTC Official Security Notice: Password Reset Request (${input.employeeCode})`;
  const detailRows = [
    { label: 'Full Name', value: input.employeeName },
    { label: 'MSRTC Employee ID', value: input.employeeCode },
    { label: 'Security Workflow', value: 'Verified One-Time Password Reset' },
  ];

  const html = renderMsrtcEmailShell({
    preheader: 'Use this secure official link to reset your MSRTC staff portal password.',
    referenceCode: `MSRTC/WIMLP/PWD/${input.employeeCode}`,
    badgeText: 'Official Account Security Dispatch',
    heading: 'Reset Your MSRTC Staff Password',
    greeting: `Dear ${input.employeeName},`,
    introParagraph:
      'A password reset was requested for your MSRTC staff account. Use the official single-use link below to set a new unique strong password.',
    detailRows,
    noticeTitle: 'Did Not Request This Reset?',
    noticeBody:
      'You may safely ignore this message. Your current password remains unchanged unless you complete the reset form.',
    noticeTone: 'warning',
    ctaLabel: 'Set New Password',
    ctaUrl: input.resetUrl,
    footerNote:
      'Password reset links are generated securely and expire automatically after a short window.',
  });

  const text = [
    `MAHARASHTRA STATE ROAD TRANSPORT CORPORATION (MSRTC)`,
    `Password Reset Request (${input.employeeCode})`,
    ``,
    `Dear ${input.employeeName},`,
    `Use this official secure link to reset your password: ${input.resetUrl}`,
  ].join('\n');

  return { eventType: 'password_reset', subject, html, text };
}

export function getSampleTemplatePreviews(appBaseUrl: string): Array<{
  eventType: EmailNotificationEventType;
  label: string;
  subject: string;
  html: string;
}> {
  const safeBase = sanitizeSafeUrl(appBaseUrl) ?? 'https://portal.msrtc-lal-pari.in';
  const samples = [
    {
      label: 'A. Official Registration Confirmation (Immediate)',
      rendered: buildRegistrationSubmittedEmail({
        employeeName: 'Rajesh Kulkarni',
        employeeCode: 'EMP-VJP-0412',
        email: 'rajesh.kulkarni@msrtc.gov.in',
        phone: '+91 98220 11223',
        designation: 'Depot Operations Officer',
        roleName: 'Depot Operations',
        department: 'Depot Operations & Dispatch',
        divisionName: 'Chhatrapati Sambhajinagar Division',
        depotName: 'Vaijapur Depot',
        requestSource: 'self_registration',
        approverLabel: 'Division Controller (Chhatrapati Sambhajinagar)',
        statusPageUrl: `${safeBase}/staff/registration-status`,
      }),
    },
    {
      label: 'B. Official Approval & Activation Dispatch',
      rendered: buildRegistrationApprovedEmail({
        employeeName: 'Rajesh Kulkarni',
        employeeCode: 'EMP-VJP-0412',
        email: 'rajesh.kulkarni@msrtc.gov.in',
        phone: '+91 98220 11223',
        designation: 'Depot Operations Officer',
        roleName: 'Depot Operations',
        department: 'Depot Operations & Dispatch',
        divisionName: 'Chhatrapati Sambhajinagar Division',
        depotName: 'Vaijapur Depot',
        approvedByName: 'Division Controller',
        activationUrl: `${safeBase}/staff/activate-account`,
      }),
    },
    {
      label: 'C. Official Registration Decision (Rejected)',
      rendered: buildRegistrationRejectedEmail({
        employeeName: 'Rajesh Kulkarni',
        employeeCode: 'EMP-VJP-0412',
        designation: 'Depot Operations Officer',
        roleName: 'Depot Operations',
        divisionName: 'Chhatrapati Sambhajinagar Division',
        depotName: 'Vaijapur Depot',
        rejectionReason: 'Employee ID does not match the current Vaijapur Depot muster roll.',
      }),
    },
    {
      label: 'D. Official Account Activated Confirmation',
      rendered: buildAccountActivatedEmail({
        employeeName: 'Rajesh Kulkarni',
        employeeCode: 'EMP-VJP-0412',
        designation: 'Depot Operations Officer',
        roleName: 'Depot Operations',
        divisionName: 'Chhatrapati Sambhajinagar Division',
        depotName: 'Vaijapur Depot',
        staffLoginUrl: `${safeBase}/staff/login`,
      }),
    },
    {
      label: 'E. Official Password Reset Dispatch',
      rendered: buildPasswordResetEmail({
        employeeName: 'Rajesh Kulkarni',
        employeeCode: 'EMP-VJP-0412',
        resetUrl: `${safeBase}/staff/reset-password`,
      }),
    },
  ];

  return samples.map((item) => ({
    eventType: item.rendered.eventType,
    label: item.label,
    subject: item.rendered.subject,
    html: item.rendered.html,
  }));
}
