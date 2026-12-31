// ============================================================================
// ASK JUNO — conversational counselling experience
// ============================================================================
// One clean chat that replaces the separate Study Information, Study
// Preferences and Further Details pages. Juno asks one question at a time,
// adapts the next question to previous answers, keeps every answer editable,
// preserves progress for guests and signed-in students, and opens the final
// university + scholarship recommendations when the plan is complete.
//
// Voice input uses the existing browser speech components and the same answer
// handlers as typed input, so nothing about the voice feature changes.
// ============================================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  GraduationCap,
  Pencil,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { AnswerPanel } from './CounsellingAnswerPanel';
import { CounsellingResults } from './CounsellingResults';
import { Button, Card } from './ui';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { emptyAccountState } from '../lib/accountState';
import { getLiveFxRates, loadLiveFxRates } from '../lib/fx';
import {
  extractProgrammeRequirements,
  UNKNOWN_REQUIREMENTS,
  type ProgrammeRequirements,
} from '../lib/onboardingEngine';
import { matchExactChoice, matchSpokenChoice, matchSpokenChoices } from '../lib/voice';
import { buildChatPreferencesUpdate, buildChatProfileUpdate } from '../lib/profilePersistence';
import { getCompletedJourneySteps, getNextJourneyStep } from '../lib/journey';
import { normalizeCountryLookupItems } from '../lib/questionnaire';
import type {
  AcademicDocument,
  AccountState,
  College,
  ConversationEntry,
  ConversationRichCard,
  StudentProfile,
} from '../types';
import {
  applyCounsellingEdit,
  buildCounsellingPlan,
  clearCounsellingState,
  counsellingProgressDisplay,
  counsellingSummary,
  createCounsellingSessionId,
  emptyCounsellingProfile,
  getCounsellingProgress,
  mirrorGuestCounsellingState,
  prepareCounsellingProfile,
  readCounsellingState,
  readStoredCounsellingProfile,
  readStoredGuestConversation,
  saveCounsellingState,
  writeLocalDemoCounsellingState,
  type CounsellingAnswerInput,
  type CounsellingContext,
  type CounsellingPersistedState,
  type CounsellingStep,
} from '../lib/counsellingFlow';
import {
  journeyPlanBuilder,
  nextStepInPlan,
  type CounsellingJourneyVariant,
} from '../lib/stageOneFlow';
import {
  resolveJourneyVariant,
  stageOneJourneyEnabled,
  threeStageJourneyEnabled,
  writeJourneyVariant,
} from '../lib/journeyVariant';
import {
  StageOneNextSteps,
  StageOneOffer,
  StageOneReportIntro,
  StageOneWebinar,
} from './StageOneReport';
import {
  journeyStatuses,
  readStageThreeDraft,
  readStageTwoDraft,
  stageThreeProgress,
  stageTwoProgress,
  writeStageThreeDraft,
  writeStageTwoDraft,
  type StageThreeDraft,
  type StageTwoDraft,
} from '../lib/threeStageJourney';
import { JourneyNav, type JourneyTab } from './journey/JourneyNav';
import { JourneyDashboard } from './journey/JourneyDashboard';
import { StageTwoEvaluate } from './journey/StageTwoEvaluate';
import { StageThreePlan } from './journey/StageThreePlan';
import type { DocumentLibraryState } from './journey/DocumentChecklist';
import { PendingActionDialog, type PendingActionContent } from './journey/primitives';
import { ChatComposer } from './journey/ChatComposer';
import { useVoiceSession } from '../lib/useVoiceSession';
import type { AudienceRole } from '../lib/roles';
import { HOW_MATCHING_WORKS } from '../lib/provenance';

const SUMMARY_STEP = 'flow:summary';
/** Id of the collapsible body of the "Your plan so far" rail. */
const SUMMARY_BODY_ID = 'plan-summary-body';
const WELCOME_STEP = 'flow:welcome';

interface StoredGuestCollections {
  savedCollegeIds: string[];
  comparedCollegeIds: string[];
  recommendationIds: string[];
}

function readGuestCollections(): StoredGuestCollections {
  try {
    const raw = localStorage.getItem('askjuno_guest_data');
    if (!raw) return { savedCollegeIds: [], comparedCollegeIds: [], recommendationIds: [] };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const ids = (value: unknown) =>
      Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
    return {
      savedCollegeIds: ids(parsed.savedCollegeIds),
      comparedCollegeIds: ids(parsed.comparedCollegeIds).slice(0, 3),
      recommendationIds: ids(parsed.recommendationIds),
    };
  } catch {
    return { savedCollegeIds: [], comparedCollegeIds: [], recommendationIds: [] };
  }
}

function nextMessageId(messages: ConversationEntry[]): number {
  return messages.reduce((max, message) => Math.max(max, message.id), 0) + 1;
}

function welcomeMessage(role: AudienceRole, profile: StudentProfile): ConversationEntry {
  const returning = Boolean(profile.destination || profile.studentName);
  const text = returning
    ? `Welcome back${profile.studentName ? `, ${profile.studentName.split(' ')[0]}` : ''}. I've kept every answer you shared. Let's pick up where you left off — you can change any earlier answer at any time.`
    : role === 'parent'
      ? "Hi, I'm Juno. I'll help you and your student find universities and scholarships that fit — one question at a time. You can change any answer later."
      : "Hi, I'm Juno. I'll build your admission plan one question at a time — universities, scholarships and next steps in one conversation. You can change any answer later.";
  return { id: 1, role: 'juno', text, step: WELCOME_STEP };
}

function summaryCard(
  profile: StudentProfile,
  ctx: CounsellingContext,
  plan?: CounsellingStep[],
): ConversationRichCard {
  // Same plan as the panel, so a Stage 1 profile never shows a full-plan value
  // (e.g. the marks question's skip label) in the completion card.
  const sections = counsellingSummary(profile, ctx, plan);
  const items = sections
    .flatMap((section) => section.rows)
    .filter((row) => row.value && row.value !== 'Not provided')
    .slice(0, 12)
    .map((row) => ({ label: row.label, value: row.value }));
  return {
    kind: 'profile-fit-report',
    title: 'Your requirements summary',
    subtitle: 'Ask Juno uses live MeetUniversity records and Scholarship Engine awards to match this profile.',
    items,
    note: 'Fields the providers do not publish stay marked as unavailable. Edit any answer and the recommendations refresh.',
  };
}

function summaryMessage(
  profile: StudentProfile,
  ctx: CounsellingContext,
  plan?: CounsellingStep[],
): Omit<ConversationEntry, 'id'> {
  return {
    role: 'juno',
    step: SUMMARY_STEP,
    text: "That's everything I need. I've summarised your requirements. Check the live university and scholarship sections below for their latest results and load status.",
    richCard: summaryCard(profile, ctx, plan),
  };
}

function questionMessage(step: CounsellingStep): Omit<ConversationEntry, 'id'> {
  return {
    role: 'juno',
    text: step.question,
    step: step.id,
    chips: step.options?.map((option) => ({ label: option.label, value: option.value })),
    multi: step.kind === 'multi',
    input: step.kind === 'text' || step.kind === 'number'
      ? {
          type: step.kind === 'number' ? 'number' : 'text',
          placeholder: step.placeholder || 'Type your answer',
          submitLabel: 'Continue',
        }
      : undefined,
  };
}

export function ConversationalCounsellor({
  mode,
  role,
  onRoleChange,
  onSignupReady,
  onOpenCompare,
  onNavigate,
  resumeProfile,
  onResumeHandled,
}: {
  mode: 'guest' | 'account';
  role: AudienceRole;
  onRoleChange: (role: AudienceRole) => void;
  onSignupReady?: (profile: StudentProfile, sessionId: string) => void;
  onOpenCompare?: () => void;
  onNavigate?: (key: 'colleges' | 'scholarships' | 'compare') => void;
  resumeProfile?: StudentProfile;
  onResumeHandled?: () => void;
}) {
  const { user, accountState, saveAccountState } = useAuth();
  const isLocalDemo = Boolean(user?.id.startsWith('local-demo-'));
  const bootRef = useRef(false);
  const [boot] = useState(() => {
    const stored = readCounsellingState();
    const collections = readGuestCollections();
    if (mode === 'account') {
      const baseProfile = prepareCounsellingProfile(
        resumeProfile ?? accountState?.profile ?? stored?.profile ?? readStoredCounsellingProfile(),
      );
      const conversation = Array.isArray(accountState?.conversation) && accountState.conversation.length > 0
        ? accountState.conversation
        : stored?.mode === 'account'
          ? (stored.conversation as ConversationEntry[])
          : [];
      return {
        profile: baseProfile,
        messages: conversation,
        saved: new Set(accountState?.savedCollegeIds ?? stored?.savedCollegeIds ?? []),
        compareIds: accountState?.comparedCollegeIds ?? stored?.comparedCollegeIds ?? [],
        recommendationIds: accountState?.recommendationIds ?? stored?.recommendationIds ?? collections.recommendationIds,
      };
    }
    if (stored?.mode === 'guest' && stored.conversation.length > 0) {
      return {
        profile: stored.profile,
        messages: stored.conversation as ConversationEntry[],
        saved: new Set(stored.savedCollegeIds),
        compareIds: stored.comparedCollegeIds,
        recommendationIds: stored.recommendationIds,
      };
    }
    const rawProfile = stored?.profile ?? readStoredCounsellingProfile();
    return {
      profile: prepareCounsellingProfile(rawProfile),
      messages: readStoredGuestConversation() as ConversationEntry[],
      saved: new Set(stored?.savedCollegeIds ?? collections.savedCollegeIds),
      compareIds: stored?.comparedCollegeIds ?? collections.comparedCollegeIds,
      recommendationIds: stored?.recommendationIds ?? collections.recommendationIds,
    };
  });

  const [profile, setProfile] = useState<StudentProfile>(boot.profile);
  const [messages, setMessages] = useState<ConversationEntry[]>(boot.messages);
  const [saved, setSaved] = useState<Set<string>>(boot.saved);
  const [compareIds, setCompareIds] = useState<string[]>(boot.compareIds);
  const [compareColleges, setCompareColleges] = useState<Record<string, College>>({});
  const [recommendationIds, setRecommendationIds] = useState<string[]>(boot.recommendationIds);
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [branchingAfterEdit, setBranchingAfterEdit] = useState(false);
  const [answerError, setAnswerError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [accountSaveError, setAccountSaveError] = useState('');
  const [countryStatus, setCountryStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [countryReload, setCountryReload] = useState(0);
  const [countries, setCountries] = useState<string[]>([]);
  const [requirements, setRequirements] = useState<ProgrammeRequirements>(UNKNOWN_REQUIREMENTS);
  const [fxRates, setFxRates] = useState<Record<string, number> | null>(() => getLiveFxRates());
  const [fxStatus, setFxStatus] = useState<'loading' | 'ready' | 'unavailable'>(() => (getLiveFxRates() ? 'ready' : 'loading'));
  const [budgetCurrency, setBudgetCurrency] = useState(() => boot.profile.budgetCurrency || 'INR');
  const [pendingRole, setPendingRole] = useState<AudienceRole | null>(null);
  // Stage 1 (Discover) is the default journey; the flag can remove it entirely,
  // and the switch below lets anyone continue in the full counselling plan.
  const [journeyVariant, setJourneyVariant] = useState<CounsellingJourneyVariant>(() => resolveJourneyVariant());
  // Three-stage product shell (journey overview + Stage 2 + Stage 3). The
  // counselling conversation itself is untouched; these are additive screens.
  const [journeyTab, setJourneyTab] = useState<JourneyTab>('discover');
  const [stageTwoDraft, setStageTwoDraft] = useState<StageTwoDraft>(() => readStageTwoDraft());
  const [stageThreeDraft, setStageThreeDraft] = useState<StageThreeDraft>(() => readStageThreeDraft());
  const [pendingAction, setPendingAction] = useState<PendingActionContent | null>(null);
  const [documentLibrary, setDocumentLibrary] = useState<{
    state: DocumentLibraryState;
    documents: AcademicDocument[] | null;
  }>({ state: 'unavailable', documents: null });
  const [expandedSummarySections, setExpandedSummarySections] = useState<Set<string>>(
    () => new Set(['About you', 'Study plans']),
  );
  // The whole "Your plan so far" rail starts collapsed so the counselling panel
  // keeps the focus; the sections inside keep their own accordion state.
  const [summaryOpen, setSummaryOpen] = useState(false);
  const chatRef = useRef<HTMLDivElement | null>(null);
  // Scrolling is contained in the transcript. The page itself must never move
  // when an answer is submitted and the next question appears, so the transcript
  // only follows the newest turn while the reader is already at its bottom, and
  // the window scroll position is restored if the browser moves it.
  const followTranscriptRef = useRef(true);
  const pageScrollBeforeAnswerRef = useRef<number | null>(null);
  const ignoreTranscriptScrollUntilRef = useRef(0);
  const accountSnapshotRef = useRef<AccountState | null>(null);
  const latestStateRef = useRef<CounsellingPersistedState | null>(null);
  const accountStateRef = useRef(accountState);
  accountStateRef.current = accountState;

  /** True while the reader is at (or within a few pixels of) the newest turn. */
  const transcriptIsAtBottom = useCallback(() => {
    const node = chatRef.current;
    if (!node) return true;
    return node.scrollHeight - node.scrollTop - node.clientHeight < 48;
  }, []);

  const ctx = useMemo<CounsellingContext>(() => ({
    role,
    countries,
    requirements,
    fxRates,
  }), [role, countries, requirements, fxRates]);

  const planBuilder = useMemo(() => journeyPlanBuilder(journeyVariant), [journeyVariant]);
  const plan = useMemo(() => planBuilder(profile, ctx), [planBuilder, profile, ctx]);
  const progress = useMemo(() => getCounsellingProgress(profile, ctx, plan), [profile, ctx, plan]);
  const summary = useMemo(() => counsellingSummary(profile, ctx, plan), [profile, ctx, plan]);
  const nextStep = useMemo(() => nextStepInPlan(plan, profile), [plan, profile]);
  const activeStep = useMemo(() => {
    if (editingStepId) {
      const editing = plan.find((step) => step.id === editingStepId);
      if (editing) return editing;
    }
    return nextStep;
  }, [editingStepId, plan, nextStep]);

  // The current plan, never a stored flag, decides whether recommendations can
  // be shown. A saved `completed` flag can belong to an older question set; the
  // stale summary above it must not survive while the plan is incomplete.
  const planComplete = activeStep === null;
  const progressDisplay = counsellingProgressDisplay(progress, { complete: planComplete, editing: Boolean(editingStepId) });

  const activeQuestion = useMemo(() => {
    if (!activeStep) return null;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message.role === 'juno' && message.step === activeStep.id) return message;
    }
    return null;
  }, [activeStep, messages]);

  const appendIfMissing = useCallback((step: CounsellingStep) => {
    setMessages((previous) => {
      const last = previous[previous.length - 1];
      // A question restored by an edit or by fresh plan data can already have
      // an old copy earlier in the transcript. The input panel belongs to the
      // newest turn, so append a fresh copy rather than leaving the active
      // question buried above a stale completion summary.
      if (last?.role === 'juno' && last.step === step.id) return previous;
      return [...previous, { ...questionMessage(step), id: nextMessageId(previous) }];
    });
  }, []);

  // ---- Live country list (MeetUniversity lookup, existing endpoint) ----
  useEffect(() => {
    let cancelled = false;
    setCountryStatus('loading');
    api.portal.lookup('countries')
      .then((response) => {
        if (cancelled) return;
        const list = normalizeCountryLookupItems(Array.isArray(response?.items) ? response.items : []);
        if (response?.enabled === false || response?.available === false || list.length === 0) {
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

  // ---- Live programme requirements for the academic pathway ----
  useEffect(() => {
    if (!profile.level || !profile.course) {
      setRequirements(UNKNOWN_REQUIREMENTS);
      return;
    }
    let cancelled = false;
    api.portal.programmeRequirements({
      destination: profile.destination || '',
      location: profile.location || '',
      level: profile.level,
      course: profile.course,
    }).then((response) => {
      if (cancelled) return;
      const flags = response?.requirements;
      if (response?.enabled === false || response?.available === false || !flags) {
        setRequirements(UNKNOWN_REQUIREMENTS);
        return;
      }
      const extracted = extractProgrammeRequirements([], response.source || 'MeetUniversity');
      setRequirements({
        ...extracted,
        ...flags,
        source: response.source || extracted.source,
      });
    }).catch(() => {
      if (!cancelled) setRequirements(UNKNOWN_REQUIREMENTS);
    });
    return () => { cancelled = true; };
  }, [profile.level, profile.course, profile.destination, profile.location]);

  // ---- Live FX rates for non-INR budgets ----
  useEffect(() => {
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
  }, []);

  // ---- Boot: greet and ask the first unanswered question ----
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    // `plan` is the first render's plan for the journey being opened, so the
    // greeting asks the first Stage 1 question when the discovery journey is on.
    const firstStep = nextStepInPlan(plan, profile);
    setMessages((previous) => {
      if (previous.length === 0) {
        const intro = welcomeMessage(role, profile);
        return firstStep
          ? [intro, { ...questionMessage(firstStep), id: 2 }]
          : [intro, { ...summaryMessage(profile, ctx, plan), id: 2 }];
      }
      if (!firstStep) {
        return previous.some((message) => message.step === SUMMARY_STEP)
          ? previous
          : [...previous, { ...summaryMessage(profile, ctx, plan), id: nextMessageId(previous) }];
      }
      return previous.some((message) => message.role === 'juno' && message.step === firstStep.id)
        ? previous
        : [...previous, { ...questionMessage(firstStep), id: nextMessageId(previous) }];
    });
    if (resumeProfile) onResumeHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the active question as the newest turn. It can already exist earlier
  // in the transcript after a plan is reopened; the answer panel must not be
  // left above newer turns (or a stale completion summary).
  useEffect(() => {
    if (!bootRef.current || !activeStep) return;
    const last = messages[messages.length - 1];
    if (last?.role === 'juno' && last.step === activeStep.id) return;
    appendIfMissing(activeStep);
  }, [activeStep, activeQuestion, appendIfMissing, messages]);

  // Completion: keep exactly one final summary, and only while the plan is
  // actually complete. If an edited answer or fresh programme requirements
  // reopen a question, drop the stale "everything I need" turn so it cannot
  // sit above an unfinished plan without recommendations.
  useEffect(() => {
    if (!bootRef.current) return;
    if (activeStep) {
      setMessages((previous) => previous.some((message) => message.step === SUMMARY_STEP)
        ? previous.filter((message) => message.step !== SUMMARY_STEP)
        : previous);
      return;
    }
    setMessages((previous) => {
      // Replace, rather than preserve, an older summary. Saved transcripts can
      // contain copy from a previous build (including the old "pulled live"
      // claim), and a reopened plan can leave the summary before newer turns.
      const existing = previous.find((message) => message.step === SUMMARY_STEP);
      const fresh = { ...summaryMessage(profile, ctx, plan), id: existing?.id ?? nextMessageId(previous) };
      return [...previous.filter((message) => message.step !== SUMMARY_STEP), fresh];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStep, profile, ctx, plan]);

  /**
   * Follow the newest turn *inside the transcript only*, and only when the
   * reader was at the bottom of the conversation. Someone reviewing an earlier
   * answer keeps their place, and the document never scrolls.
   */
  useEffect(() => {
    const node = chatRef.current;
    if (!node || !followTranscriptRef.current) return;
    const active = document.activeElement;
    // A control from the previous question that is still focused would make the
    // browser scroll it into view on its own, so hand focus to the new turn —
    // without scrolling — before positioning the transcript.
    const focusWasInside = !active || active === document.body || node.contains(active);
    const currentTurn = node.querySelector<HTMLElement>('[data-current-question="true"]');
    if (focusWasInside && currentTurn && active !== currentTurn && !currentTurn.contains(active)) {
      currentTurn.focus({ preventScroll: true });
    }
    const follow = () => {
      if (!followTranscriptRef.current) return;
      ignoreTranscriptScrollUntilRef.current = performance.now() + 600;
      node.scrollTo?.({ top: node.scrollHeight, behavior: 'smooth' });
    };
    // The answer and the next question can land in separate commits, so follow
    // again once the new turn has been laid out. Only the transcript moves.
    follow();
    const frame = window.requestAnimationFrame(follow);
    const timer = window.setTimeout(follow, 90);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [messages.length]);

  const handleTranscriptScroll = useCallback(() => {
    // Ignore the frames produced by the automatic follow above: they are not the
    // reader scrolling away.
    if (performance.now() < ignoreTranscriptScrollUntilRef.current) return;
    followTranscriptRef.current = transcriptIsAtBottom();
  }, [transcriptIsAtBottom]);

  // Undo any involuntary page movement caused by the answer that was just
  // submitted (focus leaving an unmounted control, scroll anchoring, or a
  // browser scrolling the body while the transcript re-renders).
  useEffect(() => {
    const target = pageScrollBeforeAnswerRef.current;
    if (target === null) return;
    pageScrollBeforeAnswerRef.current = null;
    const restore = () => {
      if (Math.abs(window.scrollY - target) > 1) {
        window.scrollTo({ top: target, left: window.scrollX });
      }
    };
    const frame = window.requestAnimationFrame(restore);
    const timer = window.setTimeout(restore, 60);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [messages.length]);

  // ---- Persistence snapshot ----
  const buildState = useCallback((): CounsellingPersistedState => ({
    version: 2,
    mode,
    role,
    profile,
    conversation: messages.map((message) => ({
      id: message.id,
      role: message.role,
      text: message.text,
      ...(message.step ? { step: message.step } : {}),
    })),
    completed: planComplete,
    savedCollegeIds: [...saved],
    comparedCollegeIds: compareIds.slice(0, 3),
    recommendationIds,
    updatedAt: Date.now(),
  }), [mode, role, profile, messages, planComplete, saved, compareIds, recommendationIds]);

  useEffect(() => {
    latestStateRef.current = buildState();
  }, [buildState]);

  // Guest persistence (localStorage only, no schema change).
  useEffect(() => {
    if (mode !== 'guest') return;
    const timer = setTimeout(() => {
      try {
        const state = buildState();
        saveCounsellingState(state);
        mirrorGuestCounsellingState(state);
        setStorageError('');
      } catch {
        setStorageError('Your browser could not save the latest answers. Check local storage availability and try again.');
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [mode, buildState]);

  // Account persistence: account snapshot + journey + normalised profile tables.
  const persistAccount = useCallback(async () => {
    if (mode !== 'account' || !user) return;
    const base = accountStateRef.current ?? emptyAccountState(role);
    const snapshot: AccountState = {
      ...base,
      role,
      profile,
      conversation: messages,
      savedCollegeIds: [...saved],
      comparedCollegeIds: compareIds,
      recommendationIds,
    };
    accountSnapshotRef.current = snapshot;
    if (isLocalDemo) {
      writeLocalDemoCounsellingState(buildState());
      setAccountSaveError('');
      return;
    }
    try {
      await saveAccountState(snapshot);
      setAccountSaveError('');
    } catch {
      setAccountSaveError('Your account changes could not be saved. Check your connection and retry.');
      return;
    }
    void api.journey.save({
      currentStep: getNextJourneyStep(profile),
      completedSteps: getCompletedJourneySteps(profile).join(','),
      journeyStatus: planComplete ? 'completed' : 'in_progress',
    }).catch(() => {});
    void api.profile.update(buildChatProfileUpdate(profile)).catch(() => {});
    void api.profile.updatePreferences(buildChatPreferencesUpdate(profile)).catch(() => {});
  }, [
    mode, user, role, profile, messages, saved, compareIds, recommendationIds,
    planComplete, isLocalDemo, saveAccountState, buildState,
  ]);

  useEffect(() => {
    if (mode !== 'account' || !user || !bootRef.current) return;
    const timer = setTimeout(() => { void persistAccount(); }, 800);
    return () => clearTimeout(timer);
  }, [mode, user, persistAccount]);

  // Flush on unmount so navigating away never loses the latest answer.
  useEffect(() => () => {
    if (mode === 'guest') {
      const state = latestStateRef.current;
      if (!state) return;
      try {
        saveCounsellingState(state);
        mirrorGuestCounsellingState(state);
      } catch {
        /* the next visit keeps the previous saved snapshot */
      }
      return;
    }
    const snapshot = accountSnapshotRef.current;
    if (snapshot && user && !isLocalDemo) void saveAccountState(snapshot).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Answer handling (typed, chips and voice share this path) ----
  const answer = useCallback((input: CounsellingAnswerInput): boolean => {
    const step = activeStep;
    if (!step) return false;
    const wasEditing = editingStepId !== null;
    const result = wasEditing
      ? applyCounsellingEdit(profile, step.id, input, ctx, planBuilder)
      : step.apply(profile, input, ctx);
    if (!result.ok) {
      setAnswerError(result.error);
      return false;
    }
    const display = step.answerText(result.profile) || input.value || (input.skipped ? 'Skip for now' : '');
    const nextStepAfterAnswer = nextStepInPlan(planBuilder(result.profile, ctx), result.profile);
    const continueBranch = wasEditing || branchingAfterEdit;
    // Remember where the page was before the transcript changes, so an
    // involuntary jump can be undone once the next question has rendered.
    pageScrollBeforeAnswerRef.current = window.scrollY;
    followTranscriptRef.current = transcriptIsAtBottom();
    setAnswerError('');
    setEditingStepId(null);
    setProfile(result.profile);
    if (result.profile.budgetCurrency && step.currencyPicker) {
      setBudgetCurrency(result.profile.budgetCurrency);
    }
    if (!nextStepAfterAnswer) setBranchingAfterEdit(false);
    setMessages((previous) => {
      const next = [
        ...previous,
        { id: nextMessageId(previous), role: 'user' as const, text: display || 'Skip for now', step: step.id },
      ];
      // Reopening an earlier answer starts a fresh branch at the end of the
      // conversation. Add every following question there even when an older
      // copy exists above, so the student continues from the correction and
      // reset questions are asked again in order.
      if (continueBranch && nextStepAfterAnswer && nextStepAfterAnswer.id !== step.id) {
        next.push({ ...questionMessage(nextStepAfterAnswer), id: nextMessageId(next) });
      } else if (continueBranch && !nextStepAfterAnswer) {
        // The edited branch leaves no follow-up question: replace the old
        // summary with a fresh one after the corrected answer so it reflects
        // the new profile.
        const withoutSummary = next.filter((message) => message.step !== SUMMARY_STEP);
        return [
          ...withoutSummary,
          { ...summaryMessage(result.profile, ctx, planBuilder(result.profile, ctx)), id: nextMessageId(withoutSummary) },
        ];
      }
      return next;
    });
    return true;
  }, [activeStep, profile, ctx, editingStepId, branchingAfterEdit, planBuilder, transcriptIsAtBottom]);

  const changeJourneyVariant = useCallback((next: CounsellingJourneyVariant) => {
    setJourneyVariant((current) => {
      if (current === next) return current;
      writeJourneyVariant(next);
      return next;
    });
    // Switching journey changes which step is active; a half-finished edit in
    // the other plan must not carry over.
    setEditingStepId(null);
    setBranchingAfterEdit(false);
    setAnswerError('');
  }, []);

  // One resolver for every way an answer can arrive. Voice transcripts and the
  // composer's typed messages both run through here and then through `answer`,
  // which writes to the same profile, transcript and journey progress.
  const resolveAnswerText = useCallback((transcript: string): { ok: boolean; error: string } => {
    if (!activeStep) return { ok: false, error: '' };
    const options = activeStep.options ?? [];
    if (activeStep.kind === 'single' && options.length > 0) {
      const match = matchExactChoice(transcript, options) ?? matchSpokenChoice(transcript, options);
      if (match) return { ok: answer({ value: match.value }), error: '' };
      if (activeStep.allowCustom) return { ok: answer({ value: transcript }), error: '' };
      return {
        ok: false,
        error: 'I could not match that to one of the choices. Pick an option or type your answer.',
      };
    }
    if (activeStep.kind === 'multi') {
      const exact = matchExactChoice(transcript, options);
      const matches = exact ? [exact] : matchSpokenChoices(transcript, options);
      if (matches.length > 0) {
        const values = matches.map((match) => match.value);
        return { ok: answer({ values, value: values.join(', ') }), error: '' };
      }
      if (activeStep.allowCustom) return { ok: answer({ value: transcript }), error: '' };
      return {
        ok: false,
        error: 'I could not match that to the choices shown. Select them below or type your answer.',
      };
    }
    if (activeStep.kind === 'number') {
      const numeric = transcript.match(/-?\d[\d,.]*/);
      if (!numeric) return { ok: false, error: 'Please say or type an amount.' };
      return { ok: answer({ value: numeric[0], currency: budgetCurrency }), error: '' };
    }
    return { ok: answer({ value: transcript }), error: '' };
  }, [activeStep, answer, budgetCurrency]);

  /** Shared entry point for spoken transcripts and typed composer messages. */
  const applyConversationText = useCallback((text: string): boolean => {
    const transcript = text.trim();
    if (!transcript) return false;
    const result = resolveAnswerText(transcript);
    if (!result.ok) {
      // The active question's answer panel shows this error inline, and the
      // typed text stays in the composer so it can be corrected.
      const message = result.error || 'That answer could not be saved. Check the question above and try again.';
      setAnswerError(message);
      return false;
    }
    setAnswerError('');
    return true;
  }, [resolveAnswerText]);

  const voice = useVoiceSession({
    latestMessage: activeQuestion ? { id: activeQuestion.id, text: activeQuestion.text } : null,
    onTranscript: applyConversationText,
  });

  const openPlanSummary = useCallback(() => {
    setSummaryOpen(true);
    const heading = document.getElementById('plan-summary-heading');
    heading?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    heading?.querySelector('button')?.focus({ preventScroll: true });
  }, []);

  const beginEdit = useCallback((stepId: string) => {
    if (editingStepId === stepId) return;
    const step = plan.find((item) => item.id === stepId) ?? null;
    if (!step) {
      setAnswerError(
        journeyVariant === 'discover'
          ? 'That detail belongs to the full counselling plan. Switch to Full plan above to edit it — your answers are kept either way.'
          : 'That answer is no longer part of your current plan. Finish the current question first.',
      );
      return;
    }
    if (step.id === 'flow:total-budget') {
      // The stored total is already converted to INR, so show it in INR rather
      // than pre-filling the amount while a foreign currency is still selected.
      setBudgetCurrency('INR');
    } else if (step.currencyPicker) {
      setBudgetCurrency(profile.budgetCurrency || 'INR');
    }
    setEditingStepId(stepId);
    setBranchingAfterEdit(true);
    setAnswerError('');
    setMessages((previous) => [
      ...previous,
      {
        id: nextMessageId(previous),
        role: 'juno',
        text: `No problem — let's update that. ${step.question}`,
        step: step.id,
        chips: step.options?.map((option) => ({ label: option.label, value: option.value })),
        multi: step.kind === 'multi',
        input: step.kind === 'text' || step.kind === 'number'
          ? {
              type: step.kind === 'number' ? 'number' : 'text',
              placeholder: step.placeholder || 'Type your answer',
              submitLabel: 'Continue',
            }
          : undefined,
      },
    ]);
  }, [plan, profile, journeyVariant, editingStepId]);

  const startOver = useCallback(() => {
    if (!window.confirm('Clear your answers and start the conversation again? Your saved colleges stay saved.')) return;
    const fresh = emptyCounsellingProfile();
    const freshCtx: CounsellingContext = { role, countries, requirements, fxRates };
    const firstStep = nextStepInPlan(planBuilder(fresh, freshCtx), fresh);
    setProfile(fresh);
    setEditingStepId(null);
    setBranchingAfterEdit(false);
    setAnswerError('');
    setRecommendationIds([]);
    setCompareIds([]);
    setCompareColleges({});
    clearCounsellingState();
    setMessages([
      welcomeMessage(role, fresh),
      ...(firstStep ? [{ ...questionMessage(firstStep), id: 2 }] : []),
    ]);
  }, [role, countries, requirements, fxRates, planBuilder]);

  const startSignup = () => {
    if (!onSignupReady) return;
    try {
      const state = buildState();
      saveCounsellingState(state);
      mirrorGuestCounsellingState(state);
      setStorageError('');
    } catch {
      setStorageError('Your answers could not be saved before signup. Check local storage and try again.');
      return;
    }
    onSignupReady(profile, createCounsellingSessionId());
  };

  const toggleSave = async (college: College) => {
    const id = college.id;
    const next = new Set(saved);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSaved(next);
    if (mode !== 'account' || !user || isLocalDemo) return;
    try {
      if (next.has(id)) {
        await api.colleges.save(id);
      } else {
        const response = await api.colleges.saved();
        const record = response.saved.find((item) => item.collegeId === id);
        if (record) await api.colleges.remove(record.id);
      }
    } catch {
      setAccountSaveError('Could not update your saved universities. Check your connection and retry.');
    }
  };

  const toggleCompare = (college: College) => {
    setCompareColleges((previous) => ({ ...previous, [college.id]: college }));
    setCompareIds((previous) => {
      if (previous.includes(college.id)) return previous.filter((id) => id !== college.id);
      return previous.length >= 3 ? previous : [...previous, college.id];
    });
  };

  const openCompare = () => {
    if (!onOpenCompare) return;
    const state = buildState();
    const snapshot: AccountState = {
      ...(accountStateRef.current ?? emptyAccountState(role)),
      role,
      profile,
      conversation: messages,
      savedCollegeIds: [...saved],
      comparedCollegeIds: compareIds,
      recommendationIds,
    };
    accountSnapshotRef.current = snapshot;
    if (isLocalDemo) {
      writeLocalDemoCounsellingState(state);
      onOpenCompare();
      return;
    }
    void saveAccountState(snapshot).catch(() => {}).finally(() => onOpenCompare());
  };

  const retryFx = async () => {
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

  const handleRecommendationsLoaded = useCallback((ids: string[]) => {
    setRecommendationIds((previous) => (previous.length === ids.length && previous.every((id, index) => id === ids[index]) ? previous : ids));
  }, []);

  const isActiveQuestion = (message: ConversationEntry) =>
    Boolean(activeStep && activeQuestion && message.id === activeQuestion.id);

  const activeIndex = activeQuestion
    ? messages.findIndex((message) => message.id === activeQuestion.id)
    : -1;

  // Each step can have several answer bubbles after edits. Only the most recent
  // one reflects the profile; older copies stay visible as history but are not
  // offered for editing again.
  const latestAnswerIdByStep = useMemo(() => {
    const latest = new Map<string, number>();
    messages.forEach((message) => {
      if (message.role === 'user' && message.step) latest.set(message.step, message.id);
    });
    return latest;
  }, [messages]);
  // Steps answered earlier stay editable from the transcript even when the
  // journey being shown no longer asks them (a Stage 1 profile can carry full
  // plan answers). `beginEdit` explains where that detail lives.
  const stepById = useMemo(() => {
    const map = new Map(plan.map((step) => [step.id, step]));
    if (journeyVariant === 'full') return map;
    for (const step of buildCounsellingPlan(profile, ctx)) {
      if (!map.has(step.id)) map.set(step.id, step);
    }
    return map;
  }, [plan, journeyVariant, profile, ctx]);

  // ---- Three-stage journey shell ----------------------------------------
  const threeStage = threeStageJourneyEnabled();
  const stageTwoState = useMemo(() => stageTwoProgress(profile, stageTwoDraft), [profile, stageTwoDraft]);
  const stageThreeState = useMemo(() => stageThreeProgress(stageThreeDraft), [stageThreeDraft]);
  const stageStatuses = useMemo(
    () => journeyStatuses(profile, stageTwoDraft, stageThreeDraft, planComplete),
    [profile, stageTwoDraft, stageThreeDraft, planComplete],
  );

  const updateStageTwo = useCallback((patch: Partial<StageTwoDraft>) => {
    setStageTwoDraft((previous) => writeStageTwoDraft({ ...previous, ...patch }));
  }, []);
  const updateStageThree = useCallback((patch: Partial<StageThreeDraft>) => {
    setStageThreeDraft((previous) => writeStageThreeDraft({ ...previous, ...patch }));
  }, []);

  // Documents the student already uploaded live in the account library; they
  // are never assumed. Guests and a failed read stay "could not check".
  useEffect(() => {
    if (mode !== 'account' || !user) {
      setDocumentLibrary({ state: 'unavailable', documents: null });
      return;
    }
    let cancelled = false;
    setDocumentLibrary({ state: 'loading', documents: null });
    api.documents
      .list()
      .then((res) => {
        if (cancelled) return;
        setDocumentLibrary({ state: 'ready', documents: Array.isArray(res.documents) ? res.documents : [] });
      })
      .catch(() => {
        if (cancelled) return;
        setDocumentLibrary({ state: 'unavailable', documents: null });
      });
    return () => {
      cancelled = true;
    };
  }, [mode, user]);

  const toggleSummaryPanel = useCallback(() => setSummaryOpen((open) => !open), []);

  const toggleSummarySection = useCallback((title: string) => {
    setExpandedSummarySections((previous) => {
      const next = new Set(previous);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  }, []);

  return (
    <div className="mx-auto max-w-7xl">
      {threeStage && (
        <div className="mb-4">
          <JourneyNav
            tab={journeyTab}
            onTabChange={setJourneyTab}
            statuses={stageStatuses}
            completedStages={
              (['discover', 'evaluate', 'plan'] as const).filter((id) => stageStatuses[id] === 'complete').length
            }
          />
        </div>
      )}

      {threeStage && journeyTab === 'overview' && (
        <JourneyDashboard
          profile={profile}
          statuses={stageStatuses}
          discoverPercent={progress.percent}
          stageTwo={stageTwoState}
          stageThree={stageThreeState}
          onOpenStage={setJourneyTab}
        />
      )}

      {threeStage && journeyTab === 'evaluate' && (
        <StageTwoEvaluate
          profile={profile}
          draft={stageTwoDraft}
          onChange={updateStageTwo}
          documents={documentLibrary.documents}
          libraryState={documentLibrary.state}
          isGuest={mode === 'guest'}
          statuses={stageStatuses}
          discoverComplete={planComplete}
          onOpenStage={setJourneyTab}
          onPendingAction={setPendingAction}
        />
      )}

      {threeStage && journeyTab === 'plan' && (
        <StageThreePlan
          profile={profile}
          draft={stageThreeDraft}
          onChange={updateStageThree}
          statuses={stageStatuses}
          onOpenStage={setJourneyTab}
          onPendingAction={setPendingAction}
        />
      )}

      {(!threeStage || journeyTab === 'discover') && (
      <>
      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[18.5rem_minmax(0,1fr)]">
        {/* Plan summary panel — left column */}
        <aside
          aria-labelledby="plan-summary-heading"
          className="min-w-0 w-full max-w-md self-start lg:max-w-none lg:sticky lg:top-4"
        >
          {/* `p-0!` because Card ships `p-5` and both utilities appear in the
              stylesheet; the important flag keeps the accordion edge-to-edge. */}
          <Card className="overflow-hidden p-0!">
            <h2 id="plan-summary-heading" className="m-0">
              <button
                type="button"
                onClick={toggleSummaryPanel}
                aria-expanded={summaryOpen}
                aria-controls={SUMMARY_BODY_ID}
                className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left transition hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-300"
              >
                <ClipboardList className="size-4 shrink-0 text-indigo-500" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-neutral-800">Your plan so far</span>
                  <span className="block text-[11px] text-neutral-500">
                    {progress.answered} of {progress.total} answered
                  </span>
                </span>
                <ChevronDown
                  className={`size-4 shrink-0 text-neutral-400 transition-transform duration-200 ${
                    summaryOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            </h2>
            <div
              id={SUMMARY_BODY_ID}
              inert={!summaryOpen}
              className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                summaryOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="border-t border-neutral-100 px-3.5 pb-3 pt-2.5 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:overscroll-contain">
                  <p className="px-1 text-[11px] text-neutral-500">Edit any earlier answer.</p>
                  <div className="mt-2 divide-y divide-neutral-100">
                    {summary.map((section) => {
                      const expanded = expandedSummarySections.has(section.title);
                      const contentId = `plan-summary-${section.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
                      return (
                        <section key={section.title}>
                          <h3>
                            <button
                              type="button"
                              onClick={() => toggleSummarySection(section.title)}
                              aria-expanded={expanded}
                              aria-controls={contentId}
                              className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                            >
                              <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                                {section.title}
                              </span>
                              <ChevronDown
                                className={`size-3.5 shrink-0 text-neutral-400 ${expanded ? 'rotate-180' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                          </h3>
                          <div id={contentId} hidden={!expanded} className="pb-2">
                            <dl className="space-y-1.5 px-1">
                              {section.rows.length === 0 && (
                                <p className="text-xs text-neutral-400">Not collected yet.</p>
                              )}
                              {section.rows.map((row) => (
                                <div key={row.label} className="flex items-start justify-between gap-2 rounded-lg py-0.5 hover:bg-neutral-50">
                                  <div className="min-w-0">
                                    <dt className="text-[11px] text-neutral-400">{row.label}</dt>
                                    <dd className="break-words text-xs font-medium text-neutral-700">{row.value || 'Not provided'}</dd>
                                  </div>
                                  {row.stepId && (
                                    <button
                                      type="button"
                                      onClick={() => beginEdit(row.stepId!)}
                                      className={`mt-1 flex shrink-0 items-center gap-1 rounded-full p-1 text-neutral-400 hover:bg-white hover:text-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300 ${
                                        row.stepId === 'flow:countries' ? 'border border-neutral-200 bg-white px-2 text-[10px] font-semibold text-neutral-500' : ''
                                      }`}
                                      aria-label={`Edit ${row.label}`}
                                    >
                                      <Pencil className="size-3" />
                                      {row.stepId === 'flow:countries' && <span>Edit</span>}
                                    </button>
                                  )}
                                </div>
                              ))}
                            </dl>
                          </div>
                        </section>
                      );
                    })}
                    <section>
                      <h3>
                        <button
                          type="button"
                          onClick={() => toggleSummarySection('How matching works')}
                          aria-expanded={expandedSummarySections.has('How matching works')}
                          aria-controls="plan-summary-how-matching-works"
                          className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-300"
                        >
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                            How matching works
                          </span>
                          <ChevronDown
                            className={`size-3.5 shrink-0 text-neutral-400 ${expandedSummarySections.has('How matching works') ? 'rotate-180' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      </h3>
                      <div id="plan-summary-how-matching-works" hidden={!expandedSummarySections.has('How matching works')} className="pb-2">
                        <ul className="list-disc space-y-1 px-1 pl-5 text-[11px] leading-relaxed text-neutral-600">
                          {HOW_MATCHING_WORKS.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                      </div>
                    </section>
                  </div>
                  {planComplete && (
                    <a
                      href="#counselling-results"
                      className="mt-3 flex items-center justify-center gap-1.5 rounded-full bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <GraduationCap className="size-3.5" /> View recommendations
                    </a>
                  )}
                </div>
              </div>
            </div>
          </Card>
        </aside>

        <section aria-labelledby="counselling-main-heading" className="min-w-0 space-y-4">
          {/* Main counselling panel */}
          <header>
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600">
              <Sparkles className="size-3.5" /> Ask Juno counselling
            </p>
            <h1
              id="counselling-main-heading"
              className="mt-1 max-w-3xl font-serif text-3xl leading-tight text-neutral-900 sm:text-4xl"
            >
              Your admission plan, one question at a time
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-neutral-600">
              Tell Juno about your studies, preferences and budget in one conversation. The next question adapts to your
              last answer, and every answer stays editable.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">Viewing as</span>
              <div
                role="group"
                aria-label="Student or parent perspective"
                className="inline-grid w-[11.5rem] shrink-0 grid-cols-2 gap-1 rounded-full border border-neutral-200 bg-neutral-100 p-1 shadow-inner"
              >
                <button
                  type="button"
                  aria-pressed={role === 'student'}
                  onClick={() => {
                    if (role !== 'student') setPendingRole('student');
                  }}
                  className={`w-full rounded-full px-3 py-1.5 text-center text-xs font-semibold transition ${
                    role === 'student'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-white text-neutral-700 hover:bg-indigo-50 hover:text-indigo-700'
                  }`}
                >
                  Student
                </button>
                <button
                  type="button"
                  aria-pressed={role === 'parent'}
                  onClick={() => {
                    if (role !== 'parent') setPendingRole('parent');
                  }}
                  className={`w-full rounded-full px-3 py-1.5 text-center text-xs font-semibold transition ${
                    role === 'parent'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-white text-neutral-700 hover:bg-indigo-50 hover:text-indigo-700'
                  }`}
                >
                  Parent
                </button>
              </div>
            </div>
            {stageOneJourneyEnabled() && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-neutral-400">Journey</span>
                <div
                  role="group"
                  aria-label="Counselling journey"
                  className="inline-grid w-[19.5rem] shrink-0 grid-cols-2 gap-1 rounded-full border border-neutral-200 bg-neutral-100 p-1 shadow-inner"
                >
                  <button
                    type="button"
                    aria-pressed={journeyVariant === 'discover'}
                    onClick={() => changeJourneyVariant('discover')}
                    className={`w-full rounded-full px-3 py-1.5 text-center text-xs font-semibold transition ${
                      journeyVariant === 'discover'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-white text-neutral-700 hover:bg-indigo-50 hover:text-indigo-700'
                    }`}
                  >
                    Stage 1 · Discovery
                  </button>
                  <button
                    type="button"
                    aria-pressed={journeyVariant === 'full'}
                    onClick={() => changeJourneyVariant('full')}
                    className={`w-full rounded-full px-3 py-1.5 text-center text-xs font-semibold transition ${
                      journeyVariant === 'full'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-white text-neutral-700 hover:bg-indigo-50 hover:text-indigo-700'
                    }`}
                  >
                    Full plan
                  </button>
                </div>
                <span className="text-[11px] text-neutral-500">
                  {journeyVariant === 'discover'
                    ? 'A short discovery pass that ends in an indicative match report.'
                    : 'Every question, including tests, work experience and accommodation.'}
                </span>
              </div>
            )}
          </header>

          {(storageError || accountSaveError) && (
            <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {storageError || accountSaveError}
              </span>
              <button
                type="button"
                onClick={() => {
                  setStorageError('');
                  setAccountSaveError('');
                  void persistAccount();
                }}
                className="shrink-0 text-xs font-semibold underline"
              >
                Retry
              </button>
            </div>
          )}

          {/* Progress */}
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-neutral-800">
                  {progressDisplay.heading}
                </p>
                <p className="text-xs text-neutral-500">
                  {journeyVariant === 'discover'
                    ? planComplete
                      ? 'Stage 1 discovery is complete — your indicative match report is below.'
                      : 'Stage 1 of 3 · Discovery. Juno only asks what the first match report needs.'
                    : planComplete
                      ? 'Review your summary and recommendations below.'
                      : 'Juno only asks what is needed for your plan.'}
                </p>
              </div>
              <span className="text-xs font-semibold text-indigo-600">{progressDisplay.summary}</span>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-100"
              role="progressbar"
              aria-valuenow={progress.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuetext={progressDisplay.ariaValueText}
              aria-label="Conversation progress"
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-500"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-400">
              {(journeyVariant === 'discover'
                ? ['Your details', 'Study plans', 'Academics & marks', 'Budget & funding', 'Match report']
                : ['Study information', 'Study preferences', 'Further details', 'Recommendations']
              ).map((label, index, all) => (
                <span key={label} className="flex items-center gap-3">
                  <span>{label}</span>
                  {index < all.length - 1 && <span aria-hidden="true">·</span>}
                </span>
              ))}
            </div>
          </Card>

          {/* Chat transcript + composer: one conversation for typing and speaking */}
          <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          <div
            ref={chatRef}
            onScroll={handleTranscriptScroll}
            data-transcript="conversation"
            className="smooth-scroll flex h-[21rem] flex-col gap-5 overflow-y-auto overscroll-y-contain p-5 sm:h-[24rem] lg:h-[26rem]"
            aria-live="polite"
          >
            {messages
              .filter((message) => planComplete || message.step !== SUMMARY_STEP)
              .map((message, index, visibleMessages) => {
              const current = isActiveQuestion(message);
              const answerStep = message.role === 'user' && message.step ? stepById.get(message.step) : null;
              const isLatestAnswer =
                message.role === 'user' && Boolean(message.step) && latestAnswerIdByStep.get(message.step!) === message.id;
              const isCurrentAnswer = isLatestAnswer && Boolean(answerStep?.isAnswered(profile));
              const canEdit = isCurrentAnswer && editingStepId !== message.step;
              const isEarlierAnswer = message.role === 'user' && Boolean(message.step) && !isCurrentAnswer;
              return (
                <div
                  key={message.id}
                  data-current-question={current ? 'true' : undefined}
                  tabIndex={current ? -1 : undefined}
                  className={`flex gap-3 animate-rise outline-none ${message.role === 'user' ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${
                      message.role === 'juno' ? 'bg-indigo-600 text-white' : 'bg-neutral-200 text-neutral-600'
                    }`}
                    aria-hidden="true"
                  >
                    {message.role === 'juno' ? <Bot className="size-4" /> : 'You'}
                  </div>
                  <div className="flex max-w-[88%] min-w-0 flex-col gap-3">
                    {message.text && (
                      <div className={`flex items-start gap-1.5 ${message.role === 'user' ? 'flex-row-reverse' : ''}`}>
                        <div
                          className={`whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                            message.role === 'juno'
                              ? 'rounded-tl-sm bg-indigo-50 text-neutral-800'
                              : isEarlierAnswer
                                ? 'rounded-tr-sm bg-neutral-100/70 text-neutral-500'
                                : 'rounded-tr-sm bg-neutral-100 text-neutral-800'
                          }`}
                        >
                          {message.text}
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => beginEdit(message.step!)}
                            className="mt-1 grid size-7 shrink-0 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-400 transition hover:border-indigo-400 hover:text-indigo-600"
                            aria-label={`Edit answer: ${answerStep?.question ?? 'previous answer'}`}
                            title="Edit this answer"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    {isEarlierAnswer && (
                      <span className={`self-end text-[10px] font-medium uppercase tracking-wide text-neutral-400 ${
                        message.role === 'user' ? '' : 'self-start'
                      }`}>
                        Previous answer
                      </span>
                    )}

                    {message.richCard && (
                      <SummaryEvidence card={message.richCard} />
                    )}

                    {current && activeStep && editingStepId === activeStep.id && (
                      <p
                        role="status"
                        className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800"
                      >
                        <Pencil className="size-3" /> Editing a previous answer — choose a new option or submit to save
                        the change.
                      </p>
                    )}

                    {current && activeStep && (
                      <AnswerPanel
                        key={`${activeStep.id}-${message.id}`}
                        step={activeStep}
                        profile={profile}
                        error={answerError}
                        countryStatus={countryStatus}
                        currency={budgetCurrency}
                        onCurrencyChange={setBudgetCurrency}
                        fxStatus={fxStatus}
                        onRetryFx={() => void retryFx()}
                        onRetryCountries={() => setCountryReload((value) => value + 1)}
                        onAnswer={answer}
                      />
                    )}

                    {planComplete && !current && message.role === 'juno' && message.step === SUMMARY_STEP && index === visibleMessages.length - 1 && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                        <CheckCircle2 className="size-3.5" /> Plan ready
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

            <ChatComposer
              mode={journeyVariant}
              onModeChange={changeJourneyVariant}
              showModeMenu={stageOneJourneyEnabled()}
              voice={voice}
              onSubmit={applyConversationText}
              onEditEarlierAnswer={openPlanSummary}
              onStartOver={startOver}
              placeholder="Talk with Juno..."
              disabled={!activeStep}
              disabledHint={
                planComplete
                  ? 'Your plan is complete — review your recommendations below.'
                  : 'Juno is preparing the next question…'
              }
            />
          </div>

          {/* Bottom actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={startOver}
                className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
              >
                <RotateCcw className="size-3" /> Start over
              </button>
              {activeIndex >= 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-3 py-1.5 text-[11px] text-neutral-500">
                  Answers save automatically
                </span>
              )}
            </div>
            {planComplete && onSignupReady && (
              <Button onClick={startSignup} className="gap-1.5">
                Save my plan <ArrowRight className="size-4" />
              </Button>
            )}
          </div>

        </section>
      </div>

      {planComplete && (
        <div id="counselling-results" className="mt-5 scroll-mt-20 space-y-4">
          {journeyVariant === 'discover' && <StageOneReportIntro />}
          {journeyVariant === 'discover' && threeStage && (
            <>
              <StageOneOffer
                onUnlock={() =>
                  setPendingAction({
                    title: 'Payment is not connected',
                    description:
                      'This build has no payment gateway and no order flow, so the ₹9 unlock cannot be completed here. Nothing has been charged and no report has been unlocked or stored.',
                    points: [
                      'The ₹9 price is a proposal for review, not a live offer.',
                      'The report preview below is already complete in this build.',
                      'No entitlement, receipt or paid access is created.',
                    ],
                    footnote: 'When the payment service is approved, this button becomes the unlock step.',
                  })
                }
              />
              <StageOneWebinar
                onRegister={() =>
                  setPendingAction({
                    title: 'Webinar registration is not connected',
                    description:
                      'The complimentary Country Guidance Webinar is part of Stage 1, but registration needs a scheduling service that is not connected in this build.',
                    points: [
                      'No seat is reserved and no email is sent.',
                      'Nothing is charged — the webinar is complimentary.',
                    ],
                    footnote: 'Once registration is connected, the invitation and joining link will arrive by email.',
                  })
                }
              />
            </>
          )}
          <CounsellingResults
            profile={profile}
            role={role}
            mode={mode}
            summary={summary}
            saved={saved}
            onToggleSave={(college) => void toggleSave(college)}
            compareIds={compareIds}
            onToggleCompare={toggleCompare}
            onClearCompare={() => setCompareIds([])}
            compareColleges={compareColleges}
            onStartSignup={mode === 'guest' ? startSignup : undefined}
            onEditAnswer={beginEdit}
            onRecommendationsLoaded={handleRecommendationsLoaded}
            onOpenCompare={onOpenCompare ? openCompare : undefined}
            onOpenColleges={onNavigate ? () => onNavigate('colleges') : undefined}
            onOpenScholarships={onNavigate ? () => onNavigate('scholarships') : undefined}
          />
          {journeyVariant === 'discover' && (
            <StageOneNextSteps
              stageTwoAvailable={threeStage}
              onOpenStage={threeStage ? () => setJourneyTab('evaluate') : undefined}
              onNavigate={onNavigate}
              onSavePlan={onSignupReady ? startSignup : undefined}
            />
          )}
        </div>
      )}
      </>
      )}

      <PendingActionDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        description={pendingAction?.description ?? ''}
        points={pendingAction?.points}
        footnote={pendingAction?.footnote}
        onClose={() => setPendingAction(null)}
      />

      {/* Role switch confirmation */}
      {pendingRole && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-neutral-900/40 p-4" role="presentation">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="counselling-role-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="counselling-role-title" className="text-lg font-semibold text-neutral-800">
              Switch to the {pendingRole} perspective?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600">
              Your student's admissions profile and saved universities stay in place. Juno only asks for the extra
              details needed from this perspective.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRole(null)}
                className="rounded-full border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700"
              >
                Keep current role
              </button>
              <button
                type="button"
                onClick={() => {
                  onRoleChange(pendingRole);
                  setPendingRole(null);
                }}
                className="rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Continue as {pendingRole === 'parent' ? 'Parent' : 'Student'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function SummaryEvidence({ card }: { card: ConversationRichCard }) {
  return (
    <div className="rounded-2xl border border-indigo-100 bg-white p-4 shadow-xs">
      <h3 className="text-sm font-semibold text-neutral-800">{card.title}</h3>
      {card.subtitle && <p className="mt-0.5 text-xs text-neutral-500">{card.subtitle}</p>}
      {card.items && card.items.length > 0 && (
        <dl className="mt-3 grid gap-2 sm:grid-cols-2">
          {card.items.map((item) => (
            <div key={item.label} className="rounded-xl border border-neutral-100 bg-neutral-50/70 px-3 py-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">{item.label}</dt>
              <dd className="mt-0.5 break-words text-xs text-neutral-800">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.note && (
        <p className="mt-2 rounded-lg bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-900">{card.note}</p>
      )}
    </div>
  );
}
