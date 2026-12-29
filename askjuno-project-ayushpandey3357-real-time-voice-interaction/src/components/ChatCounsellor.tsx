// ============================================================================
// ASK JUNO — AI Counsellor Chat (Value-First Student Conversation Flow)
// ============================================================================
// Every step delivers useful information, personalised insight, or a free
// benefit alongside the next question. Supports text, quick-select chips,
// multi-country selection, inline forms, voice input, and cross-vertical routing.
// ============================================================================

import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  CalendarClock,
  FileUp,
  GitCompare,
  Heart,
  MapPin,
  Send,
  ShieldCheck,
  Sparkles,
  Wallet,
  RotateCcw,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Home,
  FileText,
  Pencil,
} from 'lucide-react';
import { getColleges, CollegeProviderError, PORTAL_UNAVAILABLE_MESSAGE } from '../lib/collegeService';
import { readPortalItemsResponse } from '../lib/portalResponse';
import { recommend } from '../lib/recommender';
import { applyUniversityPriorityOrder } from '../lib/universityRanking';
import {
  validateBudget,
  validateFile,
  validateMarks,
  validateEmail,
  validateName,
  extractScorecardFromFilename,
  type ScorecardExtraction,
} from '../lib/validation';
import {
  buildReportCSV,
  buildReportPDF,
  downloadCSV,
  downloadPDF,
  pdfReportFilename,
  reportFilename,
} from '../lib/report';
import {
  askCountryNameFromPortal,
  normalizeCountryName,
  ACCOMMODATION_OPTIONS,
  budgetLabelFor,
  budgetPresetsFor,
  COURSES,
  INDIA_REGIONS,
  LEVELS,
  LEVEL_OPTIONS,
  displayUniversityName,
  recommendationColleges,
  formatFees,
} from '../data';
import type {
  AcademicDetails,
  College,
  ConsultationBooking,
  ConversationEntry,
  Destination,
  ProgrammeLevel,
  Recommendation,
  Scholarship,
  StudentProfile,
} from '../types';
import { Badge } from './ui';
import { VoiceAssistant } from './VoiceAssistant';
import { matchSpokenChoice, matchSpokenChoices } from '../lib/voice';
import { fetchBudgetNarrative } from '../lib/costNarrative';
import { getCompletedJourneySteps, getNextJourneyStep, getNotApplicableJourneySteps, JOURNEY_PROGRESS_STEPS, type JourneyStep } from '../lib/journey';
import {
  applyOnboardingAnswer,
  getActiveQuestions,
  getAnsweredOnboardingQuestions,
  getNextOnboardingQuestion,
  resetAcademicsForLevel,
  usesConditionalOnboarding,
  UNKNOWN_REQUIREMENTS,
  type OnboardingQuestion,
} from '../lib/onboardingEngine';
import { loadLiveFxRates } from '../lib/fx';
import { isErrorVisibleForMessage } from '../lib/chatValidation';
import { needsCounsellingAuth } from '../lib/counsellingAccess';
import { buildConversationPDF, conversationPdfFilename } from '../lib/conversationPdf';
import {
  readSearchThreads,
  resolveThreadId,
  searchLabel,
  upsertSearchThread,
  SEARCH_HISTORY_KEY,
  type SearchThread,
} from '../lib/searchHistory';
import { api } from '../lib/api';
import {
  filterScholarshipsForDestination,
  filterScholarshipsForLevel,
  isScholarshipPlaceholder,
  loadScholarshipList,
  SCHOLARSHIPS_EMPTY_MESSAGE,
} from '../lib/scholarshipService';
import { ActivityHistoryPanel, BotFlowPanel } from './ChatSidePanels';
import {
  academicPrompt,
  academicScoreLabel,
  academicScorePercent,
  academicStage,
  answerAcademicQuestion,
  examPlaceholder,
  getNextAcademicQuestion,
  levelForProgrammeName,
  parseAcademicScore,
} from '../lib/academicLevel';
import {
  BACHELOR_DEGREE_OPTIONS,
  canonicalDegreeName,
  degreeOptionsForLevel,
  targetFieldOptions,
  targetFieldPlaceholder,
  targetFieldQuestion,
  targetFieldSelection,
  targetSpecialisationExamples,
  targetSpecialisationPlaceholder,
  targetSpecialisationQuestion,
} from '../lib/academicDisciplines';
import { appendSavedReport, REPORT_HISTORY_KEY, type SavedReport } from '../lib/reportHistory';
import {
  EMPTY_PROFILE_FIT_ANSWERS,
  LOCATION_ROUTE_VALUES,
  buildApplicationJourneyCard,
  buildBudgetBreakdownCard,
  buildCollegeComparisonCard,
  buildContextualBenefitOffer,
  buildCourseInsightCard,
  buildEligibilityAssessmentCard,
  buildFreeResourceMessage,
  buildFundingOverviewCard,
  buildProfileFitReportCard,
  detectCrossVerticalRoute,
  formatLocationDisplay,
  hasAbroadSelection,
  normalizeLocationStorage,
  getContextualInsight,
  getDestinationContextPrompt,
  getRelevantFreeResources,
  recommendInterestMatches,
  routeForDestinationGuide,
  withProfileFitAnswer,
  type ContextualBenefitKey,
} from '../lib/valueFirst';
import {
  getRoleIntroStep,
  roleGreeting,
  roleIntroMessage,
  type AudienceRole,
  type RoleIntroStep,
} from '../lib/roles';
import { AcademicProfileForm, ConsultationBookingForm, RichCardView } from './ChatCards';
import { CountryFitScreen } from './CountryFitScreen';
import { COUNTRY_PRIORITY_HELP, COUNTRY_PRIORITY_OPTIONS, INFORMATION_UNAVAILABLE, normalizePriorities } from '../lib/countryRecommendation';

const OPEN_TO_SUGGESTIONS = 'Open to suggestions';

const START_PROFILE: StudentProfile = {
  destination: '',
  location: '',
  specialization: '',
  specializationSkipped: false,
  academicQualification: '',
  qualificationSkipped: false,
  careerInterest: '',
  careerInterestSkipped: false,
  budgetSkipped: false,
  level: '',
  programmeName: '',
  course: '',
  budget: '',
  budgetCurrency: 'INR',
  totalBudget: '',
  hostelBudget: '',
  needsScholarship: false,
  marks: '',
  marksUploaded: false,
  scorecardSkipped: false,
  extractedMarks: '',
  marksVerified: false,
  accommodation: '',
  accommodationSkipped: false,
  examName: '',
  passingYear: '',
  entranceScore: '',
  studentName: '',
  studentEmail: '',
  phone: '',
  services: [],
  servicesCompleted: false,
  profileFitAnswers: { ...EMPTY_PROFILE_FIT_ANSWERS },
  countryPriorities: [],
  unlockedBenefits: [],
};

interface ChatMsg extends Omit<ConversationEntry, 'attachment'> {
  attachment?: { name: string; type: string; url?: string };
  results?: College[];
  showActions?: 'scorecard' | 'details' | 'scholarships' | 'email' | 'retry';
  // The answer a "What should your … be?" question is updating, so a resumed
  // chat can still apply the reply.
  correctionField?: EditableField;
}

function readGuestConversation(): ChatMsg[] {
  const raw = localStorage.getItem('askjuno_guest_conversation');
  if (!raw) return [];
  try {
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) throw new Error('Saved conversation is not a list.');
    const messages = stored.filter((message): message is ChatMsg =>
      typeof message === 'object' &&
      message !== null &&
      (message.role === 'juno' || message.role === 'user') &&
      typeof message.text === 'string' &&
      typeof message.id === 'number'
    ).map((message) => ({
      id: message.id,
      role: message.role,
      text: message.text,
      ...(typeof message.step === 'string' ? { step: message.step } : {}),
      ...(Array.isArray(message.chips) ? { chips: message.chips } : {}),
      ...(typeof message.multi === 'boolean' ? { multi: message.multi } : {}),
      ...(message.input ? { input: message.input } : {}),
      ...(typeof message.correctionField === 'string' ? { correctionField: message.correctionField } : {}),
      ...(message.attachment ? { attachment: { name: message.attachment.name, type: message.attachment.type } } : {}),
      ...(Array.isArray(message.recommendations) ? { recommendations: message.recommendations } : {}),
      ...(message.richCard ? { richCard: message.richCard } : {}),
      ...(message.inlineForm ? { inlineForm: message.inlineForm } : {}),
    }));
    mid = Math.max(mid, ...messages.map((message) => message.id + 1));
    return messages;
  } catch (error) {
    console.error('Could not restore the saved guest conversation.', error);
    return [];
  }
}

type EditableField = 'destination' | 'location' | 'level' | 'course' | 'marks' | 'budget' | 'accommodation' | 'onboarding';

const EDITABLE_FIELD_LABELS: Record<EditableField, string> = {
  destination: 'study destination',
  location: 'preferred location',
  level: 'programme level',
  course: 'course',
  marks: 'academic marks',
  budget: 'all-in annual budget',
  accommodation: 'accommodation preference',
  onboarding: 'profile answer',
};

const SCORE_BAND_MIDPOINTS: Record<string, number> = {
  'Below 50%': 45,
  '50–60%': 55,
  '60–70%': 65,
  '70–80%': 75,
  '80–90%': 85,
  'Above 90%': 93,
};

let mid = 1;

// The shape saved in browser storage and in the account state.
function serializeMessage(message: ChatMsg) {
  return {
    id: message.id,
    role: message.role,
    text: message.text,
    ...(message.step ? { step: message.step } : {}),
    ...(message.chips ? { chips: message.chips } : {}),
    ...(message.multi ? { multi: message.multi } : {}),
    ...(message.input ? { input: message.input } : {}),
    ...(message.correctionField ? { correctionField: message.correctionField } : {}),
    ...(message.attachment ? { attachment: { name: message.attachment.name, type: message.attachment.type } } : {}),
    ...(message.recommendations ? { recommendations: message.recommendations } : {}),
    ...(message.richCard ? { richCard: message.richCard } : {}),
    ...(message.inlineForm ? { inlineForm: message.inlineForm } : {}),
  };
}

// Bot-flow step → the answer the chat can ask for again.
const FLOW_STEP_FIELDS: Record<string, EditableField> = {
  destination: 'destination',
  location: 'location',
  programme: 'level',
  course: 'course',
  budget: 'budget',
  scorecard: 'marks',
  qualification: 'onboarding',
  'profile-fit-work': 'onboarding',
  'profile-fit-english': 'onboarding',
};

// Build a chat message directly from an onboarding-engine question.
function onboardingChatMessage(question: OnboardingQuestion): Omit<ChatMsg, 'id'> {
  const chips = question.options && question.options.length > 0
    ? question.options.map((option) => ({ label: option.label, value: option.value, ...(option.hint ? { hint: option.hint } : {}) }))
    : undefined;
  const input = question.input
    || (question.allowCustom
      ? { type: 'text' as const, placeholder: 'Or type your own answer', submitLabel: 'Continue' }
      : undefined);
  return {
    role: 'juno',
    text: question.prompt + (question.help ? `\n\n${question.help}` : ''),
    step: question.step,
    ...(chips ? { chips } : {}),
    ...(input ? { input } : {}),
  };
}

// Funding is asked AFTER the all-in cost (tuition + accommodation/living) is on
// screen, not inside the budget bands: the choice only makes sense once the
// student has seen the total.
const BUDGET_FUNDING_PROMPT =
  'Now that you can see the all-in cost above — how do you plan to fund it?\n' +
  'If it is a stretch, I will factor scholarships and education loans into every university I show you.';

const BUDGET_FUNDING_CHIPS = [
  { label: 'Need a scholarship or education loan', value: 'need-funding' },
  { label: 'I can fund it myself', value: 'self-fund' },
  { label: 'Not sure yet', value: 'skip' },
];

type CountryLookupStatus = 'loading' | 'success' | 'empty' | 'error';

const COUNTRY_LOOKUP_LOADING_MESSAGE = 'Loading supported countries from MeetUniversity...';
const COUNTRY_LOOKUP_ERROR_MESSAGE =
  'Could not load supported countries from MeetUniversity. Check your connection and try again.';

function locationPrompt(
  destination: Destination,
  supportedAbroadCountries: string[],
): Pick<ChatMsg, 'text' | 'step' | 'chips' | 'multi'> {
  const abroadChips = supportedAbroadCountries.map((country) => ({ label: country, value: country }));
  if (destination === 'India') {
    return {
      text: 'Which region of India should we explore first? Choose a region, compare regions, or keep it open.',
      step: 'location',
      chips: [
        ...INDIA_REGIONS.map((r) => ({ label: r, value: r })),
        { label: 'Compare regions', value: LOCATION_ROUTE_VALUES.compareRegions },
        { label: 'Open to suggestions', value: OPEN_TO_SUGGESTIONS },
      ],
    };
  }
  if (destination === 'Abroad') {
    return {
      text: 'Which countries would you like to study in? Select one or more.',
      step: 'location',
      multi: true,
      chips: [...abroadChips],
    };
  }
  return {
    text: 'Which international countries would you like to compare alongside India? Select one or more, or pick an Indian region.',
    step: 'location',
    multi: true,
    chips: [
      ...abroadChips,
      ...INDIA_REGIONS.map((r) => ({ label: `India · ${r}`, value: r })),
      { label: 'Other countries', value: 'Other countries' },
      { label: 'Help me choose', value: LOCATION_ROUTE_VALUES.helpChooseCountry },
    ],
  };
}

function addUnlockedBenefit(profile: StudentProfile, benefitId: string): StudentProfile {
  const existing = profile.unlockedBenefits ?? [];
  const nextBenefits = existing.includes(benefitId) ? existing : [...existing, benefitId];
  const serviceMap: Record<string, string> = {
    sop: 'sop',
    ielts: 'ielts',
  };
  const mappedService = serviceMap[benefitId];
  const nextServices =
    mappedService && !profile.services.includes(mappedService)
      ? [...profile.services, mappedService]
      : profile.services;
  return {
    ...profile,
    unlockedBenefits: nextBenefits,
    services: nextServices,
  };
}

function buildOpeningMessage(
  profile: StudentProfile,
  role: AudienceRole,
  completedStep?: string,
  budgetNarrative?: string,
  askFundingNext?: boolean,
  supportedAbroadCountries: string[] = [],
): Omit<ChatMsg, 'id'> {
  const nextStep = getNextJourneyStep(profile);
  const message: Omit<ChatMsg, 'id'> = (() => {
    switch (nextStep) {
      case 'destination':
        return {
          role: 'juno',
          text:
            `Hi! I'm Juno, your personal education and admissions assistant. ${roleGreeting(role)}\n` +
            `I can help you discover the right universities, courses, countries, scholarships and admission opportunities — and unlock free benefits at every step.\n\n` +
            `Let's start with ${role === 'parent' ? "your student's" : 'your'} education plans. What are you exploring right now?`,
          step: 'destination',
          chips: [
            { label: 'Study in India', value: 'India' },
            { label: 'Study Abroad', value: 'Abroad' },
            { label: 'Explore Both — India and Abroad', value: 'Both' },
            { label: "I'm Not Sure Yet", value: 'Not Sure' },
          ],
        };
      case 'destination-guide': {
        const destChoice = (profile.destination || 'Not Sure') as 'India' | 'Abroad' | 'Both' | 'Not Sure';
        const prompt = getDestinationContextPrompt(destChoice, role);
        return {
          role: 'juno',
          text: prompt.text,
          step: 'destination-guide',
          chips: prompt.chips,
        };
      }
      case 'location': {
        const locationQuestion = locationPrompt(profile.destination as Destination, supportedAbroadCountries);
        return {
          role: 'juno',
          ...locationQuestion,
          text:
            role === 'parent'
              ? profile.destination === 'India'
                ? 'For your student, which region, state, or city in India should we explore first?'
                : profile.destination === 'Abroad'
                  ? locationQuestion.text
                  : 'For your student, which countries or Indian regions are you considering? Select one or more, or choose "Help me choose".'
              : locationQuestion.text,
        };
      }
      case 'programme':
        return {
          role: 'juno',
          text:
            role === 'parent'
              ? 'What level of education is your student planning to pursue?'
              : 'What level of education are you planning to pursue?',
          step: 'programme',
          chips: LEVEL_OPTIONS.map((item) => ({ label: item.label, value: item.value })),
        };
      case 'programme-name': {
        const degreeChoices = degreeOptionsForLevel(profile.level).filter((degree) => degree !== 'Other');
        const degreeExamples = degreeChoices.length > 0
          ? degreeChoices.slice(0, 4)
          : profile.level === 'PhD'
            ? ['PhD in Computer Science', 'PhD in Management']
            : BACHELOR_DEGREE_OPTIONS.filter((degree) => degree !== 'Other').slice(0, 4);
        return {
          role: 'juno',
          text:
            role === 'parent'
              ? 'Which programme is your student planning to pursue? This helps me ask the right academic questions.'
              : 'Which programme are you planning to pursue? This helps me ask the right academic questions.',
          step: 'programme-name',
          input: {
            type: 'text',
            placeholder: `For example, ${degreeExamples.join(', ')}`,
            submitLabel: 'Continue',
          },
        };
      }
      case 'course': {
        const fields = targetFieldOptions(profile.level, profile.programmeName);
        return {
          role: 'juno',
          text:
            role === 'parent'
              ? targetFieldQuestion(profile.level, profile.programmeName).replace(/\bare you\b/, 'is your student')
              : targetFieldQuestion(profile.level, profile.programmeName),
          step: 'course',
          chips: [
            ...fields.map((field) => ({ label: field.label, value: field.value })),
            { label: 'Not Sure Yet', value: 'not-sure' },
          ],
          input: {
            type: 'text',
            placeholder: targetFieldPlaceholder(profile.level, profile.programmeName),
            submitLabel: 'Continue',
          },
        };
      }
      case 'specialization': {
        const examples = targetSpecialisationExamples(profile.level, profile.course);
        const isManagement = profile.level === 'MBA' || profile.course === 'Management';
        const parentQuestion = `Is there a specific focus area your student wants within ${profile.course}?${
          examples.length > 0 ? ` For example: ${examples.slice(0, 6).join(', ')}.` : ''
        }`;
        return {
          role: 'juno',
          text: isManagement
            ? `Which ${profile.level === 'MBA' ? 'MBA' : 'Management'} specialisation are you interested in?`
            : role === 'parent'
              ? parentQuestion
              : targetSpecialisationQuestion(profile.level, profile.course),
          step: 'specialization',
          chips: [
            ...examples.map((spec) => ({ label: spec, value: spec })),
            { label: 'Not Sure Yet', value: 'not-sure' },
            ...(isManagement ? [] : [{ label: 'Keep it open', value: 'skip' }]),
          ],
          input: { type: 'text', placeholder: targetSpecialisationPlaceholder(profile.level, profile.course), submitLabel: 'Continue' },
        };
      }
      case 'budget': {
        return {
          role: 'juno',
          text:
            `Let's understand ${role === 'parent' ? "your student's" : 'your'} approximate budget so I can compare it with live listed fees.\n` +
            `What is your estimated all-in annual budget — tuition plus living expenses?\n\n` +
            `Pick a band or type your own figure in INR. Listed tuition is converted with live exchange rates. ` +
            `Living costs are ${INFORMATION_UNAVAILABLE.toLowerCase()} because no connected API returns them.`,
          step: 'budget',
          chips: [
            ...budgetPresetsFor(profile.destination, profile.location).map((budget) => ({ label: budget.label, value: String(budget.capINR) })),
            { label: 'Not sure yet', value: 'skip' },
          ],
          input: { type: 'number', placeholder: 'Or enter custom budget in INR', submitLabel: 'Continue' },
        };
      }
      case 'services':
        return {
          role: 'juno',
          text:
            role === 'parent'
              ? 'Would any of these free planning checklists be helpful right now? Select any that apply, or continue.'
              : 'Would any of these free planning checklists be useful? Select any that apply, or continue.',
          step: 'services',
          multi: true,
          chips: getRelevantFreeResources(profile).map((service) => ({
            label: service.label,
            value: service.value,
            hint: service.hint,
          })),
        };
      case 'qualification': {
        if (usesConditionalOnboarding(profile)) {
          const question = getNextOnboardingQuestion(profile, UNKNOWN_REQUIREMENTS, 'qualification');
          if (question) {
            const msg = onboardingChatMessage(question);
            if (!profile.onboardingAnswers || Object.keys(profile.onboardingAnswers).length === 0) {
              msg.text =
                `Before I recommend universities, let's collect the details that apply to your selected pathway. ` +
                `I will not ask for information that does not apply to it. ` +
                `This is a preliminary profile-fit check, not an admission prediction.\n\n${msg.text}`;
            }
            return msg;
          }
        }
        const field = getNextAcademicQuestion(profile) ?? 'qualification';
        const prompt = academicPrompt(profile, field, role);
        const stage = academicStage(profile.level);
        const possessive = role === 'parent' ? "your student's" : 'your';
        const chips = prompt.chips.length ? { chips: prompt.chips } : {};
        if (field === 'qualification') {
          return {
            role: 'juno',
            text:
              `Before I recommend universities, let's understand ${possessive} profile a little better.\n` +
              `I can prepare a personalised preliminary report showing:\n` +
              `• Countries that may suit your preferences\n` +
              `• Programme options worth exploring\n` +
              `• Your potential admission strengths\n` +
              `• Areas where your profile may need improvement\n` +
              `• Scholarships and funding avenues to investigate\n\n` +
              `Answer just 4 quick questions.\n` +
              `This is a preliminary profile-fit evaluation, not a formal psychometric test or an admission prediction.\n\n` +
              `Question 1 of 4 (Academic Background): ${prompt.question}` +
              (stage === 'postgraduate'
                ? ` Use ${possessive} previous Bachelor's degree details for the ${profile.level} programme; this does not change the selected target programme.`
                : stage === 'doctoral'
                  ? ` Use ${possessive} master's degree details for ${profile.level}.`
                  : ''),
            step: 'qualification',
            ...chips,
            input: prompt.input,
          };
        }
        return {
          role: 'juno',
          text: `Academic background: ${prompt.question}`,
          step: 'qualification',
          ...chips,
          input: prompt.input,
        };
      }
      case 'scorecard': {
        const scoreLabel = academicScoreLabel(profile);
        return {
          role: 'juno',
          text:
            `Academic performance: What is ${role === 'parent' ? "your student's" : 'your'} ${scoreLabel} percentage or CGPA? You can pick a range, enter exact marks, or upload a scorecard.`,
          step: 'scorecard',
          chips: [
            { label: 'Below 50%', value: 'Below 50%' },
            { label: '50–60%', value: '50–60%' },
            { label: '60–70%', value: '60–70%' },
            { label: '70–80%', value: '70–80%' },
            { label: '80–90%', value: '80–90%' },
            { label: 'Above 90%', value: 'Above 90%' },
            { label: 'Enter exact %', value: 'manual' },
            { label: 'Upload scorecard', value: 'upload' },
            { label: 'Skip for now', value: 'skip' },
          ],
        };
      }
      case 'profile-fit-work': {
        if (usesConditionalOnboarding(profile)) {
          const question = getNextOnboardingQuestion(profile, UNKNOWN_REQUIREMENTS, 'profile-fit-work');
          if (question) return onboardingChatMessage(question);
        }
        return {
          role: 'juno',
          text:
            role === 'parent'
              ? 'Question 2 of 4 (Work Experience): What is your student’s current work experience?'
              : 'Question 2 of 4 (Work Experience): What is your current work experience?',
          step: 'profile-fit-work',
          chips: [
            { label: 'No experience / Fresher', value: 'No experience / Fresher' },
            { label: 'Less than 1 year', value: 'Less than 1 year' },
            { label: '1–2 years', value: '1–2 years' },
            { label: '2–5 years', value: '2–5 years' },
            { label: '5+ years', value: '5+ years' },
          ],
        };
      }
      case 'profile-fit-priorities':
        return {
          role: 'juno',
          text:
            'Country Selection Priorities: ' +
            (role === 'parent'
              ? 'What matters most when choosing a university or country for your student? Select all that apply.'
              : profile.destination === 'India'
                ? 'What matters most when choosing a university or region? Select all that apply.'
                : 'What matters most when choosing a country? Select all that apply.') +
            `\n\n${COUNTRY_PRIORITY_HELP}`,
          step: 'profile-fit-priorities',
          multi: true,
          chips: COUNTRY_PRIORITY_OPTIONS.map((priority) => ({ label: priority, value: priority })),
        };
      case 'profile-fit-english': {
        if (usesConditionalOnboarding(profile)) {
          const question = getNextOnboardingQuestion(profile, UNKNOWN_REQUIREMENTS, 'profile-fit-english');
          if (question) return onboardingChatMessage(question);
        }
        return {
          role: 'juno',
          text:
            role === 'parent'
              ? 'Question 4 of 4 (English Proficiency): What is your student’s current English proficiency status?'
              : 'Question 4 of 4 (English Proficiency): What is your current English proficiency status?',
          step: 'profile-fit-english',
          chips: [
            { label: 'IELTS / TOEFL completed', value: 'IELTS / TOEFL completed' },
            { label: 'Planning to take IELTS / TOEFL', value: 'Planning to take IELTS / TOEFL' },
            { label: 'Comfortable with English, but no test', value: 'Comfortable with English, but no test' },
            { label: 'Need help improving my English', value: 'Need help improving my English' },
          ],
        };
      }
      case 'accommodation':
        return {
          role: 'juno',
          text: role === 'parent'
            ? 'Optional: what kind of accommodation might work for your student? Choose an option, pick "Not sure yet", or skip this question.'
            : 'Optional: what kind of accommodation would you prefer? Choose an option, pick "Not sure yet", or skip this question.',
          step: 'accommodation',
          chips: [
            ...ACCOMMODATION_OPTIONS
              .filter((value) => value !== 'Need recommendations')
              .map((value) => ({ label: value, value })),
            { label: 'Not sure yet', value: 'Need recommendations' },
            { label: 'Skip for now', value: 'skip' },
          ],
        };
      case 'colleges':
        return {
          role: 'juno',
          text: 'Your preferences are ready! Let’s review your shortlisted universities and programmes.',
          step: 'colleges',
        };
    }
  })();

  let richCard = message.richCard;
  let insight = '';
  if (completedStep === 'services') {
    insight = buildFreeResourceMessage(profile.services);
  } else if (completedStep === 'destination' && profile.destination === 'Not Sure') {
    insight = '';
  } else if (completedStep === 'course' || completedStep === 'specialization') {
    insight = getContextualInsight(completedStep, profile);
    // At the course step the snapshot is new; at the specialization step only
    // re-render it when a specialization actually changes the card's content.
    if (!richCard && profile.course && (completedStep === 'course' || profile.specialization)) {
      richCard = buildCourseInsightCard(profile.course, profile.specialization, profile.destination);
    }
  } else if (completedStep === 'budget') {
    insight =
      `Your budget doesn't necessarily define your opportunities. You may have access to scholarships, financial aid or education loans depending on your profile and eligibility. I can help you explore those options.`;
    if (!richCard) {
      richCard = buildBudgetBreakdownCard(profile, budgetNarrative);
    }
  } else if (completedStep) {
    insight = getContextualInsight(completedStep, profile);
  }

  const withValue: Omit<ChatMsg, 'id'> = {
    ...message,
    ...(richCard ? { richCard } : {}),
    ...(insight ? { text: `${insight}\n\n${message.text}` } : {}),
  };

  // Ask about funding right after the cost snapshot, before the next question.
  if (!askFundingNext) return withValue;
  return {
    ...withValue,
    text: `${insight ? `${insight}\n\n` : ''}${BUDGET_FUNDING_PROMPT}`,
    step: 'budget-funding',
    chips: BUDGET_FUNDING_CHIPS,
    multi: undefined,
    input: undefined,
  };
}

function profileFromPrompt(profile: StudentProfile, prompt: string, supportedCountries: string[] = []): StudentProfile {
  const countryList = supportedCountries;
  const normalized = prompt.toLowerCase();
  const country = countryList.find((item) =>
    item !== 'Other' && normalized.includes(item.toLowerCase())
  );
  const destination: StudentProfile['destination'] =
    /\bnot sure\b|\bundecided\b/.test(normalized)
      ? 'Not Sure'
      : /\bboth\b/.test(normalized) || (/\bindia\b/.test(normalized) && /\babroad\b/.test(normalized))
      ? 'Both'
      : country || /\babroad\b|\boverseas\b|\binternational\b/.test(normalized)
        ? 'Abroad'
        : /\bindia\b/.test(normalized)
          ? 'India'
          : profile.destination;
  const course = COURSES.find((item) => normalized.includes(item.toLowerCase()));
  const location = country ?? INDIA_REGIONS.find((item) => normalized.includes(item.toLowerCase())) ?? profile.location;
  return {
    ...profile,
    destinationRoute: destination !== profile.destination ? undefined : profile.destinationRoute,
    destination,
    location: destination === 'India' && country ? '' : location,
    course: course ?? profile.course,
  };
}

export function ChatCounsellor({
  initialPrompt = '',
  profile,
  setProfile,
  saved,
  setSaved,
  onOpenDetails,
  onOpenCompare,
  onOpenScholarships,
  mode = 'auth',
  role = 'student',
  onComplete,
  existingAccount = false,
  onRecommendationsReady,
  onMessagesChange,
  onReportSaved,
  initialMessages,
  onReset,
  deferInitialRecommendations = false,
  counsellingLocked = false,
  onCounsellingAuthRequired,
}: {
  initialPrompt?: string;
  profile: StudentProfile;
  setProfile: (p: StudentProfile) => void;
  saved: Set<string>;
  setSaved: (s: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  onOpenDetails: (c: College) => void;
  onOpenCompare: (cs: College[]) => void;
  onOpenScholarships: () => void;
  mode?: 'guest' | 'auth';
  role?: AudienceRole;
  onComplete?: (profile: StudentProfile) => void;
  existingAccount?: boolean;
  onRecommendationsReady?: (recs: Recommendation[]) => void;
  onMessagesChange?: (messages: ConversationEntry[]) => void;
  onReportSaved?: (report: SavedReport) => void;
  initialMessages?: ConversationEntry[];
  onReset?: () => void;
  deferInitialRecommendations?: boolean;
  counsellingLocked?: boolean;
  onCounsellingAuthRequired?: (state: {
    profile: StudentProfile;
    conversation: ConversationEntry[];
    nextStep: JourneyStep;
  }) => void;
}) {
  const [messages, setMessages] = useState<ChatMsg[]>(() => {
    const restored = initialMessages ?? (mode === 'guest' ? readGuestConversation() : []);
    if (restored.length) mid = Math.max(mid, ...restored.map((message) => message.id + 1));
    return restored;
  });
  const [typing, setTyping] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const profileEvaluationNoticeShownRef = useRef(false);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  // Read both saved shapes. Older profiles kept the priority only in
  // profileFitAnswers, while newer ones write countryPriorities; an empty array
  // must not hide a valid saved answer after a refresh.
  const savedPriorities = normalizePriorities(
    Array.isArray(profile.countryPriorities) && profile.countryPriorities.length > 0
      ? profile.countryPriorities
      : profile.profileFitAnswers?.priorities ?? [],
  );
  const [selectedPriorities, setSelectedPriorities] = useState<string[]>(savedPriorities);
  const [countryFitPriorities, setCountryFitPriorities] = useState<string[]>(savedPriorities);
  const [showCountryFit, setShowCountryFit] = useState(false);
  const [supportedAbroadCountries, setSupportedAbroadCountries] = useState<string[]>([]);
  const [countryLookupStatus, setCountryLookupStatus] = useState<CountryLookupStatus>('loading');
  const [countryLookupMessage, setCountryLookupMessage] = useState(COUNTRY_LOOKUP_LOADING_MESSAGE);
  const [countryLookupAttempt, setCountryLookupAttempt] = useState(0);

  // All opening messages built inside the chat use the current country lookup
  // state instead of module-level variables.
  const openingMessage = (
    p: StudentProfile,
    r: AudienceRole,
    completedStep?: string,
    budgetNarrative?: string,
    askFundingNext?: boolean,
  ) =>
    buildOpeningMessage(
      p,
      r,
      completedStep,
      budgetNarrative,
      askFundingNext,
      supportedAbroadCountries,
    );

  const retryCountryLookup = () => {
    setError('');
    setCountryLookupAttempt((value) => value + 1);
  };

  useEffect(() => {
    let cancelled = false;
    setCountryLookupStatus('loading');
    setCountryLookupMessage(COUNTRY_LOOKUP_LOADING_MESSAGE);
    (async () => {
      try {
        const res = await api.portal.lookup('countries');
        const items = readPortalItemsResponse<any>(res);
        const excludedCountryNames = new Set([
          'deadline passed',
          'search and selection (non-tie-up)',
        ]);
        const countries = [];
        const seen = new Set();
        for (const item of items) {
          const rawName = String(
            item && typeof item === 'object'
              ? (item.name ?? item.country ?? item.label ?? item.value)
              : item,
          ).trim();
          if (!rawName || excludedCountryNames.has(rawName.toLowerCase())) continue;
          const country = askCountryNameFromPortal(normalizeCountryName(rawName));
          const key = country.trim().toLowerCase();
          if (!key || seen.has(key)) continue;
          seen.add(key);
          countries.push(country);
        }
        const unique = countries;
        if (!cancelled) {
          setSupportedAbroadCountries(unique);
          if (unique.length === 0) {
            setCountryLookupStatus('empty');
            setCountryLookupMessage(
              'No supported countries are currently available from MeetUniversity.',
            );
          } else {
            setCountryLookupStatus('success');
            setCountryLookupMessage('');
          }
        }
      } catch {
        if (!cancelled) {
          setSupportedAbroadCountries([]);
          setCountryLookupStatus('error');
          setCountryLookupMessage(COUNTRY_LOOKUP_ERROR_MESSAGE);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [countryLookupAttempt]);

  // Update the active location question when the country lookup resolves,
  // fails, or restarts from Retry.
  useEffect(() => {
    const lastJuno = [...messagesRef.current].reverse().find((message) => message.role === 'juno');
    if (!lastJuno || lastJuno.step !== 'location') return;
    if (answeredQuestionRef.current === lastJuno.id) return;
    if (lastJuno.multi !== true) return;
    if (getNextJourneyStep(profile) !== 'location') return;
    const rebuilt = buildOpeningMessage(
      profile,
      role,
      undefined,
      undefined,
      undefined,
      supportedAbroadCountries,
    );
    if (
      lastJuno.text === rebuilt.text &&
      lastJuno.multi === rebuilt.multi &&
      JSON.stringify(lastJuno.chips ?? []) === JSON.stringify(rebuilt.chips ?? [])
    ) {
      return;
    }
    const updated = messagesRef.current.map((message) =>
      message.id === lastJuno.id ? { ...message, ...rebuilt, id: message.id } : message,
    );
    messagesRef.current = updated;
    setMessages(updated);
  }, [messages, profile, role, supportedAbroadCountries, countryLookupStatus, countryLookupMessage]);
  const [scorecardReview, setScorecardReview] =
    useState<ScorecardExtraction | null>(null);
  const [threads, setThreads] = useState<SearchThread[]>(() => {
    try {
      return readSearchThreads(localStorage.getItem(SEARCH_HISTORY_KEY));
    } catch {
      return [];
    }
  });
  const [activeThreadId, setActiveThreadId] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [shareEmail, setShareEmail] = useState('');
  const [shareBusy, setShareBusy] = useState(false);
  const [shareStatus, setShareStatus] = useState('');
  const [shareError, setShareError] = useState('');
  const chatRef = useRef<HTMLDivElement>(null);
  const answerTranscriptRef = useRef<string | null>(null);
  const answeredQuestionRef = useRef<number | null>(null);
  const attachmentUrlsRef = useRef<string[]>([]);
  const previousRoleRef = useRef(role);
  const messagesRef = useRef<ChatMsg[]>(messages);
  const profileRef = useRef(profile);
  const counsellingLockedRef = useRef(counsellingLocked);
  const counsellingGateNotifiedRef = useRef(false);
  profileRef.current = profile;
  counsellingLockedRef.current = counsellingLocked;

  useEffect(() => () => {
    attachmentUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages, typing]);

  useEffect(() => {
    onMessagesChange?.(messages.map(serializeMessage));
    if (mode !== 'guest') return;
    try {
      localStorage.setItem('askjuno_guest_conversation', JSON.stringify(messages.map(serializeMessage)));
    } catch {
      setError('Your conversation could not be saved in this browser. Check local storage availability and try again.');
    }
  }, [messages, mode, onMessagesChange]);

  // Keep one history entry per search (for example "MBA in India").
  useEffect(() => {
    const label = searchLabel(profile);
    if (!label || messages.length < 2) return;
    const timer = window.setTimeout(() => {
      try {
        const stored = localStorage.getItem(SEARCH_HISTORY_KEY);
        const id = resolveThreadId(stored, activeThreadId, label);
        const thread: SearchThread = {
          id,
          label,
          updatedAt: new Date().toISOString(),
          profile,
          messages: messages.map(serializeMessage),
        };
        const raw = upsertSearchThread(stored, thread);
        localStorage.setItem(SEARCH_HISTORY_KEY, raw);
        setThreads(readSearchThreads(raw));
        if (id !== activeThreadId) setActiveThreadId(id);
      } catch {
        /* History is optional; never block the chat on storage. */
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [messages, profile, activeThreadId]);

  const push = (msg: Omit<ChatMsg, 'id'>) => {
    const text = msg.role === 'user' && answerTranscriptRef.current
      ? answerTranscriptRef.current
      : msg.text;
    if (msg.role === 'user') answerTranscriptRef.current = null;
    const next = [...messagesRef.current, { ...msg, text, id: mid++ }];
    messagesRef.current = next;
    setMessages(next);
  };

  const notifyCounsellingAuth = (currentProfile: StudentProfile) => {
    if (mode !== 'guest' || existingAccount) return;
    if (!counsellingLockedRef.current && !needsCounsellingAuth(currentProfile, false)) return;
    if (counsellingGateNotifiedRef.current) return;
    counsellingGateNotifiedRef.current = true;
    onCounsellingAuthRequired?.({
      profile: currentProfile,
      conversation: messagesRef.current.map(serializeMessage),
      nextStep: getNextJourneyStep(currentProfile),
    });
  };

  const junoSays = (delay: number, msg: Omit<ChatMsg, 'id'>, onShown?: () => void) => {
    setTyping(true);
    return window.setTimeout(() => {
      setTyping(false);
      if (mode === 'guest' && !existingAccount) {
        const currentProfile = profileRef.current;
        if (counsellingLockedRef.current || needsCounsellingAuth(currentProfile, false)) {
          notifyCounsellingAuth(currentProfile);
          return;
        }
      }
      push(msg);
      onShown?.();
    }, delay);
  };

  const resetChat = () => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    onReset?.();
    attachmentUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    attachmentUrlsRef.current = [];
    setProfile({ ...START_PROFILE });
    setSelectedLocations([]);
    setSelectedPriorities([]);
    setCountryFitPriorities([]);
    setShowCountryFit(false);
    messagesRef.current = [];
    setMessages([]);
    setError('');
    setNotice('');
    setScorecardReview(null);
    setActiveThreadId('');
    answeredQuestionRef.current = null;
    correctionFieldRef.current = null;
    setShareOpen(false);
    setShareStatus('');
    setShareError('');
    const intro = getRoleIntroStep(role, START_PROFILE);
    if (intro) askRoleIntro(intro, 600);
    else junoSays(600, openingMessage(START_PROFILE, role));
  };

  // The name prompt stays short: the free-benefits welcome is delivered on the
  // destination question, so the value arrives with the first planning step.
  const askRoleIntro = (step: RoleIntroStep, delay = 500) => {
    const base = roleIntroMessage(role, step);
    junoSays(delay, { role: 'juno', ...base, step });
  };

  const onRoleIntroForm = (step: RoleIntroStep, value: string) => {
    const trimmed = value.trim();
    if (step !== 'parent-relationship') {
      const result = validateName(trimmed);
      if (!result.valid) {
        answeredQuestionRef.current = null;
        setError(result.error || 'Please enter a name.');
        return;
      }
    } else if (!trimmed || trimmed.length > 100) {
      answeredQuestionRef.current = null;
      setError('Please enter a short relationship description.');
      return;
    }

    const nextProfile = step === 'parent-name'
      ? { ...profile, parentName: trimmed }
      : step === 'parent-relationship'
        ? { ...profile, parentRelationship: trimmed }
        : { ...profile, studentName: trimmed };
    setProfile(nextProfile);
    setError('');
    push({ role: 'user', text: trimmed });
    const nextIntro = getRoleIntroStep(role, nextProfile);
    if (nextIntro) {
      askRoleIntro(nextIntro);
      return;
    }
    junoSays(600, openingMessage(nextProfile, role));
  };

  // ---- Step handlers ----

  // 1 & 2. Destination + India vs Abroad context
  const onDestination = (value: string) => {
    // A country-selection error belongs to the previous location question.
    // Clear it before advancing back through the destination choices.
    setError('');
    const dest = value as Destination;
    if (dest === 'Both') {
      const nextProfile: StudentProfile = {
        ...profile,
        destination: 'Both',
        destinationRoute: 'explore-both',
        location: '',
      };
      setProfile(nextProfile);
      setSelectedLocations([]);
      push({ role: 'user', text: 'Explore Both — India and Abroad' });
      const nextMsg = openingMessage(nextProfile, role, 'destination');
      nextMsg.text = `That's a good starting point. Let's understand your preferences first, and then we'll compare suitable options in India and abroad.\n\n${nextMsg.text}`;
      junoSays(650, nextMsg);
      return;
    }

    const nextProfile: StudentProfile = {
      ...profile,
      destination: dest,
      destinationRoute: undefined,
      location: '',
    };
    setProfile(nextProfile);
    setSelectedLocations([]);
    push({
      role: 'user',
      text: dest === 'India' ? 'Study in India' : dest === 'Abroad' ? 'Study Abroad' : "I'm Not Sure Yet",
    });

    // Only "Not Sure" needs the destination guide. India, Abroad and Both go
    // straight to the location question.
    junoSays(650, openingMessage(nextProfile, role, 'destination'));
  };

  const onDestinationGuide = (value: string) => {
    const route = routeForDestinationGuide(value);
    if (!route) {
      answeredQuestionRef.current = null;
      setError('Choose one of the options shown above.');
      return;
    }
    const nextProfile: StudentProfile = {
      ...profile,
      destination: route.destination,
      destinationRoute: route.route,
      location: '',
    };
    setProfile(nextProfile);
    setSelectedLocations([]);
    setError('');
    push({ role: 'user', text: value });
    junoSays(650, openingMessage(nextProfile, role, 'destination-guide'));
  };

  // 3. Location / Country Selection + Country Insights
  const onLocation = (value: string) => {
    setError('');
    const routeOptions: Record<string, StudentProfile['destinationRoute']> = {
      [LOCATION_ROUTE_VALUES.compareRegions]: 'compare-regions',
      [LOCATION_ROUTE_VALUES.compareCountries]: 'compare-countries',
      [LOCATION_ROUTE_VALUES.helpChooseCountry]: 'help-choose-country',
    };
    const route = routeOptions[value];
    if (route) {
      const nextProfile = { ...profile, location: OPEN_TO_SUGGESTIONS, destinationRoute: route };
      setProfile(nextProfile);
      setSelectedLocations([]);
      push({
        role: 'user',
        text: value === LOCATION_ROUTE_VALUES.compareRegions
          ? 'Compare regions'
          : value === LOCATION_ROUTE_VALUES.compareCountries
            ? 'Compare countries'
            : 'Help me choose',
      });
      junoSays(650, openingMessage(nextProfile, role, 'location'));
      return;
    }

    const nextProfile = { ...profile, location: normalizeLocationStorage(value) };
    setProfile(nextProfile);
    setSelectedLocations([]);
    push({ role: 'user', text: formatLocationDisplay(value) });

    const isAbroadSelection =
      profile.destination === 'Abroad' ||
      (profile.destination === 'Both' && hasAbroadSelection(value));

    const next = openingMessage(nextProfile, role, 'location');
    if (isAbroadSelection && value !== OPEN_TO_SUGGESTIONS && value !== 'Other countries') {
      // Country insights are informational. They do not block the next question.
      // Country insight text is kept; the static country-comparison card is removed.
    }
    junoSays(650, next);
  };

  const onCountryFollowup = (value: string) => {
    if (value === 'compare') {
      const nextProfile: StudentProfile = { ...profile, destinationRoute: 'compare-countries' };
      setProfile(nextProfile);
      push({ role: 'user', text: 'Compare with other countries' });
      const next = openingMessage(nextProfile, role);
      next.text = `Great — we'll keep comparison options open across peer countries while narrowing your programme.\n\n${next.text}`;
      junoSays(600, next);
      return;
    }
    if (value === 'recommend') {
      const nextProfile: StudentProfile = {
        ...profile,
        location: OPEN_TO_SUGGESTIONS,
        destinationRoute: 'help-choose-country',
      };
      setProfile(nextProfile);
      push({ role: 'user', text: 'Get a personalised country recommendation' });
      const next = openingMessage(nextProfile, role);
      next.text = `Got it — we'll use your programme, budget, and profile-fit evaluation to recommend the best-fit countries.\n\n${next.text}`;
      junoSays(600, next);
      return;
    }
    push({ role: 'user', text: `Continue with ${formatLocationDisplay(profile.location)}` });
    junoSays(600, openingMessage(profile, role));
  };

  // 4. Programme level (and a programme name when "Other" is chosen)
  const onLevel = (value: string) => {
    const level = value as ProgrammeLevel;
    const levelChanged = profile.level !== level;
    const stageChanged = academicStage(level) !== academicStage(profile.level);
    let nextProfile: StudentProfile = {
      ...profile,
      level,
      // A target degree/field belongs to the level it was chosen for. Clear it
      // on any level change so an MBA or B.Tech answer cannot leak into the
      // new pathway; the MBA track keeps its own broad Management category.
      ...(levelChanged
        ? { programmeName: undefined, course: '' as StudentProfile['course'], specialization: '', specializationSkipped: false }
        : {}),
      ...(level === 'MBA' ? { course: 'Management' as StudentProfile['course'] } : {}),
    };
    if (usesConditionalOnboarding(profile)) {
      if (levelChanged) nextProfile = resetAcademicsForLevel(nextProfile, level, UNKNOWN_REQUIREMENTS);
    } else if (stageChanged) {
      nextProfile = {
        ...nextProfile,
        academicQualification: '',
        qualificationSkipped: false,
        marks: '',
        extractedMarks: '',
        marksVerified: false,
        passingYear: '',
        scorecardSkipped: false,
        academicDetails: {},
        profileFitAnswers: {
          qualification: '',
          academicScore: '',
          workExperience: profile.profileFitAnswers?.workExperience || '',
          priorities: profile.profileFitAnswers?.priorities || '',
          englishProficiency: profile.profileFitAnswers?.englishProficiency || '',
        },
      };
    }
    setProfile(nextProfile);
    push({ role: 'user', text: LEVEL_OPTIONS.find((item) => item.value === value)?.label || value });
    junoSays(650, openingMessage(nextProfile, role, 'programme'));
  };

  const onProgrammeName = (raw: string) => {
    const value = raw.trim();
    if (!value) {
      answeredQuestionRef.current = null;
      setError('Enter the programme name.');
      return;
    }
    if (value.length > 120) {
      answeredQuestionRef.current = null;
      setError('Keep the programme name under 120 characters.');
      return;
    }
    const level = levelForProgrammeName(value);
    const previousDegree = canonicalDegreeName(profile.programmeName);
    const nextDegree = canonicalDegreeName(value);
    const degreeChanged = previousDegree !== nextDegree;
    let nextProfile: StudentProfile = {
      ...profile,
      programmeName: value,
      level,
      ...(level === 'MBA' ? { course: 'Management' as StudentProfile['course'] } : {}),
      ...(degreeChanged ? { course: '' as StudentProfile['course'], specialization: '', specializationSkipped: false } : {}),
    };
    if (usesConditionalOnboarding(profile) && level !== profile.level) {
      nextProfile = resetAcademicsForLevel(nextProfile, level, UNKNOWN_REQUIREMENTS);
    }
    // resetAcademicsForLevel clears a degree name on a level change; restore
    // the degree that was just chosen and re-apply its dependent values.
    nextProfile = { ...nextProfile, programmeName: value, level };
    if (level === 'MBA') nextProfile.course = 'Management';
    else if (degreeChanged) {
      nextProfile.course = '';
      nextProfile.specialization = '';
      nextProfile.specializationSkipped = false;
    }
    setProfile(nextProfile);
    setError('');
    push({ role: 'user', text: value });
    junoSays(650, openingMessage(nextProfile, role));
  };

  // 5. Course & Specialisation + Interest Evaluation
  const onCourse = (value: string) => {
    if (value === 'not-sure') {
      push({ role: 'user', text: 'Not Sure Yet' });
      junoSays(600, {
        role: 'juno',
        text:
          'Not sure which field or specialisation suits you?\n' +
          'I can help you explore your interests and identify suitable study options through a short, free interest-based evaluation.\n' +
          'Would you like to try it?',
        step: 'interest-eval-offer',
        chips: [
          { label: 'Yes, Evaluate My Interests', value: 'yes-eval' },
          { label: "I'll Choose Myself", value: 'choose-self' },
        ],
      });
      return;
    }
    const option = matchSpokenChoice(
      value,
      targetFieldOptions(profile.level, profile.programmeName).map((field) => ({
        label: field.label,
        value: field.value,
      })),
    );
    const selection = targetFieldSelection(
      profile.level,
      profile.programmeName,
      option?.value ?? value,
      profile.course,
    );
    if (!selection) {
      setError('Choose one of the fields shown, or type your own.');
      return;
    }
    const nextProfile: StudentProfile = {
      ...profile,
      course: selection.course,
      specialization: selection.specialization,
      specializationSkipped: false,
    };
    setProfile(nextProfile);
    push({ role: 'user', text: selection.specialization || selection.course });
    junoSays(650, openingMessage(nextProfile, role, 'course'));
  };

  const onInterestEvalOffer = (value: string) => {
    if (value === 'yes-eval') {
      push({ role: 'user', text: 'Yes, Evaluate My Interests' });
      junoSays(550, {
        role: 'juno',
        text: 'Quick Interest Check (Free Career Path Clarity): Which type of work or problem-solving energises you most?',
        step: 'interest-eval-q',
        chips: [
          { label: 'Numbers, finance & business analytics', value: 'numbers-strategy' },
          { label: 'Building software, AI & engineering systems', value: 'tech-building' },
          { label: 'Leading teams, marketing & entrepreneurship', value: 'people-leadership' },
          { label: 'Healthcare, biology & scientific research', value: 'health-research' },
          { label: 'Design, media, law & public policy', value: 'creative-policy' },
        ],
      });
      return;
    }
    push({ role: 'user', text: "I'll Choose Myself" });
    if (!profile.course) {
      const fields = targetFieldOptions(profile.level, profile.programmeName);
      junoSays(550, {
        role: 'juno',
        text: 'Sure — choose the field you would like to explore:',
        step: 'course',
        chips: fields.map((field) => ({ label: field.label, value: field.value })),
      });
    } else {
      const nextProfile: StudentProfile = { ...profile, specializationSkipped: true };
      setProfile(nextProfile);
      junoSays(550, openingMessage(nextProfile, role));
    }
  };

  const onInterestEvalAnswer = (value: string) => {
    const match = recommendInterestMatches(value);
    const updated = addUnlockedBenefit(
      {
        ...profile,
        course: match.course,
        specialization: match.specialization,
        specializationSkipped: false,
        interestEvaluationCompleted: true,
      },
      'career-clarity',
    );
    setProfile(updated);
    push({ role: 'user', text: match.specialization });
    const next = openingMessage(updated, role);
    next.richCard = buildCourseInsightCard(match.course, match.specialization, updated.destination);
    next.text = `${match.explanation} I've highlighted **${match.course} (${match.specialization})** for you and unlocked Free Career Path Clarity on your dashboard.\n\n${next.text}`;
    junoSays(650, next);
  };

  // 6. Budget
  const onBudget = async (value: string) => {
    let nextProfile: StudentProfile;
    let userText: string;

    if (value === 'skip') {
      nextProfile = { ...profile, budget: '', budgetSkipped: true };
      userText = 'Not sure yet';
    } else if (value === 'need-funding') {
      nextProfile = { ...profile, budget: '', budgetSkipped: true, needsScholarship: true };
      userText = 'Need a scholarship or education loan';
    } else {
      const v = Number(value);
      const res = validateBudget(v);
      if (!res.valid) {
        answeredQuestionRef.current = null;
        setError(res.error || 'Invalid budget');
        return;
      }
      nextProfile = {
        ...profile,
        budget: v,
        budgetSkipped: false,
      };
      userText = budgetLabelFor(v);
    }

    setProfile(nextProfile);
    setError('');
    push({ role: 'user', text: userText });

    // Section 6 → 7: deliver the budget insight, then go straight into the
    // profile-fit questions. With AI wording configured the
    // "fit with your budget" sentence is phrased server-side from these same
    // figures; without it the deterministic wording is used and this returns
    // immediately (2.5s ceiling either way).
    const narrative =
      typeof nextProfile.budget === 'number' && nextProfile.budget > 0
        ? await fetchBudgetNarrative(nextProfile, nextProfile.budget)
        : null;
    junoSays(700, openingMessage(nextProfile, role, 'budget', narrative ?? undefined, true));
  };

  // Funding question, asked after the all-in cost snapshot has been shown.
  const onBudgetFunding = async (value: string) => {
    const needsFunding = value === 'need-funding';
    const nextProfile: StudentProfile = {
      ...profile,
      needsScholarship: needsFunding,
    };
    setProfile(nextProfile);
    push({
      role: 'user',
      text: needsFunding
        ? 'Need a scholarship or education loan'
        : value === 'self-fund'
          ? 'I can fund it myself'
          : 'Not sure yet',
    });

    const next = openingMessage(nextProfile, role);
    if (needsFunding) {
      setTyping(true);
      const { rows, error: scholarshipError, notice } = await loadRelevantScholarships();
      setTyping(false);
      next.richCard = buildFundingOverviewCard(
        'all',
        nextProfile,
        rows,
        scholarshipError || notice
          ? { hideEmptyScholarship: true }
          : { emptyScholarshipMessage: SCHOLARSHIPS_EMPTY_MESSAGE },
      );
      const fundingPrefix = scholarshipError
        ? `I could not load live scholarships right now. ${scholarshipError}\n\n`
        : notice
          ? `${notice}\n\n`
          : rows.length === 0
            ? `${SCHOLARSHIPS_EMPTY_MESSAGE}\n\n`
            : '';
      next.text =
        fundingPrefix +
        `That's a normal starting point — most students fund part of the cost through scholarships, assistantships or an education loan. Here is where to look for your destination, and I'll flag funding on every option I show.\n\n` +
        next.text;
    } else if (value === 'self-fund') {
      next.text =
        `Good — I'll focus on programmes that fit your budget without relying on funding.\n\n` +
        next.text;
    }
    junoSays(600, next);
  };

  const onContextualBenefitDecision = (
    benefitKey: ContextualBenefitKey,
    decision: 'accept' | 'decline',
    afterStep?: 'profile-result' | 'next-journey',
  ) => {
    const accepted = decision === 'accept';
    const nextProfile = accepted ? addUnlockedBenefit(profile, benefitKey) : profile;
    setProfile(nextProfile);
    push({
      role: 'user',
      text: accepted ? `Yes, unlock ${benefitKey.toUpperCase()} benefit` : 'Maybe Later',
    });

    const prefix = accepted
      ? `Unlocked! I've added this free benefit to your AskJuno Dashboard along with a quick-start checklist.`
      : `No problem — it stays available in your dashboard whenever you need it.`;

    if (afterStep === 'profile-result') {
      const reportCard = buildProfileFitReportCard(nextProfile);
      junoSays(650, {
        role: 'juno',
        text:
          `${prefix}\n\n` +
          `Your preliminary profile evaluation is ready. Based on your responses, here are options worth exploring.\n` +
          `Would you like a detailed personalised report prepared for your profile, or continue to university discovery?`,
        richCard: reportCard,
        step: 'profile-fit-result',
        chips: [
          { label: 'Yes, Get My Free Profile Evaluation', value: 'get-report' },
          { label: 'Continue to University Discovery', value: 'continue' },
        ],
      });
      return;
    }

    const next = openingMessage(nextProfile, role);
    next.text = `${prefix}\n\n${next.text}`;
    junoSays(650, next);
  };

  // Conditional onboarding engine handler. Questions and follow-ups change
  // with the selected level and the answers already given.
  const finishProfileFitEnglish = (nextProfile: StudentProfile) => {
    const value = nextProfile.profileFitAnswers?.englishProficiency || '';
    if (
      /(need help|planning)/i.test(value) &&
      !(nextProfile.unlockedBenefits ?? []).includes('ielts')
    ) {
      const ieltsOffer = buildContextualBenefitOffer('ielts', nextProfile);
      junoSays(650, {
        role: 'juno',
        text: ieltsOffer.text,
        richCard: ieltsOffer.richCard,
        step: 'benefit-offer-ielts',
        chips: [
          { label: ieltsOffer.acceptLabel, value: 'accept' },
          { label: ieltsOffer.declineLabel, value: 'decline' },
        ],
      });
      return;
    }
    const reportCard = buildProfileFitReportCard(nextProfile);
    junoSays(650, {
      role: 'juno',
      text:
        'Your preliminary profile evaluation is ready.\n' +
        'Based on your responses, here are some options worth exploring.\n\n' +
        'Would you like a detailed personalised report prepared for your profile?',
      richCard: reportCard,
      step: 'profile-fit-result',
      chips: [
        { label: 'Yes, Get My Free Profile Evaluation', value: 'get-report' },
        { label: 'Continue to University Discovery', value: 'continue' },
      ],
    });
  };

  const answerOnboardingStep = (step: 'qualification' | 'profile-fit-work' | 'profile-fit-english', raw: unknown) => {
    const question = getNextOnboardingQuestion(profileRef.current, UNKNOWN_REQUIREMENTS, step);
    if (!question) {
      setError('');
      junoSays(550, openingMessage(profileRef.current, role));
      return;
    }
    const result = applyOnboardingAnswer(profileRef.current, question.id, raw, UNKNOWN_REQUIREMENTS);
    if (!result.ok) {
      answeredQuestionRef.current = null;
      setError(result.error || 'Enter a valid answer.');
      return;
    }
    setError('');
    setProfile(result.profile);
    push({ role: 'user', text: result.answer === 'Skip for now' ? 'Skip for now' : result.answer });
    const nextStep = getNextJourneyStep(result.profile);
    if (step === 'profile-fit-english' && nextStep !== 'profile-fit-english') {
      finishProfileFitEnglish(result.profile);
      return;
    }
    junoSays(550, openingMessage(result.profile, role));
  };

  // Adaptive academic qualification details. The same handler covers the
  // primary qualification question and each level-specific follow-up.
  const onQualificationAnswer = (raw: string) => {
    if (usesConditionalOnboarding(profileRef.current)) {
      answerOnboardingStep('qualification', raw);
      return;
    }
    const field = getNextAcademicQuestion(profile);
    if (!field) {
      setError('');
      junoSays(550, openingMessage(profile, role));
      return;
    }
    if (raw.trim().toLowerCase() === 'skip' && field === 'qualification') {
      const nextProfile = withProfileFitAnswer(
        withProfileFitAnswer(
          { ...profile, qualificationSkipped: true, scorecardSkipped: true },
          'qualification',
          'Prefer not to share',
        ),
        'academicScore',
        'Prefer not to share',
      );
      setProfile(nextProfile);
      setError('');
      push({ role: 'user', text: 'Skip qualification' });
      junoSays(550, openingMessage(nextProfile, role));
      return;
    }
    const result = answerAcademicQuestion(profile, field, raw, {}, role);
    if (!result.ok || !result.profile) {
      answeredQuestionRef.current = null;
      setError(result.error || 'Enter a valid academic detail.');
      return;
    }
    setError('');
    setProfile(result.profile);
    push({ role: 'user', text: /^skip$/i.test(raw.trim()) ? 'Skip for now' : raw.trim() });
    junoSays(550, openingMessage(result.profile, role));
  };

  // 7. 5-Question Profile Fit: Scorecard, Work, Priorities, English
  const onScorecardChoice = (value: string) => {
    if (SCORE_BAND_MIDPOINTS[value] !== undefined) {
      const marks = SCORE_BAND_MIDPOINTS[value];
      const nextProfile = withProfileFitAnswer(
        { ...profile, marks, extractedMarks: marks, marksVerified: true, scorecardSkipped: false },
        'academicScore',
        value,
      );
      setProfile(nextProfile);
      push({ role: 'user', text: value });
      junoSays(600, openingMessage(nextProfile, role, 'scorecard'));
      return;
    }
    if (value === 'skip') {
      const nextProfile = withProfileFitAnswer(
        { ...profile, marksUploaded: false, scorecardSkipped: true },
        'academicScore',
        'Prefer not to share',
      );
      setProfile(nextProfile);
      push({ role: 'user', text: 'Skip for now' });
      junoSays(600, openingMessage(nextProfile, role, 'scorecard'));
      return;
    }
    if (value === 'manual') {
      const scoreLabel = academicScoreLabel(profile);
      setProfile({ ...profile, scorecardSkipped: false });
      push({ role: 'user', text: 'Enter exact %' });
      junoSays(600, {
        role: 'juno',
        text: `Enter ${role === 'parent' ? "your student's" : 'your'} ${scoreLabel} percentage or CGPA so I can match against sample entry criteria.`,
        step: 'scorecard',
        input: {
          type: 'text',
          placeholder: scoreLabel === 'Class 12' ? 'e.g. 82%' : 'e.g. 82% or 8.2 CGPA',
          label: `${scoreLabel} percentage / CGPA`,
          submitLabel: 'Continue',
        },
      });
      return;
    }
    push({ role: 'user', text: 'Upload scorecard' });
    junoSays(600, {
      role: 'juno',
      text: "Please choose your scorecard file (PDF, JPG or PNG, max 5MB). I'll pre-fill details for you to review.",
      step: 'upload',
    });
  };

  const onScorecardManual = (value: string) => {
    const scoreLabel = academicScoreLabel(profile);
    const parsed = parseAcademicScore(value);
    const res = validateMarks(parsed.percent !== null ? parsed.percent : parsed.numeric ?? Number.NaN);
    if (!res.valid) {
      answeredQuestionRef.current = null;
      setError(`Enter a valid ${scoreLabel} percentage (0–100) or CGPA (0–10).`);
      return;
    }
    setError('');
    const extraction: ScorecardExtraction = {
      studentName: profile.studentName || '',
      examName: profile.examName || '',
      marks: parsed.percent !== null ? parsed.percent : parsed.numeric ?? '',
      passingYear: profile.passingYear || '',
      entranceScore: profile.entranceScore || '',
    };
    setScorecardReview(extraction);
    push({ role: 'user', text: `Marks: ${value}` });
    junoSays(600, {
      role: 'juno',
      text: 'Please review and confirm your academic details below.',
      step: 'review',
    });
  };

  const onFileUpload = (file: File) => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    const uploadQuestion = currentQuestion;
    if (!uploadQuestion || uploadQuestion.step !== 'upload' || answeredQuestionRef.current === uploadQuestion.id) return;
    const res = validateFile(file);
    if (!res.valid) {
      setError(res.error || 'Invalid file');
      return;
    }
    answeredQuestionRef.current = uploadQuestion.id;
    setError('');
    const extracted = extractScorecardFromFilename(file.name);
    const previewUrl = URL.createObjectURL(file);
    attachmentUrlsRef.current.push(previewUrl);
    const review: ScorecardExtraction = {
      studentName: extracted.studentName || profile.studentName || '',
      examName: extracted.examName || profile.examName || '',
      marks: extracted.marks !== '' ? extracted.marks : profile.marks || '',
      passingYear: extracted.passingYear || profile.passingYear || '',
      entranceScore: extracted.entranceScore !== '' ? extracted.entranceScore : profile.entranceScore || '',
    };
    setScorecardReview(review);
    setProfile({ ...profile, marksUploaded: true, scorecardSkipped: false });
    push({
      role: 'user',
      text: `Added ${file.name}`,
      attachment: { name: file.name, type: file.type, url: previewUrl },
    });
    junoSays(600, {
      role: 'juno',
      text: extracted.marks
        ? 'This demo only uses the filename to suggest sample fields; please review and confirm below.'
        : 'The file contents are not read in this demo — please enter and confirm your academic details below.',
      step: 'review',
    });
  };

  const onConfirmScorecard = (fields: ScorecardExtraction) => {
    const marksOk = fields.marks !== '' && fields.marks != null;
    const marksRes = marksOk ? validateMarks(Number(fields.marks)) : { valid: true };
    if (!marksRes.valid) {
      setError(`Enter a valid ${academicScoreLabel(profile)} percentage between 0 and 100.`);
      return;
    }
    setError('');
    const updatedProfile = withProfileFitAnswer({
      ...profile,
      marks: fields.marks !== '' ? Number(fields.marks) : '',
      marksUploaded: true,
      scorecardSkipped: false,
      extractedMarks: fields.marks !== '' ? Number(fields.marks) : '',
      marksVerified: true,
      examName: fields.examName,
      passingYear: fields.passingYear,
      entranceScore: fields.entranceScore,
      studentName: fields.studentName || profile.studentName,
    }, 'academicScore', fields.marks !== '' ? `${fields.marks}%` : 'Scorecard shared; details not read in this demo');
    setProfile(updatedProfile);
    setScorecardReview(null);
    push({
      role: 'user',
      text: `Confirmed${fields.marks ? ` — marks ${fields.marks}%` : ''}`,
    });
    junoSays(600, openingMessage(updatedProfile, role, 'scorecard'));
  };

  const onProfileFitAnswer = (
    question: 'workExperience' | 'priorities' | 'englishProficiency',
    value: string,
    step: 'profile-fit-work' | 'profile-fit-priorities' | 'profile-fit-english',
  ) => {
    const nextProfile = withProfileFitAnswer(profile, question, value);
    setProfile(nextProfile);
    setError('');
    push({ role: 'user', text: value });

    if (step === 'profile-fit-english') {
      finishProfileFitEnglish(nextProfile);
      return;
    }

    junoSays(600, openingMessage(nextProfile, role, step));
  };

  // Shared tail of the profile-fit result: the free SOP offer sits at the
  // application moment, then university discovery starts.
  const continueToDiscovery = (nextProfile: StudentProfile) => {
    if (
      (nextProfile.destination === 'Abroad' || nextProfile.destination === 'Both') &&
      !(nextProfile.unlockedBenefits ?? []).includes('sop')
    ) {
      const sopOffer = buildContextualBenefitOffer('sop', nextProfile);
      junoSays(700, {
        role: 'juno',
        text: sopOffer.text,
        richCard: sopOffer.richCard,
        step: 'benefit-offer-sop',
        chips: [
          { label: sopOffer.acceptLabel, value: 'accept' },
          { label: sopOffer.declineLabel, value: 'decline' },
        ],
      });
      return;
    }

    runRecommendations(nextProfile);
  };

  const advanceAfterAccommodation = (nextProfile: StudentProfile) => {
    if (getNextJourneyStep(nextProfile) === 'colleges') {
      continueToDiscovery(nextProfile);
      return;
    }
    junoSays(600, openingMessage(nextProfile, role, 'accommodation'));
  };

  const askAccommodationOrDiscover = (nextProfile: StudentProfile, introText?: string) => {
    if (getNextJourneyStep(nextProfile) === 'accommodation') {
      const next = openingMessage(nextProfile, role);
      if (introText) next.text = `${introText}\n\n${next.text}`;
      junoSays(600, next);
      return;
    }
    continueToDiscovery(nextProfile);
  };

  const onProfileFitResultAction = (value: string) => {
    const requestedReport = value === 'get-report';
    let nextProfile: StudentProfile = {
      ...profile,
      profileEvaluationRequested: requestedReport || profile.profileEvaluationRequested,
    };
    if (requestedReport) {
      nextProfile = addUnlockedBenefit(nextProfile, 'profile-evaluation');
    }
    setProfile(nextProfile);
    push({
      role: 'user',
      text: requestedReport ? 'Yes, Get My Free Profile Evaluation' : 'Continue to University Discovery',
    });

    if (requestedReport) {
      // A guest has no dashboard to save the evaluation to, so ask for an
      // account before promising anything was saved.
      if (mode === 'guest' && !existingAccount) {
        junoSays(600, {
          role: 'juno',
          text:
            'Your preliminary report is ready. The full Free Profile Evaluation — strengths, gap areas and document readiness — lives in your My AskJuno Dashboard. Create a free account to unlock it; your answers stay exactly as they are.\n\nYour report above stays in this chat either way.',
          step: 'profile-eval-account',
          chips: [
            { label: 'Create free account', value: 'create-account' },
            { label: 'Maybe later', value: 'skip-account' },
          ],
        });
        return;
      }
      if (!profileEvaluationNoticeShownRef.current) {
        profileEvaluationNoticeShownRef.current = true;
        setNotice('Free Profile Evaluation unlocked and saved to your My AskJuno Dashboard.');
      }
    }

    askAccommodationOrDiscover(nextProfile);
  };

  const onProfileEvalAccountAction = (value: string) => {
    if (value === 'create-account') {
      push({ role: 'user', text: 'Create free account' });
      onShowDetailsStep();
      return;
    }
    push({ role: 'user', text: 'Maybe later' });
    setNotice('Your report stays on screen; sign in anytime to save it to your dashboard.');
    askAccommodationOrDiscover(profileRef.current);
  };

  const onSopDecision = (decision: 'accept' | 'decline') => {
    const accepted = decision === 'accept';
    const nextProfile = accepted ? addUnlockedBenefit(profile, 'sop') : profile;
    setProfile(nextProfile);
    push({ role: 'user', text: accepted ? 'Yes, Get Free SOP Assistance' : 'Maybe Later' });
    runRecommendations(
      nextProfile,
      accepted ? "Unlocked! I've added free SOP assistance to your AskJuno Dashboard." : undefined,
    );
  };

  // 7b. Optional accommodation preference, asked once before discovery.
  const onAccommodation = (value: string) => {
    if (value === 'skip') {
      const nextProfile: StudentProfile = {
        ...profile,
        accommodation: '',
        accommodationSkipped: true,
        hostelBudget: '',
      };
      setProfile(nextProfile);
      setError('');
      push({ role: 'user', text: 'Skip for now' });
      advanceAfterAccommodation(nextProfile);
      return;
    }
    const acc = value as StudentProfile['accommodation'];
    const nextProfile: StudentProfile = {
      ...profile,
      accommodation: acc,
      accommodationSkipped: false,
      hostelBudget: '',
    };
    setProfile(nextProfile);
    setError('');
    push({ role: 'user', text: value });
    const needsBudget = [
      'College hostel',
      'Private hostel / PG',
      'Rental accommodation',
    ].includes(value);
    if (needsBudget) {
      junoSays(600, {
        role: 'juno',
        text: role === 'parent'
          ? 'If you’re comfortable sharing, what monthly accommodation budget might work for your student? This is optional.'
          : 'Roughly what monthly accommodation budget (in INR) works for you? This is optional.',
        step: 'accommodation-budget',
        chips: [{ label: 'Skip for now', value: 'skip' }],
        input: {
          type: 'number',
          placeholder: 'e.g. 15000',
          label: 'Monthly accommodation budget (INR)',
          submitLabel: 'Continue',
        },
      });
    } else {
      advanceAfterAccommodation(nextProfile);
    }
  };

  const onAccommodationBudget = (value: string) => {
    const v = Number(value);
    const res = validateBudget(v);
    if (!res.valid) {
      answeredQuestionRef.current = null;
      setError(res.error || 'Invalid budget');
      return;
    }
    setError('');
    const nextProfile = { ...profile, hostelBudget: v };
    setProfile(nextProfile);
    push({ role: 'user', text: `₹${v.toLocaleString('en-IN')} / month` });
    advanceAfterAccommodation(nextProfile);
  };

  const toggleMultiChip = (msg: ChatMsg, value: string) => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    if (msg.step === 'location') {
      if (value === LOCATION_ROUTE_VALUES.helpChooseCountry || value === 'Other countries') {
        if (currentQuestion?.id !== msg.id || answeredQuestionRef.current === msg.id) return;
        answeredQuestionRef.current = msg.id;
        onLocation(value);
        return;
      }
      setSelectedLocations((prev) =>
        prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
      );
      setError('');
      return;
    }
    if (msg.step === 'profile-fit-priorities') {
      setSelectedPriorities((prev) =>
        prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
      );
      setError('');
      return;
    }
    const has = profile.services.includes(value);
    const next = has
      ? profile.services.filter((sv) => sv !== value)
      : [...profile.services, value];
    setProfile({ ...profile, services: next });
  };

  const onConfirmMulti = (msg: ChatMsg) => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    if (msg.step === 'location') {
      if (countryLookupBlocked) {
        if (countryLookupStatus === 'loading') {
          setError('Countries are still loading. Please wait.');
        } else if (countryLookupStatus === 'error') {
          setError('Countries are unavailable. Use Retry to load them again.');
        } else {
          setError(countryLookupMessage || 'No supported countries are currently available.');
        }
        return;
      }
      if (selectedLocations.length === 0) {
        setError('Select at least one country.');
        return;
      }
      if (currentQuestion?.id !== msg.id || answeredQuestionRef.current === msg.id) return;
      answeredQuestionRef.current = msg.id;
      setError('');
      onLocation(selectedLocations.join(', '));
      return;
    }
    if (msg.step === 'profile-fit-priorities') {
      if (selectedPriorities.length === 0) {
        setError('Select at least one priority.');
        return;
      }
      if (currentQuestion?.id !== msg.id || answeredQuestionRef.current === msg.id) return;
      answeredQuestionRef.current = msg.id;
      submitPriorities(selectedPriorities);
      return;
    }
    onConfirmServices();
  };

  // Save the selected country priorities and open the dedicated results screen.
  // The next chat question waits until the student leaves the results screen.
  const submitPriorities = (values: string[]) => {
    const priorities = normalizePriorities(values);
    if (priorities.length === 0) {
      setError('Select at least one priority.');
      return;
    }
    const nextProfile: StudentProfile = {
      ...withProfileFitAnswer(profileRef.current, 'priorities', priorities.join(', ')),
      countryPriorities: priorities,
    };
    setProfile(nextProfile);
    setSelectedPriorities(priorities);
    setCountryFitPriorities(priorities);
    setError('');
    push({ role: 'user', text: `Selected: ${priorities.join(', ')}` });
    setShowCountryFit(true);
  };

  // Changing priorities on the results screen re-scores immediately and saves them.
  const applyCountryPriorities = (values: string[]) => {
    const priorities = normalizePriorities(values);
    const nextProfile: StudentProfile = {
      ...withProfileFitAnswer(
        profileRef.current,
        'priorities',
        priorities.length > 0 ? priorities.join(', ') : 'Not sure yet',
      ),
      countryPriorities: priorities,
    };
    setProfile(nextProfile);
    setSelectedPriorities(priorities);
    setCountryFitPriorities(priorities);
  };

  const continueAfterCountryFit = () => {
    setShowCountryFit(false);
    const current = profileRef.current;
    if (getNextJourneyStep(current) === 'colleges') {
      runRecommendations(current);
      return;
    }
    junoSays(600, openingMessage(current, role, 'profile-fit-priorities'));
  };

  const exploreCountryFromFit = (country: string) => {
    const nextProfile: StudentProfile = { ...profileRef.current, location: country };
    setProfile(nextProfile);
    setShowCountryFit(false);
    runRecommendations(nextProfile);
  };

  const onConfirmServices = (services = profile.services) => {
    const relevantServices = new Set(getRelevantFreeResources(profile).map((service) => service.value));
    const selectedServices = services.filter((service) => relevantServices.has(service));
    const nextProfile = { ...profile, services: selectedServices, servicesCompleted: true };
    setProfile(nextProfile);
    const labels = getRelevantFreeResources(profile)
      .filter((service) => selectedServices.includes(service.value))
      .map((service) => service.label);
    push({
      role: 'user',
      text: labels.length > 0 ? `Selected: ${labels.join(', ')}` : 'No additional services',
    });
    junoSays(600, openingMessage(nextProfile, role, 'services'));
  };

  // 9. University Discovery
  const recommendationsInFlightRef = useRef(false);
  const runRecommendations = (prof: StudentProfile, introPrefix?: string) => {
    if (recommendationsInFlightRef.current) return;
    recommendationsInFlightRef.current = true;
    setLoading(true);
    Promise.all([
      getColleges({
        destination: prof.destination,
        location: prof.location,
        level: prof.level,
        course: prof.course,
        budget: Number(prof.budget) || 0,
        marks: academicScorePercent(prof) ?? undefined,
      }),
      loadLiveFxRates(),
    ])
      .then(([colleges, fx]) => {
        setLoading(false);
        recommendationsInFlightRef.current = false;
        const rates = fx?.available ? fx.rates : null;
        const recs = recommend(colleges, prof, rates);
        onRecommendationsReady?.(recs);
        // When comparing India with abroad, show both sides instead of letting
        // the score sort fill every slot with the cheaper Indian options.
        let shownRecs = recs.slice(0, 6);
        if (prof.destination === 'Both' && recs.length) {
          const india = recs.filter((r) => r.college.country === 'India');
          const abroad = recs.filter((r) => r.college.country !== 'India');
          if (india.length && abroad.length) {
            const balanced = [...india.slice(0, 3), ...abroad.slice(0, 3)].sort((a, b) => b.score - a.score);
            for (const rec of recs) {
              if (balanced.length >= 6) break;
              if (!balanced.includes(rec)) balanced.push(rec);
            }
            shownRecs = balanced;
          }
        }
        // A preferred-country balance must not erase the ranking priority:
        // re-apply the ranking order after the India/abroad mix is chosen.
        shownRecs = applyUniversityPriorityOrder(shownRecs, (rec) => rec.college, prof);
        const countLabel = recs.length === 1 ? '1 university and programme' : `${recs.length} universities and programmes`;
        const sourceLine = recs.length
          ? `\n\nData source: ${recs[0].dataSource} · Last updated: ${recs[0].lastUpdated}. Eligibility and cost labels use only API fields. Missing fields show "${INFORMATION_UNAVAILABLE}" and no admission probability is claimed.`
          : '';
        const headline = recs.length
          ? (recs.length === 1
            ? `Based on your preferences and the live API data, here is ${countLabel} worth exploring. You can open its details, check eligibility and add it to your plan.`
            : `Based on your preferences and the live API data, here are ${countLabel} worth exploring. Check each programme's eligibility status and cost status before you shortlist.`) + sourceLine
                    : `No eligible university matched these filters in the live MeetUniversity data. No fallback list was used. Try changing location, budget or pathway with 'Change an answer'.`; 
        junoSays(700, {
          role: 'juno',
          text: introPrefix ? `${introPrefix}\n\n${headline}` : headline,
          step: 'colleges',
          results: shownRecs.map((r) => r.college),
          recommendations: shownRecs,
          showActions: 'details',
        });
      })
      .catch((error: unknown) => {
        setLoading(false);
        recommendationsInFlightRef.current = false;
        if (error && typeof error === 'object' && 'status' in error && (error as { status?: number }).status === 429) return;
        const failureText = error instanceof CollegeProviderError
          ? PORTAL_UNAVAILABLE_MESSAGE
          : 'I had trouble loading university results just now. Please try again.';
        const lastMessage = messages[messages.length - 1];
        if (lastMessage?.role === 'juno' && lastMessage.text === failureText && lastMessage.showActions === 'retry') {
          return;
        }
        junoSays(700, {
          role: 'juno',
          text: `${failureText} Data source unavailable; no fallback list is used.`,
          step: 'colleges',
          showActions: 'retry',
        });
      });
  };

  // Resume at the first unanswered step
  useEffect(() => {
    let responseTimer = 0;
    const startTimer = window.setTimeout(() => {
      setTyping(true);
      responseTimer = window.setTimeout(() => {
        setTyping(false);
        const prompt = initialPrompt.trim();
        const startingProfile = prompt ? profileFromPrompt(profile, prompt, supportedAbroadCountries) : profile;
        if (prompt) {
          setProfile(startingProfile);
          push({ role: 'user', text: prompt });
        }
        const roleIntro = getRoleIntroStep(role, startingProfile);
        const nextStep = getNextJourneyStep(startingProfile);
        if (mode === 'guest' && !existingAccount && needsCounsellingAuth(startingProfile, false)) {
          notifyCounsellingAuth(startingProfile);
          return;
        }
        const message = roleIntro
          ? {
              role: 'juno' as const,
              ...roleIntroMessage(role, roleIntro),
              step: roleIntro,
            }
          : openingMessage(startingProfile, role);

        if (prompt && message.step === 'destination') {
          message.text = `I'd be glad to help with that.\n\n${message.text}`;
        }
        if (nextStep === 'colleges' && deferInitialRecommendations) {
          message.text = 'Your preferences are complete. You can revisit your university options whenever you’re ready.';
          message.showActions = 'scholarships';
        }
        const lastMessage = messages[messages.length - 1];
        const questionAlreadyVisible = !prompt && lastMessage?.role === 'juno' && lastMessage.step === message.step;
        if (!questionAlreadyVisible) push(message);
        if (nextStep === 'colleges' && !deferInitialRecommendations) {
          const recommendationsAlreadyShown = messages.some((item) => item.step === 'colleges' && item.recommendations);
          if (!recommendationsAlreadyShown) runRecommendations(startingProfile);
        }
      }, 450);
    }, 0);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(responseTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (previousRoleRef.current === role) return;
    previousRoleRef.current = role;
    junoSays(250, {
      role: 'juno',
      text: role === 'parent'
        ? 'We’ll continue in the parent perspective. Your student’s shared admissions profile and saved colleges are unchanged.'
        : 'We’ll continue in the student perspective. Your shared admissions profile and saved colleges are unchanged.',
    });
    const intro = getRoleIntroStep(role, profile);
    if (intro) {
      askRoleIntro(intro, 650);
    } else {
      const next = openingMessage(profile, role);
      if (next.step === 'colleges' && messages.some((message) => message.recommendations)) {
        next.text = role === 'parent'
          ? 'Your student’s current university shortlist is still here. Would you like to review or refine it?'
          : 'Your current university shortlist is still here. Would you like to review or refine it?';
      }
      junoSays(650, next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  // Guest mode: collect details then complete
  const detailsFieldRef = useRef(0);
  const correctionFieldRef = useRef<EditableField | null>(null);
  const correctionOnboardingRef = useRef<string | null>(null);

  const onShowDetailsStep = () => {
    detailsFieldRef.current = 1;
    junoSays(500, {
      role: 'juno',
      text: role === 'parent'
        ? 'Almost done! Which email address would you like to use to save this student profile and My AskJuno Dashboard?'
        : 'Almost done! Which email address would you like to use to save your profile and open your My AskJuno Dashboard?',
      step: 'details-form',
      input: {
        type: 'text',
        placeholder: 'you@example.com',
        label: 'Email address',
        submitLabel: 'Continue',
      },
    });
  };

  const onDetailsForm = (value: string) => {
    const field = detailsFieldRef.current;
    if (field === 0) {
      const res = validateName(value);
      if (!res.valid) { answeredQuestionRef.current = null; setError(res.error || 'Invalid name'); return; }
      setError('');
      detailsFieldRef.current = 1;
      setProfile({ ...profile, studentName: value });
      push({ role: 'user', text: value });
      junoSays(500, {
        role: 'juno',
        text: 'Thanks. Now your email address.',
        step: 'details-form',
        input: { type: 'text', placeholder: 'you@example.com', label: 'Email address', submitLabel: 'Continue' },
      });
      return;
    }
    if (field === 1) {
      const res = validateEmail(value);
      if (!res.valid) { answeredQuestionRef.current = null; setError(res.error || 'Invalid email'); return; }
      setError('');
      detailsFieldRef.current = 2;
      setProfile({ ...profile, studentEmail: value.trim() });
      push({ role: 'user', text: value });
      junoSays(500, {
        role: 'juno',
        text: 'Got it. Lastly, your phone number (optional).',
        step: 'details-form',
        input: { type: 'text', placeholder: '+91…', label: 'Phone number (optional)', submitLabel: 'Finish' },
        chips: [{ label: 'Skip phone number', value: 'skip' }],
      });
      return;
    }
    const finalProfile = { ...profile, phone: value.trim() };
    setProfile(finalProfile);
    push({ role: 'user', text: value || 'Skipped' });
    detailsFieldRef.current = 0;
    junoSays(600, {
      role: 'juno',
      text: 'Your personalised AskJuno profile is ready. Opening account setup so you can access your My AskJuno Dashboard anytime.',
    });
    setTimeout(() => onComplete?.(finalProfile), 1000);
  };

  const getLastRecommendations = (): Recommendation[] => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const recs = messages[i].recommendations;
      if (recs) return recs;
    }
    return [];
  };

  const loadRelevantScholarships = async (): Promise<{
    rows: Scholarship[]; error: string; notice: string;
  }> => {
    const res = await loadScholarshipList();
    return {
      rows: filterScholarshipsForLevel(
        filterScholarshipsForDestination(res.scholarships, profile.destination).filter(
          (scholarship) => !isScholarshipPlaceholder(scholarship),
        ),
        profile.level,
      ),
      error: res.error,
      notice: res.notice,
    };
  };

  const saveGeneratedReport = (report: Omit<SavedReport, 'id' | 'createdAt'>): boolean => {
    try {
      const savedReport: SavedReport = {
        ...report,
        id: `${Date.now()}-${report.format}-${role}`,
        createdAt: new Date().toISOString(),
      };
      if (mode === 'guest') {
        localStorage.setItem(
          REPORT_HISTORY_KEY,
          appendSavedReport(localStorage.getItem(REPORT_HISTORY_KEY), savedReport),
        );
      }
      onReportSaved?.(savedReport);
      return true;
    } catch {
      return false;
    }
  };

  const askOnboardingValue = (questionId: string) => {
    const question = getActiveQuestions(profileRef.current, UNKNOWN_REQUIREMENTS)
      .find((item) => item.id === questionId);
    if (!question) {
      setError('That answer is not part of your current pathway.');
      return;
    }
    correctionFieldRef.current = 'onboarding';
    correctionOnboardingRef.current = questionId;
    const current = profileRef.current.onboardingAnswers?.[questionId] || 'not set';
    const chips = question.options && question.options.length > 0
      ? question.options.map((option) => ({ label: option.label, value: option.value }))
      : undefined;
    const input = question.input
      || (question.allowCustom
        ? { type: 'text' as const, placeholder: 'Or type your own answer', submitLabel: 'Update' }
        : undefined);
    return junoSays(300, {
      role: 'juno',
      text: `What should your ${question.label.toLowerCase()} be? Your current answer is ${current}.`,
      step: 'correction-value',
      correctionField: 'onboarding',
      ...(chips ? { chips } : {}),
      ...(input ? { input } : {}),
    });
  };

  const askCorrectionValue = (field: EditableField) => {
    correctionFieldRef.current = field;
    if (field === 'onboarding') {
      const answered = getAnsweredOnboardingQuestions(profileRef.current, UNKNOWN_REQUIREMENTS);
      if (answered.length === 0) {
        setError('There are no profile answers to edit yet.');
        return;
      }
      return junoSays(200, {
        role: 'juno',
        text: 'Which profile answer would you like to update?',
        step: 'correction-onboarding',
        chips: answered.slice(0, 16).map((question) => ({ label: question.label, value: question.id })),
      });
    }
    const currentValue = profile[field];
    const currentAnswer =
      field === 'location'
        ? formatLocationDisplay(profile.location) || String(currentValue)
        : String(currentValue);
    const question: Omit<ChatMsg, 'id'> = {
      role: 'juno',
      text: `What should your ${EDITABLE_FIELD_LABELS[field]} be? Your current answer is ${currentAnswer}.`,
      step: 'correction-value',
      correctionField: field,
    };
    if (field === 'destination') {
      question.chips = [
        { label: 'Study in India', value: 'India' },
        { label: 'Study Abroad', value: 'Abroad' },
        { label: 'Both', value: 'Both' },
        { label: 'Not Sure', value: 'Not Sure' },
      ];
    } else if (field === 'level') {
      question.chips = LEVELS.map((item) => ({ label: item, value: item }));
    } else if (field === 'course') {
      const fields = targetFieldOptions(profile.level, profile.programmeName);
      question.chips = fields.map((item) => ({ label: item.label, value: item.value }));
      question.input = {
        type: 'text',
        placeholder: targetFieldPlaceholder(profile.level, profile.programmeName),
        submitLabel: 'Update',
      };
    } else if (field === 'accommodation') {
      question.chips = ACCOMMODATION_OPTIONS.map((item) => ({ label: item, value: item }));
    } else {
      question.input = {
        type: field === 'budget' || field === 'marks' ? 'number' : 'text',
        placeholder: field === 'budget' ? 'All-in annual budget (INR)' : field === 'marks' ? 'Marks (%)' : 'Country, state, region, or city',
        submitLabel: 'Update',
      };
    }
    return junoSays(300, question);
  };

  const beginCorrection = () => {
    const allOptions: { label: string; value: EditableField }[] = [
      { label: 'Study destination', value: 'destination' },
      { label: 'Preferred location', value: 'location' },
      { label: 'Programme level', value: 'level' },
      { label: 'Course', value: 'course' },
      { label: 'Academic marks', value: 'marks' },
      { label: 'All-in annual budget', value: 'budget' },
      { label: 'Profile answer (qualification / experience / English)', value: 'onboarding' },
      { label: 'Accommodation', value: 'accommodation' },
    ];
    const options = allOptions.filter(({ value }) => {
      if (value === 'marks') return profile.marks !== '';
      if (value === 'onboarding') return getAnsweredOnboardingQuestions(profile, UNKNOWN_REQUIREMENTS).length > 0;
      return Boolean(profile[value]);
    });
    junoSays(200, {
      role: 'juno',
      text: 'Which answer would you like to update?',
      step: 'correction-field',
      chips: options,
    });
  };

  const onCorrectPreference = (rawValue: string) => {
    const field = correctionFieldRef.current;
    if (!field) return;
    const value = rawValue.trim();
    const invalid = (message: string) => {
      answeredQuestionRef.current = null;
      setError(message);
    };
    const nextProfile = { ...profile };

    if (field === 'onboarding') {
      const questionId = correctionOnboardingRef.current;
      if (!questionId) return invalid('Choose the profile answer you want to update.');
      const result = applyOnboardingAnswer(profileRef.current, questionId, rawValue, UNKNOWN_REQUIREMENTS);
      if (!result.ok) return invalid(result.error || 'Enter a valid answer.');
      setError('');
      correctionFieldRef.current = null;
      correctionOnboardingRef.current = null;
      setProfile(result.profile);
      push({ role: 'user', text: `Updated ${result.question.label.toLowerCase()}: ${result.answer}` });
      if (getNextJourneyStep(result.profile) === 'colleges') {
        runRecommendations(result.profile, 'Thanks — I’ve updated that answer and refreshed your shortlist.');
        return;
      }
      const followUp = openingMessage(result.profile, role);
      followUp.text = `Thanks — I’ve updated that answer.${followUp.text ? `\n\n${followUp.text}` : ''}`;
      junoSays(450, followUp);
      return;
    }

    if (field === 'destination') {
      const option = matchSpokenChoice(value, [
        { label: 'Study in India', value: 'India' },
        { label: 'Study Abroad', value: 'Abroad' },
        { label: 'Both', value: 'Both' },
        { label: 'Not Sure', value: 'Not Sure' },
      ]);
      if (!option) return invalid('Choose Study in India, Study Abroad, Both, or Not Sure.');
      nextProfile.destination = option.value as Destination;
      if (nextProfile.destination !== profile.destination) {
        nextProfile.location = '';
        nextProfile.destinationRoute = undefined;
      }
    } else if (field === 'location') {
      nextProfile.location = normalizeLocationStorage(value);
    } else if (field === 'level') {
      const option = matchSpokenChoice(value, LEVELS.map((item) => ({ label: item, value: item })));
      if (!option) return invalid('Choose one of the programme levels shown.');
      const nextLevel = option.value as ProgrammeLevel;
      const stageChanged = academicStage(nextLevel) !== academicStage(profile.level);
      if (usesConditionalOnboarding(profile) && nextLevel !== profile.level) {
        const rebuilt = resetAcademicsForLevel({ ...nextProfile, level: nextLevel }, nextLevel, UNKNOWN_REQUIREMENTS);
        Object.assign(nextProfile, rebuilt);
      } else if (stageChanged) {
        // The old qualification belonged to a different programme level, so
        // ask the correct qualification questions for the new level. Keep
        // unrelated preferences and profile-fit answers.
        nextProfile.academicQualification = '';
        nextProfile.qualificationSkipped = false;
        nextProfile.marks = '';
        nextProfile.extractedMarks = '';
        nextProfile.marksVerified = false;
        nextProfile.passingYear = '';
        nextProfile.scorecardSkipped = false;
        nextProfile.academicDetails = {};
        nextProfile.specialization = '';
        nextProfile.specializationSkipped = false;
        nextProfile.profileFitAnswers = {
          qualification: '',
          academicScore: '',
          workExperience: profile.profileFitAnswers?.workExperience || '',
          priorities: profile.profileFitAnswers?.priorities || '',
          englishProficiency: profile.profileFitAnswers?.englishProficiency || '',
        };
      }
      // A named degree/course belongs to the level it was chosen for. Clear it
      // when the level changes so an old MBA or B.Tech choice cannot survive.
      if (nextLevel !== profile.level) {
        nextProfile.programmeName = undefined;
        nextProfile.course = '';
        nextProfile.specialization = '';
        nextProfile.specializationSkipped = false;
      } else if (nextLevel !== 'Other') {
        nextProfile.programmeName = undefined;
      }
      if (nextLevel === 'MBA') {
        nextProfile.course = 'Management';
      }
      nextProfile.level = nextLevel;
    } else if (field === 'course') {
      const fields = targetFieldOptions(profile.level, profile.programmeName);
      const option = matchSpokenChoice(value, fields.map((item) => ({ label: item.label, value: item.value })));
      const selection = targetFieldSelection(
        profile.level,
        profile.programmeName,
        option?.value ?? value,
        profile.course,
      );
      if (!selection) return invalid('Choose one of the field options shown, or type your own.');
      nextProfile.course = selection.course;
      nextProfile.specialization = selection.specialization;
      nextProfile.specializationSkipped = false;
    } else if (field === 'marks') {
      const result = validateMarks(Number(value));
      if (!result.valid) return invalid(result.error || 'Enter valid marks.');
      nextProfile.marks = Number(value);
      nextProfile.marksUploaded = false;
      nextProfile.marksVerified = true;
    } else if (field === 'budget') {
      const result = validateBudget(Number(value));
      if (!result.valid) return invalid(result.error || 'Enter a valid budget.');
      nextProfile.budget = Number(value);
    } else {
      const option = matchSpokenChoice(value, ACCOMMODATION_OPTIONS.map((item) => ({ label: item, value: item })));
      if (!option) return invalid('Choose one of the accommodation options shown.');
      nextProfile.accommodation = option.value as StudentProfile['accommodation'];
    }

    setError('');
    correctionFieldRef.current = null;
    setProfile(nextProfile);
    const displayValue =
      field === 'location'
        ? formatLocationDisplay(nextProfile.location)
        : value;
    push({ role: 'user', text: `Updated ${EDITABLE_FIELD_LABELS[field]}: ${displayValue}` });

    if (getNextJourneyStep(nextProfile) === 'colleges') {
      runRecommendations(nextProfile, 'Thanks — I’ve updated that preference and refreshed your shortlist.');
      return;
    }
    if (field === 'location') {
      const isAbroadSelection =
        nextProfile.destination === 'Abroad' ||
        (nextProfile.destination === 'Both' && hasAbroadSelection(nextProfile.location));
      if (isAbroadSelection && nextProfile.location && nextProfile.location !== OPEN_TO_SUGGESTIONS && nextProfile.location !== 'Other countries') {
        const followUp = openingMessage(nextProfile, role, 'location');
        // Country insight text is kept; the static country-comparison card is removed.
        followUp.text = `Thanks — I’ve updated your ${EDITABLE_FIELD_LABELS[field]}. ${followUp.text}`;
        junoSays(450, followUp);
        return;
      }
    }
    const followUp = openingMessage(nextProfile, role, field);
    followUp.text = `Thanks — I’ve updated your ${EDITABLE_FIELD_LABELS[field]}. ${followUp.text}`;
    junoSays(450, followUp);
  };

  // ---- Sections 10, 11, 12, 13, 14 post-discovery actions ----

  const onCheckEligibility = () => {
    push({ role: 'user', text: 'Check My Eligibility' });
    junoSays(450, {
      role: 'juno',
      text: "Let's understand your academic profile so I can make the recommendations more relevant and check indicative requirements.",
      step: 'academic-profile',
      inlineForm: 'academic-profile',
    });
  };

  const onSubmitAcademicProfile = (details: AcademicDetails) => {
    const stage = academicStage(profile.level);
    const mergedDetails: AcademicDetails = { ...(profile.academicDetails ?? {}), ...details };
    const primaryQualification =
      stage === 'postgraduate' || stage === 'doctoral'
        ? (mergedDetails.degreeName || profile.academicQualification || mergedDetails.qualification || '')
        : (mergedDetails.degreeName && /bachelor/i.test(mergedDetails.qualification || '') && /pursu/i.test(profile.academicQualification || '')
            ? profile.academicQualification || ''
            : (mergedDetails.qualification || profile.academicQualification || ''));
    const scoreRaw = mergedDetails.percentageOrCgpa || '';
    const parsedScore = parseAcademicScore(scoreRaw);
    const numericMarks = parsedScore.percent !== null ? parsedScore.percent : profile.marks;
    const nextProfile: StudentProfile = {
      ...profile,
      academicQualification: primaryQualification || profile.academicQualification,
      passingYear: mergedDetails.graduationYear || profile.passingYear,
      marks: numericMarks,
      academicDetails: mergedDetails,
    };
    if (scoreRaw) {
      nextProfile.profileFitAnswers = {
        qualification: primaryQualification || profile.profileFitAnswers?.qualification || '',
        academicScore: scoreRaw,
        workExperience: profile.profileFitAnswers?.workExperience || '',
        priorities: profile.profileFitAnswers?.priorities || '',
        englishProficiency: profile.profileFitAnswers?.englishProficiency || '',
      };
    }
    setProfile(nextProfile);
    push({ role: 'user', text: 'Submitted academic profile details' });
    const recs = getLastRecommendations();
    const assessment = buildEligibilityAssessmentCard(nextProfile, recs);
    junoSays(550, {
      role: 'juno',
      text: 'Here is an indicative eligibility assessment for your shortlisted universities. You can also explore scholarships or speak with a counsellor.',
      richCard: assessment,
      step: 'colleges',
      chips: [
        { label: 'Explore Scholarships & Loans', value: 'action:funding' },
        { label: 'Compare Universities', value: 'action:compare' },
        { label: 'Book Free Consultation', value: 'action:consultation' },
        { label: 'Application Journey', value: 'action:application-journey' },
      ],
    });
  };

  const onCompareInline = (recs?: Recommendation[]) => {
    const ordered = recs && recs.length ? recs : getLastRecommendations();
    let picked = ordered.map((r) => r.college).slice(0, 3);
    if (profile.destination === 'Both') {
      // Keep the India-vs-abroad comparison meaningful: alternate the best
      // Indian and international options rather than taking the top three.
      const india = ordered.filter((r) => r.college.country === 'India');
      const abroad = ordered.filter((r) => r.college.country !== 'India');
      if (india.length && abroad.length) {
        const mixed: College[] = [];
        for (let i = 0; mixed.length < 3 && (i < india.length || i < abroad.length); i += 1) {
          if (india[i]) mixed.push(india[i].college);
          if (abroad[i] && mixed.length < 3) mixed.push(abroad[i].college);
        }
        picked = mixed;
      }
    }
    if (picked.length === 0) return;
    push({ role: 'user', text: 'Compare Universities' });
    junoSays(450, {
      role: 'juno',
      text:
        `You can compare up to three universities side by side. Based on your preferences, here's how these universities compare.\n` +
        `You can also speak to a counsellor to understand which option makes more sense for your goals and budget.`,
      richCard: buildCollegeComparisonCard(picked),
      step: 'colleges',
      chips: [
        { label: 'Open Full Comparison Tool', value: 'action:open-compare' },
        { label: 'Check My Eligibility', value: 'action:eligibility' },
        { label: 'Explore Scholarships & Loans', value: 'action:funding' },
        { label: 'Book Free Consultation', value: 'action:consultation' },
      ],
    });
  };

  const onFundingPrompt = () => {
    push({ role: 'user', text: 'Explore Scholarships & Funding' });
    junoSays(450, {
      role: 'juno',
      text: "Let's explore how you can make your education more affordable. What would you like to explore?",
      step: 'funding-choice',
      chips: [
        { label: 'Scholarships', value: 'scholarships' },
        { label: 'Education Loans', value: 'loans' },
        { label: 'Accommodation', value: 'accommodation' },
        { label: 'All Three', value: 'all' },
      ],
    });
  };

  const onFundingChoice = async (topic: 'scholarships' | 'loans' | 'accommodation' | 'all') => {
    const labelMap = {
      scholarships: 'Scholarships',
      loans: 'Education Loans',
      accommodation: 'Accommodation',
      all: 'All Three',
    };
    push({ role: 'user', text: labelMap[topic] });
    let rows: Scholarship[] = [];
    let scholarshipError = '';
    let scholarshipNotice = '';
    if (topic === 'scholarships' || topic === 'all') {
      setTyping(true);
      const loaded = await loadRelevantScholarships();
      setTyping(false);
      rows = loaded.rows;
      scholarshipError = loaded.error;
      scholarshipNotice = loaded.notice;
    }
    const askedForScholarships = topic === 'scholarships' || topic === 'all';
    junoSays(500, {
      role: 'juno',
      text: scholarshipError
        ? `I could not load live scholarships from the Scholarship Engine right now. ${scholarshipError} Here are the other funding options I found.`
        : scholarshipNotice
          ? `${scholarshipNotice} Here are the other funding options I found.`
          : askedForScholarships && rows.length === 0
            ? `${SCHOLARSHIPS_EMPTY_MESSAGE} Here are the other funding options I found.`
            : 'Here is what I found for your destination and preferences. What would you like to do next?',
      richCard: buildFundingOverviewCard(
        topic,
        profile,
        rows,
        scholarshipError || scholarshipNotice
          ? { hideEmptyScholarship: true }
          : { emptyScholarshipMessage: SCHOLARSHIPS_EMPTY_MESSAGE },
      ),
      step: 'colleges',
      chips: [
        { label: 'Book Free Consultation', value: 'action:consultation' },
        { label: 'Application Journey', value: 'action:application-journey' },
        { label: 'Open Scholarships & Loan Calculator', value: 'action:open-scholarships' },
      ],
    });
  };

  const onConsultationPrompt = () => {
    push({ role: 'user', text: 'Book Free Consultation' });
    junoSays(450, {
      role: 'juno',
      text:
        'You now have a preliminary understanding of your options. Choosing a university is an important decision — a counsellor can help you validate your shortlist, understand application requirements and plan your next steps.\n\n' +
        'You can book a free initial consultation with a Study Abroad Counsellor or an Indian Admissions Counsellor. What would you prefer?',
      step: 'consultation-choice',
      chips: [
        { label: 'Book Free Study Abroad Consultation', value: 'study-abroad' },
        { label: 'Book Free Indian Admissions Consultation', value: 'indian-admissions' },
        { label: 'Continue Exploring on My Own', value: 'explore' },
      ],
    });
  };

  const onConsultationChoice = (value: string) => {
    if (value === 'explore') {
      push({ role: 'user', text: 'Continue Exploring on My Own' });
      junoSays(400, {
        role: 'juno',
        text: 'No problem — you can compare universities, download your PDF/CSV report, or unlock free benefits anytime.',
        step: 'colleges',
      });
      return;
    }
    const type = value === 'indian-admissions' ? 'indian-admissions' : 'study-abroad';
    push({
      role: 'user',
      text: type === 'study-abroad' ? 'Book Free Study Abroad Consultation' : 'Book Free Indian Admissions Consultation',
    });
    junoSays(450, {
      role: 'juno',
      text: 'Please share your contact details and preferred time so our team can schedule your free consultation.',
      step: 'consultation-form',
      inlineForm: type === 'study-abroad' ? 'consultation-abroad' : 'consultation-india',
    });
  };

  const onSubmitConsultation = (booking: ConsultationBooking) => {
    const nextProfile = addUnlockedBenefit(
      {
        ...profile,
        studentName: profile.studentName || booking.name,
        studentEmail: profile.studentEmail || booking.email,
        phone: profile.phone || booking.phone,
        consultationBooking: booking,
      },
      'counsellor',
    );
    setProfile(nextProfile);
    push({ role: 'user', text: `Submitted consultation request (${booking.preferredTime})` });
    setNotice('Consultation request recorded. Our team will connect with you within 24 hours.');
    junoSays(500, {
      role: 'juno',
      text: 'Your request has been received. Our team will connect with you within 24 hours.\n\nWhile you wait, would you like to organise your 7-step application journey?',
      step: 'colleges',
      chips: [
        { label: 'Application Journey', value: 'action:application-journey' },
        { label: 'Explore Scholarships & Loans', value: 'action:funding' },
        { label: 'Get Free SOP Assistance', value: 'action:sop' },
      ],
    });
  };

  const onApplicationJourney = () => {
    push({ role: 'user', text: 'Application Journey' });
    junoSays(450, {
      role: 'juno',
      text: 'Ready to move ahead? What would you like help with first?',
      richCard: buildApplicationJourneyCard(),
      step: 'application-journey',
      chips: [
        { label: 'Application Assistance', value: 'app-assist' },
        { label: 'SOP Assistance', value: 'sop-assist' },
        { label: 'Scholarship Applications', value: 'scholarship-assist' },
        { label: 'Education Loan Assistance', value: 'loan-assist' },
        { label: 'Counsellor Support', value: 'counsellor-assist' },
      ],
    });
  };

  const onApplicationJourneyAction = (value: string) => {
    if (value === 'sop-assist') {
      const nextProfile = addUnlockedBenefit(profile, 'sop');
      setProfile(nextProfile);
      push({ role: 'user', text: 'SOP Assistance' });
      junoSays(450, {
        role: 'juno',
        text: `${buildFreeResourceMessage(['sop'])}\n\nFree SOP Assistance is now unlocked on your My AskJuno Dashboard.`,
        step: 'colleges',
      });
      return;
    }
    if (value === 'scholarship-assist') {
      onFundingChoice('scholarships');
      return;
    }
    if (value === 'loan-assist') {
      onFundingChoice('loans');
      return;
    }
    if (value === 'counsellor-assist') {
      onConsultationPrompt();
      return;
    }
    push({ role: 'user', text: 'Application Assistance' });
    junoSays(450, {
      role: 'juno',
      text: 'Here is a personalised application checklist to keep everything on track:\n\n1. Confirm exact programme deadlines and intake windows.\n2. Gather academic transcripts, degree certificates, and English/GMAT/GRE scores.\n3. Prepare your SOP and 2 recommendation letters.\n4. Track each application status inside your AskJuno Application Tracker.',
      step: 'colleges',
      chips: [
        { label: 'Book Free Consultation', value: 'action:consultation' },
        { label: 'SOP Assistance', value: 'action:sop' },
      ],
    });
  };

  const downloadPersonalizedPdf = async (): Promise<boolean> => {
    setNotice('Loading scholarships…');
    const { rows, error: scholarshipError } = await loadRelevantScholarships();
    const suffix = scholarshipError ? ' Scholarships could not be loaded.' : '';
    const pdf = buildReportPDF(profile, getLastRecommendations(), rows, role);
    const filename = pdfReportFilename(role === 'parent' ? profile.parentName : profile.studentName);
    downloadPDF(filename, pdf);
    const savedOk = saveGeneratedReport({ role, format: 'pdf', filename, content: pdf });
    setNotice(savedOk
      ? `Your personalized PDF report has been downloaded and saved in this browser.${suffix}`
      : `Your PDF was downloaded, but Ask Juno could not keep a local copy. Check your browser storage settings.${suffix}`);
    return savedOk;
  };

  const emailCsvReport = async () => {
    setNotice('Loading scholarships…');
    const recs = getLastRecommendations();
    const { rows, error: scholarshipError } = await loadRelevantScholarships();
    const csv = buildReportCSV(profile, recs, rows, role);
    const filename = reportFilename(profile.studentEmail);
    const savedOk = saveGeneratedReport({ role, format: 'csv', filename, content: csv });
    downloadCSV(filename, csv);
    const subject = encodeURIComponent('My Ask Juno admission exploration');
    const body = encodeURIComponent(`I’m sharing my Ask Juno admission exploration. Please attach the downloaded ${filename} file before sending; Ask Juno cannot attach or send it automatically.`);
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
    const suffix = scholarshipError ? ' Scholarships could not be loaded.' : '';
    setNotice(savedOk
      ? `CSV downloaded and saved in this browser. An email draft may open; attach the downloaded file yourself before sending.${suffix}`
      : `CSV downloaded, but Ask Juno could not keep a local copy. An email draft may open; attach the downloaded file yourself before sending.${suffix}`);
  };

  const sharePdfOnWhatsApp = async () => {
    const savedOk = await downloadPersonalizedPdf();
    const text = encodeURIComponent('I prepared an Ask Juno admission exploration report. I’ll attach the downloaded PDF manually in this chat; the report contains illustrative examples that should be verified.');
    window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
    setNotice(savedOk
      ? 'PDF downloaded and saved in this browser. If WhatsApp opens, attach it manually before sending.'
      : 'PDF downloaded, but no local copy was saved. If WhatsApp opens, attach the file manually before sending.');
  };

  // ---- Conversation PDF + activity history ----

  const chatPdfName = () =>
    conversationPdfFilename(role === 'parent' ? profile.parentName : profile.studentName);

  const downloadChatPdf = () => {
    const filename = chatPdfName();
    const pdf = buildConversationPDF(messages.map(serializeMessage), profile, role);
    downloadPDF(filename, pdf);
    const savedOk = saveGeneratedReport({ role, format: 'pdf', filename, content: pdf });
    setShareError('');
    setShareStatus(savedOk
      ? 'Chat PDF downloaded and saved in this browser.'
      : 'Chat PDF downloaded. Ask Juno could not keep a local copy.');
  };

  const emailChatPdf = async (event: React.FormEvent) => {
    event.preventDefault();
    const to = shareEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setShareError('Enter a valid email address.');
      return;
    }
    setShareError('');
    setShareStatus('');
    setShareBusy(true);
    const filename = chatPdfName();
    const pdf = buildConversationPDF(messages.map(serializeMessage), profile, role);
    downloadPDF(filename, pdf);
    saveGeneratedReport({ role, format: 'pdf', filename, content: pdf });
    try {
      const result = await api.reports.sendConversationPdf({
        email: to,
        filename,
        pdf: btoa(pdf),
        name: (role === 'parent' ? profile.parentName : profile.studentName) || '',
      });
      setShareStatus(result.note
        ? `Chat PDF downloaded. ${result.note}`
        : `Chat PDF downloaded and emailed to ${to}.`);
      setShareOpen(false);
    } catch (error) {
      setShareError(`${error instanceof Error ? error.message : 'The email could not be sent.'} The PDF is downloaded, so you can attach it yourself.`);
    } finally {
      setShareBusy(false);
    }
  };

  const resumeThread = (thread: SearchThread) => {
    const restored = thread.messages.map((message) => ({ ...message, id: mid++ }));
    const lastMessage = restored[restored.length - 1];
    messagesRef.current = restored;
    setMessages(restored);
    setProfile(thread.profile);
    setSelectedLocations([]);
    setScorecardReview(null);
    setError('');
    setNotice(`Resumed “${thread.label}”.`);
    setActiveThreadId(thread.id);
    answeredQuestionRef.current = null;
    correctionFieldRef.current = null;
    // A saved search can end on the student's answer when it was saved while
    // Juno was still replying. Ask the open question again so the chat can go on.
    if (lastMessage?.role === 'user') {
      junoSays(400, openingMessage(thread.profile, role));
    }
  };

  const editFlowStep = (stepKey: string) => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    const field = FLOW_STEP_FIELDS[stepKey];
    if (!field) {
      setNotice('That step has no short answer to change. Type your update in the chat instead.');
      return;
    }
    setError('');
    setNotice('');
    askCorrectionValue(field);
  };

  const onChip = (msg: ChatMsg, value: string) => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    if (msg.multi) {
      toggleMultiChip(msg, value);
      return;
    }
    const submittedThroughComposer = answerTranscriptRef.current !== null;
    if (msg.id !== currentQuestion?.id || (!submittedThroughComposer && answeredQuestionRef.current === msg.id)) return;
    if (!submittedThroughComposer) answeredQuestionRef.current = msg.id;

    // Cross-message quick actions on college/post-discovery steps
    if (value === 'action:eligibility') return onCheckEligibility();
    if (value === 'action:compare') return onCompareInline();
    if (value === 'action:open-compare') {
      const picked = getLastRecommendations().map((r) => r.college).slice(0, 3);
      if (picked.length) onOpenCompare(picked);
      return;
    }
    if (value === 'action:funding') return onFundingPrompt();
    if (value === 'action:open-scholarships') return onOpenScholarships();
    if (value === 'action:consultation') return onConsultationPrompt();
    if (value === 'action:application-journey') return onApplicationJourney();
    if (value === 'action:sop') {
      const nextProfile = addUnlockedBenefit(profile, 'sop');
      setProfile(nextProfile);
      push({ role: 'user', text: 'Get Free SOP Assistance' });
      junoSays(400, {
        role: 'juno',
        text: `${buildFreeResourceMessage(['sop'])}\n\nFree SOP Assistance has been unlocked in your My AskJuno Dashboard.`,
        step: 'colleges',
      });
      return;
    }

    if (msg.step === 'correction-value') {
      correctionFieldRef.current = msg.correctionField ?? correctionFieldRef.current;
      return onCorrectPreference(value);
    }
    if (msg.step === 'correction-onboarding') {
      const question = getActiveQuestions(profileRef.current, UNKNOWN_REQUIREMENTS).find((item) => item.id === value);
      push({ role: 'user', text: question?.label || 'Profile answer' });
      return askOnboardingValue(value);
    }
    if (msg.step === 'correction-field') {
      const field = value as EditableField;
      push({ role: 'user', text: EDITABLE_FIELD_LABELS[field] });
      return askCorrectionValue(field);
    }

    if (msg.step === 'destination') return onDestination(value);
    if (msg.step === 'destination-guide') return onDestinationGuide(value);
    if (msg.step === 'location') return onLocation(value);
    if (msg.step === 'country-followup') return onCountryFollowup(value);
    if (msg.step === 'programme') return onLevel(value);
    if (msg.step === 'course') return onCourse(value);
    if (msg.step === 'interest-eval-offer') return onInterestEvalOffer(value);
    if (msg.step === 'interest-eval-q') return onInterestEvalAnswer(value);
    if (msg.step === 'scorecard') return onScorecardChoice(value);
    if (msg.step === 'budget') return onBudget(value);
    if (msg.step === 'budget-funding') return onBudgetFunding(value);
    if (msg.step === 'benefit-offer-sop') {
      return onSopDecision(value === 'accept' ? 'accept' : 'decline');
    }
    if (msg.step === 'benefit-offer-ielts') {
      return onContextualBenefitDecision('ielts', value === 'accept' ? 'accept' : 'decline', 'profile-result');
    }
    if (msg.step === 'profile-fit-result') return onProfileFitResultAction(value);
    if (msg.step === 'profile-eval-account') return onProfileEvalAccountAction(value);
    if (msg.step === 'funding-choice') {
      return onFundingChoice(value as 'scholarships' | 'loans' | 'accommodation' | 'all');
    }
    if (msg.step === 'consultation-choice') return onConsultationChoice(value);
    if (msg.step === 'application-journey') return onApplicationJourneyAction(value);
    if (msg.step === 'vertical-routing') {
      const [decision, benefitKey] = value.split(':') as ['accept' | 'decline', ContextualBenefitKey];
      if (decision === 'accept') {
        const nextProfile = addUnlockedBenefit(profile, benefitKey);
        setProfile(nextProfile);
        push({ role: 'user', text: 'Yes, explore free benefit' });
        if (benefitKey === 'counsellor') {
          onConsultationPrompt();
          return;
        }
        junoSays(450, {
          role: 'juno',
          text:
            `Great — I've unlocked this free benefit with our Aspirations team in your AskJuno Dashboard.\n\n` +
            `Whenever you're ready, we can continue right where we left off with your education plans.`,
          step: 'colleges',
          chips: [
            { label: 'Continue where we left off', value: 'action:resume-flow' },
          ],
        });
        return;
      }
      push({ role: 'user', text: `No, continue with ${profile.course || 'admissions'}` });
      const next = openingMessage(profile, role);
      junoSays(450, next);
      return;
    }
    if (value === 'action:resume-flow') {
      push({ role: 'user', text: 'Continue where we left off' });
      const nextStep = getNextJourneyStep(profile);
      if (nextStep === 'colleges') {
        runRecommendations(profile);
      } else {
        junoSays(450, openingMessage(profile, role));
      }
      return;
    }

    if (msg.step === 'accommodation') return onAccommodation(value);
    if (msg.step === 'accommodation-budget' && value === 'skip') {
      const nextProfile: StudentProfile = { ...profile, hostelBudget: '' };
      setProfile(nextProfile);
      push({ role: 'user', text: 'Skip accommodation budget' });
      return advanceAfterAccommodation(nextProfile);
    }
    if (msg.step === 'specialization') {
      if (value === 'not-sure') {
        return onCourse('not-sure');
      }
      if (value === 'skip') {
        const nextProfile = { ...profile, specializationSkipped: true };
        setProfile(nextProfile);
        push({ role: 'user', text: 'Keep specialization open' });
        return junoSays(550, openingMessage(nextProfile, role, 'specialization'));
      }
      const nextProfile = { ...profile, specialization: value, specializationSkipped: false };
      setProfile(nextProfile);
      push({ role: 'user', text: value });
      return junoSays(550, openingMessage(nextProfile, role, 'specialization'));
    }
    if (msg.step === 'qualification') return onQualificationAnswer(value);
    if (msg.step === 'career-interest' && value === 'skip') {
      const nextProfile = { ...profile, careerInterestSkipped: true };
      setProfile(nextProfile);
      push({ role: 'user', text: 'Skip career interests' });
      junoSays(550, openingMessage(nextProfile, role, 'career-interest'));
      if (getNextJourneyStep(nextProfile) === 'colleges') runRecommendations(nextProfile);
      return;
    }
    if (msg.step === 'profile-fit-work') {
      if (usesConditionalOnboarding(profileRef.current)) return answerOnboardingStep('profile-fit-work', value);
      return onProfileFitAnswer('workExperience', value, 'profile-fit-work');
    }
    if (msg.step === 'profile-fit-priorities') return onProfileFitAnswer('priorities', value, 'profile-fit-priorities');
    if (msg.step === 'profile-fit-english') {
      if (usesConditionalOnboarding(profileRef.current)) return answerOnboardingStep('profile-fit-english', value);
      return onProfileFitAnswer('englishProficiency', value, 'profile-fit-english');
    }
    if (msg.step === 'details-form' && value === 'skip') return onDetailsForm('');
  };

  const onInput = (msg: ChatMsg, value: string) => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return;
    }
    if (['student-name', 'parent-name', 'parent-relationship'].includes(msg.step ?? '')) {
      return onRoleIntroForm(msg.step as RoleIntroStep, value);
    }
    if (msg.step === 'correction-value') {
      correctionFieldRef.current = msg.correctionField ?? correctionFieldRef.current;
      return onCorrectPreference(value);
    }
    if (msg.step === 'profile-fit-work') {
      if (usesConditionalOnboarding(profileRef.current)) return answerOnboardingStep('profile-fit-work', value);
    }
    if (msg.step === 'profile-fit-english') {
      if (usesConditionalOnboarding(profileRef.current)) return answerOnboardingStep('profile-fit-english', value);
    }
    if (msg.step === 'scorecard') return onScorecardManual(value);
    if (msg.step === 'budget') return onBudget(value);
    if (msg.step === 'budget-funding') return onBudgetFunding(value);
    if (msg.step === 'accommodation-budget') return onAccommodationBudget(value);
    if (msg.step === 'details-form') return onDetailsForm(value);
    if (msg.step === 'programme-name') return onProgrammeName(value);
    if (msg.step === 'course') return onCourse(value);
    if (msg.step === 'specialization') {
      const nextProfile = { ...profile, specialization: value.trim(), specializationSkipped: false };
      setProfile(nextProfile);
      push({ role: 'user', text: value.trim() });
      junoSays(550, openingMessage(nextProfile, role, 'specialization'));
    }
    if (msg.step === 'qualification') return onQualificationAnswer(value);
    if (msg.step === 'career-interest') {
      const nextProfile = { ...profile, careerInterest: value.trim(), careerInterestSkipped: false };
      setProfile(nextProfile);
      push({ role: 'user', text: value.trim() });
      junoSays(550, openingMessage(nextProfile, role, 'career-interest'));
      if (getNextJourneyStep(nextProfile) === 'colleges') runRecommendations(nextProfile);
    }
  };

  const currentQuestion = [...messages].reverse().find((message) => message.role === 'juno') ?? null;
  const countryLookupBlocked =
    (profile.destination === 'Abroad' || profile.destination === 'Both') &&
    countryLookupStatus !== 'success';

  const submitAnswer = (question: ChatMsg | null, rawAnswer: string): boolean => {
    if (counsellingLockedRef.current) {
      notifyCounsellingAuth(profileRef.current);
      return false;
    }
    const answer = rawAnswer.trim();
    if (!question || !answer || question.id !== currentQuestion?.id || answeredQuestionRef.current === question.id) return false;
    const dispatch = (handler: () => void) => {
      setError('');
      answerTranscriptRef.current = answer;
      answeredQuestionRef.current = question.id;
      try {
        handler();
        return true;
      } finally {
        answerTranscriptRef.current = null;
      }
    };

    // 1. Check direct chip matches for current question first
    if (question.multi && question.step === 'services') {
      const services = /^(none|no|nothing|no thanks|none of them)$/i.test(answer)
        ? []
        : matchSpokenChoices(answer, question.chips ?? []).map((choice) => choice.value);
      if (services.length === 0 && !/^(none|no|nothing|no thanks|none of them)$/i.test(answer)) {
        setError('I couldn’t match that to a support option. Try naming one or more options shown above.');
        return false;
      }
      return dispatch(() => onConfirmServices(services));
    }

    if (question.multi && question.step === 'location') {
      const matches = matchSpokenChoices(answer, question.chips ?? []).map((c) => c.value);
      if (matches.length > 0) {
        if (matches.includes(LOCATION_ROUTE_VALUES.helpChooseCountry)) {
          return dispatch(() => onLocation(LOCATION_ROUTE_VALUES.helpChooseCountry));
        }
        return dispatch(() => onLocation(matches.join(', ')));
      }
    }

    if (question.multi && question.step === 'profile-fit-priorities') {
      const matches = matchSpokenChoices(answer, question.chips ?? []).map((c) => c.value);
      if (matches.length > 0) return dispatch(() => submitPriorities(matches));
      setError('I couldn’t match that to a priority. Select one or more options above.');
      return false;
    }

    const choice = matchSpokenChoice(answer, question.chips ?? []);
    if (choice && !question.multi) {
      return dispatch(() => onChip(question, choice.value));
    }

    // 2. Check Cross-Vertical Routing (Aspirations / Meet University / Well-being / AI Readiness)
    const verticalMatch = detectCrossVerticalRoute(answer, profile);
    if (verticalMatch && !['student-name', 'parent-name', 'parent-relationship', 'details-form'].includes(question.step ?? '')) {
      return dispatch(() => {
        push({ role: 'user', text: answer });
        junoSays(450, {
          role: 'juno',
          text: verticalMatch.text,
          richCard: verticalMatch.richCard,
          step: 'vertical-routing',
          chips: [
            { label: verticalMatch.acceptLabel, value: `accept:${verticalMatch.benefitKey}` },
            { label: verticalMatch.declineLabel, value: `decline:${verticalMatch.benefitKey}` },
          ],
        });
      });
    }

    // 3. Post-discovery free-text intents
    if (question.step === 'colleges') {
      const lower = answer.toLowerCase();
      if (/\bcompare\b/.test(lower)) return dispatch(() => onCompareInline());
      if (/\beligib|academic|profile\b/.test(lower)) return dispatch(() => onCheckEligibility());
      if (/\bscholarship|loan|accommodation|housing|hostel\b/.test(lower)) return dispatch(() => onFundingPrompt());
      if (/\bconsult|book|advisor|adviser\b/.test(lower)) return dispatch(() => onConsultationPrompt());
      if (/\bapplication|apply|journey|sop\b/.test(lower)) return dispatch(() => onApplicationJourney());
    }

    if (question.step === 'location') {
      return dispatch(() => onLocation(answer));
    }
    if (question.step === 'course') {
      return dispatch(() => onCourse(answer));
    }
    if (question.input) {
      return dispatch(() => onInput(question, answer));
    }

    setError('Choose one of the options shown above, or ask about scholarships, eligibility, comparison, or career guidance.');
    return false;
  };

  const onViewDetails = (recs?: Recommendation[]) => {
    const colleges = (recs ?? []).map((r) => r.college);
    if (colleges.length === 0) return;
    onOpenDetails(colleges[0]);
  };

  const toggleSave = (id: string) =>
    setSaved((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const completedJourneySteps = getCompletedJourneySteps(profile) as string[];
  const notApplicableJourneySteps = getNotApplicableJourneySteps(profile) as string[];
  // The left panel shows the real next planning step. Inner steps
  // (specialisation, services) stay inside their parent row.
  const actualNextJourneyStep = getNextJourneyStep(profile);
  const nextJourneyStep =
    actualNextJourneyStep === 'programme-name' ? 'programme'
      : actualNextJourneyStep === 'destination-guide' ? 'destination'
      : JOURNEY_PROGRESS_STEPS.some((step) => step.key === actualNextJourneyStep)
        ? actualNextJourneyStep
        : JOURNEY_PROGRESS_STEPS.find((step) => !completedJourneySteps.includes(step.key))?.key ?? 'colleges';

  if (showCountryFit) {
    return (
      <CountryFitScreen
        profile={profile}
        priorities={countryFitPriorities}
        onPrioritiesChange={applyCountryPriorities}
        onExploreCountry={exploreCountryFromFit}
        onContinue={continueAfterCountryFit}
      />
    );
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_250px]">
      <BotFlowPanel
        completedSteps={completedJourneySteps}
        currentStep={nextJourneyStep}
        notApplicableSteps={notApplicableJourneySteps}
        editableSteps={FLOW_STEP_FIELDS}
        onEditStep={editFlowStep}
      />

      <div className="flex min-w-0 flex-col gap-4">
      {(profile.destination || messages.length > 1) && (
        <div className="flex justify-end gap-2">
          {profile.destination && (
            <button
              type="button"
              onClick={beginCorrection}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-neutral-500 hover:bg-white hover:text-indigo-600"
            >
              <Pencil className="size-3" aria-hidden="true" /> Change an answer
            </button>
          )}
          {messages.length > 1 && (
            <button
              type="button"
              onClick={resetChat}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-neutral-500 hover:bg-white hover:text-indigo-600"
            >
              <RotateCcw className="size-3" aria-hidden="true" /> Start over
            </button>
          )}
        </div>
      )}

      <VoiceAssistant
        latestMessage={currentQuestion ? { id: currentQuestion.id, text: currentQuestion.text } : null}
        onTranscript={(transcript) => submitAnswer(currentQuestion, transcript)}
      />

      {/* Chat */}
      <div
        ref={chatRef}
        className="smooth-scroll flex max-h-[600px] min-h-[360px] flex-col gap-5 overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-6"
      >
        {messages.map((m) => {
          const resultColleges = recommendationColleges(m);
          return (
          <div
            key={m.id}
            className={`flex gap-3 animate-rise ${m.role === 'user' ? 'flex-row-reverse' : ''}`}
          >
            <div
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-semibold ${
                m.role === 'juno'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-neutral-200 text-neutral-600'
              }`}
            >
              {m.role === 'juno' ? <Bot className="size-4" /> : 'You'}
            </div>
            <div className="flex max-w-[88%] flex-col gap-3">
              {m.text && (
                <div
                  className={`whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    m.role === 'juno'
                      ? 'rounded-tl-sm bg-indigo-50 text-neutral-800'
                      : 'rounded-tr-sm bg-neutral-100 text-neutral-800'
                  }`}
                >
                  {m.text}
                </div>
              )}

              {m.richCard && <RichCardView card={m.richCard} />}

              {m.attachment && (
                m.attachment.type.startsWith('image/') ? (
                  <img
                    src={m.attachment.url}
                    alt={`Preview of ${m.attachment.name}`}
                    className="max-h-80 max-w-full rounded-xl border border-neutral-200 object-contain"
                  />
                ) : (
                  <object
                    data={m.attachment.url}
                    type="application/pdf"
                    aria-label={`Preview of ${m.attachment.name}`}
                    className="h-72 w-full rounded-xl border border-neutral-200"
                  >
                    <a href={m.attachment.url} target="_blank" rel="noreferrer" className="text-sm text-indigo-600 underline">
                      Open {m.attachment.name}
                    </a>
                  </object>
                )
              )}

              {m.inlineForm === 'academic-profile' && currentQuestion?.id === m.id && (
                <AcademicProfileForm
                  profile={profile}
                  onSubmit={onSubmitAcademicProfile}
                  onCancel={() => {
                    push({ role: 'user', text: 'Skip detailed academic check' });
                    junoSays(350, {
                      role: 'juno',
                      text: 'No problem — you can explore scholarships, compare universities, or book a free consultation anytime.',
                      step: 'colleges',
                    });
                  }}
                />
              )}

              {(m.inlineForm === 'consultation-abroad' || m.inlineForm === 'consultation-india') &&
                currentQuestion?.id === m.id && (
                <ConsultationBookingForm
                  type={m.inlineForm === 'consultation-abroad' ? 'study-abroad' : 'indian-admissions'}
                  profile={profile}
                  onSubmit={onSubmitConsultation}
                  onCancel={() => onConsultationChoice('explore')}
                />
              )}

              {m.chips && (
                <div className="flex flex-col gap-2">
                  <div
                    className={
                      m.step === 'specialization' &&
                      (m.chips?.length ?? 0) === 2 &&
                      m.chips?.some((chip) => chip.label === 'Not Sure Yet') &&
                      m.chips?.some((chip) => chip.label === 'Keep it open')
                        ? 'flex flex-col gap-2'
                        : 'flex flex-wrap gap-2'
                    }
                  >
                    {m.chips.map((c) => {
                      const active =
                        m.multi &&
                        (m.step === 'location'
                          ? selectedLocations.includes(c.value)
                          : m.step === 'profile-fit-priorities'
                            ? selectedPriorities.includes(c.value)
                            : profile.services.includes(c.value));
                      return (
                        <button
                          key={c.value}
                          onClick={() => onChip(m, c.value)}
                          disabled={currentQuestion?.id !== m.id}
                          className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            active
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-neutral-300 bg-white text-neutral-700 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-600'
                          }`}
                        >
                          {active && <CheckCircle2 className="size-3" />}
                          <span>{c.label}</span>
                          {c.hint && (
                            <span
                              className={`text-[10px] ${active ? 'text-indigo-100' : 'text-neutral-400'}`}
                            >
                              ({c.hint})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {m.multi && (
                    <button
                      onClick={() => onConfirmMulti(m)}
                      disabled={
                        currentQuestion?.id !== m.id ||
                        (m.step === 'location' && countryLookupBlocked)
                      }
                      className="self-start rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {m.step === 'location'
                        ? selectedLocations.length > 0
                          ? `Continue (${selectedLocations.length} selected)`
                          : 'Continue'
                        : m.step === 'profile-fit-priorities'
                          ? selectedPriorities.length > 0
                            ? `Continue (${selectedPriorities.length} selected)`
                            : 'Continue'
                          : 'Continue'}
                    </button>
                  )}
                </div>
              )}

              {m.step === 'location' &&
                m.multi &&
                profile.destination !== 'India' &&
                countryLookupStatus === 'loading' && (
                  <div role="status" className="flex items-center gap-2 text-xs text-neutral-500">
                    <span className="size-3 animate-pulse rounded-full bg-indigo-400" />
                    Loading supported countries from MeetUniversity…
                  </div>
                )}

              {m.step === 'location' &&
                m.multi &&
                profile.destination !== 'India' &&
                (countryLookupStatus === 'error' || countryLookupStatus === 'empty') && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
                  >
                    <AlertTriangle className="size-4 shrink-0" />
                    <span className="flex-1">{countryLookupMessage}</span>
                    <button
                      type="button"
                      onClick={retryCountryLookup}
                      className="shrink-0 font-semibold underline"
                    >
                      Retry
                    </button>
                  </div>
                )}

              {m.input && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = (e.currentTarget.elements.namedItem('q') as HTMLInputElement).value;
                    if (v.trim()) submitAnswer(m, v.trim());
                  }}
                  className="flex items-center gap-2 rounded-2xl border border-neutral-300 bg-white p-2 focus-within:ring-2 focus-within:ring-indigo-300"
                >
                  {m.input.label && (
                    <label className="pl-1 text-xs font-medium text-neutral-500">
                      {m.input.label}
                    </label>
                  )}
                  <input
                    name="q"
                    type={m.input.type}
                    placeholder={m.input.placeholder}
                    disabled={currentQuestion?.id !== m.id}
                    className="flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-neutral-400"
                  />
                  <button
                    type="submit"
                    disabled={currentQuestion?.id !== m.id}
                    className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    <Send className="size-4" />
                  </button>
                </form>
              )}

              {/* Scorecard upload prompt */}
              {m.step === 'upload' && (
                <label className="flex w-fit cursor-pointer items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600">
                  <FileUp className="size-3.5" /> Choose scorecard file
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    className="hidden"
                    disabled={currentQuestion?.id !== m.id}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}

              {/* Scorecard review form */}
              {m.step === 'review' && scorecardReview && (
                <ScorecardReviewForm
                  initial={scorecardReview}
                  level={profile.level}
                  qualificationLabel={academicScoreLabel(profile)}
                  onConfirm={onConfirmScorecard}
                  onCancel={() => {
                    setScorecardReview(null);
                    const skipped = withProfileFitAnswer(
                      { ...profile, scorecardSkipped: true },
                      'academicScore',
                      'Prefer not to share',
                    );
                    setProfile(skipped);
                    junoSays(400, openingMessage(skipped, role, 'scorecard'));
                  }}
                />
              )}

              {loading && (
                <div className="flex items-center gap-2 text-xs text-neutral-400">
                  <span className="size-3 animate-pulse rounded-full bg-indigo-400" />
                  Juno is matching universities…
                </div>
              )}

              {isErrorVisibleForMessage(error, m.id, currentQuestion?.id ?? null) && (
                <p role="alert" className="text-xs text-rose-600">
                  {error}
                </p>
              )}

              {notice && (
                <div className="flex items-start gap-1.5 rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-700">
                  {notice.includes('failed') ? (
                    <AlertTriangle className="size-3.5 shrink-0" />
                  ) : (
                    <CheckCircle2 className="size-3.5 shrink-0" />
                  )}
                  <span>{notice}</span>
                </div>
              )}

              {/* University Shortlist Results */}
              {resultColleges.length > 0 && (
                <div className="space-y-3">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {resultColleges.map((c) => {
                      const rec = m.recommendations?.find((r) => r.college.id === c.id);
                      const displayName = displayUniversityName(c);
                      const listedProgramme = rec?.programmeEligibility?.[0]?.programmeName;
                      const programmeLabel = listedProgramme
                        || `${profile.level || c.levels[0] || 'Degree'} in ${profile.course || c.type}${profile.specialization ? ` (${profile.specialization})` : ''}`;
                      return (
                        <div
                          key={c.id}
                          className="rounded-xl border border-neutral-200 bg-white p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="truncate font-semibold leading-tight text-neutral-800">
                                {displayName}
                              </h3>
                              <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
                                <MapPin className="size-3" /> {c.city}, {c.country}
                              </p>
                              <p className="mt-1 text-xs font-medium text-indigo-700">
                                {programmeLabel}
                              </p>
                            </div>
                            <button
                              onClick={() => toggleSave(c.id)}
                              aria-label={saved.has(c.id) ? `Remove ${displayName} from shortlist` : `Save ${displayName} to shortlist`}
                              className={`rounded-full p-1.5 transition ${
                                saved.has(c.id)
                                  ? 'bg-rose-500 text-white'
                                  : 'bg-neutral-100 text-neutral-400 hover:bg-rose-100 hover:text-rose-500'
                              }`}
                            >
                              <Heart className="size-3.5" />
                            </button>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {rec && (
                              <>
                                <Badge
                                  tone={
                                    rec.eligibilityStatus === 'eligible'
                                      ? 'emerald'
                                      : rec.eligibilityStatus === 'does_not_meet_published_requirements'
                                        ? 'amber'
                                        : 'neutral'
                                  }
                                >
                                  {rec.eligibilityStatus === 'eligible'
                                    ? 'Eligible (published criteria)'
                                    : rec.eligibilityStatus === 'potentially_eligible'
                                      ? 'Potentially eligible'
                                      : rec.eligibilityStatus === 'does_not_meet_published_requirements'
                                        ? 'Does not meet published requirements'
                                        : 'Missing eligibility information'}
                                </Badge>
                                <Badge tone={rec.budgetStatus === 'above_budget' ? 'amber' : 'neutral'}>
                                  {rec.budgetStatusLabel}
                                </Badge>
                              </>
                            )}
                          </div>

                          <dl className="mt-2.5 space-y-1 text-[11px] text-neutral-600">
                            <div className="flex items-center justify-between gap-2">
                              <dt className="flex items-center gap-1 text-neutral-400">
                                <Wallet className="size-3" /> Tuition
                              </dt>
                              <dd className="font-medium text-neutral-700">{formatFees(c)}</dd>
                            </div>
                            <div>
                              <dt className="inline text-neutral-400">Eligibility: </dt>
                              <dd className="inline">{rec?.eligibilitySummary || INFORMATION_UNAVAILABLE}</dd>
                            </div>
                            <div>
                              <dt className="inline text-neutral-400">Living costs: </dt>
                              <dd className="inline">{INFORMATION_UNAVAILABLE}</dd>
                            </div>
                            <div>
                              <dt className="inline text-neutral-400">Deadlines: </dt>
                              <dd className="inline">{c.applicationDeadline || INFORMATION_UNAVAILABLE}</dd>
                            </div>
                            <div>
                              <dt className="inline text-neutral-400">Data: </dt>
                              <dd className="inline">{rec ? `${rec.dataSource} · updated ${rec.lastUpdated}` : c.source}</dd>
                            </div>
                          </dl>

                          <div className="mt-2.5 flex items-center justify-between border-t border-neutral-100 pt-2 text-xs">
                            {rec && rec.reasons.length > 0 ? (
                              <span className="truncate text-[11px] text-neutral-500">{rec.reasons[0]}</span>
                            ) : (
                              <span />
                            )}
                            <span className="flex shrink-0 items-center gap-2">
                              {c.sourceUrl && c.sourceUrl !== '#' && (
                                <a
                                  href={c.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-medium text-indigo-600 hover:underline"
                                >
                                  Official page <ArrowUpRight className="inline size-3" />
                                </a>
                              )}
                              <button
                                onClick={() => onOpenDetails(c)}
                                className="font-medium text-indigo-600 hover:underline"
                              >
                                View details
                              </button>
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {m.showActions === 'details' && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => onViewDetails(m.recommendations)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <ArrowUpRight className="size-3.5" /> View University Details
                      </button>
                      <button
                        onClick={() => onCompareInline(m.recommendations)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <GitCompare className="size-3.5" /> Compare Universities
                      </button>
                      <button
                        onClick={onCheckEligibility}
                        className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <ShieldCheck className="size-3.5" /> Check My Eligibility
                      </button>
                      <button
                        onClick={onFundingPrompt}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <Sparkles className="size-3.5" /> Explore Scholarships
                      </button>
                      <button
                        onClick={onConsultationPrompt}
                        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <CalendarClock className="size-3.5" /> Book Free Consultation
                      </button>
                      <button
                        onClick={onApplicationJourney}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <CheckCircle2 className="size-3.5" /> Application Journey
                      </button>
                      <button
                        onClick={downloadPersonalizedPdf}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <FileText className="size-3.5" /> Download PDF
                      </button>
                      <button
                        onClick={emailCsvReport}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <Mail className="size-3.5" /> Email CSV
                      </button>
                      <button
                        onClick={sharePdfOnWhatsApp}
                        className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3.5 py-1.5 text-xs font-medium text-neutral-600 hover:border-indigo-400 hover:text-indigo-600"
                      >
                        <ArrowUpRight className="size-3.5" /> WhatsApp PDF
                      </button>
                      {mode === 'guest' && !existingAccount && (
                        <button
                          onClick={onShowDetailsStep}
                          className="inline-flex items-center gap-1.5 rounded-full border border-indigo-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
                        >
                          <Sparkles className="size-3.5" /> Save my plan & Dashboard
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {m.showActions === 'retry' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => runRecommendations(profile)}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <RotateCcw className="size-3.5" /> Retry university search
                  </button>
                </div>
              )}
            </div>
          </div>
          );
        })}

        {typing && (
          <div className="flex gap-3">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-indigo-600 text-white">
              <Bot className="size-4" />
            </div>
            <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-indigo-50 px-4 py-3.5">
              {[0, 1, 2].map((d) => (
                <span
                  key={d}
                  className="size-2 animate-pulse-dot rounded-full bg-indigo-400"
                  style={{ animationDelay: `${d * 150}ms` }}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {currentQuestion && !currentQuestion.input && currentQuestion.step !== 'upload' &&
        currentQuestion.step !== 'review' && !currentQuestion.inlineForm && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const input = form.elements.namedItem('answer') as HTMLInputElement;
              if (submitAnswer(currentQuestion, input.value)) form.reset();
            }}
            className="flex items-center gap-2 rounded-2xl border border-neutral-200 bg-white p-2 shadow-sm focus-within:ring-2 focus-within:ring-indigo-300"
          >
            <label htmlFor="chat-answer" className="sr-only">Type your answer to Juno</label>
            <input
              id="chat-answer"
              name="answer"
              type="text"
              autoComplete="off"
              placeholder={
                currentQuestion.step === 'colleges'
                  ? 'Ask Juno to compare universities, check eligibility, explore scholarships, or career guidance…'
                  : 'Type an answer, ask a question, or choose an option above…'
              }
              className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-neutral-400"
            />
            <button
              type="submit"
              aria-label="Send answer"
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Send className="size-4" aria-hidden="true" />
            </button>
          </form>
        )}

        {/* Download or email the whole conversation as a PDF */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs text-neutral-500">
              <FileText className="size-4 text-indigo-600" aria-hidden="true" />
              Conversation PDF
            </span>
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={downloadChatPdf}
                className="rounded-full border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:border-indigo-400 hover:text-indigo-600"
              >
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  setShareOpen((open) => !open);
                  setShareError('');
                }}
                className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                Email PDF
              </button>
            </span>
          </div>
          {shareOpen && (
            <form onSubmit={emailChatPdf} className="mt-2 flex flex-col gap-2 sm:flex-row">
              <label htmlFor="chat-pdf-email" className="sr-only">Email address</label>
              <input
                id="chat-pdf-email"
                type="email"
                required
                value={shareEmail}
                onChange={(event) => setShareEmail(event.target.value)}
                placeholder="you@example.com"
                className="min-w-0 flex-1 rounded-xl border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="submit"
                disabled={shareBusy}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {shareBusy ? 'Sending…' : 'Send PDF'}
              </button>
            </form>
          )}
          {shareError && <p role="alert" className="mt-2 text-xs text-rose-600">{shareError}</p>}
          {shareStatus && <p role="status" className="mt-2 text-xs text-emerald-700">{shareStatus}</p>}
          <p className="mt-2 text-[11px] text-neutral-400">
            The PDF downloads to this device and goes to the email you enter.
          </p>
        </div>
      </div>

      <ActivityHistoryPanel threads={threads} activeId={activeThreadId} onResume={resumeThread} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Scorecard review form
// ---------------------------------------------------------------------------
function ScorecardReviewForm({
  initial,
  onConfirm,
  onCancel,
  level,
  qualificationLabel,
}: {
  initial: ScorecardExtraction;
  onConfirm: (fields: ScorecardExtraction) => void;
  onCancel: () => void;
  level?: string;
  qualificationLabel: string;
}) {
  const [fields, setFields] = useState<ScorecardExtraction>(initial);
  const set = (key: keyof ScorecardExtraction, value: string) =>
    setFields((f) => ({ ...f, [key]: value }));
  const yearLabel =
    qualificationLabel === 'Class 12'
      ? 'Class 12 passing year'
      : qualificationLabel === "Bachelor's degree"
        ? 'Graduation / expected year'
        : qualificationLabel === "Master's degree"
          ? 'Completion / expected year'
          : 'Passing year';

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        <Home className="size-4 text-indigo-600" />
        <h4 className="text-sm font-semibold">Review your {qualificationLabel.toLowerCase()} details</h4>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Student name">
          <input
            value={fields.studentName}
            onChange={(e) => set('studentName', e.target.value)}
            placeholder="e.g. Rahul Sharma"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </Field>
        <Field label="Examination / board">
          <input
            value={fields.examName}
            onChange={(e) => set('examName', e.target.value)}
            placeholder={examPlaceholder(level)}
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </Field>
        <Field label={`${qualificationLabel} percentage (%)`}>
          <input
            type="number"
            value={fields.marks === '' ? '' : String(fields.marks)}
            onChange={(e) =>
              set('marks', e.target.value === '' ? '' : String(Number(e.target.value)))
            }
            placeholder="e.g. 92"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </Field>
        <Field label={yearLabel}>
          <input
            value={fields.passingYear}
            onChange={(e) => set('passingYear', e.target.value)}
            placeholder="e.g. 2024"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </Field>
        <Field label="Entrance exam score (optional)">
          <input
            type="number"
            value={fields.entranceScore === '' ? '' : String(fields.entranceScore)}
            onChange={(e) =>
              set('entranceScore', e.target.value === '' ? '' : String(Number(e.target.value)))
            }
            placeholder="e.g. 99"
            className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-indigo-300"
          />
        </Field>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          onClick={() => onConfirm(fields)}
          className="rounded-full bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          Confirm & continue
        </button>
        <button
          onClick={onCancel}
          className="rounded-full border border-neutral-300 px-4 py-1.5 text-xs font-medium text-neutral-500 hover:border-indigo-400 hover:text-indigo-600"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-neutral-500">{label}</span>
      {children}
    </label>
  );
}
