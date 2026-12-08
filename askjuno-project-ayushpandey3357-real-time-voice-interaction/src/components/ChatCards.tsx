import { useState } from 'react';
import {
  CheckCircle2,
  Sparkles,
  CalendarClock,
  GraduationCap,
  ShieldCheck,
  Compass,
} from 'lucide-react';
import type {
  AcademicDetails,
  ConsultationBooking,
  ConversationRichCard,
  StudentProfile,
} from '../types';
import { validateEmail, validateName } from '../lib/validation';
import { qualificationPlaceholder, universityPlaceholder } from '../lib/academicLevel';

export function RichCardView({ card }: { card: ConversationRichCard }) {
  const icon =
    card.kind === 'benefit-offer' ? (
      <Sparkles className="size-4 text-indigo-600" aria-hidden="true" />
    ) : card.kind === 'eligibility-assessment' || card.kind === 'profile-fit-report' ? (
      <ShieldCheck className="size-4 text-indigo-600" aria-hidden="true" />
    ) : card.kind === 'vertical-routing' ? (
      <Compass className="size-4 text-indigo-600" aria-hidden="true" />
    ) : (
      <GraduationCap className="size-4 text-indigo-600" aria-hidden="true" />
    );

  return (
    <div className="rounded-2xl border border-indigo-100 bg-white p-4 shadow-xs">
      <div className="flex items-start gap-2">
        <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-indigo-50">
          {icon}
        </div>
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-neutral-800">{card.title}</h4>
          {card.subtitle && (
            <p className="mt-0.5 text-xs text-neutral-500">{card.subtitle}</p>
          )}
        </div>
      </div>

      {card.bullets && card.bullets.length > 0 && (
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
          {card.bullets.map((bullet, idx) => (
            <li
              key={idx}
              className="flex items-start gap-1.5 rounded-lg bg-indigo-50/50 px-2.5 py-1.5 text-xs text-neutral-700"
            >
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-indigo-600" aria-hidden="true" />
              <span>{bullet}</span>
            </li>
          ))}
        </ul>
      )}

      {card.items && card.items.length > 0 && (
        <dl className="mt-3 space-y-2">
          {card.items.map((item, idx) => (
            <div key={idx} className="rounded-xl border border-neutral-100 bg-neutral-50/70 px-3 py-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                {item.label}
              </dt>
              <dd className="mt-0.5 text-xs leading-relaxed text-neutral-800">{item.value}</dd>
              {item.note && (
                <p className="mt-1 text-[11px] text-indigo-700 break-all">{item.note}</p>
              )}
            </div>
          ))}
        </dl>
      )}

      {card.table && card.table.headers.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50">
                {card.table.headers.map((header, idx) => (
                  <th key={idx} className="px-3 py-2 font-semibold text-neutral-600">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {card.table.rows.map((row, rowIdx) => (
                <tr key={rowIdx} className="border-b border-neutral-100 last:border-b-0">
                  {row.map((cell, cellIdx) => (
                    <td
                      key={cellIdx}
                      className={`px-3 py-2 align-top ${
                        cellIdx === 0 ? 'font-medium text-neutral-800' : 'text-neutral-600'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {card.note && (
        <p className="mt-3 rounded-lg bg-amber-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-900">
          {card.note}
        </p>
      )}
    </div>
  );
}

export function AcademicProfileForm({
  profile,
  onSubmit,
  onCancel,
}: {
  profile: StudentProfile;
  onSubmit: (details: AcademicDetails) => void;
  onCancel: () => void;
}) {
  const saved = profile.academicDetails ?? {};
  const [form, setForm] = useState<AcademicDetails>({
    qualification:
      saved.qualification ||
      profile.academicQualification ||
      profile.profileFitAnswers?.qualification ||
      '',
    graduationYear: saved.graduationYear || profile.passingYear || '',
    universityBoard: saved.universityBoard || '',
    percentageOrCgpa:
      saved.percentageOrCgpa ||
      (profile.marks !== '' ? `${profile.marks}%` : profile.profileFitAnswers?.academicScore || ''),
    backlogs: saved.backlogs || '0',
    englishTestScore:
      saved.englishTestScore ||
      profile.profileFitAnswers?.englishProficiency ||
      '',
    gmatGreScore:
      saved.gmatGreScore ||
      (profile.entranceScore !== '' ? String(profile.entranceScore) : ''),
    workExperience:
      saved.workExperience ||
      profile.profileFitAnswers?.workExperience ||
      '',
  });

  const update = (key: keyof AcademicDetails, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(form);
      }}
      className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs"
    >
      <div className="mb-3 flex items-center gap-2">
        <GraduationCap className="size-4 text-indigo-600" aria-hidden="true" />
        <h4 className="text-sm font-semibold text-neutral-800">
          Academic Profile for Eligibility Check
        </h4>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Current qualification">
          <input
            value={form.qualification ?? ''}
            onChange={(e) => update('qualification', e.target.value)}
            placeholder={qualificationPlaceholder(profile.level)}
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Graduation year">
          <input
            value={form.graduationYear ?? ''}
            onChange={(e) => update('graduationYear', e.target.value)}
            placeholder="e.g. 2025"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="University / Board">
          <input
            value={form.universityBoard ?? ''}
            onChange={(e) => update('universityBoard', e.target.value)}
            placeholder={universityPlaceholder(profile.level)}
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Academic percentage / CGPA">
          <input
            value={form.percentageOrCgpa ?? ''}
            onChange={(e) => update('percentageOrCgpa', e.target.value)}
            placeholder="e.g. 78% or 8.2 CGPA"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Backlogs (if applicable)">
          <input
            value={form.backlogs ?? ''}
            onChange={(e) => update('backlogs', e.target.value)}
            placeholder="e.g. 0 or None"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="English proficiency test score">
          <input
            value={form.englishTestScore ?? ''}
            onChange={(e) => update('englishTestScore', e.target.value)}
            placeholder="e.g. IELTS 7.0 / TOEFL 98 / Not yet taken"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="GMAT / GRE / Entrance score (if applicable)">
          <input
            value={form.gmatGreScore ?? ''}
            onChange={(e) => update('gmatGreScore', e.target.value)}
            placeholder="e.g. GMAT 680 / CAT 95%ile / N/A"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Work experience (if applicable)">
          <input
            value={form.workExperience ?? ''}
            onChange={(e) => update('workExperience', e.target.value)}
            placeholder="e.g. 2 years in product analytics"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          className="rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Check My Eligibility
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
        >
          Skip for now
        </button>
      </div>
    </form>
  );
}

export function ConsultationBookingForm({
  type,
  profile,
  onSubmit,
  onCancel,
}: {
  type: 'study-abroad' | 'indian-admissions';
  profile: StudentProfile;
  onSubmit: (booking: ConsultationBooking) => void;
  onCancel: () => void;
}) {
  const defaultDest = [
    profile.location || profile.destination || '',
    profile.level || '',
    profile.course || '',
  ]
    .filter(Boolean)
    .join(' · ');

  const [name, setName] = useState(profile.studentName || profile.parentName || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [email, setEmail] = useState(profile.studentEmail || '');
  const [preferredTime, setPreferredTime] = useState('Weekday evening (5–7 PM IST)');
  const [destinationCourse, setDestinationCourse] = useState(defaultDest);
  const [consent, setConsent] = useState(true);
  const [formError, setFormError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nameCheck = validateName(name);
    if (!nameCheck.valid) {
      setFormError(nameCheck.error || 'Please enter your name.');
      return;
    }
    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      setFormError(emailCheck.error || 'Please enter a valid email address.');
      return;
    }
    if (!phone.trim() || phone.trim().length < 7) {
      setFormError('Please enter a valid phone number.');
      return;
    }
    if (!consent) {
      setFormError('Please confirm consent so our counsellor can contact you.');
      return;
    }
    setFormError('');
    onSubmit({
      type,
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      preferredTime: preferredTime.trim(),
      destinationCourse: destinationCourse.trim() || 'General admissions guidance',
      consent,
      submittedAt: new Date().toISOString(),
    });
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-xs"
    >
      <div className="mb-3 flex items-center gap-2">
        <CalendarClock className="size-4 text-indigo-600" aria-hidden="true" />
        <h4 className="text-sm font-semibold text-neutral-800">
          {type === 'study-abroad'
            ? 'Book Free Study Abroad Consultation'
            : 'Book Free Indian Admissions Consultation'}
        </h4>
      </div>
      {formError && (
        <p role="alert" className="mb-2 text-xs text-rose-600">
          {formError}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Full name *">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your full name"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Phone number *">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Email address *">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        <FormField label="Preferred time">
          <select
            value={preferredTime}
            onChange={(e) => setPreferredTime(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          >
            <option value="Weekday morning (10 AM–1 PM IST)">Weekday morning (10 AM–1 PM IST)</option>
            <option value="Weekday afternoon (2–5 PM IST)">Weekday afternoon (2–5 PM IST)</option>
            <option value="Weekday evening (5–7 PM IST)">Weekday evening (5–7 PM IST)</option>
            <option value="Weekend slot (11 AM–4 PM IST)">Weekend slot (11 AM–4 PM IST)</option>
          </select>
        </FormField>
      </div>
      <div className="mt-3">
        <FormField label="Destination / course">
          <input
            value={destinationCourse}
            onChange={(e) => setDestinationCourse(e.target.value)}
            placeholder="e.g. Australia · MBA Finance"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
      </div>
      <label className="mt-3 flex items-start gap-2 text-xs text-neutral-600">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 rounded border-neutral-300 text-indigo-600 focus:ring-indigo-500"
        />
        <span>
          I consent to be contacted and have my relevant profile details shared with the assigned{' '}
          {type === 'study-abroad' ? 'Study Abroad' : 'Indian Admissions'} counsellor.
        </span>
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          className="rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Confirm Free Consultation
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
        >
          Continue Exploring on My Own
        </button>
      </div>
    </form>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium text-neutral-500">{label}</span>
      {children}
    </label>
  );
}
