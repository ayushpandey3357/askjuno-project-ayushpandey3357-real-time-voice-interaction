// ============================================================================
// ASK JUNO — mailer: CSV report + email delivery
// ============================================================================
//
// Builds the admission CSV report and sends a personalised email with the CSV
// attached. Providers: Resend (HTTP), SMTP (nodemailer), or mock (dry-run to
// server/outbox). Credentials live only on the backend (env vars).
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUTBOX_DIR = process.env.OUTBOX_DIR
  ? path.resolve(process.env.OUTBOX_DIR)
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'askjuno-outbox')
    : path.join(__dirname, 'outbox');

const EMAIL_MODE = (process.env.EMAIL_MODE || 'mock').toLowerCase();
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || 'Ask Juno <onboarding@resend.dev>';
const SMTP_HOST = process.env.SMTP_HOST || '';
const SMTP_PORT = Number(process.env.SMTP_PORT) || 587;
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const SMTP_SECURE = (process.env.SMTP_SECURE || 'false') === 'true';

const FX_TO_INR = { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61, AUD: 55 };
const feeInINR = (c) => c.annualFees * (FX_TO_INR[c.currency] ?? 1);
const formatINR = (v) =>
  v === '' || v == null || Number.isNaN(Number(v)) ? '' : `₹${Number(v).toLocaleString('en-IN')}`;

function escapeCsv(value) {
  if (value == null) return '';
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}
function row(values) {
  return values.map(escapeCsv).join(',');
}

const SERVICE_LABELS = {
  scholarship: 'Scholarship',
  loan: 'Loan',
  sop: 'Free SOP',
  ielts: 'Free IELTS Class',
  internship: 'Free Guaranteed Internships',
  lor: 'LOR Keywords',
};

/**
 * Build the admission report CSV from the student's profile, recommendations
 * and scholarships. Unavailable fields are left blank.
 */
function buildReportCSV(profile, recommendations, scholarships) {
  const lines = [];
  lines.push(row(['Section', 'Field', 'Value']));
  lines.push(row(['Student Information', 'Full name', profile.fullName || profile.studentName || '']));
  lines.push(row(['Student Information', 'Email address', profile.studentEmail || profile.email || '']));
  lines.push(row(['Student Information', 'Study destination', profile.destination || '']));
  lines.push(row(['Student Information', 'Preferred country', profile.destination === 'India' ? 'India' : profile.destination === 'Abroad' ? (profile.preferredCountry || profile.location || '') : profile.destination || '']));
  lines.push(row(['Student Information', 'Preferred state / city', profile.preferredCity || profile.preferredState || profile.location || '']));
  lines.push(row(['Student Information', 'Programme level', profile.programmeLevel || profile.level || '']));
  lines.push(row(['Student Information', 'Preferred course', profile.preferredCourse || profile.course || '']));
  lines.push(row(['Student Information', 'Examination name', profile.examinationName || profile.examName || '']));
  lines.push(row(['Student Information', 'Academic marks / percentage / CGPA', (profile.marks != null && profile.marks !== '' ? `${profile.marks}%` : '') || (profile.percentage ? `${profile.percentage}%` : '') || (profile.cgpa ? `${profile.cgpa} CGPA` : '')]));
  lines.push(row(['Student Information', 'Passing year', profile.passingYear || '']));
  lines.push(row(['Student Information', 'Entrance examination score', (profile.entranceScore != null && profile.entranceScore !== '' ? `${profile.entranceScore}%` : '') || (profile.entranceExam ? `${profile.entranceExam}` : '')]));
  lines.push(row(['Student Information', 'Annual tuition budget', formatINR(profile.annualTuitionBudget || profile.budget)]));
  lines.push(row(['Student Information', 'Total education budget', formatINR(profile.totalBudget)]));
  lines.push(row(['Student Information', 'Accommodation preference', profile.accommodationType || profile.accommodation || '']));
  lines.push(row(['Student Information', 'Monthly accommodation budget', formatINR(profile.accommodationBudget || profile.hostelBudget)]));
  const svcList = profile.services || (profile.servicesStr ? String(profile.servicesStr).split(',').filter(Boolean) : []);
  if (svcList.length > 0) {
    lines.push(row(['Student Information', 'Additional services', svcList.map((s) => SERVICE_LABELS[s] || s).join(', ')]));
  }
  lines.push('');

  lines.push(row(['College', 'College name', 'Location', 'Course availability', 'Annual tuition fees', 'Hostel / accommodation fees', 'Admission eligibility', 'Previous-year cutoff', 'Placement information', 'College website', 'Official admission link', 'Data source']));
  for (const r of recommendations) {
    const c = r.college || r;
    const cutoff = profile.programmeLevel || profile.level ? c.cutoff?.[profile.programmeLevel || profile.level] : 0;
    lines.push(row(['College', c.name, `${c.city}, ${c.state}, ${c.country}`, (c.courses || []).join(', '), feeInINR(c).toLocaleString('en-IN'), (c.hostel && c.hostel !== 'See official website') ? c.hostel : '', c.admission, cutoff > 0 ? `${cutoff}%` : '', (c.placements && c.placements !== 'See official website') ? c.placements : '', c.sourceUrl, c.sourceUrl, c.source]));
  }
  lines.push('');

  lines.push(row(['Scholarship', 'Scholarship name', 'Eligibility', 'Scholarship amount', 'Application deadline', 'Official application link']));
  for (const s of scholarships) {
    lines.push(row(['Scholarship', s.name, s.eligibility, s.amount, s.deadline, s.applicationUrl || s.link]));
  }
  return lines.join('\n');
}

function buildTextBody(profile, recommendations, scholarships) {
  const name = profile.fullName || profile.studentName || 'there';
  const lines = [];
  lines.push(`Hi ${name},`);
  lines.push('');
  lines.push('Here is your personalised Ask Juno admission report, as requested. Below is a summary of your preferences and recommendations.');
  lines.push('');
  lines.push('— Your preferences —');
  if (profile.destination) lines.push(`Study destination: ${profile.destination}`);
  if (profile.preferredCity || profile.location) lines.push(`Preferred location: ${profile.preferredCity || profile.location}`);
  if (profile.programmeLevel || profile.level) lines.push(`Programme level: ${profile.programmeLevel || profile.level}`);
  if (profile.preferredCourse || profile.course) lines.push(`Preferred course: ${profile.preferredCourse || profile.course}`);
  if (profile.examinationName || profile.examName) lines.push(`Examination: ${profile.examinationName || profile.examName}`);
  if (profile.marks) lines.push(`Academic marks: ${profile.marks}%`);
  if (profile.passingYear) lines.push(`Passing year: ${profile.passingYear}`);
  if (profile.entranceScore) lines.push(`Entrance exam score: ${profile.entranceScore}%`);
  if (profile.annualTuitionBudget || profile.budget) lines.push(`Annual tuition budget: ${formatINR(profile.annualTuitionBudget || profile.budget)}`);
  if (profile.accommodationType || profile.accommodation) lines.push(`Accommodation: ${profile.accommodationType || profile.accommodation}`);
  if (profile.accommodationBudget || profile.hostelBudget) lines.push(`Monthly accommodation budget: ${formatINR(profile.accommodationBudget || profile.hostelBudget)}`);
  lines.push('');
  lines.push('— Recommended colleges —');
  if (recommendations.length === 0) lines.push('No recommendations were generated for the current preferences.');
  else recommendations.slice(0, 5).forEach((r, i) => {
    const c = r.college || r;
    lines.push(`${i + 1}. ${c.name} (${c.city}, ${c.country}) — fit score ${r.score || r.recommendationScore}/100 (${r.risk || r.recommendationCategory}). Fees: ${feeInINR(c).toLocaleString('en-IN')} INR/yr. ${c.sourceUrl}`);
  });
  lines.push('');
  lines.push('— Scholarship opportunities —');
  if (scholarships.length === 0) lines.push('No scholarships matched your eligibility at this time.');
  else scholarships.forEach((s) => lines.push(`• ${s.name} — ${s.amount} (deadline: ${s.deadline}). ${s.applicationUrl || s.link}`));
  lines.push('');
  lines.push('A complete CSV report with all details is attached. Recommendations are fit estimates, not admission guarantees. Always verify details on the official college website.');
  lines.push('');
  lines.push('Wishing you the best with your applications,');
  lines.push('— Ask Juno');
  return lines.join('\n');
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function buildHtmlBody(profile, recommendations, scholarships) {
  const name = profile.fullName || profile.studentName || 'there';
  const colleges = (recommendations || []).slice(0, 5).map((r, i) => {
    const c = r.college || r;
    return `<li><strong>${esc(c.name)}</strong> (${esc(c.city)}, ${esc(c.country)}) — fit score ${r.score || r.recommendationScore}/100 (${esc(r.risk || r.recommendationCategory)}). Fees: ${feeInINR(c).toLocaleString('en-IN')} INR/yr. <a href="${esc(c.sourceUrl)}">Website</a></li>`;
  }).join('');
  const schs = (scholarships || []).map((s) => `<li><strong>${esc(s.name)}</strong> — ${esc(s.amount)} (deadline: ${esc(s.deadline)}). <a href="${esc(s.applicationUrl || s.link)}">Apply</a></li>`).join('');
  return `<!doctype html><html><body style="font-family:Inter,system-ui,sans-serif;color:#1f2937;line-height:1.6">
  <p>Hi ${esc(name)},</p>
  <p>Here is your personalised Ask Juno admission report, as requested. A summary of your preferences and recommendations is below, and the full CSV report is attached.</p>
  <h3 style="color:#4f46e5">Your preferences</h3>
  <ul>
    ${profile.destination ? `<li>Study destination: ${esc(profile.destination)}</li>` : ''}
    ${(profile.preferredCity || profile.location) ? `<li>Preferred location: ${esc(profile.preferredCity || profile.location)}</li>` : ''}
    ${(profile.programmeLevel || profile.level) ? `<li>Programme level: ${esc(profile.programmeLevel || profile.level)}</li>` : ''}
    ${(profile.preferredCourse || profile.course) ? `<li>Preferred course: ${esc(profile.preferredCourse || profile.course)}</li>` : ''}
    ${(profile.examinationName || profile.examName) ? `<li>Examination: ${esc(profile.examinationName || profile.examName)}</li>` : ''}
    ${profile.marks ? `<li>Academic marks: ${esc(profile.marks)}%</li>` : ''}
    ${profile.annualTuitionBudget || profile.budget ? `<li>Annual tuition budget: ${esc(formatINR(profile.annualTuitionBudget || profile.budget))}</li>` : ''}
    ${(profile.accommodationType || profile.accommodation) ? `<li>Accommodation: ${esc(profile.accommodationType || profile.accommodation)}</li>` : ''}
  </ul>
  <h3 style="color:#4f46e5">Recommended colleges</h3>
  ${recommendations && recommendations.length ? `<ol>${colleges}</ol>` : '<p>No recommendations were generated for the current preferences.</p>'}
  <h3 style="color:#4f46e5">Scholarship opportunities</h3>
  ${scholarships && scholarships.length ? `<ul>${schs}</ul>` : '<p>No scholarships matched your eligibility at this time.</p>'}
  <p style="color:#6b7280;font-size:13px">Recommendations are fit estimates, not admission guarantees. Always verify details on the official college website. The complete CSV report is attached to this email.</p>
  <p>Wishing you the best with your applications,<br><strong>— Ask Juno</strong></p>
  </body></html>`;
}

async function sendViaResend({ to, subject, text, html, attachment, filename, contentType = 'text/csv' }) {
  const headers = { Authorization: `Bearer ${RESEND_API_KEY}` };
  let body;
  if (attachment != null) {
    const form = new FormData();
    form.append('from', EMAIL_FROM);
    form.append('to', to);
    form.append('subject', subject);
    form.append('text', text);
    form.append('html', html);
    form.append('attachments', new Blob([attachment], { type: contentType }), filename);
    body = form;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ from: EMAIL_FROM, to, subject, text, html });
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers,
    body,
  });
  if (!res.ok) throw new Error(`Resend API error (${res.status}): ${await res.text()}`);
  const data = await res.json();
  return { provider: 'resend', messageId: data.id };
}

async function sendViaSmtp({ to, subject, text, html, attachment, filename, contentType = 'text/csv' }) {
  const nodemailer = await import('nodemailer');
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
  const info = await transporter.sendMail({
    from: EMAIL_FROM,
    to, subject, text, html,
    attachments: [{ filename, content: attachment, contentType }],
  });
  return { provider: 'smtp', messageId: info.messageId };
}

async function sendViaMock({ to, subject, text, html, attachment, filename, contentType = 'text/csv', profile }) {
  if (!fs.existsSync(OUTBOX_DIR)) fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const base = `email-${stamp}`;
  if (attachment != null) {
    const ext = contentType === 'application/pdf' ? 'pdf' : 'csv';
    fs.writeFileSync(path.join(OUTBOX_DIR, `${base}.${ext}`), attachment, ext === 'pdf' ? undefined : 'utf8');
  }
  fs.writeFileSync(path.join(OUTBOX_DIR, `${base}.html`), html, 'utf8');
  fs.writeFileSync(path.join(OUTBOX_DIR, `${base}.meta.json`), JSON.stringify({ to, subject, mode: 'mock', profile }, null, 2), 'utf8');
  console.log(`[mock] Email staged to outbox for ${to} — subject: "${subject}". File: ${filename || `${base}.html`}`);
  return { provider: 'mock', messageId: `mock-${stamp}`, note: 'Dry-run: email written to outbox (no real email sent).' };
}

/**
 * Deliver the report email. Returns { success, messageId, provider, note }.
 */
export async function deliverReportEmail({ to, profile, recommendations, scholarships }) {
  const csv = buildReportCSV(profile, recommendations, scholarships);
  const filename = `askjuno-admission-report-${String(to).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.csv`;
  const firstName = (profile.fullName || profile.studentName || 'student').split(' ')[0];
  const subject = `Your Ask Juno admission report, ${firstName}`;
  const text = buildTextBody(profile, recommendations, scholarships);
  const html = buildHtmlBody(profile, recommendations, scholarships);

  if (EMAIL_MODE === 'resend') {
    if (!RESEND_API_KEY) throw new Error('EMAIL_MODE=resend but RESEND_API_KEY is not set.');
    return sendViaResend({ to, subject, text, html, attachment: csv, filename });
  }
  if (EMAIL_MODE === 'smtp') {
    if (!SMTP_HOST) throw new Error('EMAIL_MODE=smtp but SMTP_HOST is not set.');
    return sendViaSmtp({ to, subject, text, html, attachment: csv, filename });
  }
  return sendViaMock({ to, subject, text, html, attachment: csv, filename, profile });
}

/**
 * Deliver a chat transcript PDF. Returns { success, messageId, provider, note }.
 */
export async function deliverConversationPdf({ to, pdf, filename, name }) {
  const firstName = String(name || 'student').split(' ')[0];
  const subject = `Your Ask Juno conversation, ${firstName}`;
  const text = [
    `Hi ${firstName},`,
    '',
    'Here is your Ask Juno conversation as a PDF, as requested.',
    '',
    'The transcript is a planning aid. Check every college, fee, scholarship and deadline with the official provider before you act.',
    '',
    '— Ask Juno',
  ].join('\n');
  const html = `<!doctype html><html><body style="font-family:Inter,system-ui,sans-serif;color:#1f2937;line-height:1.6">
  <p>Hi ${esc(firstName)},</p>
  <p>Here is your Ask Juno conversation as a PDF, as requested.</p>
  <p>The transcript is a planning aid. Check every college, fee, scholarship and deadline with the official provider before you act.</p>
  <p>— Ask Juno</p>
  </body></html>`;
  const payload = {
    to,
    subject,
    text,
    html,
    attachment: pdf,
    filename,
    contentType: 'application/pdf',
  };
  if (EMAIL_MODE === 'resend') {
    if (!RESEND_API_KEY) throw new Error('EMAIL_MODE=resend but RESEND_API_KEY is not set.');
    return sendViaResend(payload);
  }
  if (EMAIL_MODE === 'smtp') {
    if (!SMTP_HOST) throw new Error('EMAIL_MODE=smtp but SMTP_HOST is not set.');
    return sendViaSmtp(payload);
  }
  return sendViaMock({ ...payload, profile: { studentName: name } });
}

/**
 * Deliver a plain account email (sign-up verification, password reset).
 * Same providers as reports: Resend, SMTP, or mock outbox. Throws on failure.
 */
export async function deliverAuthEmail({ to, subject, text, html }) {
  if (EMAIL_MODE === 'resend') {
    if (!RESEND_API_KEY) throw new Error('EMAIL_MODE=resend but RESEND_API_KEY is not set.');
    return sendViaResend({ to, subject, text, html });
  }
  if (EMAIL_MODE === 'smtp') {
    if (!SMTP_HOST) throw new Error('EMAIL_MODE=smtp but SMTP_HOST is not set.');
    return sendViaSmtp({ to, subject, text, html });
  }
  return sendViaMock({ to, subject, text, html, profile: { email: to, subject } });
}

export { buildReportCSV };
