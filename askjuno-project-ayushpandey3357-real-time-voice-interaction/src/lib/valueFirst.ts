import { INDIA_REGIONS, LOANS, SERVICES, displayUniversityName, formatFees } from '../data.ts';
import {
  academicRoute,
  academicScoreLabel,
  academicStage,
  isPostgraduateLevel,
  parseAcademicScore,
} from './academicLevel.ts';
import {
  ABROAD_COST_FALLBACK,
  DESTINATION_COSTS,
  costFloorForProfile,
  countryKeyFromLocation,
  formatLakhRange,
} from './destinationCost.ts';
import type {
  College,
  ConversationRichCard,
  DestinationRoute,
  ProfileFitAnswers,
  Recommendation,
  Scholarship,
  StudentProfile,
} from '../types';

const INDIA_REGION_BY_LOWER = new Map(
  INDIA_REGIONS.map((region) => [region.toLowerCase(), region] as const),
);

type ParsedLocationEntry =
  | { kind: 'region'; value: string; label: string }
  | { kind: 'other'; value: string; label: string };

function splitLocationEntries(location?: string): string[] {
  return (location ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseLocationEntry(entry: string): ParsedLocationEntry {
  const trimmed = entry.trim();
  const withoutIndiaPrefix = trimmed.replace(/^india\s*(?:·|-|–)\s*/i, '');
  const region = INDIA_REGION_BY_LOWER.get(withoutIndiaPrefix.toLowerCase());
  if (region) {
    return { kind: 'region', value: region, label: `India · ${region}` };
  }
  return { kind: 'other', value: trimmed, label: trimmed };
}

/**
 * Display-only formatter for the chat location answer. Stored values keep the
 * existing comma-separated format; this adds the "India ·" context to Indian
 * regions so "West" is never shown as an international country.
 */
export function formatLocationDisplay(location?: string): string {
  const entries = splitLocationEntries(location).map(parseLocationEntry);
  if (entries.length === 0) return '';
  const abroad = entries.filter((entry) => entry.kind === 'other').map((entry) => entry.label);
  const regions = Array.from(
    new Set(entries.filter((entry) => entry.kind === 'region').map((entry) => entry.value)),
  );
  const parts: string[] = [];
  if (abroad.length > 0) parts.push(abroad.join(', '));
  if (regions.length > 0) parts.push(`India · ${regions.join(', ')}`);
  return parts.join(' + ');
}

/** True when the selection has at least one entry that is not an Indian region. */
export function hasAbroadSelection(location?: string): boolean {
  return splitLocationEntries(location).some((entry) => parseLocationEntry(entry).kind === 'other');
}

/** True when the selection includes at least one Indian region. */
export function hasIndiaRegionSelection(location?: string): boolean {
  return splitLocationEntries(location).some((entry) => parseLocationEntry(entry).kind === 'region');
}

/** First non-region (international) entry in the selection, if any. */
export function primaryAbroadLocation(location?: string): string {
  const entry = splitLocationEntries(location)
    .map(parseLocationEntry)
    .find((item) => item.kind === 'other');
  return entry?.value ?? '';
}

/** Keep the stored location format unchanged, e.g. "USA, India · West" -> "USA, West". */
export function normalizeLocationStorage(location: string): string {
  return splitLocationEntries(location)
    .map((entry) => parseLocationEntry(entry).value)
    .join(', ');
}

export const EMPTY_PROFILE_FIT_ANSWERS: ProfileFitAnswers = {
  qualification: '',
  academicScore: '',
  workExperience: '',
  priorities: '',
  englishProficiency: '',
};

export const PROFILE_FIT_QUESTIONS = [
  { id: 'qualification', label: 'Highest qualification' },
  { id: 'academicScore', label: 'Academic score or exam details' },
  { id: 'workExperience', label: 'Work experience' },
  { id: 'priorities', label: 'Study priorities' },
  { id: 'englishProficiency', label: 'English proficiency' },
] as const satisfies readonly { id: keyof ProfileFitAnswers; label: string }[];

export type ProfileFitResult = {
  answered: number;
  specific: number;
  total: 5;
  label: string;
};

const COUNTRY_HIGHLIGHTS: Record<string, { summary: string; bullets: string[] }> = {
  australia: {
    summary: 'Australia is a popular destination for international students, particularly for its:',
    bullets: [
      'Globally recognised universities',
      'Industry-oriented programmes',
      'Multicultural student environment',
      'Post-study work opportunities, subject to current visa rules',
      'Strong options in business, IT, engineering and healthcare',
    ],
  },
  usa: {
    summary: 'The USA offers broad flexibility and research depth across institutions:',
    bullets: [
      'Wide range of universities, research labs and interdisciplinary specialisations',
      'Strong STEM, business (MBA) and technology ecosystems',
      'Flexible curriculum structures and assistantship/scholarship avenues',
      'Optional Practical Training (OPT) pathways, subject to current visa rules',
    ],
  },
  uk: {
    summary: 'The UK is known for focused degrees and shorter postgraduate timelines:',
    bullets: [
      '1-year taught Master’s and MBA programmes at many universities, lowering living time',
      'Globally recognised Russell Group and specialist business/design institutions',
      'Graduate Route post-study work opportunities, subject to current visa rules',
      'Strong finance, consulting, law, arts and technology clusters',
    ],
  },
  canada: {
    summary: 'Canada combines co-op work integration with an established international community:',
    bullets: [
      'Diverse programmes with co-op and internship terms built into degrees',
      'Established Indian and international student community across major cities',
      'Post-graduation work permit pathways, subject to current study-permit rules',
      'Strong options in computer science, engineering, healthcare and business',
    ],
  },
  germany: {
    summary: 'Germany stands out for engineering strength and low public-university tuition:',
    bullets: [
      'Public university options with low or no semester tuition in many states',
      'Strong engineering, automotive, robotics, AI and applied-sciences ecosystem',
      'Growing selection of English-taught Master’s and MBA programmes',
      '18-month job-seeker period after graduation, subject to current visa rules',
    ],
  },
  ireland: {
    summary: 'Ireland pairs 1-year Master’s degrees with a major European tech and pharma hub:',
    bullets: [
      'European headquarters for leading global technology, fintech and pharma firms',
      '1-year Master’s and MBA options in English-speaking EU universities',
      'Third Level Graduate Programme stay-back options, subject to current visa rules',
      'Strong fit for computer science, data analytics, business and biotech',
    ],
  },
  'new zealand': {
    summary: 'New Zealand offers a supportive, student-oriented learning environment:',
    bullets: [
      'Smaller class sizes and student-oriented teaching across all 8 public universities',
      'Post-study work visa pathways, subject to current immigration rules',
      'Strong programmes in business, IT, engineering, environmental and health sciences',
      'High quality of life and safe, welcoming campus communities',
    ],
  },
};

const COUNTRY_NOTES: Record<string, string> = {
  usa: 'For the USA, institution types, course structures, and costs vary widely. Compare the exact programme and international-student fee pages; this demo has no live admissions or visa-policy check.',
  uk: 'For the UK, compare the exact course duration and total fee for each programme rather than assuming they are the same across providers. Current entry and visa rules are not checked here.',
  australia: 'For Australia, check each institution’s course fees and the current government visa guidance directly; course availability and requirements can change.',
  canada: 'For Canada, compare the institution, province, programme, and current official study-permit guidance. This sample catalogue does not verify eligibility or current policy.',
  singapore: 'For Singapore, compare the specific programme and institution because options and entry requirements differ. Current fees and visa rules are not checked here.',
  switzerland: 'For Switzerland, verify the programme’s language of instruction, region, fees, and entry requirements with the institution; these vary.',
  germany: 'For Germany, check whether the specific programme is taught in English or German and verify tuition and living costs with official sources.',
  ireland: 'For Ireland, compare the 1-year Master’s structure, tuition, and Dublin vs regional living costs directly on university portals.',
  'new zealand': 'For New Zealand, review programme intake dates (February/July) and current Immigration New Zealand guidance directly.',
};

const COUNTRY_COMPARISON_TABLE = {
  headers: ['Country', 'Why students consider it'],
  rows: [
    ['USA', 'Wide range of universities, research and specialisations'],
    ['UK', "Shorter master's programmes at many universities"],
    ['Germany', 'Public university options and strong engineering ecosystem'],
    ['Ireland', 'Technology and business ecosystem'],
    ['Canada', 'Diverse programmes and established international student community'],
    ['New Zealand', 'Smaller, student-oriented education environment'],
  ],
};

const COURSE_NOTES: Record<string, string> = {
  Engineering: 'Engineering can branch into areas such as civil, electrical, mechanical, or environmental systems. Compare accreditation, lab access, and entry requirements for the exact programme.',
  'Computer Science': 'Computer Science can include software, data and AI, cybersecurity, or systems. Course outlines help distinguish theory, applied projects, and specialist tracks.',
  Management: 'Management programmes may focus on finance, marketing, analytics, or operations. Compare the course content and work-experience expectations before shortlisting.',
  Medical: 'Medical and health programmes have distinct clinical and licensing pathways. Confirm recognition, supervised practice, and local licensing rules with official bodies.',
  Arts: 'Arts and humanities programmes can span design, communication, history, languages, and social inquiry. Portfolios or writing samples may matter for some courses.',
  Commerce: 'Commerce can lead into accounting, finance, economics, or business analytics. Check whether a programme includes professional accreditation or practical placements.',
  Science: 'Science programmes may emphasize laboratory work, field study, or research. Compare facilities, project options, and any subject prerequisites.',
  Law: 'Law programmes and professional licensing are jurisdiction-specific. Check whether a course qualifies for the legal pathway you have in mind.',
  Other: 'A more specific subject or course name can make later comparisons more useful; you can also keep this open while exploring.',
};

const COURSE_RICH_DETAILS: Record<
  string,
  {
    specialisations: string;
    whatYouLearn: string;
    careerPathways: string;
    industries: string;
    topCountries: string;
  }
> = {
  Management: {
    specialisations: 'Finance, Marketing, Business Analytics, International Business, Human Resource Management, Entrepreneurship, General Management',
    whatYouLearn: 'Corporate finance, strategic management, data-driven decision making, organisational leadership, operations and global markets',
    careerPathways: 'Management Consultant, Product Manager, Investment Analyst, Business Operations Lead, Brand Strategist',
    industries: 'Consulting, Banking & FinTech, Technology, FMCG, E-commerce, Healthcare Management',
    topCountries: 'India (IIMs/XLRI), USA, UK, Australia, Canada, Ireland, Germany',
  },
  'Computer Science': {
    specialisations: 'Artificial Intelligence & Machine Learning, Data Science, Cybersecurity, Cloud & Distributed Systems, Software Engineering',
    whatYouLearn: 'Algorithms, systems architecture, machine learning models, cloud computing, databases and applied software projects',
    careerPathways: 'Software Engineer, ML/AI Engineer, Data Scientist, Cloud Architect, Security Analyst',
    industries: 'Software & SaaS, AI Research, FinTech, Semiconductors, E-commerce, Cybersecurity',
    topCountries: 'India (IITs/NITs/BITS), USA, Canada, Germany, UK, Ireland, Australia',
  },
  Engineering: {
    specialisations: 'Mechanical & Robotics, Electrical & VLSI, Civil & Sustainable Infrastructure, Aerospace, Chemical & Energy',
    whatYouLearn: 'Applied mathematics, engineering design, simulation labs, systems prototyping and industrial project management',
    careerPathways: 'Design Engineer, R&D Engineer, Systems Architect, Energy Analyst, Manufacturing Lead',
    industries: 'Automotive & EV, Aerospace, Semiconductors, Renewable Energy, Infrastructure, Manufacturing',
    topCountries: 'India (IITs/BITS/NITs), Germany, USA, UK, Australia, Canada, Switzerland',
  },
  Commerce: {
    specialisations: 'Accounting & Auditing, Corporate Finance, Economics, FinTech, Business Analytics',
    whatYouLearn: 'Financial reporting, valuation, taxation, econometrics, capital markets and quantitative business analysis',
    careerPathways: 'Financial Analyst, Chartered / Certified Accountant, Risk Manager, Economist, Treasury Specialist',
    industries: 'Investment Banking, Big 4 Advisory, Insurance, Corporate Finance, FinTech',
    topCountries: 'India, UK, Australia, Canada, Ireland, USA',
  },
  Medical: {
    specialisations: 'Clinical Medicine, Public Health (MPH), Health Informatics, Biotechnology, Allied Health Sciences',
    whatYouLearn: 'Clinical sciences, patient care protocols, epidemiology, biostatistics and health systems management',
    careerPathways: 'Clinician (subject to licensing), Public Health Specialist, Clinical Researcher, Healthcare Administrator',
    industries: 'Hospitals & Health Systems, Pharma & Biotech, Public Health Agencies, MedTech',
    topCountries: 'India (AIIMS/State Medical), UK, Australia, Ireland, New Zealand, USA',
  },
  Arts: {
    specialisations: 'Public Policy, Economics, Media & Communication, Design, Psychology, International Relations',
    whatYouLearn: 'Critical research, qualitative & quantitative inquiry, policy evaluation, visual/written communication and design thinking',
    careerPathways: 'Policy Analyst, UX Researcher, Journalist, Brand Strategist, Psychologist, Educator',
    industries: 'Media & Publishing, Policy Think Tanks, Technology (UX/Research), Education, Creative Agencies',
    topCountries: 'India (JNU/LSR), UK, USA, Ireland, Canada, Australia',
  },
  Science: {
    specialisations: 'Physics, Data & Applied Mathematics, Biotechnology, Environmental Science, Chemistry',
    whatYouLearn: 'Experimental methodology, laboratory analysis, statistical modelling, scientific computing and independent research',
    careerPathways: 'Research Scientist, Biotech Analyst, Quantitative Researcher, Environmental Consultant',
    industries: 'R&D Labs, Pharmaceuticals, CleanTech, Aerospace, Higher Education',
    topCountries: 'India, Germany, Switzerland, USA, UK, Canada, New Zealand',
  },
  Law: {
    specialisations: 'Corporate & Commercial Law, Intellectual Property, Tech & Privacy Law, International Arbitration',
    whatYouLearn: 'Constitutional principles, contract & corporate frameworks, legal writing, advocacy and cross-border regulation',
    careerPathways: 'Corporate Counsel, Legal Associate, Policy Adviser, Compliance & Privacy Officer',
    industries: 'Law Firms, Corporate Legal Teams, Tech Policy, International Organisations',
    topCountries: 'India (NLUs), UK, USA, Singapore, Australia',
  },
  Other: {
    specialisations: 'Interdisciplinary Studies, Liberal Arts, Hospitality, Sports Management, Supply Chain',
    whatYouLearn: 'Core domain foundations combined with cross-functional problem solving, communication and project electives',
    careerPathways: 'Programme Specialist, Operations Coordinator, Analyst, Entrepreneur',
    industries: 'Consulting, Services, Technology, Education, Global Trade',
    topCountries: 'India, USA, UK, Canada, Australia, Ireland, New Zealand',
  },
};

const RESOURCE_CHECKLISTS: Record<string, { title: string; items: string[] }> = {
  scholarship: {
    title: 'Scholarship search checklist',
    items: ['Check eligibility and renewal conditions on the official provider page.', 'Record the current deadline and required documents.', 'Confirm whether the award applies to tuition, living costs, or both.'],
  },
  loan: {
    title: 'Education-loan comparison checklist',
    items: ['Compare the effective interest rate, fees, and repayment schedule.', 'Ask about moratorium, co-applicant, and collateral requirements.', 'Use the in-app EMI estimate only as an example; confirm lender terms directly.'],
  },
  sop: {
    title: 'Statement-of-purpose outline',
    items: ['Explain the academic or career direction in your own words.', 'Connect specific course features to your goals.', 'Review accuracy and the institution’s current prompt and word limit.'],
  },
  ielts: {
    title: 'English-test planning checklist',
    items: ['Check which tests and minimum scores each target programme accepts.', 'Take a practice test using official preparation materials.', 'Plan a test date only after checking current availability and score validity.'],
  },
  internship: {
    title: 'Internship-search checklist',
    items: ['List relevant skills and project evidence for the roles you want.', 'Verify the employer and role before sharing personal information or paying fees.', 'Treat opportunities as competitive; this checklist is not a placement promise.'],
  },
  lor: {
    title: 'Recommendation-letter checklist',
    items: ['Choose a referee who can describe relevant work or study examples.', 'Ask early and share the programme prompt and your current CV.', 'Follow the institution’s submission process and privacy rules.'],
  },
};

export function resolveProfileFitAnswers(profile: StudentProfile): ProfileFitAnswers {
  const saved: Partial<ProfileFitAnswers> = profile.profileFitAnswers ?? {};
  const answer = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const qualification = answer(saved.qualification) ||
    (profile.academicQualification ?? '').trim() ||
    (profile.academicDetails?.degreeName ?? '').trim() ||
    (profile.academicDetails?.qualification ?? '').trim() ||
    (profile.qualificationSkipped ? 'Prefer not to share' : '');
  const academicScore = answer(saved.academicScore) ||
    (profile.marks !== '' ? `${profile.marks}%` : '') ||
    (profile.academicDetails?.percentageOrCgpa ?? '').trim() ||
    (profile.scorecardSkipped ? 'Prefer not to share' : '') ||
    (profile.marksUploaded ? 'Scorecard shared; details not read in this demo' : '');
  return {
    qualification,
    academicScore,
    workExperience: answer(saved.workExperience),
    priorities: answer(saved.priorities),
    englishProficiency: answer(saved.englishProficiency),
  };
}

export function withProfileFitAnswer(
  profile: StudentProfile,
  question: keyof ProfileFitAnswers,
  answer: string,
): StudentProfile {
  return {
    ...profile,
    profileFitAnswers: {
      ...resolveProfileFitAnswers(profile),
      [question]: answer.trim() || 'Prefer not to share',
    },
  };
}

export function evaluateProfileFit(answers: ProfileFitAnswers): ProfileFitResult | null {
  const values = PROFILE_FIT_QUESTIONS.map(({ id }) => answers[id].trim());
  if (values.some((value) => !value)) return null;

  const withheld = new Set([
    'prefer not to share',
    'not sure',
    'not yet tested',
    'not shared',
    'scorecard shared; details not read in this demo',
  ]);
  const specific = values.filter((value) => !withheld.has(value.toLowerCase())).length;
  return {
    answered: values.length,
    specific,
    total: 5,
    label: specific >= 4 ? 'Well-defined starting profile' : specific >= 2 ? 'Profile taking shape' : 'Early exploration',
  };
}

export function getCountryInsight(country: string): string {
  const abroadEntries = splitLocationEntries(country)
    .map(parseLocationEntry)
    .filter((entry) => entry.kind === 'other');
  const firstCountry = abroadEntries[0]?.value.toLowerCase() ?? '';
  const note = COUNTRY_NOTES[firstCountry] ??
    'For this destination, compare programme availability, language, total cost, and current official entry requirements. Ask Juno has no live country, admissions, or visa-policy data.';
  const sampleRange = sampleTuitionRange((college) =>
    abroadEntries.some((entry) => college.country.toLowerCase() === entry.value.toLowerCase())
  );
  return sampleRange
    ? `${note} The small sample catalogue lists ${sampleRange}; it is illustrative and not a representative or current country cost range.`
    : `${note} No live admissions or visa-policy check; costs are not a representative or current country cost range.`;
}

export function getDestinationContextPrompt(
  choice: 'India' | 'Abroad' | 'Both' | 'Not Sure',
  role: 'student' | 'parent' = 'student',
): {
  text: string;
  chips: { label: string; value: string }[];
  richCard?: ConversationRichCard;
} {
  const subject = role === 'parent' ? 'your student' : 'you';
  if (choice === 'Abroad') {
    // The student already chose Abroad — stay international here. Pitching
    // Indian universities now would undercut the choice they just made.
    return {
      text:
        `Good — studying abroad can mean specialised programmes, international faculty and post-study work routes.\n\n` +
        `Three things usually decide the outcome:\n` +
        `• All-in cost (tuition + living) and how ${subject} plans to fund it\n` +
        `• What the country asks for — grades, an English test, and sometimes GMAT/GRE or a portfolio\n` +
        `• Visa and post-study work rules, which differ by country and change often\n\n` +
        `I'll keep every university I show ${subject} outside India. Let's narrow the countries that fit ${role === 'parent' ? "your student's" : 'your'} course, budget and eligibility.`,
      chips: [{ label: 'Explore Abroad', value: 'Explore Abroad' }],
    };
  }
  if (choice === 'India') {
    return {
      text:
        `India offers a wide range of universities, from established institutions to specialised universities and emerging industry-focused programmes.\n\n` +
        `You can explore options based on:\n` +
        `• Course and specialisation\n` +
        `• University reputation\n` +
        `• Entrance requirements\n` +
        `• Fees and affordability\n` +
        `• Placement opportunities\n\n` +
        `You can also compare Indian universities with international alternatives before making a decision.\n` +
        `Would you like to explore Indian universities or compare them with international options?`,
      chips: [
        { label: 'Explore India', value: 'Explore India' },
        { label: 'Compare India vs Abroad', value: 'Compare India vs Abroad' },
      ],
    };
  }
  return {
    text:
      `That's a good starting point. Let's understand ${role === 'parent' ? "your student's" : 'your'} preferences first, and then we'll compare suitable options in India and abroad.\n\n` +
      `India can keep costs lower and stay closer to home, while studying abroad can add global exposure alongside currency, travel and visa planning. How would you like to proceed?`,
    chips: [
      { label: 'Compare India vs Abroad', value: 'Compare India and abroad' },
      { label: 'Explore Both — India and Abroad', value: 'Explore both' },
      { label: 'Help me choose', value: 'Help me choose' },
      { label: 'Focus on India', value: 'India' },
      { label: 'Focus on Abroad', value: 'Abroad' },
    ],
  };
}

export function buildCountryInsightPayload(countryRaw: string): {
  text: string;
  richCard: ConversationRichCard;
} {
  const entries = splitLocationEntries(countryRaw).map(parseLocationEntry);
  const abroadEntries = entries.filter((entry) => entry.kind === 'other');
  const primaryEntry = abroadEntries[0] ?? entries[0];
  const primary = primaryEntry?.label || 'Abroad';
  const highlights = abroadEntries
    .map((entry) => COUNTRY_HIGHLIGHTS[entry.value.toLowerCase()])
    .filter((item): item is { summary: string; bullets: string[] } => Boolean(item));
  const primarySummary = highlights.length > 0
    ? highlights
        .map((highlight) => `${highlight.summary}\n${highlight.bullets.map((b) => `• ${b}`).join('\n')}`)
        .join('\n\n')
    : getCountryInsight(abroadEntries.map((entry) => entry.value).join(', ') || countryRaw);

  const label = formatLocationDisplay(countryRaw);

  return {
    text:
      `${primarySummary}\n\n` +
      `Here is a quick comparison with other destinations. Other countries may also be worth considering depending on your priorities, and I will use ${label} as we shape your options.`,
    richCard: {
      kind: 'country-comparison',
      title: `Did you know? Comparing key study destinations`,
      subtitle: entries.length > 1 ? `Selected: ${label}` : `${primary} highlights & peer destinations`,
      ...(highlights.length > 0 ? { bullets: Array.from(new Set(highlights.flatMap((item) => item.bullets))) } : {}),
      table: COUNTRY_COMPARISON_TABLE,
      note: 'These are broad comparisons, not guarantees of admission, employment or visa outcomes.',
    },
  };
}

export function getProgrammeLevelInsight(
  level: StudentProfile['level'],
  destination: StudentProfile['destination'],
  location: string,
): string {
  const isAbroad = destination === 'Abroad' || (destination === 'Both' && hasAbroadSelection(location));
  if (level === 'MBA') {
    return isAbroad
      ? 'Planning an MBA abroad? Typical duration is 1–2 years (1 year in UK/Ireland, 2 years in USA/Canada/Australia). Many universities consider academic performance, 2–5 years of work experience, English proficiency (IELTS/TOEFL) and sometimes GMAT/GRE scores. Indicative tuition often spans ₹18–65+ lakh per year depending on country and school; requirements vary by institution.'
      : 'Planning an MBA in India? Typical duration is 2 years (or 1-year executive). Many institutions consider graduation marks, entrance exams (CAT, XAT, GMAT, SNAP) and interviews. Indicative tuition spans ₹2–25+ lakh total depending on public vs private B-schools.';
  }
  const duration = durationForLevel(level);
  if (level === "Master's") {
    return `${duration} ${isAbroad
      ? 'Many international universities evaluate your bachelor’s GPA, SOP, LORs, and English proficiency (IELTS/TOEFL); indicative annual tuition varies widely (from near-zero semester fees at German public universities to ₹15–45 lakh+ in the US/UK/Australia).'
      : 'Indian Master’s programmes typically consider bachelor’s marks and entrance tests (such as GATE, CUET-PG, or institute exams), with indicative annual fees often ranging from ₹20,000 to ₹5 lakh+.'} Figures are an illustrative guide, not verified fee quotes.`;
  }
  if (level === "Bachelor's") {
    return `${duration} ${isAbroad
      ? 'Undergraduate admissions abroad generally look at Class 10–12 grades, English proficiency (IELTS/TOEFL) and sometimes SAT/ACT or essays; indicative tuition often ranges from ₹12–50 lakh+ per year.'
      : 'Indian undergraduate admissions typically use Class 12 board scores and/or entrance exams (JEE, NEET, CUET, CLAT, BITSAT), with indicative annual tuition from ₹15,000 to ₹5 lakh+.'} Figures are an illustrative guide, not verified fee quotes.`;
  }
  if (level === 'PhD') {
    return `${duration} Doctoral admissions emphasise a research proposal, faculty fit, prior Master’s/Bachelor’s performance and interviews; many PhD positions include tuition waivers or stipends, subject to funding availability. Figures are an illustrative guide.`;
  }
  return `${duration} This is a broad illustrative guide, not a promise: duration, entry criteria, and tuition vary by country, institution, and course.`;
}

// Keep the "established destinations" list aligned with what the student chose:
// an Abroad student should not be shown Indian options, and an India student
// should not be nudged abroad.
function destinationsForChoice(list: string, destination?: StudentProfile['destination']): string {
  const entries = list.split(',').map((item) => item.trim()).filter(Boolean);
  const isIndia = (entry: string) => /^india\b/i.test(entry);
  if (destination === 'India') {
    const india = entries.filter(isIndia);
    return india.length ? india.join(', ') : 'India';
  }
  if (destination === 'Abroad') {
    const abroad = entries.filter((entry) => !isIndia(entry));
    return abroad.length ? abroad.join(', ') : list;
  }
  return list;
}

export function buildCourseInsightCard(
  course: string,
  specialization?: string,
  destination?: StudentProfile['destination'],
): ConversationRichCard {
  const detail = COURSE_RICH_DETAILS[course] ?? COURSE_RICH_DETAILS.Other;
  return {
    kind: 'course-insight',
    title: specialization ? `${course} · ${specialization}` : `${course} — Course & Career Snapshot`,
    subtitle: 'Understand what students study, where it leads, and key study destinations before deciding.',
    items: [
      { label: 'Popular specialisations', value: detail.specialisations },
      { label: 'What students learn', value: detail.whatYouLearn },
      { label: 'Typical career pathways', value: detail.careerPathways },
      { label: 'Relevant industries', value: detail.industries },
      { label: 'Established destinations', value: destinationsForChoice(detail.topCountries, destination) },
    ],
    note: 'Course modules and career outcomes vary by university and individual profile; explore curriculum details directly.',
  };
}

export function recommendInterestMatches(interestChoice: string): {
  course: StudentProfile['course'];
  specialization: string;
  explanation: string;
} {
  switch (interestChoice) {
    case 'numbers-strategy':
      return {
        course: 'Management',
        specialization: 'Finance & Business Analytics',
        explanation: 'Analytical problem-solving and numbers often align well with Finance, Business Analytics, or Commerce.',
      };
    case 'tech-building':
      return {
        course: 'Computer Science',
        specialization: 'Artificial Intelligence & Software Systems',
        explanation: 'Building software, working with data, or designing systems maps naturally to Computer Science or Engineering.',
      };
    case 'people-leadership':
      return {
        course: 'Management',
        specialization: 'Marketing & General Management',
        explanation: 'Leading teams, communicating ideas, and growing ventures fit Marketing, Entrepreneurship, or HR Management.',
      };
    case 'health-research':
      return {
        course: 'Science',
        specialization: 'Biotechnology & Life Sciences',
        explanation: 'Curiosity around science, healthcare, or research points toward Science or Medical pathways.',
      };
    default:
      return {
        course: 'Arts',
        specialization: 'Design, Media & Public Policy',
        explanation: 'Creative storytelling, policy, and human behaviour align well with Arts, Design, or Law.',
      };
  }
}

export function buildBudgetBreakdownCard(
  profile: StudentProfile,
  narrative?: string,
): ConversationRichCard {
  const isIndiaOnly = profile.destination === 'India';
  const primaryCountry = primaryAbroadLocation(profile.location) || (isIndiaOnly ? 'India' : 'Abroad');
  const budgetAmount = Number(profile.budget) || 0;
  const budgetLabel = profile.budgetSkipped
    ? 'Not shared yet'
    : budgetAmount > 0
      ? `Up to ₹${budgetAmount.toLocaleString('en-IN')}`
      : profile.needsScholarship
        ? 'Scholarship / loan focused'
        : 'Flexible / exploring';

  // All figures come from the shared destination cost table, so the chip bands,
  // this card and the budget checks always agree.
  const countryKey = isIndiaOnly ? 'india' : countryKeyFromLocation(profile.location);
  const cost = countryKey ? DESTINATION_COSTS[countryKey] : ABROAD_COST_FALLBACK;
  const totalRange: [number, number] = [
    cost.tuitionLakh[0] + cost.livingLakh[0],
    cost.tuitionLakh[1] + cost.livingLakh[1],
  ];

  let tuitionEstimate = `${formatLakhRange(cost.tuitionLakh)} / year${cost.tuitionNote ? ` ${cost.tuitionNote}` : ''}`;
  let livingEstimate = `${formatLakhRange(cost.livingLakh)} / year${cost.livingNote ? ` ${cost.livingNote}` : ''}`;
  let totalEstimate = `${formatLakhRange(totalRange)} / year${cost.totalNote ? ` ${cost.totalNote}` : ''}`;
  let scholarshipNote = cost.scholarship;

  const comparingBoth =
    profile.destination === 'Both' && Boolean(profile.location) && profile.location !== 'Open to suggestions';

  if (comparingBoth) {
    tuitionEstimate = `India ₹1–8 lakh / year · ${primaryCountry} ${tuitionEstimate}`;
    livingEstimate = `India ₹1.2–3 lakh / year · ${primaryCountry} ${livingEstimate}`;
    totalEstimate = `India ₹2.5–11 lakh / year · ${primaryCountry} ${totalEstimate}`;
    scholarshipNote = `India: Merit-cum-Means, Central Sector & GATE/CUET waivers · ${primaryCountry}: ${scholarshipNote}`;
  }

  // Say plainly whether the stated budget reaches this destination's realistic
  // cost floor, so a ₹15 lakh budget is never left implying Canada is affordable.
  const costFloor = isIndiaOnly ? null : costFloorForProfile(cost);
  const budgetFit =
    costFloor && budgetAmount > 0 && profile.destination !== 'Both'
      ? narrative?.trim() || (budgetAmount < costFloor
        ? `Your ₹${budgetAmount.toLocaleString('en-IN')} budget is below the typical ${primaryCountry} floor of about ₹${Math.round(costFloor / 100000)} lakh a year all-in — this destination would need a scholarship, an education loan, or a lower-cost country such as Germany.`
        : `Your ₹${budgetAmount.toLocaleString('en-IN')} budget reaches the lower end of ${primaryCountry} all-in costs (about ₹${Math.round(costFloor / 100000)} lakh a year and up). Confirm exact fees with each university.`)
      : null;

  return {
    kind: 'budget-breakdown',
    title: `Affordability & Cost Snapshot (${isIndiaOnly ? 'India' : comparingBoth ? `India + ${primaryCountry}` : primaryCountry})`,
    subtitle: `Your stated budget: ${budgetLabel}`,
    items: [
      { label: 'Approximate tuition range', value: tuitionEstimate },
      { label: 'Estimated living expenses', value: livingEstimate },
      { label: 'Total estimated cost', value: totalEstimate },
      { label: 'Scholarship possibilities', value: scholarshipNote },
      { label: 'Education loan options', value: 'SBI Global Ed-Vantage, PNB Udaan & bank/NBFC secured or non-collateral options' },
      ...(budgetFit ? [{ label: 'Fit with your stated budget', value: budgetFit }] : []),
    ],
    note: 'Your budget doesn’t necessarily define your opportunities. Estimates are illustrative; verify exact tuition, living costs, and lender terms directly.',
  };
}

export function buildProfileFitReportCard(profile: StudentProfile): ConversationRichCard {
  const answers = resolveProfileFitAnswers(profile);
  const evaluation = evaluateProfileFit(answers);

  const destinations =
    profile.destination === 'India'
      ? profile.location && profile.location !== 'Open to suggestions'
        ? `India (${profile.location})`
        : 'India (top national & regional universities)'
      : profile.destination === 'Both'
        ? profile.location && profile.location !== 'Open to suggestions'
          ? hasIndiaRegionSelection(profile.location)
            ? formatLocationDisplay(profile.location)
            : `India + ${formatLocationDisplay(profile.location)}`
          : 'India + Global destinations (UK, Germany, Australia, Canada)'
        : profile.location && profile.location !== 'Open to suggestions'
          ? profile.location
          : answers.priorities.toLowerCase().includes('afford')
            ? profile.destination === 'Abroad'
              ? 'Germany, Ireland, Canada & Netherlands (value-focused destinations)'
              : 'Germany, Ireland, Canada & India (value-focused destinations)'
            : 'Australia, UK, Canada & USA';

  const programmeSummary = [profile.level || 'Degree programme', profile.course || 'Preferred discipline', profile.specialization]
    .filter(Boolean)
    .join(' · ');

  const strengths: string[] = [];
  if (answers.qualification && !/prefer not/i.test(answers.qualification)) {
    strengths.push(`Clear academic stage (${answers.qualification})`);
  }
  if (/(80|90|above)/i.test(answers.academicScore)) {
    strengths.push(`Strong academic score (${answers.academicScore}) for competitive merit shortlists`);
  } else if (/(60|70)/i.test(answers.academicScore)) {
    strengths.push(`Solid academic base (${answers.academicScore}) with broad target options`);
  }
  if (/1–2|2–5|5\+/i.test(answers.workExperience)) {
    strengths.push(`Relevant work experience (${answers.workExperience}) — helpful for MBA & applied PG`);
  }
  if (/completed/i.test(answers.englishProficiency)) {
    strengths.push('English proficiency test already completed');
  }
  if (strengths.length === 0) {
    strengths.push('Early exploration mindset — flexible to compare destinations, intakes and funding');
  }

  const improvements: string[] = [];
  if (/need help|planning|no test/i.test(answers.englishProficiency)) {
    improvements.push('Plan IELTS / TOEFL preparation early (AskJuno offers free English classes)');
  }
  if (/below 50|50–60/i.test(answers.academicScore)) {
    improvements.push('Strengthen applications with a focused SOP, relevant projects, or entrance/GMAT/GRE scores');
  }
  if (profile.level === 'MBA' && /no experience|fresher|less than 1/i.test(answers.workExperience)) {
    improvements.push('Include early-career / MiM programmes alongside MBA options where work experience is optional');
  }
  if (improvements.length === 0) {
    improvements.push('Prepare SOP, LORs, and verify university-specific deadlines 6–9 months before intake');
  }

  const indiaFunding = 'Investigate merit scholarships (India Central Sector, state merit-cum-means, GATE/CUET fee waivers) + education loans';
  const abroadFunding = 'Investigate merit scholarships (destination government and university awards, bursaries) + education loans';
  const funding = profile.needsScholarship || (Number(profile.budget) > 0 && Number(profile.budget) <= 2000000)
    ? profile.destination === 'India'
      ? indiaFunding
      : profile.destination === 'Both'
        ? 'Investigate India Central Sector and state merit awards alongside destination scholarships (government and university awards) + education loans'
        : abroadFunding
    : 'Explore university merit bursaries, early-bird waivers & education loan comparisons';

  return {
    kind: 'profile-fit-report',
    title: 'Your Preliminary Country-Fit & Profile Report',
    subtitle: evaluation
      ? `${evaluation.specific}/5 profile details provided · ${evaluation.label}`
      : 'Preliminary profile snapshot',
    items: [
      { label: 'Preferred destinations', value: destinations },
      { label: 'Suitable programme options', value: programmeSummary },
      { label: 'Profile strengths', value: strengths.join('; ') },
      { label: 'Areas to improve', value: improvements.join('; ') },
      { label: 'Funding opportunities', value: funding },
    ],
    note: 'This is a preliminary profile-fit evaluation, not a formal psychometric test or an admission prediction. Final eligibility depends on university-specific requirements and verified information.',
  };
}

export type ContextualBenefitKey =
  | 'sop'
  | 'ielts'
  | 'profile-evaluation'
  | 'career-guidance'
  | 'well-being'
  | 'ai-readiness'
  | 'counsellor';

export function buildContextualBenefitOffer(
  key: ContextualBenefitKey,
  profile: StudentProfile,
): {
  benefitId: string;
  text: string;
  acceptLabel: string;
  declineLabel: string;
  richCard: ConversationRichCard;
} {
  const offers: Record<
    ContextualBenefitKey,
    {
      benefitId: string;
      text: string;
      acceptLabel: string;
      declineLabel: string;
      title: string;
      bullets: string[];
    }
  > = {
    sop: {
      benefitId: 'sop',
      title: 'Free SOP Assistance',
      text:
        'Planning to apply to universities abroad?\n' +
        'A well-written Statement of Purpose can help universities understand your academic journey, motivation and goals.\n' +
        'You can get free SOP assistance through AskJuno. Would you like to unlock this benefit?',
      acceptLabel: 'Yes, Get Free SOP Assistance',
      declineLabel: 'Maybe Later',
      bullets: [
        'Structured SOP outline tailored to your target degree',
        'Prompt checklist to connect projects, experience and goals',
        'Review guidance for university word limits and authenticity',
      ],
    },
    ielts: {
      benefitId: 'ielts',
      title: 'Free IELTS & English Learning Classes',
      text:
        'Want to boost your English test readiness before applying?\n' +
        'Most international universities require IELTS, TOEFL, or PTE scores. You can unlock free IELTS and English learning classes through AskJuno. Would you like to activate this benefit?',
      acceptLabel: 'Yes, Unlock Free IELTS Classes',
      declineLabel: 'Maybe Later',
      bullets: [
        'Diagnostic planning for Reading, Writing, Listening & Speaking',
        'Target band checklist matched to destination criteria',
        'Guided practice schedule before booking your test date',
      ],
    },
    'profile-evaluation': {
      benefitId: 'profile-evaluation',
      title: 'Free Profile Evaluation',
      text:
        'Want a deeper breakdown of where your profile stands for your target universities?\n' +
        'Unlock your free AskJuno Profile Evaluation to see strengths, gap areas, and document readiness.',
      acceptLabel: 'Yes, Get My Free Profile Evaluation',
      declineLabel: 'Continue to University Discovery',
      bullets: [
        'Country & programme fit summary',
        'Strengths and profile improvement checklist',
        'Funding & scholarship avenues to investigate',
      ],
    },
    'career-guidance': {
      benefitId: 'career-guidance',
      title: 'Free Career Guidance & Career Path Clarity (Aspirations)',
      text:
        'Before choosing a university, it may help to understand which career direction suits your interests and strengths.\n' +
        'You can access free career guidance and career path clarity through our Aspirations team. Would you like to explore that first?',
      acceptLabel: 'Yes, Get Free Career Guidance',
      declineLabel: `No, Continue with ${profile.course || profile.level || 'Admissions'}`,
      bullets: [
        'Interest and strength mapping across career paths',
        'Course-to-industry alignment insights',
        'Free career path clarity session with Aspirations',
      ],
    },
    'well-being': {
      benefitId: 'well-being',
      title: 'Free Emotional Well-being Assessment',
      text:
        'Choosing a university or moving abroad can feel overwhelming.\n' +
        'You can take a free emotional well-being assessment with our Aspirations team to manage exam stress and decision pressure.',
      acceptLabel: 'Yes, Unlock Well-being Assessment',
      declineLabel: 'Maybe Later',
      bullets: [
        'Confidential stress & confidence check-in',
        'Practical strategies for application & transition balance',
        'Support resources through Aspirations',
      ],
    },
    'ai-readiness': {
      benefitId: 'ai-readiness',
      title: 'Free AI Readiness Assessment',
      text:
        'Want to check how prepared you are for AI-enabled careers and programmes?\n' +
        'Unlock our free AI readiness assessment to see relevant skills and future-ready study tracks.',
      acceptLabel: 'Yes, Unlock AI Readiness Assessment',
      declineLabel: 'Maybe Later',
      bullets: [
        'Baseline AI literacy & tool-readiness check',
        'Suggested modules & electives across disciplines',
        'Free access via your AskJuno Dashboard',
      ],
    },
    counsellor: {
      benefitId: 'counsellor',
      title: 'Free Counsellor Consultation (Meet University)',
      text:
        'Want a 1-on-1 expert review of your university shortlist and application plan?\n' +
        'You can book a free initial consultation with an India or Study Abroad counsellor.',
      acceptLabel: 'Book Free Consultation',
      declineLabel: 'Continue Exploring on My Own',
      bullets: [
        'Validate shortlist against current entry rules',
        'Plan SOP, tests, scholarships and timelines',
        'Dedicated India or Study Abroad specialist',
      ],
    },
  };

  const offer = offers[key];
  return {
    benefitId: offer.benefitId,
    text: offer.text,
    acceptLabel: offer.acceptLabel,
    declineLabel: offer.declineLabel,
    richCard: {
      kind: 'benefit-offer',
      title: offer.title,
      bullets: offer.bullets,
      note: 'Free for AskJuno students — unlock directly in your dashboard.',
    },
  };
}

export function buildEligibilityAssessmentCard(
  profile: StudentProfile,
  recommendations: Recommendation[],
): ConversationRichCard {
  const details = profile.academicDetails ?? {};
  const stage = academicStage(profile.level);
  const primaryQualification = (profile.academicQualification || details.qualification || '').trim();
  const route = academicRoute(stage, primaryQualification);
  const qualificationName =
    route === 'class12'
      ? 'Class 12'
      : route === 'diploma'
        ? 'Diploma'
        : route === 'bachelor'
          ? "Bachelor's degree"
          : route === 'master'
            ? "Master's degree"
            : 'Qualification';
  const scoreRaw = details.percentageOrCgpa || (profile.marks !== '' ? `${profile.marks}%` : '');
  const parsedScore = parseAcademicScore(scoreRaw);
  const marksNum = Number(profile.marks) || parsedScore.percent || 0;
  const englishDone = Boolean(
    details.englishTestScore?.trim() ||
    /completed/i.test(profile.profileFitAnswers?.englishProficiency || ''),
  );
  const hasTestScore = Boolean(details.gmatGreScore?.trim() || profile.entranceScore !== '');

  const met: string[] = [];
  const toVerify: string[] = [];
  const missing: string[] = [];
  const improvements: string[] = [];

  if (primaryQualification) {
    const recorded =
      details.degreeName && details.degreeName !== primaryQualification
        ? `${qualificationName} — ${details.degreeName}`
        : primaryQualification;
    met.push(`Qualification recorded (${recorded})`);
    const detailsRecorded = [
      details.universityBoard,
      details.graduationStatus,
      details.graduationYear,
      details.specialization,
    ].filter((value): value is string => Boolean(value));
    if (detailsRecorded.length) {
      met.push(`${qualificationName} details recorded (${detailsRecorded.join(', ')})`);
    }
  } else {
    missing.push(`${qualificationName === 'Qualification' ? 'Qualification' : qualificationName} details (degree, institution, year, percentage/CGPA)`);
  }

  if (marksNum > 0) {
    const withinRange = recommendations.filter((r) => {
      const cutoff = profile.level ? (r.college.cutoff[profile.level] ?? 0) : 0;
      return cutoff > 0 && marksNum >= cutoff;
    });
    if (withinRange.length > 0) {
      met.push(`Indicative academic score (${marksNum}%) meets sample cutoff benchmarks at ${withinRange.length} shortlisted option(s)`);
    } else {
      toVerify.push(`Your score (${marksNum}%) is below sample cutoffs for top-ranked listings — verify holistic criteria or broader target options`);
    }
  } else if (scoreRaw) {
    met.push(`${academicScoreLabel(profile)} score recorded (${scoreRaw})`);
  } else {
    missing.push(`Exact ${academicScoreLabel(profile)} percentage / CGPA`);
  }

  if (profile.destination !== 'India') {
    if (englishDone) {
      met.push(`English proficiency recorded (${details.englishTestScore || 'Completed'})`);
    } else {
      missing.push('Official IELTS / TOEFL / PTE score (required by most international universities)');
      improvements.push('Take AskJuno’s free IELTS prep classes to lock in your target band');
    }
  }

  if (isPostgraduateLevel(profile.level)) {
    if (hasTestScore) {
      met.push(`Entrance / aptitude test score provided (${details.gmatGreScore || profile.entranceScore})`);
    } else {
      toVerify.push('Check whether GMAT, GRE, or CAT/XAT is required or waived by each target university');
    }
  }

  if (!details.backlogs || /0|none/i.test(details.backlogs)) {
    toVerify.push('Confirm official transcript & degree equivalency rules directly with admissions offices');
  } else {
    toVerify.push(`Backlog history (${details.backlogs}) — verify institution-specific backlog caps`);
  }

  if (improvements.length === 0) {
    improvements.push('Draft a tailored SOP and gather 2 academic/professional LORs ahead of round-1 deadlines');
  }

  return {
    kind: 'eligibility-assessment',
    title: 'Indicative Eligibility Assessment',
    subtitle: 'Based on the academic profile details you shared',
    items: [
      { label: 'Requirements met', value: met.length ? met.join(' · ') : 'Baseline preferences captured' },
      { label: 'Requirements to verify', value: toVerify.join(' · ') },
      { label: 'Missing documents or scores', value: missing.length ? missing.join(' · ') : 'Core academic details provided; prepare transcripts, SOP & LORs' },
      { label: 'Suggested profile improvements', value: improvements.join(' · ') },
    ],
    note: 'This is an indicative eligibility check only — never a guarantee of admission. Confirm final criteria on each university’s official admissions portal.',
  };
}

export function buildCollegeComparisonCard(colleges: College[]): ConversationRichCard {
  const picked = colleges.slice(0, 3);
  const headers = ['Comparison factor', ...picked.map((c) => displayUniversityName(c))];
  const rows: string[][] = [
    ['Tuition fees', ...picked.map((c) => formatFees(c))],
    [
      'Programme duration',
      ...picked.map((c) => c.programmeDuration || (c.country === 'UK' || c.country === 'Ireland' ? '1–2 yrs (PG) / 3–4 yrs (UG)' : '1.5–2 yrs (PG) / 3–4 yrs (UG)')),
    ],
    ['Eligibility', ...picked.map((c) => c.admission)],
    ['Scholarships', ...picked.map(() => 'See Scholarships & Loans')],
    ['Application deadline', ...picked.map((c) => c.applicationDeadline || 'Check university calendar')],
    ['Location', ...picked.map((c) => `${c.city}, ${c.country}`)],
    ['Accommodation estimates', ...picked.map((c) => c.accommodationEstimate || c.hostel)],
  ];
  return {
    kind: 'college-comparison',
    title: `Side-by-Side University Comparison (${picked.length}/3)`,
    subtitle: 'Based on your preferences, here is how these universities compare.',
    table: { headers, rows },
    note: 'Catalogue fees, deadlines and accommodation estimates are illustrative. Speak to a counsellor or verify directly on official university pages.',
  };
}

export function buildFundingOverviewCard(
  topic: 'scholarships' | 'loans' | 'accommodation' | 'all',
  profile: StudentProfile,
  scholarships: Scholarship[] = [],
  options: { hideEmptyScholarship?: boolean; emptyScholarshipMessage?: string } = {},
): ConversationRichCard {
  const isAbroad = profile.destination === 'Abroad';
  const relevantScholarships = scholarships.filter((s) =>
    isAbroad ? s.forAbroad : !s.forAbroad || profile.destination === 'Both'
  );
  const items: { label: string; value: string; note?: string }[] = [];

  if (topic === 'scholarships' || topic === 'all') {
    for (const s of relevantScholarships.slice(0, 4)) {
      items.push({
        label: `Scholarship · ${s.name}`,
        value: `${s.amount || 'Amount not listed'} · Deadline: ${s.deadline}`,
        note: `${s.eligibility || 'See official page'}${s.link ? ` · Apply: ${s.link}` : ''}`,
      });
    }
    if (relevantScholarships.length === 0 && !options.hideEmptyScholarship) {
      items.push({
        label: 'Scholarships',
        value: options.emptyScholarshipMessage
          || 'No scholarship records are available for your selected destination right now.',
        note: 'Try again later or open the Scholarships section.',
      });
    }
  }

  if (topic === 'loans' || topic === 'all') {
    for (const loan of LOANS) {
      items.push({
        label: `Education Loan · ${loan.name} (${loan.bank})`,
        value: `${loan.amount} · ${loan.interest} · Tenure: ${loan.tenure}`,
        note: `${loan.eligibility} · Portal: ${loan.link}`,
      });
    }
  }

  if (topic === 'accommodation' || topic === 'all') {
    const dest = formatLocationDisplay(profile.location) || profile.destination || 'your selected destination';
    items.push({
      label: `Accommodation · ${dest}`,
      value: isAbroad
        ? 'Typical student housing: University halls, Studentenwerk/campus dorms, or shared apartments (approx. ₹65,000–₹1,60,000/month depending on city)'
        : 'Typical Indian student housing: On-campus hostels (approx. ₹6,000–₹18,000/month) or nearby student PG / shared flats',
      note: 'Book early once an offer letter is received; check official university accommodation offices first.',
    });
  }

  const titleMap = {
    scholarships: 'Relevant Scholarships',
    loans: 'Education Loan Options',
    accommodation: 'Accommodation Estimates & Housing Options',
    all: 'Scholarships, Education Loans & Accommodation Guide',
  };

  return {
    kind: 'funding-overview',
    title: titleMap[topic],
    subtitle: 'Plan affordability with verified official links and illustrative cost benchmarks.',
    items,
    note: 'Confirm current eligibility, deadlines, interest rates, and housing availability directly with providers.',
  };
}

export function buildApplicationJourneyCard(): ConversationRichCard {
  return {
    kind: 'application-journey',
    title: 'Your 7-Step Application Journey',
    subtitle: 'Ready to move ahead? Here is how we organise your path to admission:',
    bullets: [
      '1. Finalise your university shortlist.',
      '2. Check eligibility and requirements.',
      '3. Prepare SOP and application documents.',
      '4. Identify scholarships and funding options.',
      '5. Submit university applications.',
      '6. Track admission decisions.',
      '7. Plan accommodation and next steps.',
    ],
    note: 'Select any support area below to get immediate guidance or connect with our team.',
  };
}

export interface CrossVerticalMatch {
  vertical: 'Aspirations' | 'Meet University' | 'AskJuno';
  benefitKey: ContextualBenefitKey;
  text: string;
  acceptLabel: string;
  declineLabel: string;
  richCard: ConversationRichCard;
}

export function detectCrossVerticalRoute(
  transcript: string,
  profile: StudentProfile,
): CrossVerticalMatch | null {
  const normalized = transcript.toLowerCase();

  if (
    /\b(whether i should|not sure what career|career direction|career guidance|career path|what career|confused about career|school career|which stream|should i do mba or|or something else)\b/.test(
      normalized,
    )
  ) {
    const offer = buildContextualBenefitOffer('career-guidance', profile);
    return {
      vertical: 'Aspirations',
      benefitKey: 'career-guidance',
      text: offer.text,
      acceptLabel: offer.acceptLabel,
      declineLabel: offer.declineLabel,
      richCard: {
        kind: 'vertical-routing',
        title: 'Routed to Aspirations · Career Guidance',
        subtitle: 'Explore career options and path clarity before locking in a degree.',
        bullets: offer.richCard.bullets,
      },
    };
  }

  if (/\b(stress|anxious|anxiety|overwhelmed|well-being|wellbeing|mental health|nervous|worried)\b/.test(normalized)) {
    const offer = buildContextualBenefitOffer('well-being', profile);
    return {
      vertical: 'Aspirations',
      benefitKey: 'well-being',
      text: offer.text,
      acceptLabel: offer.acceptLabel,
      declineLabel: offer.declineLabel,
      richCard: {
        kind: 'vertical-routing',
        title: 'Routed to Aspirations · Emotional Well-being Assessment',
        bullets: offer.richCard.bullets,
      },
    };
  }

  if (/\b(ai readiness|ai skills|ai assessment|ready for ai)\b/.test(normalized)) {
    const offer = buildContextualBenefitOffer('ai-readiness', profile);
    return {
      vertical: 'Aspirations',
      benefitKey: 'ai-readiness',
      text: offer.text,
      acceptLabel: offer.acceptLabel,
      declineLabel: offer.declineLabel,
      richCard: {
        kind: 'vertical-routing',
        title: 'Routed to Aspirations · AI Readiness Assessment',
        bullets: offer.richCard.bullets,
      },
    };
  }

  if (/\b(counsellor|counselor|meet university|speak to someone|talk to an advisor|book (?:a |an )?(?:free )?consultation|speak (?:to|with) (?:a |an )?counsell?or|talk to (?:a |an )?counsell?or|application help)\b/.test(normalized)) {
    const offer = buildContextualBenefitOffer('counsellor', profile);
    return {
      vertical: 'Meet University',
      benefitKey: 'counsellor',
      text: offer.text,
      acceptLabel: offer.acceptLabel,
      declineLabel: offer.declineLabel,
      richCard: {
        kind: 'vertical-routing',
        title: 'Routed to Meet University · Admissions Counselling',
        bullets: offer.richCard.bullets,
      },
    };
  }

  return null;
}

export function getContextualInsight(step: string, profile: StudentProfile): string {
  switch (step) {
    case 'destination':
      return 'India can offer options closer to home across a wide range of providers; studying abroad can add international exposure but often means planning for currency, travel, and visa costs. Neither route is automatically better, and all sample information here is illustrative.';
    case 'destination-guide':
      if (profile.destinationRoute === 'help-me-choose') {
        if (profile.destination === 'India') {
          return 'You chose to explore India, so we’ll keep the region open for now. Course, budget, and entrance requirements are the useful filters as we narrow the options.';
        }
        if (profile.destination === 'Abroad') {
          return 'You chose to explore abroad, so we’ll keep the country open for now. Course, budget, and visa planning are the useful filters as we narrow the options.';
        }
        return 'It is fine not to know yet. A useful comparison weighs course fit, total cost, location, and entry requirements—not a generic country ranking.';
      }
      return 'We can compare India and abroad side by side or keep both open. Programme availability, costs, and entry requirements depend on the exact institution.';
    case 'location':
      if (profile.location === 'Open to suggestions') {
        if (profile.destinationRoute === 'compare-countries') return 'We’ll keep country choice open and compare illustrative options after we know the programme and budget; no live rankings or current policy checks are available.';
        if (profile.destinationRoute === 'help-choose-country') return 'We’ll keep the destination open for now; course, budget, language, and entry requirements are useful filters when comparing countries.';
        if (profile.destinationRoute === 'compare-regions') return 'We’ll keep location open and can compare sample options across regions once course and budget preferences are clearer.';
        return 'Keeping the location open avoids ruling out options too early. The sample recommendations are not live-verified.';
      }
      if (profile.destination === 'Abroad' || (profile.destination === 'Both' && hasAbroadSelection(profile.location))) {
        return getCountryInsight(profile.location);
      }
      const sampleRange = sampleTuitionRange((college) =>
        college.country === 'India' &&
        (college.region.toLowerCase() === profile.location.toLowerCase() ||
          college.state.toLowerCase() === profile.location.toLowerCase())
      );
      return `Region is a useful starting filter, not a limit on future choices. Actual course availability and admissions rules vary by institution.${sampleRange ? ` The small sample catalogue lists ${sampleRange} per year in this region; illustrative only, not current or representative.` : ''}`;
    case 'programme':
      return getProgrammeLevelInsight(profile.level, profile.destination, profile.location);
    case 'course':
      return COURSE_NOTES[profile.course] ?? COURSE_NOTES.Other;
    case 'specialization':
      return profile.specialization
        ? `A focus such as ${profile.specialization} can help distinguish similar courses. Compare modules, practical work, and prerequisites rather than relying on the specialization title alone.`
        : 'Keeping specialization open is fine; course modules and projects can reveal which focus areas are available.';
    case 'qualification': {
      const stage = academicStage(profile.level);
      const primary = profile.academicQualification || profile.academicDetails?.qualification || '';
      const route = academicRoute(stage, primary);
      const degree = profile.academicDetails?.degreeName;
      const detail = degree ? `${degree} (${profile.level || 'selected programme'})` : (primary || 'your qualification');
      if (stage === 'postgraduate') {
        return `Your Bachelor's degree (${detail}) is the entry qualification for ${profile.level || 'postgraduate study'}. Subject and minimum-score rules vary, so check each institution’s official criteria.`;
      }
      if (stage === 'doctoral') {
        return `Your Master's degree (${detail}) is the usual entry qualification for a PhD. Research-area and degree rules vary, so check each institution’s official criteria.`;
      }
      if (route === 'diploma') {
        return `Your Diploma route (${detail}) can set entry requirements for undergraduate study. Check each institution’s official criteria for the exact programme and entry route.`;
      }
      if (stage === 'undergraduate') {
        return `Your Class 12 details (${detail}) set the entry requirements for undergraduate study. Subject and minimum-score rules vary, so check each institution’s official criteria.`;
      }
      return 'Your latest qualification helps identify possible entry routes and prerequisites. Equivalency and subject requirements vary, so each institution’s official criteria must be checked.';
    }
    case 'scorecard': {
      const scoreRaw = profile.academicDetails?.percentageOrCgpa || (profile.marks !== '' ? `${profile.marks}%` : '');
      return scoreRaw
        ? `The ${academicScoreLabel(profile)} score you shared (${scoreRaw}) can help organize comparisons against published entry criteria, but sample cutoffs may be outdated or illustrative and are never an admission prediction.`
        : 'You can explore without sharing marks. If you later add a score, use verified institution criteria; this demo does not read uploaded files or predict admission.';
    }
    case 'budget':
      return profile.budget !== ''
        ? `Your ₹${Number(profile.budget).toLocaleString('en-IN')} budget is a planning benchmark, not a fee quote. Total cost may also include housing, travel, insurance, and visa costs; sample fees and funding are illustrative and unverified.`
        : 'Keeping your budget flexible is okay. You may still have access to scholarships, financial aid or education loans depending on your profile and eligibility.';
    case 'profile-fit-work':
      return profile.profileFitAnswers?.workExperience
        ? 'Work experience may add useful context for some programmes (especially MBA), but it is not required for every course. Your answer is one profile detail, not a measure of ability.'
        : 'Work experience can matter for some programmes and not others. “No experience / Fresher” is a valid answer and will not be treated as a weakness.';
    case 'profile-fit-priorities':
      return 'Your stated priority gives us a transparent comparison lens; it does not rank your ability or limit your choices.';
    case 'profile-fit-english': {
      const result = evaluateProfileFit(resolveProfileFitAnswers(profile));
      return result
        ? `Preliminary profile clarity: all profile-fit areas answered; ${result.specific}/5 areas have a specific detail (${result.label}). Rule: one point per specific answer; “not sure,” “not yet tested,” or “prefer not to share” earns no detail point. This is not a psychometric test, an assessment of ability, or an admission/visa prediction.`
        : 'We’ll use only the details you choose to share; this is a planning aid, not a test of ability.';
    }
    case 'accommodation':
      return 'Accommodation choices can change total cost and commute. Check availability and current prices directly with the college or housing provider.';
    case 'accommodation-budget':
      return 'A monthly housing estimate helps compare total cost, but local prices and deposits vary; verify directly before making plans.';
    case 'career-interest':
      return 'Career interests can guide course-module and internship comparisons, but outcomes depend on many factors and are never guaranteed.';
    default:
      return '';
  }
}

function durationForLevel(level: StudentProfile['level']): string {
  switch (level) {
    case 'Diploma': return 'A diploma / certificate is often around 1–3 years;';
    case "Bachelor's": return 'A bachelor’s programme is often around 3–4 years;';
    case "Master's": return 'A master’s programme is often around 1–2 years;';
    case 'MBA': return 'An MBA is typically 1–2 years;';
    case 'PG Diploma': return 'A postgraduate diploma is often around 1–2 years;';
    case 'PhD': return 'A PhD often takes around 3–6+ years;';
    default: return 'Programme length depends on level and course;';
  }
}

function sampleTuitionRange(_matches: (college: any) => boolean): string {
  // Hardcoded sample catalogue removed; live data comes from MeetUniversity.
  return '';
}

export function getRelevantFreeResources(profile: StudentProfile) {
  const allowed = new Set(['scholarship']);
  if (profile.budget !== '' || profile.budgetSkipped) allowed.add('loan');
  if (profile.destination === 'Abroad' || profile.destination === 'Both') {
    allowed.add('sop');
    allowed.add('ielts');
    allowed.add('lor');
  }
  if (profile.careerInterest && profile.careerInterest.trim()) allowed.add('internship');
  return SERVICES.filter((service) => allowed.has(service.value));
}

export function buildFreeResourceMessage(selected: string[]): string {
  if (selected.length === 0) {
    return 'No checklist selected. You can still explore sample scholarships, compare college details, and use the illustrative loan estimator when ready.';
  }
  const sections = selected.flatMap((id) => {
    const guide = RESOURCE_CHECKLISTS[id];
    if (!guide) return [];
    return [`${guide.title}: ${guide.items.join(' ')}`];
  });
  return `${sections.join('\n\n')}\n\nThese are self-guided in-chat planning checklists only. No consultation, class, placement, or external service has been booked or provisioned, and no contact has been sent.`;
}

export function routeForDestinationGuide(value: string): {
  destination: StudentProfile['destination'];
  route: DestinationRoute;
} | null {
  switch (value) {
    case 'India':
    case 'Explore India':
      return { destination: 'India', route: 'help-me-choose' };
    case 'Abroad':
    case 'Explore Abroad':
      return { destination: 'Abroad', route: 'help-me-choose' };
    case 'Compare India and abroad':
    case 'Compare India vs Abroad':
      return { destination: 'Both', route: 'compare' };
    case 'Help me choose':
      return { destination: 'Both', route: 'help-me-choose' };
    case 'Explore both':
    case 'Explore Both — India and Abroad':
      return { destination: 'Both', route: 'explore-both' };
    default:
      return null;
  }
}

export const LOCATION_ROUTE_VALUES = {
  compareRegions: 'route:compare-regions',
  compareCountries: 'route:compare-countries',
  helpChooseCountry: 'route:help-choose-country',
} as const;
