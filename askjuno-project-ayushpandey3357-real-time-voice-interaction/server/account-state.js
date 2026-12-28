const PROFILE_FIELDS = new Set([
  'destination', 'destinationRoute', 'location', 'budgetSkipped',
  'specialization', 'specializationSkipped', 'academicQualification',
  'qualificationSkipped', 'careerInterest', 'careerInterestSkipped',
  'parentName', 'parentRelationship', 'level', 'programmeName', 'course', 'budget',
  'budgetCurrency', 'budgetInput', 'budgetMode', 'totalBudget', 'hostelBudget', 'needsScholarship',
  'preferredCountries', 'preferredIntake', 'totalBudgetSkipped', 'scholarshipAnswered',
  'marks', 'marksUploaded', 'scorecardSkipped', 'extractedMarks',
  'marksVerified', 'accommodation', 'accommodationSkipped', 'examName', 'passingYear',
  'entranceScore', 'studentName', 'studentEmail', 'phone', 'services',
  'servicesCompleted', 'profileFitAnswers', 'countryPriorities',
  'unlockedBenefits', 'interestEvaluationCompleted', 'profileEvaluationRequested',
  'academicDetails', 'onboardingAnswers', 'consultationBooking',
]);

const EMPTY_STATE = {
  version: 1,
  role: 'student',
  profile: {},
  savedCollegeIds: [],
  comparedCollegeIds: [],
  recommendationIds: [],
  conversation: [],
  reportHistory: [],
  documentMetadata: [],
};

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanString(value, maxLength = 1000) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function cleanIds(value, limit = 200) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 120))].slice(-limit);
}

function cleanProfile(value) {
  if (!isRecord(value)) return {};
  const profile = {};
  for (const [key, field] of Object.entries(value)) {
    if (!PROFILE_FIELDS.has(key)) continue;
    if (key === 'services' || key === 'unlockedBenefits' || key === 'countryPriorities' || key === 'preferredCountries') {
      profile[key] = Array.isArray(field)
        ? field.filter((item) => typeof item === 'string').slice(0, 30)
        : [];
    } else if (key === 'profileFitAnswers' && isRecord(field)) {
      profile.profileFitAnswers = Object.fromEntries(
        Object.entries(field)
          .filter(([name, answer]) => ['qualification', 'academicScore', 'workExperience', 'priorities', 'englishProficiency'].includes(name) && typeof answer === 'string')
          .map(([name, answer]) => [name, cleanString(answer, 500)]),
      );
    } else if (key === 'onboardingAnswers' && isRecord(field)) {
      profile.onboardingAnswers = Object.fromEntries(
        Object.entries(field)
          .filter(([name, answer]) => /^[a-zA-Z0-9_-]{1,60}$/.test(name) && typeof answer === 'string')
          .slice(0, 80)
          .map(([name, answer]) => [name, cleanString(answer, 500)]),
      );
    } else if (key === 'academicDetails' && isRecord(field)) {
      const allowed = [
        'qualification', 'degreeName', 'graduationStatus', 'graduationYear', 'universityBoard',
        'percentageOrCgpa', 'specialization', 'class10Board', 'class10PassingYear', 'class10Percentage',
        'bachelorDegreeName', 'bachelorInstitution', 'bachelorGraduationYear', 'bachelorPercentage',
        'backlogs', 'englishTestScore', 'gmatGreScore', 'workExperience',
        'class12Board', 'class12Year', 'class12Stream', 'class12Percentage', 'class12Subjects',
        'class12SubjectMarks', 'relevantSubjects', 'englishTest', 'englishScore', 'entranceExam',
        'entranceExamName', 'entranceExamScore', 'greGmatStatus', 'projectsInternshipsResearch',
        'experienceDetails', 'diplomaInstitution', 'diplomaYear', 'diplomaSpecialisation',
        'diplomaPercentage', 'mbaWorkExperience', 'mbaCurrentRole', 'mbaLeadership',
        'mbaLeadershipDetails', 'masterDegree', 'masterField', 'masterUniversity', 'masterStatus',
        'masterYear', 'masterPercentage', 'researchInterests', 'researchExperience',
        'researchProjects', 'publications', 'proposedResearchArea', 'supervisorPreferences',
      ];
      profile.academicDetails = Object.fromEntries(
        Object.entries(field)
          .filter(([name, val]) => allowed.includes(name) && typeof val === 'string')
          .map(([name, val]) => [name, cleanString(val, 400)]),
      );
    } else if (key === 'consultationBooking' && isRecord(field)) {
      const allowed = ['type', 'name', 'phone', 'email', 'preferredTime', 'destinationCourse', 'submittedAt'];
      const cleaned = Object.fromEntries(
        Object.entries(field)
          .filter(([name, val]) => allowed.includes(name) && typeof val === 'string')
          .map(([name, val]) => [name, cleanString(val, 300)]),
      );
      if (typeof field.consent === 'boolean') cleaned.consent = field.consent;
      profile.consultationBooking = cleaned;
    } else if (typeof field === 'string') {
      profile[key] = cleanString(field);
    } else if (typeof field === 'number' && Number.isFinite(field)) {
      profile[key] = field;
    } else if (typeof field === 'boolean' || field === null) {
      profile[key] = field;
    }
  }
  return profile;
}

function cleanConversation(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(-400).flatMap((message) => {
    if (!isRecord(message) || !['juno', 'user'].includes(message.role) || typeof message.text !== 'string') return [];
    const entry = {
      id: Number.isSafeInteger(message.id) ? message.id : 0,
      role: message.role,
      text: cleanString(message.text, 8000),
    };
    if (typeof message.step === 'string') entry.step = cleanString(message.step, 100);
    if (typeof message.multi === 'boolean') entry.multi = message.multi;
    if (Array.isArray(message.chips)) {
      entry.chips = message.chips.slice(0, 20).flatMap((chip) =>
        isRecord(chip) && typeof chip.label === 'string' && typeof chip.value === 'string'
          ? [{ label: cleanString(chip.label, 200), value: cleanString(chip.value, 500), ...(typeof chip.hint === 'string' ? { hint: cleanString(chip.hint, 500) } : {}) }]
          : [],
      );
    }
    if (isRecord(message.input) && ['text', 'number'].includes(message.input.type)) {
      entry.input = {
        type: message.input.type,
        placeholder: cleanString(message.input.placeholder, 500),
        submitLabel: cleanString(message.input.submitLabel, 100),
        ...(typeof message.input.label === 'string' ? { label: cleanString(message.input.label, 100) } : {}),
      };
    }
    if (isRecord(message.attachment) && typeof message.attachment.name === 'string') {
      entry.attachment = {
        name: cleanString(message.attachment.name, 240),
        type: cleanString(message.attachment.type, 120),
      };
    }
    if (Array.isArray(message.recommendations)) {
      entry.recommendations = message.recommendations.slice(0, 20).filter((item) =>
        isRecord(item) && isRecord(item.college) && typeof item.college.id === 'string' && typeof item.college.name === 'string',
      );
    }
    if (isRecord(message.richCard) && typeof message.richCard.kind === 'string' && typeof message.richCard.title === 'string') {
      entry.richCard = {
        kind: cleanString(message.richCard.kind, 60),
        title: cleanString(message.richCard.title, 200),
        ...(typeof message.richCard.subtitle === 'string' ? { subtitle: cleanString(message.richCard.subtitle, 500) } : {}),
        ...(Array.isArray(message.richCard.items) ? {
          items: message.richCard.items.slice(0, 20).flatMap((it) =>
            isRecord(it) && typeof it.label === 'string' && typeof it.value === 'string'
              ? [{ label: cleanString(it.label, 120), value: cleanString(it.value, 500), ...(typeof it.note === 'string' ? { note: cleanString(it.note, 300) } : {}) }]
              : [],
          ),
        } : {}),
        ...(Array.isArray(message.richCard.bullets) ? {
          bullets: message.richCard.bullets.slice(0, 20).filter((b) => typeof b === 'string').map((b) => cleanString(b, 500)),
        } : {}),
        ...(isRecord(message.richCard.table) && Array.isArray(message.richCard.table.headers) && Array.isArray(message.richCard.table.rows) ? {
          table: {
            headers: message.richCard.table.headers.slice(0, 10).filter((h) => typeof h === 'string').map((h) => cleanString(h, 120)),
            rows: message.richCard.table.rows.slice(0, 20).filter((r) => Array.isArray(r)).map((r) =>
              r.slice(0, 10).map((cell) => cleanString(String(cell ?? ''), 300)),
            ),
          },
        } : {}),
        ...(typeof message.richCard.note === 'string' ? { note: cleanString(message.richCard.note, 500) } : {}),
      };
    }
    if (typeof message.inlineForm === 'string' && ['academic-profile', 'consultation-abroad', 'consultation-india'].includes(message.inlineForm)) {
      entry.inlineForm = message.inlineForm;
    }
    return [entry];
  });
}

function cleanReports(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(-5).flatMap((report) =>
    isRecord(report) &&
    typeof report.id === 'string' &&
    ['student', 'parent'].includes(report.role) &&
    ['pdf', 'csv'].includes(report.format) &&
    typeof report.filename === 'string' &&
    typeof report.content === 'string' &&
    typeof report.createdAt === 'string'
      ? [{
          id: cleanString(report.id, 160),
          role: report.role,
          format: report.format,
          filename: cleanString(report.filename, 240),
          content: report.content.slice(0, 500_000),
          createdAt: cleanString(report.createdAt, 64),
        }]
      : [],
  );
}

function cleanDocumentMetadata(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(-100).flatMap((document) =>
    isRecord(document) && typeof document.name === 'string' && typeof document.type === 'string'
      ? [{
          name: cleanString(document.name, 240),
          type: cleanString(document.type, 120),
          createdAt: cleanString(document.createdAt, 64),
        }]
      : [],
  );
}

export function normalizeAccountState(value, fallbackRole = 'student') {
  const source = isRecord(value) ? value : {};
  return {
    version: 1,
    role: source.role === 'parent' || source.role === 'student'
      ? source.role
      : fallbackRole === 'parent' ? 'parent' : 'student',
    profile: cleanProfile(source.profile),
    savedCollegeIds: cleanIds(source.savedCollegeIds),
    comparedCollegeIds: cleanIds(source.comparedCollegeIds, 3),
    recommendationIds: cleanIds(source.recommendationIds, 100),
    conversation: cleanConversation(source.conversation),
    reportHistory: cleanReports(source.reportHistory),
    documentMetadata: cleanDocumentMetadata(source.documentMetadata),
  };
}

export function mergeAccountState(existing, incoming) {
  const current = normalizeAccountState(existing);
  const guest = normalizeAccountState(incoming);
  const profile = { ...current.profile };
  for (const [key, value] of Object.entries(guest.profile)) {
    const existingValue = profile[key];
    if (existingValue == null || existingValue === '') profile[key] = value;
  }
  if (Array.isArray(current.profile.services) || Array.isArray(guest.profile.services)) {
    profile.services = [...new Set([...(current.profile.services || []), ...(guest.profile.services || [])])];
  }
  if (Array.isArray(current.profile.unlockedBenefits) || Array.isArray(guest.profile.unlockedBenefits)) {
    profile.unlockedBenefits = [...new Set([...(current.profile.unlockedBenefits || []), ...(guest.profile.unlockedBenefits || [])])];
  }
  if (Array.isArray(current.profile.countryPriorities) || Array.isArray(guest.profile.countryPriorities)) {
    profile.countryPriorities = [...new Set([...(current.profile.countryPriorities || []), ...(guest.profile.countryPriorities || [])])].slice(0, 30);
  }
  if (isRecord(guest.profile.profileFitAnswers)) {
    profile.profileFitAnswers = {
      ...(isRecord(current.profile.profileFitAnswers) ? current.profile.profileFitAnswers : {}),
      ...Object.fromEntries(Object.entries(guest.profile.profileFitAnswers).filter(([key, value]) =>
        !current.profile.profileFitAnswers?.[key] && value,
      )),
    };
  }
  for (const key of ['onboardingAnswers', 'academicDetails']) {
    if (!isRecord(guest.profile[key])) continue;
    profile[key] = {
      ...(isRecord(current.profile[key]) ? current.profile[key] : {}),
      ...Object.fromEntries(Object.entries(guest.profile[key]).filter(([name, value]) =>
        !current.profile[key]?.[name] && value,
      )),
    };
  }
  const conversation = [];
  const seenMessages = new Set();
  for (const message of [...current.conversation, ...guest.conversation]) {
    const key = `${message.role}:${message.id}:${message.text}`;
    if (!seenMessages.has(key)) {
      seenMessages.add(key);
      conversation.push(message);
    }
  }
  const reports = new Map([...current.reportHistory, ...guest.reportHistory].map((report) => [report.id, report]));
  const documents = new Map([...current.documentMetadata, ...guest.documentMetadata].map((document) =>
    [`${document.name}:${document.createdAt}`, document],
  ));
  return normalizeAccountState({
    ...current,
    profile,
    savedCollegeIds: [...current.savedCollegeIds, ...guest.savedCollegeIds],
    comparedCollegeIds: [...current.comparedCollegeIds, ...guest.comparedCollegeIds],
    recommendationIds: [...current.recommendationIds, ...guest.recommendationIds],
    conversation: conversation.slice(-400),
    reportHistory: [...reports.values()].slice(-5),
    documentMetadata: [...documents.values()].slice(-100),
  }, current.role);
}

export function defaultAccountState(role = 'student') {
  return normalizeAccountState(EMPTY_STATE, role);
}
