// ============================================================================
// ASK JUNO — multi-page questionnaire flow
// ============================================================================
// Five separate questionnaire pages with back/continue navigation, validation
// and answer persistence. Academic, work and English questions come from the
// existing conditional onboarding engine, so they change with education level
// and live programme requirements. The final page is the results page.
// ============================================================================
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, Card } from './ui';
import { UniversityResultsPage } from './UniversityResultsPage';
import { api } from '../lib/api';
import {
  canonicalDegreeName,
  degreeOptionsForLevel,
  targetCourseCategory,
  targetDegreeForProfile,
  targetFieldOptions,
  targetFieldSelection,
  targetSpecialisationPlaceholder,
} from '../lib/academicDisciplines';
import { getLiveFxRates, loadLiveFxRates } from '../lib/fx';
import {
  QUESTIONNAIRE_BUDGET_MODES,
  QUESTIONNAIRE_CURRENCIES,
  QUESTIONNAIRE_LEVELS,
  QUESTIONNAIRE_PAGES,
  QUESTIONNAIRE_PRIORITIES,
  allowedPriorities,
  applyPriorities,
  budgetCurrencySymbol,
  changeQuestionnaireLevel,
  finalizeBudgetProfile,
  getAcademicPageQuestions,
  normalizeCountryLookupItems,
  prepareQuestionnaireProfile,
  syncAcademicAnswers,
  validateQuestionnairePage,
  type QuestionnairePageId,
} from '../lib/questionnaire';
import {
  applyOnboardingAnswer,
  UNKNOWN_REQUIREMENTS,
  type OnboardingQuestion,
  type ProgrammeRequirements,
} from '../lib/onboardingEngine';
import type { AudienceRole } from '../lib/roles';
import type { College, Destination, OnboardingAnswers, ProgrammeLevel, StudentProfile } from '../types';

const STATE_KEY = 'askjuno_questionnaire_state';
const GUEST_DATA_KEY = 'askjuno_guest_data';
const SESSION_KEY = 'askjuno_guest_session';

interface StoredQuestionnaireState {
  profile: StudentProfile;
  pageIndex: number;
  completed: boolean;
  savedIds: string[];
  compareIds: string[];
  compareColleges: Record<string, College>;
}

function readInitialState(): StoredQuestionnaireState {
  const fallback = (raw?: Partial<StudentProfile> | null): StoredQuestionnaireState => ({
    profile: prepareQuestionnaireProfile(raw),
    pageIndex: 0,
    completed: false,
    savedIds: [],
    compareIds: [],
    compareColleges: {},
  });
  try {
    const rawState = localStorage.getItem(STATE_KEY);
    if (rawState) {
      const parsed = JSON.parse(rawState) as Partial<StoredQuestionnaireState> | null;
      if (parsed && typeof parsed === 'object' && parsed.profile && typeof parsed.profile === 'object') {
        return {
          profile: prepareQuestionnaireProfile(parsed.profile),
          pageIndex: Math.min(4, Math.max(0, Number(parsed.pageIndex) || 0)),
          completed: Boolean(parsed.completed),
          savedIds: Array.isArray(parsed.savedIds) ? parsed.savedIds.filter((id): id is string => typeof id === 'string') : [],
          compareIds: Array.isArray(parsed.compareIds) ? parsed.compareIds.filter((id): id is string => typeof id === 'string').slice(0, 3) : [],
          compareColleges: parsed.compareColleges && typeof parsed.compareColleges === 'object' ? parsed.compareColleges : {},
        };
      }
    }
    const rawGuest = localStorage.getItem(GUEST_DATA_KEY);
    if (rawGuest) {
      const parsed = JSON.parse(rawGuest) as {
        profile?: Partial<StudentProfile>;
        savedCollegeIds?: unknown;
        comparedCollegeIds?: unknown;
      } | null;
      if (parsed?.profile && typeof parsed.profile === 'object') {
        const state = fallback(parsed.profile);
        state.savedIds = Array.isArray(parsed.savedCollegeIds)
          ? parsed.savedCollegeIds.filter((id): id is string => typeof id === 'string')
          : [];
        state.compareIds = Array.isArray(parsed.comparedCollegeIds)
          ? parsed.comparedCollegeIds.filter((id): id is string => typeof id === 'string').slice(0, 3)
          : [];
        return state;
      }
    }
  } catch {
    return fallback();
  }
  return fallback();
}

function createLocalSessionId(): string {
  const existing = localStorage.getItem(SESSION_KEY);
  if (existing?.startsWith('local-')) return existing;
  const id = `local-${window.crypto.randomUUID?.() ?? Date.now().toString(36)}`;
  localStorage.setItem(SESSION_KEY, id);
  return id;
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="mt-1 text-xs text-rose-600">{message}</p>;
}

function QuestionField({
  question,
  value,
  error,
  onChange,
}: {
  question: OnboardingQuestion;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const options = question.options || [];
  const storedValue = value || '';
  const isCustomValue = Boolean(question.allowCustom && storedValue && !options.some((option) => option.value.toLowerCase() === storedValue.toLowerCase()));
  const [customMode, setCustomMode] = useState(isCustomValue);
  const inputId = `q-${question.id}`;

  if (question.type === 'single') {
    if (options.length <= 6 && !question.allowCustom) {
      return (
        <fieldset className="space-y-1.5" id={inputId}>
          <legend className="text-sm font-medium text-neutral-800">
            {question.prompt}
            {question.optional && <span className="ml-1 text-xs font-normal text-neutral-400">(optional)</span>}
          </legend>
          <div className="flex flex-wrap gap-2 pt-1">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={storedValue === option.value}
                onClick={() => onChange(storedValue === option.value && question.optional ? '' : option.value)}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                  storedValue === option.value
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-600'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {question.help && <p className="text-xs text-neutral-400">{question.help}</p>}
          <FieldError message={error} />
        </fieldset>
      );
    }
    const selectValue = customMode ? '__other__' : (storedValue || '');
    return (
      <div className="space-y-1.5">
        <label htmlFor={inputId} className="block text-sm font-medium text-neutral-800">
          {question.prompt}
          {question.optional && <span className="ml-1 text-xs font-normal text-neutral-400">(optional)</span>}
        </label>
        <select
          id={inputId}
          value={selectValue}
          aria-invalid={Boolean(error)}
          onChange={(event) => {
            if (event.target.value === '__other__') {
              setCustomMode(true);
              onChange('');
            } else {
              setCustomMode(false);
              onChange(event.target.value);
            }
          }}
          className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
        >
          <option value="">Select…</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
          {question.allowCustom && <option value="__other__">Other (type your answer)</option>}
        </select>
        {(customMode || isCustomValue) && question.allowCustom && (
          <input
            type="text"
            aria-label={`${question.label} — other answer`}
            value={isCustomValue ? storedValue : ''}
            onChange={(event) => onChange(event.target.value)}
            placeholder="Type your answer"
            className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
          />
        )}
        {question.help && <p className="text-xs text-neutral-400">{question.help}</p>}
        <FieldError message={error} />
      </div>
    );
  }

  const skipOption = options.find((option) => option.value === 'Skip for now');
  const isSkipped = Boolean(skipOption && storedValue === skipOption.value);

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-neutral-800">
        {question.prompt}
        {question.optional && <span className="ml-1 text-xs font-normal text-neutral-400">(optional — leave blank or choose Skip for now)</span>}
      </label>
      <input
        id={inputId}
        type={question.type === 'number' ? 'number' : 'text'}
        value={isSkipped ? '' : storedValue}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
        placeholder={isSkipped ? 'Skipped for now' : (question.input?.placeholder || 'Type your answer')}
        className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
      />
      {skipOption && (
        <button
          type="button"
          aria-pressed={isSkipped}
          onClick={() => onChange(isSkipped ? '' : skipOption.value)}
          className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
            isSkipped
              ? 'border-indigo-600 bg-indigo-600 text-white'
              : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-600'
          }`}
        >
          {skipOption.label}
        </button>
      )}
      {question.help && <p className="text-xs text-neutral-400">{question.help}</p>}
      <FieldError message={error} />
    </div>
  );
}

export function QuestionnaireFlow({
  role,
  onRoleChange,
  onSignupReady,
  onBackToStart,
  onOpenChat,
  existingAccount = false,
}: {
  role: AudienceRole;
  onRoleChange: (role: AudienceRole) => void;
  onSignupReady: (profile: StudentProfile, sessionId: string) => void;
  onBackToStart?: () => void;
  onOpenChat?: () => void;
  existingAccount?: boolean;
}) {
  const [boot] = useState(readInitialState);
  const [profile, setProfile] = useState<StudentProfile>(boot.profile);
  const [pageIndex, setPageIndex] = useState(boot.pageIndex);
  const [completed, setCompleted] = useState(boot.completed);
  const [saved, setSaved] = useState<Set<string>>(() => new Set(boot.savedIds));
  const [compareIds, setCompareIds] = useState<string[]>(boot.compareIds);
  const [compareColleges, setCompareColleges] = useState<Record<string, College>>(boot.compareColleges);
  const [draft, setDraft] = useState<OnboardingAnswers>(boot.profile.onboardingAnswers || {});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [customDegreeMode, setCustomDegreeMode] = useState(false);
  const [pageErrors, setPageErrors] = useState<string[]>([]);
  const [storageError, setStorageError] = useState('');

  const [requirements, setRequirements] = useState<ProgrammeRequirements>(UNKNOWN_REQUIREMENTS);
  const [requirementsStatus, setRequirementsStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');

  const [countries, setCountries] = useState<string[]>([]);
  const [countryStatus, setCountryStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [countryReload, setCountryReload] = useState(0);

  const [fxRates, setFxRates] = useState<Record<string, number> | null>(() => getLiveFxRates());
  const [fxStatus, setFxStatus] = useState<'loading' | 'ready' | 'unavailable'>(() => (getLiveFxRates() ? 'ready' : 'loading'));

  const [budgetText, setBudgetText] = useState(() => {
    if (boot.profile.budgetInput !== '' && boot.profile.budgetInput != null) return String(boot.profile.budgetInput);
    if ((boot.profile.budgetCurrency || 'INR') === 'INR' && boot.profile.budget !== '' && boot.profile.budget != null) return String(boot.profile.budget);
    return '';
  });
  const [budgetCurrency, setBudgetCurrency] = useState(() => boot.profile.budgetCurrency || 'INR');
  const [budgetMode, setBudgetMode] = useState<'annual' | 'total'>(() => (boot.profile.budgetMode === 'total' ? 'total' : 'annual'));

  const page = QUESTIONNAIRE_PAGES[pageIndex] || QUESTIONNAIRE_PAGES[0];

  // Persist the questionnaire and mirror the guest profile so signup/merge can
  // use the same saved answers. No server/database schema changes are involved.
  useEffect(() => {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify({
        profile,
        pageIndex,
        completed,
        savedIds: [...saved],
        compareIds,
        compareColleges,
      }));
      let guest: Record<string, unknown> = {};
      try {
        const existing = localStorage.getItem(GUEST_DATA_KEY);
        if (existing) {
          const parsed = JSON.parse(existing);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) guest = parsed as Record<string, unknown>;
        }
      } catch {
        guest = {};
      }
      localStorage.setItem(GUEST_DATA_KEY, JSON.stringify({
        ...guest,
        role,
        profile,
        savedCollegeIds: [...saved],
        comparedCollegeIds: compareIds.slice(0, 3),
        recommendationIds: Array.isArray(guest.recommendationIds) ? guest.recommendationIds : [],
      }));
      setStorageError('');
    } catch {
      setStorageError('Your browser could not save your answers. Check local storage availability and retry.');
    }
  }, [profile, pageIndex, completed, saved, compareIds, compareColleges, role]);

  // Live country list from MeetUniversity lookup.
  useEffect(() => {
    let cancelled = false;
    setCountryStatus('loading');
    api.portal.lookup('countries')
      .then((res) => {
        if (cancelled) return;
        const list = normalizeCountryLookupItems(Array.isArray(res?.items) ? res.items : []);
        if (res?.enabled === false || res?.available === false || list.length === 0) {
          setCountries([]);
          setCountryStatus('unavailable');
          return;
        }
        setCountries(list);
        setCountryStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setCountries([]);
        setCountryStatus('unavailable');
      });
    return () => { cancelled = true; };
  }, [countryReload]);

  // Live FX for non-INR budgets.
  const refreshFx = async () => {
    setFxStatus('loading');
    const fx = await loadLiveFxRates();
    if (fx?.available) {
      setFxRates(fx.rates);
      setFxStatus('ready');
    } else {
      setFxRates(null);
      setFxStatus('unavailable');
    }
  };

  useEffect(() => {
    if (fxStatus !== 'loading') return;
    let cancelled = false;
    void loadLiveFxRates().then((fx) => {
      if (cancelled) return;
      if (fx?.available) {
        setFxRates(fx.rates);
        setFxStatus('ready');
      } else {
        setFxRates(null);
        setFxStatus('unavailable');
      }
    });
    return () => { cancelled = true; };
  }, [fxStatus]);

  // Programme requirements come only from live API rows. If unavailable, the
  // engine keeps general pathway rules and never invents a requirement.
  useEffect(() => {
    if (!profile.level || !profile.course) {
      setRequirements(UNKNOWN_REQUIREMENTS);
      setRequirementsStatus('idle');
      return;
    }
    let cancelled = false;
    setRequirementsStatus('loading');
    api.portal.programmeRequirements({
      destination: profile.destination || '',
      location: profile.location || 'Open to suggestions',
      level: profile.level,
      course: profile.course,
    })
      .then((res) => {
        if (cancelled) return;
        const req = res?.requirements;
        if (res?.enabled === false || res?.available === false || !req) {
          setRequirements(UNKNOWN_REQUIREMENTS);
          setRequirementsStatus('unavailable');
          return;
        }
        setRequirements({
          source: req.source || 'MeetUniversity programme rows',
          requiresGmatGre: req.requiresGmatGre ?? null,
          requiresWorkExperience: req.requiresWorkExperience ?? null,
          requiresWorkExperienceForMaster: req.requiresWorkExperienceForMaster ?? null,
          requiresEntranceExam: req.requiresEntranceExam ?? null,
          requiresEnglishTest: req.requiresEnglishTest ?? null,
        });
        setRequirementsStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setRequirements(UNKNOWN_REQUIREMENTS);
        setRequirementsStatus('unavailable');
      });
    return () => { cancelled = true; };
  }, [profile.level, profile.course, profile.destination, profile.location]);

  const goToPage = (index: number) => {
    setPageErrors([]);
    setFieldErrors({});
    setPageIndex(Math.min(4, Math.max(0, index)));
  };

  const goBack = () => {
    setPageErrors([]);
    setFieldErrors({});
    if (pageIndex === 0) {
      onBackToStart?.();
      return;
    }
    setPageIndex(pageIndex - 1);
  };

  const handleAnswerChange = (question: OnboardingQuestion, value: string) => {
    setPageErrors([]);
    setDraft((current) => ({ ...current, [question.id]: value }));
    const result = applyOnboardingAnswer(profile, question.id, value, requirements);
    if (result.ok) {
      setProfile(result.profile);
      setFieldErrors((current) => {
        if (!(question.id in current)) return current;
        const next = { ...current };
        delete next[question.id];
        return next;
      });
    } else {
      setFieldErrors((current) => ({ ...current, [question.id]: result.error }));
    }
  };

  const handleLevelChange = (level: ProgrammeLevel) => {
    setPageErrors([]);
    setFieldErrors({});
    setCustomDegreeMode(false);
    const next = changeQuestionnaireLevel(profile, level, requirements);
    setProfile(next);
    setDraft((current) => ({ ...current, ...(next.onboardingAnswers || {}) }));
  };

  const degreeOptions = degreeOptionsForLevel(profile.level).filter((degree) => degree !== 'Other');
  const showDegreeQuestion = degreeOptions.length > 0 && profile.level !== 'MBA';
  const currentDegree = String(profile.programmeName || '').trim();
  const degreeIsCustom = customDegreeMode || Boolean(currentDegree && !degreeOptions.includes(currentDegree));
  const degreeSelectValue = degreeIsCustom ? '__custom__' : currentDegree;

  const applyDegree = (value: string) => {
    const nextDegree = value.trim();
    if (!nextDegree) {
      setProfile((current) => ({
        ...current,
        programmeName: '',
        course: '',
        specialization: '',
        specializationSkipped: false,
      }));
      return;
    }
    const canonical = canonicalDegreeName(nextDegree);
    let next: StudentProfile = {
      ...profile,
      programmeName: canonical ?? nextDegree,
      course: '',
      specialization: '',
      specializationSkipped: false,
    };
    if (canonical === 'MBA' && profile.level !== 'MBA') {
      next = changeQuestionnaireLevel({ ...next, programmeName: 'MBA' }, 'MBA', requirements);
      next = { ...next, programmeName: 'MBA', course: '', specialization: '', specializationSkipped: false };
    }
    setProfile(next);
  };

  const handleDegreeSelect = (value: string) => {
    setPageErrors([]);
    if (value === '__custom__') {
      setCustomDegreeMode(true);
      applyDegree('');
      return;
    }
    setCustomDegreeMode(false);
    applyDegree(value);
  };

  const handleDegreeText = (value: string) => {
    setPageErrors([]);
    setCustomDegreeMode(true);
    applyDegree(value);
  };

  const targetDegree = targetDegreeForProfile(profile.level, profile.programmeName);
  const fieldOptions = targetFieldOptions(profile.level, profile.programmeName);
  const currentField = targetDegree
    ? String(profile.specialization || '').trim()
    : String(profile.course || '');
  const fieldIsCustom = Boolean(currentField) && !fieldOptions.some((option) => option.value === currentField);
  const fieldSelectValue = fieldIsCustom ? '__custom__' : currentField;

  const handleFieldSelect = (value: string) => {
    setPageErrors([]);
    setFieldErrors({});
    if (value === '__custom__') {
      const course = targetDegree ? targetCourseCategory(profile.programmeName) ?? profile.course : 'Other';
      setProfile((current) => ({
        ...current,
        course,
        specialization: '',
        specializationSkipped: false,
      }));
      return;
    }
    if (!value) {
      setProfile((current) => ({ ...current, course: '', specialization: '', specializationSkipped: false }));
      return;
    }
    const selection = targetFieldSelection(
      profile.level,
      profile.programmeName,
      value,
      profile.course,
    );
    if (!selection) return;
    setProfile((current) => ({
      ...current,
      course: selection.course,
      specialization: selection.specialization,
      specializationSkipped: false,
    }));
  };

  const handleDestinationChange = (destination: Destination) => {
    setPageErrors([]);
    setProfile((current) => ({
      ...current,
      destination,
      location: destination === 'India'
        ? 'Open to suggestions'
        : current.destination === 'India'
          ? ''
          : current.location,
    }));
  };

  const persistBudgetDraft = (patch: Partial<StudentProfile>) => {
    setProfile((current) => ({ ...current, ...patch }));
  };

  const continuePage = () => {
    setPageErrors([]);
    setFieldErrors({});

    if (page.id === 'student') {
      const errors = validateQuestionnairePage('student', profile, { role });
      if (errors.length) { setPageErrors(errors); return; }
      goToPage(pageIndex + 1);
      return;
    }

    if (page.id === 'studies') {
      const next = {
        ...profile,
        specializationSkipped: !String(profile.specialization || '').trim(),
      };
      const errors = validateQuestionnairePage('studies', next, { role });
      if (errors.length) { setPageErrors(errors); return; }
      setProfile(next);
      goToPage(pageIndex + 1);
      return;
    }

    if (page.id === 'academic') {
      const synced = syncAcademicAnswers(profile, requirements, draft);
      if (synced.errors.length) { setPageErrors(synced.errors); return; }
      setProfile(synced.profile);
      setDraft(synced.profile.onboardingAnswers || {});
      goToPage(pageIndex + 1);
      return;
    }

    if (page.id === 'budget') {
      const finalized = finalizeBudgetProfile(profile, {
        amount: budgetText,
        currency: budgetCurrency,
        mode: budgetMode,
        rates: fxRates,
        needsScholarship: profile.needsScholarship,
        needsLoan: (profile.services || []).includes('loan'),
      });
      if (finalized.error || !finalized.profile) {
        setPageErrors([finalized.error || 'Enter a valid budget.']);
        return;
      }
      setProfile(finalized.profile);
      goToPage(pageIndex + 1);
      return;
    }

    if (page.id === 'preferences') {
      const next = {
        ...profile,
        location: String(profile.location || '').trim() || 'Open to suggestions',
      };
      const errors = validateQuestionnairePage('preferences', next, { role });
      if (errors.length) { setPageErrors(errors); return; }
      setProfile(next);
      setCompleted(true);
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
    }
  };

  const startSignup = () => {
    try {
      const sessionId = createLocalSessionId();
      onSignupReady(profile, sessionId);
    } catch {
      setStorageError('Your browser could not save your answers before signup. Check local storage availability and retry.');
    }
  };

  const toggleSaved = (id: string) => {
    setSaved((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCompare = (college: College) => {
    setCompareIds((current) => {
      if (current.includes(college.id)) {
        return current.filter((id) => id !== college.id);
      }
      if (current.length >= 3) return current;
      setCompareColleges((map) => ({ ...map, [college.id]: college }));
      return [...current, college.id];
    });
  };

  if (completed) {
    return (
      <UniversityResultsPage
        profile={profile}
        role={role}
        existingAccount={existingAccount}
        saved={saved}
        onToggleSave={toggleSaved}
        compareIds={compareIds}
        compareColleges={compareColleges}
        onToggleCompare={toggleCompare}
        onClearCompare={() => setCompareIds([])}
        onStartSignup={startSignup}
        onEditAnswers={(pageId: QuestionnairePageId) => {
          const index = QUESTIONNAIRE_PAGES.findIndex((item) => item.id === pageId);
          setCompleted(false);
          goToPage(index >= 0 ? index : 0);
        }}
      />
    );
  }

  const progressPercent = Math.round(((pageIndex + 1) / QUESTIONNAIRE_PAGES.length) * 100);
  const academicQuestions = getAcademicPageQuestions(profile, requirements);
  const selectedPriorities = allowedPriorities(profile);
  const selectedCountries = String(profile.location || '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item && !/^open to suggestions$/i.test(item) && !/^india$/i.test(item));
  const countryChoices = profile.destination === 'Abroad'
    ? countries.filter((name) => name.toLowerCase() !== 'india')
    : countries;
  const budgetRate = budgetCurrency !== 'INR' ? fxRates?.[budgetCurrency] : null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Progress + top actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Ask Juno questionnaire</p>
          <h1 className="mt-1 font-serif text-2xl leading-tight text-neutral-900 sm:text-3xl">
            {page.title}
          </h1>
          <p className="mt-1 text-sm text-neutral-600">{page.description}</p>
        </div>
        {onOpenChat && !existingAccount && (
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
          >
            <MessageCircle className="size-3.5" /> Use chat counsellor instead
          </button>
        )}
      </div>

      {storageError && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {storageError}</span>
          <button type="button" onClick={() => setStorageError('')} className="shrink-0 text-xs font-semibold underline">Dismiss</button>
        </div>
      )}

      <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
          <span className="font-semibold text-neutral-700">Step {pageIndex + 1} of {QUESTIONNAIRE_PAGES.length}</span>
          <span>{progressPercent}% complete</span>
        </div>
        <div
          role="progressbar"
          aria-label="Questionnaire progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-neutral-100"
        >
          <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${progressPercent}%` }} />
        </div>
        <ol className="mt-3 hidden grid-cols-5 gap-2 sm:grid" aria-label="Questionnaire steps">
          {QUESTIONNAIRE_PAGES.map((item, index) => {
            const done = index < pageIndex;
            const current = index === pageIndex;
            return (
              <li key={item.id} aria-current={current ? 'step' : undefined}>
                <button
                  type="button"
                  onClick={() => (index < pageIndex ? goToPage(index) : undefined)}
                  disabled={index > pageIndex}
                  className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium ${
                    current
                      ? 'bg-indigo-50 text-indigo-700'
                      : done
                        ? 'text-neutral-600 hover:bg-neutral-50'
                        : 'cursor-default text-neutral-400'
                  }`}
                >
                  <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] ${
                    current ? 'bg-indigo-600 text-white' : done ? 'bg-emerald-100 text-emerald-700' : 'bg-neutral-100 text-neutral-400'
                  }`}>
                    {done ? <Check className="size-3" /> : index + 1}
                  </span>
                  <span className="min-w-0 leading-tight">{item.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {page.id === 'budget' && fxStatus === 'ready' && budgetRate && (
        <p className="text-xs text-neutral-500">Live rate used: 1 {budgetCurrency} = {budgetCurrencySymbol(budgetCurrency)}{budgetRate.toFixed(2)}.</p>
      )}

      <Card className="space-y-5 p-5 sm:p-6" data-questionnaire-page={page.id}>
        {page.id === 'student' && (
          <>
            <fieldset>
              <legend className="text-sm font-semibold text-neutral-800">Who is exploring?</legend>
              <p className="mt-1 text-xs text-neutral-500">Both options use one shared student profile. You can switch later.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {([
                  { value: 'student', title: "I'm a Student", text: 'Explore options for your own studies.' },
                  { value: 'parent', title: "I'm a Parent", text: 'Explore options for your child.' },
                ] as const).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={role === option.value}
                    onClick={() => { onRoleChange(option.value); setPageErrors([]); }}
                    className={`rounded-xl border p-4 text-left transition ${
                      role === option.value
                        ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                        : 'border-neutral-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <span className="block text-sm font-semibold text-neutral-800">{option.title}</span>
                    <span className="mt-1 block text-xs text-neutral-500">{option.text}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              {role === 'parent' && (
                <>
                  <div>
                    <label htmlFor="q-parent-name" className="block text-sm font-medium text-neutral-800">Parent or guardian name</label>
                    <input
                      id="q-parent-name"
                      type="text"
                      value={profile.parentName || ''}
                      onChange={(event) => setProfile((current) => ({ ...current, parentName: event.target.value }))}
                      placeholder="Your name"
                      className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                    />
                  </div>
                  <div>
                    <label htmlFor="q-parent-relationship" className="block text-sm font-medium text-neutral-800">Relationship to the student</label>
                    <input
                      id="q-parent-relationship"
                      type="text"
                      value={profile.parentRelationship || ''}
                      onChange={(event) => setProfile((current) => ({ ...current, parentRelationship: event.target.value }))}
                      placeholder="For example: mother, father or guardian"
                      className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                    />
                  </div>
                </>
              )}
              <div>
                <label htmlFor="q-student-name" className="block text-sm font-medium text-neutral-800">
                  {role === 'parent' ? "Student's name (optional)" : 'Your name'}
                </label>
                <input
                  id="q-student-name"
                  type="text"
                  value={profile.studentName || ''}
                  onChange={(event) => setProfile((current) => ({ ...current, studentName: event.target.value }))}
                  placeholder={role === 'parent' ? "Student's name" : 'Your name'}
                  className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                />
              </div>
            </div>

            <fieldset>
              <legend className="text-sm font-semibold text-neutral-800">Study destination</legend>
              <p className="mt-1 text-xs text-neutral-500">Where do you want to study?</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {([
                  { value: 'India' as Destination, title: 'India', text: 'Universities inside India.' },
                  { value: 'Abroad' as Destination, title: 'Abroad', text: 'Universities outside India.' },
                  { value: 'Both' as Destination, title: 'Both', text: 'Keep India and international options.' },
                ]).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={profile.destination === option.value}
                    onClick={() => handleDestinationChange(option.value)}
                    className={`rounded-xl border p-4 text-left transition ${
                      profile.destination === option.value
                        ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                        : 'border-neutral-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <span className="block text-sm font-semibold text-neutral-800">{option.title}</span>
                    <span className="mt-1 block text-xs text-neutral-500">{option.text}</span>
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}

        {page.id === 'studies' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {showDegreeQuestion && (
                <div>
                  <label htmlFor="q-degree" className="block text-sm font-medium text-neutral-800">Degree or programme</label>
                  <select
                    id="q-degree"
                    value={degreeSelectValue}
                    onChange={(event) => handleDegreeSelect(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                  >
                    <option value="">Select a degree…</option>
                    {degreeOptions.map((degree) => <option key={degree} value={degree}>{degree}</option>)}
                    <option value="__custom__">Other (type below)</option>
                  </select>
                  {degreeIsCustom && (
                    <input
                      type="text"
                      value={currentDegree}
                      onChange={(event) => handleDegreeText(event.target.value)}
                      placeholder="e.g. B.F.A or Bachelor of Design"
                      aria-label="Degree or programme name"
                      className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                    />
                  )}
                </div>
              )}
              <div>
                <label htmlFor="q-course" className="block text-sm font-medium text-neutral-800">
                  {targetDegree ? 'Preferred field or specialisation' : 'Preferred course or programme'}
                </label>
                <select
                  id="q-course"
                  value={fieldSelectValue}
                  onChange={(event) => handleFieldSelect(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                >
                  <option value="">Select a field…</option>
                  {fieldOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  <option value="__custom__">Other (type below)</option>
                </select>
              </div>
              <div>
                <label htmlFor="q-specialization" className="block text-sm font-medium text-neutral-800">
                  Specialisation <span className="text-xs font-normal text-neutral-400">(optional)</span>
                </label>
                <input
                  id="q-specialization"
                  type="text"
                  value={profile.specialization || ''}
                  onChange={(event) => setProfile((current) => ({ ...current, specialization: event.target.value, specializationSkipped: false }))}
                  placeholder={targetSpecialisationPlaceholder(profile.level, profile.course)}
                  className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                />
              </div>
            </div>
            <fieldset>
              <legend className="text-sm font-semibold text-neutral-800">Education level</legend>
              <p className="mt-1 text-xs text-neutral-500">
                This controls the next page. Changing it keeps your saved answers and shows only the questions that apply.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {QUESTIONNAIRE_LEVELS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={profile.level === option.value}
                    onClick={() => handleLevelChange(option.value)}
                    className={`rounded-xl border p-3 text-left transition ${
                      profile.level === option.value
                        ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                        : 'border-neutral-200 bg-white hover:border-indigo-300'
                    }`}
                  >
                    <span className="block text-sm font-semibold text-neutral-800">{option.label}</span>
                    <span className="mt-1 block text-xs text-neutral-500">
                      {option.value === "Bachelor's" && 'No professional work-experience question.'}
                      {option.value === "Master's" && 'Experience question is optional unless an API rule requires it.'}
                      {option.value === 'MBA' && 'Professional experience is asked because MBA admission uses it.'}
                      {option.value === 'Diploma' && 'No work-experience question.'}
                      {option.value === 'PhD' && 'Research interests, projects and proposed area are asked.'}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}

        {page.id === 'academic' && (
          <>
            {requirementsStatus === 'loading' && (
              <p className="rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
                Checking programme requirements from MeetUniversity…
              </p>
            )}
            {requirementsStatus === 'unavailable' && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Programme requirement data is unavailable right now. General {profile.level} pathway questions are shown; no requirement is assumed.
              </p>
            )}
            {requirementsStatus === 'ready' && (
              <p className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-600">
                Question set: {requirements.source}. Only requirement rules returned by MeetUniversity change these questions.
              </p>
            )}

            {!profile.level ? (
              <p className="text-sm text-neutral-600">Choose an education level on the previous page first.</p>
            ) : (
              <>
                <section className="space-y-4" aria-labelledby="academic-heading">
                  <div>
                    <h2 id="academic-heading" className="text-sm font-semibold text-neutral-800">Education and academic scores</h2>
                    <p className="mt-1 text-xs text-neutral-500">
                      {profile.level === "Bachelor's" && 'Class 10 and Class 12 details. No professional work-experience question is shown for Bachelor’s.'}
                      {profile.level === 'Diploma' && 'Highest qualification and academic performance. No work-experience question is shown for Diploma or Certificate study.'}
                      {profile.level === "Master's" && "Bachelor's degree details. Work experience is optional unless the API reports a programme that requires it."}
                      {profile.level === 'MBA' && 'Degree details and entrance-test status. MBA asks about professional experience on this page.'}
                      {profile.level === 'PhD' && "Master's degree details and research questions for doctoral study."}
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {academicQuestions.academic.map((question) => (
                      <QuestionField
                        key={question.id}
                        question={question}
                        value={draft[question.id] ?? ''}
                        error={fieldErrors[question.id]}
                        onChange={(value) => handleAnswerChange(question, value)}
                      />
                    ))}
                  </div>
                </section>

                {academicQuestions.work.length > 0 && (
                  <section className="space-y-4 border-t border-neutral-100 pt-4" aria-labelledby="work-heading">
                    <div>
                      <h2 id="work-heading" className="text-sm font-semibold text-neutral-800">Professional experience</h2>
                      <p className="mt-1 text-xs text-neutral-500">
                        Freshers can apply to MBA programmes that accept them. Missing work-experience rules stay unavailable until the API provides them.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {academicQuestions.work.map((question) => (
                        <QuestionField
                          key={question.id}
                          question={question}
                          value={draft[question.id] ?? ''}
                          error={fieldErrors[question.id]}
                          onChange={(value) => handleAnswerChange(question, value)}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {academicQuestions.english.length > 0 && (
                  <section className="space-y-4 border-t border-neutral-100 pt-4" aria-labelledby="english-heading">
                    <div>
                      <h2 id="english-heading" className="text-sm font-semibold text-neutral-800">English proficiency</h2>
                      <p className="mt-1 text-xs text-neutral-500">Used only to compare against an English requirement published by the API.</p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {academicQuestions.english.map((question) => (
                        <QuestionField
                          key={question.id}
                          question={question}
                          value={draft[question.id] ?? ''}
                          error={fieldErrors[question.id]}
                          onChange={(value) => handleAnswerChange(question, value)}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )}

        {page.id === 'budget' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="q-budget-mode" className="block text-sm font-medium text-neutral-800">Budget type</label>
                <select
                  id="q-budget-mode"
                  value={budgetMode}
                  onChange={(event) => {
                    const mode = event.target.value === 'total' ? 'total' : 'annual';
                    setBudgetMode(mode);
                    persistBudgetDraft({ budgetMode: mode });
                  }}
                  className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                >
                  {QUESTIONNAIRE_BUDGET_MODES.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="q-budget-currency" className="block text-sm font-medium text-neutral-800">Currency</label>
                <select
                  id="q-budget-currency"
                  value={budgetCurrency}
                  onChange={(event) => {
                    const currency = event.target.value;
                    setBudgetCurrency(currency);
                    persistBudgetDraft({ budgetCurrency: currency });
                  }}
                  className="mt-1 w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800"
                >
                  {QUESTIONNAIRE_CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>{currency}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="q-budget-amount" className="block text-sm font-medium text-neutral-800">
                {budgetMode === 'total' ? 'Total programme budget' : 'Annual budget (tuition and living costs)'}
              </label>
              <div className="mt-1 flex items-stretch overflow-hidden rounded-xl border border-neutral-300 bg-white">
                <span className="flex items-center bg-neutral-50 px-3 text-sm font-medium text-neutral-500">
                  {budgetCurrencySymbol(budgetCurrency)}
                </span>
                <input
                  id="q-budget-amount"
                  type="number"
                  min="0"
                  inputMode="decimal"
                  value={budgetText}
                  onChange={(event) => {
                    const raw = event.target.value;
                    setBudgetText(raw);
                    const numeric = Number(raw);
                    persistBudgetDraft({
                      budgetInput: raw.trim() !== '' && Number.isFinite(numeric) ? numeric : '',
                      budgetCurrency,
                    });
                  }}
                  placeholder="Enter your budget"
                  className="w-full px-3 py-2 text-sm text-neutral-800 outline-none"
                />
              </div>
              <p className="mt-1 text-xs text-neutral-500">
                Enter the amount in {budgetCurrency}. Non-INR budgets are converted with live exchange rates; no fixed rate is used.
              </p>
              {budgetCurrency !== 'INR' && fxStatus === 'loading' && (
                <p className="mt-2 text-xs text-neutral-500">Loading live exchange rates…</p>
              )}
              {budgetCurrency !== 'INR' && fxStatus === 'unavailable' && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-amber-700">
                  <AlertTriangle className="size-3.5" /> Live exchange rates are unavailable, so {budgetCurrency} cannot be converted yet.
                  <button type="button" onClick={() => void refreshFx()} className="inline-flex items-center gap-1 font-semibold underline">
                    <RefreshCw className="size-3" /> Retry rates
                  </button>
                </p>
              )}
              {budgetCurrency !== 'INR' && fxStatus === 'ready' && fxRates?.[budgetCurrency] && (
                <p className="mt-2 text-xs text-neutral-500">
                  Live rate: 1 {budgetCurrency} = {budgetCurrencySymbol(budgetCurrency)}{fxRates[budgetCurrency].toFixed(2)} (about {budgetCurrencySymbol('INR')}{Math.round((Number(budgetText) || 0) * fxRates[budgetCurrency]).toLocaleString('en-IN')}).
                </p>
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-neutral-800">Funding needs</legend>
              <label className="flex items-start gap-2 rounded-xl border border-neutral-200 p-3 text-sm text-neutral-700">
                <input
                  type="checkbox"
                  checked={profile.needsScholarship}
                  onChange={(event) => persistBudgetDraft({ needsScholarship: event.target.checked })}
                  className="mt-0.5 size-4 accent-indigo-600"
                />
                <span>
                  I need scholarship information
                  <span className="mt-0.5 block text-xs text-neutral-500">Scholarships appear only when the connected provider returns them.</span>
                </span>
              </label>
              <label className="flex items-start gap-2 rounded-xl border border-neutral-200 p-3 text-sm text-neutral-700">
                <input
                  type="checkbox"
                  checked={(profile.services || []).includes('loan')}
                  onChange={(event) => {
                    const services = new Set(profile.services || []);
                    if (event.target.checked) services.add('loan');
                    else services.delete('loan');
                    persistBudgetDraft({ services: [...services] });
                  }}
                  className="mt-0.5 size-4 accent-indigo-600"
                />
                <span>
                  I need education-loan information
                  <span className="mt-0.5 block text-xs text-neutral-500">Loan details stay unavailable unless an actual lender provider is connected.</span>
                </span>
              </label>
            </fieldset>
          </>
        )}

        {page.id === 'preferences' && (
          <>
            <section className="space-y-3" aria-labelledby="priority-heading">
              <div>
                <h2 id="priority-heading" className="text-sm font-semibold text-neutral-800">What matters most?</h2>
                <p className="mt-1 text-xs text-neutral-500">Choose at least one. Employment, affordability, scholarships, post-study work and university quality are preference weights, not admission chances.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {QUESTIONNAIRE_PRIORITIES.map((item) => {
                  const active = selectedPriorities.includes(item.value);
                  return (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        const next = active
                          ? selectedPriorities.filter((value) => value !== item.value)
                          : [...selectedPriorities, item.value];
                        setPageErrors([]);
                        setProfile((current) => applyPriorities(current, next));
                      }}
                      className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                        active
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-600'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3 border-t border-neutral-100 pt-4" aria-labelledby="countries-heading">
              <div>
                <h2 id="countries-heading" className="text-sm font-semibold text-neutral-800">Preferred countries</h2>
                <p className="mt-1 text-xs text-neutral-500">Optional. Country names come from the live MeetUniversity country lookup. Leave blank to keep an open choice.</p>
              </div>
              {profile.destination === 'India' ? (
                <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-700">
                  India is your study destination. All India regions are included.
                </div>
              ) : countryStatus === 'loading' ? (
                <p className="text-xs text-neutral-500">Loading countries from MeetUniversity…</p>
              ) : countryStatus === 'unavailable' ? (
                <p className="flex flex-wrap items-center gap-2 text-xs text-amber-700">
                  <AlertTriangle className="size-3.5" /> The country list is unavailable right now. You can continue with an open choice.
                  <button type="button" onClick={() => setCountryReload((n) => n + 1)} className="inline-flex items-center gap-1 font-semibold underline">
                    <RefreshCw className="size-3" /> Retry
                  </button>
                </p>
              ) : (
                <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto rounded-xl border border-neutral-200 p-3">
                  <button
                    type="button"
                    aria-pressed={selectedCountries.length === 0}
                    onClick={() => setProfile((current) => ({ ...current, location: 'Open to suggestions' }))}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                      selectedCountries.length === 0
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-600'
                    }`}
                  >
                    Open to suggestions
                  </button>
                  {countryChoices.map((country) => {
                    const active = selectedCountries.includes(country);
                    return (
                      <button
                        key={country}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          const next = active
                            ? selectedCountries.filter((name) => name !== country)
                            : [...selectedCountries, country];
                          setProfile((current) => ({
                            ...current,
                            location: next.length ? next.join(', ') : 'Open to suggestions',
                          }));
                        }}
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-400 hover:text-indigo-600'
                        }`}
                      >
                        {country}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {pageErrors.length > 0 && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
            <p className="font-semibold">Check these answers before you continue:</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {pageErrors.map((message) => <li key={message}>{message}</li>)}
            </ul>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-neutral-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button variant="secondary" onClick={goBack} className="justify-center gap-1.5">
            <ArrowLeft className="size-4" /> Back
          </Button>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {pageIndex < 4 && (
              <span className="hidden text-xs text-neutral-400 sm:inline">
                {pageIndex === 0 && 'Step 1 sets your destination and who is exploring.'}
                {pageIndex === 1 && 'Step 2 decides which academic questions appear next.'}
                {pageIndex === 2 && 'Step 3 checks your academic pathway.'}
                {pageIndex === 3 && 'Step 4 saves your budget and funding needs.'}
                {pageIndex === 4 && 'Step 5 finishes your preferences and opens results.'}
              </span>
            )}
            <Button onClick={continuePage} className="justify-center gap-1.5">
              {page.id === 'preferences' ? 'View university results' : 'Continue'}
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </Card>

      <p className="text-center text-xs text-neutral-400">
        Your answers stay in this browser until you create an account.
        {role === 'parent' && <Badge tone="indigo">Parent perspective</Badge>}
      </p>
    </div>
  );
}
