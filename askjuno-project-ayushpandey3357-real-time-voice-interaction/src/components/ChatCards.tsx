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
import { formatLocationDisplay } from '../lib/valueFirst';
import {
  academicPrompt,
  academicRoute,
  academicStage,
  defaultAcademicRoute,
  getAcademicFieldPlan,
  validateAcademicAnswer,
  type AcademicField,
} from '../lib/academicLevel';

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

function academicFormKey(field: AcademicField): keyof AcademicDetails {
  switch (field) {
    case 'qualification': return 'qualification';
    case 'degreeName': return 'degreeName';
    case 'institution': return 'universityBoard';
    case 'graduationStatus': return 'graduationStatus';
    case 'graduationYear': return 'graduationYear';
    case 'percentageOrCgpa': return 'percentageOrCgpa';
    case 'specialization': return 'specialization';
    case 'class10Board': return 'class10Board';
    case 'class10PassingYear': return 'class10PassingYear';
    case 'class10Percentage': return 'class10Percentage';
    case 'bachelorDegreeName': return 'bachelorDegreeName';
    case 'bachelorInstitution': return 'bachelorInstitution';
    case 'bachelorGraduationYear': return 'bachelorGraduationYear';
    case 'bachelorPercentage': return 'bachelorPercentage';
  }
}

function formFieldsForRoute(stage: ReturnType<typeof academicStage>, route: ReturnType<typeof academicRoute>): AcademicField[] {
  const base = getAcademicFieldPlan(stage, route, { includeClass10: true, includeBachelorDetails: false });
  return (stage === 'undergraduate' || stage === 'unknown') && (route === 'bachelor' || route === 'master') && !base.includes('degreeName')
    ? (['degreeName', ...base] as AcademicField[])
    : base;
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
  const stage = academicStage(profile.level);
  const initialQualification =
    stage === 'postgraduate' || stage === 'doctoral'
      ? saved.degreeName || profile.academicQualification || saved.qualification || profile.profileFitAnswers?.qualification || ''
      : profile.academicQualification || saved.qualification || saved.degreeName || profile.profileFitAnswers?.qualification || '';
  const [form, setForm] = useState<AcademicDetails>({
    ...saved,
    qualification: initialQualification,
    degreeName: saved.degreeName || '',
    graduationStatus: saved.graduationStatus || '',
    graduationYear: saved.graduationYear || profile.passingYear || '',
    universityBoard: saved.universityBoard || '',
    percentageOrCgpa:
      saved.percentageOrCgpa ||
      (profile.marks !== '' ? `${profile.marks}%` : profile.profileFitAnswers?.academicScore || ''),
    specialization: saved.specialization || '',
    class10Board: saved.class10Board || '',
    class10PassingYear: saved.class10PassingYear || '',
    class10Percentage: saved.class10Percentage || '',
    bachelorDegreeName: saved.bachelorDegreeName || '',
    bachelorInstitution: saved.bachelorInstitution || '',
    bachelorGraduationYear: saved.bachelorGraduationYear || '',
    bachelorPercentage: saved.bachelorPercentage || '',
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
  const [formError, setFormError] = useState('');

  const update = (key: keyof AcademicDetails, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const primaryValue = (form.qualification || '').trim();
  const route = primaryValue ? academicRoute(stage, primaryValue) : defaultAcademicRoute(stage);
  const fields = formFieldsForRoute(stage, route);
  const previewProfile: StudentProfile = {
    ...profile,
    academicQualification: primaryValue || profile.academicQualification || '',
    academicDetails: { ...(profile.academicDetails ?? {}), ...form },
  };
  const primaryPrompt = academicPrompt(previewProfile, 'qualification', 'student', { includeClass10: true });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const emptyPrimaryProfile: StudentProfile = {
      ...previewProfile,
      academicQualification: '',
      academicDetails: { ...(profile.academicDetails ?? {}), ...form, qualification: '' },
    };
    const primaryCheck = validateAcademicAnswer(emptyPrimaryProfile, 'qualification', form.qualification || '', { includeClass10: true });
    if (!primaryCheck.valid || primaryCheck.value === undefined) {
      setFormError(primaryCheck.error || 'Enter your qualification.');
      return;
    }
    const normalizedPrimary = primaryCheck.value;
    const nextDetails: AcademicDetails = { ...(profile.academicDetails ?? {}), ...form };
    if (stage === 'postgraduate') {
      nextDetails.qualification = "Bachelor's Degree";
      nextDetails.degreeName = normalizedPrimary;
    } else if (stage === 'doctoral') {
      nextDetails.qualification = "Master's Degree";
      nextDetails.degreeName = normalizedPrimary;
    } else if (/bachelor/i.test(normalizedPrimary)) {
      nextDetails.qualification = "Bachelor's Degree";
    } else {
      nextDetails.qualification = normalizedPrimary;
    }
    const routeAfterPrimary = academicRoute(stage, normalizedPrimary);
    const previewAfterPrimary: StudentProfile = {
      ...profile,
      academicQualification: normalizedPrimary,
      academicDetails: nextDetails,
    };
    for (const field of formFieldsForRoute(stage, routeAfterPrimary)) {
      const key = academicFormKey(field);
      const result = validateAcademicAnswer(previewAfterPrimary, field, String(form[key] ?? ''), { includeClass10: true });
      if (!result.valid || result.value === undefined) {
        setFormError(result.error || 'Enter a valid academic detail.');
        return;
      }
      nextDetails[key] = result.value;
    }
    setFormError('');
    onSubmit(nextDetails);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs"
    >
      <div className="mb-3 flex items-center gap-2">
        <GraduationCap className="size-4 text-indigo-600" aria-hidden="true" />
        <h4 className="text-sm font-semibold text-neutral-800">
          Academic Profile for Eligibility Check
        </h4>
      </div>
      {formError && (
        <p role="alert" className="mb-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
          {formError}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={primaryPrompt.label}>
          <input
            value={form.qualification ?? ''}
            onChange={(e) => update('qualification', e.target.value)}
            placeholder={primaryPrompt.input?.placeholder}
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </FormField>
        {fields.map((field) => {
          const prompt = academicPrompt(previewProfile, field, 'student', { includeClass10: true });
          const key = academicFormKey(field);
          const value = String(form[key] ?? '');
          const label = `${prompt.label}${prompt.optional ? ' (optional)' : ''}`;
          return (
            <FormField key={field} label={label}>
              {field === 'graduationStatus' ? (
                <select
                  value={value}
                  onChange={(e) => update(key, e.target.value)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
                >
                  <option value="">Select…</option>
                  <option value="Completed">Completed</option>
                  <option value="Pursuing">Pursuing</option>
                </select>
              ) : (
                <input
                  value={value}
                  onChange={(e) => update(key, e.target.value)}
                  placeholder={prompt.input?.placeholder}
                  className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-indigo-300"
                />
              )}
            </FormField>
          );
        })}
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
        <FormField label="Entrance test / aptitude score (if applicable)">
          <input
            value={form.gmatGreScore ?? ''}
            onChange={(e) => update('gmatGreScore', e.target.value)}
            placeholder="e.g. GATE 650 / CAT 95%ile / N/A"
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
    formatLocationDisplay(profile.location) || profile.location || profile.destination || '',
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
