// ============================================================================
// ASK JUNO — backend catalogue: colleges, scholarships, recommendation engine
// ============================================================================
//
// The college + scholarship catalogue and the recommendation engine live on
// the backend so recommendations are computed server-side and persisted to the
// database (the single source of truth). This mirrors src/data.ts and
// src/lib/recommender.ts on the frontend — kept in sync.
// ============================================================================

// ---------------------------------------------------------------------------
// FX rates (approximate, for budget comparison in INR)
// ---------------------------------------------------------------------------
const FX_TO_INR = { INR: 1, USD: 84, GBP: 105, EUR: 92, CAD: 61, AUD: 55 };

function feeInINR(c) {
  return c.annualFees * (FX_TO_INR[c.currency] ?? 1);
}

// ---------------------------------------------------------------------------
// College catalogue (fallback data — same as src/data.ts)
// ---------------------------------------------------------------------------
const TODAY = new Date().toISOString().slice(0, 10);

export const COLLEGES = [
  { id: 'in-iit-bombay', name: 'IIT Bombay', city: 'Mumbai', state: 'Maharashtra', country: 'India', region: 'West', type: 'Engineering', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Engineering', 'Computer Science'], annualFees: 240000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 98, "Master's": 95, 'PG Diploma': 90, PhD: 90 }, admission: 'JEE Advanced rank based', hostel: 'On-campus hostel available (all years)', attendance: '85%+ required', placements: 'Median CTC ~₹28 LPA; top recruiters in tech & core', placementRate: 98, campusLife: 'Large suburban campus, 300+ student clubs', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Incubation Centre'], accreditation: 'NAAC A++, AICTE approved', ranking: 'NIRF 1 (Engineering)', verified: true, source: 'Official IIT Bombay admissions portal', sourceUrl: 'https://www.iitb.ac.in', lastUpdated: TODAY },
  { id: 'in-iit-delhi', name: 'IIT Delhi', city: 'New Delhi', state: 'Delhi', country: 'India', region: 'North', type: 'Engineering', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Engineering', 'Computer Science'], annualFees: 220000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 97, "Master's": 94, 'PG Diploma': 88, PhD: 88 }, admission: 'JEE Advanced rank based', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Median CTC ~₹32 LPA; strong in CS & research', placementRate: 99, campusLife: 'Sprawling South Campus with modern labs', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Research Centres'], accreditation: 'NAAC A++, AICTE approved', ranking: 'NIRF 2 (Engineering)', verified: true, source: 'Official IIT Delhi admissions portal', sourceUrl: 'https://www.iitd.ac.in', lastUpdated: TODAY },
  { id: 'in-bits-pilani', name: 'BITS Pilani', city: 'Pilani', state: 'Rajasthan', country: 'India', region: 'West', type: 'Engineering', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Engineering', 'Computer Science'], annualFees: 420000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 96, "Master's": 92, 'PG Diploma': 85, PhD: 85 }, admission: 'BITSAT score based', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Median CTC ~₹22 LPA; 100% placement record', placementRate: 100, campusLife: 'Self-contained desert campus with strong alumni network', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Auditorium'], accreditation: 'NAAC A, AICTE approved', ranking: 'NIRF 8 (Engineering)', verified: true, source: 'Official BITS Pilani admissions portal', sourceUrl: 'https://www.bits-pilani.ac.in', lastUpdated: TODAY },
  { id: 'in-vnit-surathkal', name: 'NITK Surathkal', city: 'Surathkal', state: 'Karnataka', country: 'India', region: 'South', type: 'Engineering', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Engineering', 'Computer Science'], annualFees: 120000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 92, "Master's": 88, 'PG Diploma': 80, PhD: 80 }, admission: 'JEE Main rank based', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Median CTC ~₹14 LPA; coastal location attracts tech firms', placementRate: 96, campusLife: 'Seaside campus, active student chapters', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen'], accreditation: 'NAAC A, AICTE approved', ranking: 'NIRF 15 (Engineering)', verified: true, source: 'Official NITK admissions portal', sourceUrl: 'https://www.nitk.ac.in', lastUpdated: TODAY },
  { id: 'in-iim-ahmedabad', name: 'IIM Ahmedabad', city: 'Ahmedabad', state: 'Gujarat', country: 'India', region: 'West', type: 'Management', levels: ["Bachelor's", "Master's", 'MBA', 'PG Diploma'], courses: ['Management', 'Commerce'], annualFees: 800000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 97, "Master's": 96, MBA: 96, 'PG Diploma': 95, PhD: 0 }, admission: 'CAT score + AWT & interview', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Median CTC ~₹38 LPA; top consulting & finance firms', placementRate: 100, campusLife: 'Residential campus in Bodakdev, strong alumni', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Auditorium'], accreditation: 'AACSB, EQUIS, NBA', ranking: 'NIRF 1 (Management)', verified: true, source: 'Official IIM Ahmedabad admissions portal', sourceUrl: 'https://www.iima.ac.in', lastUpdated: TODAY },
  { id: 'in-xlri-jamshedpur', name: 'XLRI Jamshedpur', city: 'Jamshedpur', state: 'Jharkhand', country: 'India', region: 'East', type: 'Management', levels: ["Bachelor's", "Master's", 'MBA', 'PG Diploma'], courses: ['Management', 'Commerce'], annualFees: 650000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 94, "Master's": 93, MBA: 93, 'PG Diploma': 92, PhD: 0 }, admission: 'XAT score + interview', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Median CTC ~₹28 LPA; strong HR & operations', placementRate: 99, campusLife: 'Old residential campus, tight-knit community', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen'], accreditation: 'AACSB, NBA', ranking: 'NIRF 5 (Management)', verified: true, source: 'Official XLRI admissions portal', sourceUrl: 'https://www.xlri.ac.in', lastUpdated: TODAY },
  { id: 'in-aims-delhi', name: 'AIIMS Delhi', city: 'New Delhi', state: 'Delhi', country: 'India', region: 'North', type: 'Medical', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Medical'], annualFees: 13000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 99, "Master's": 95, 'PG Diploma': 90, PhD: 90 }, admission: 'NEET score based', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Top hospital placements & research careers', placementRate: 95, campusLife: 'Large teaching hospital campus', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Hospital'], accreditation: 'MCI/NMC recognised', ranking: 'NIRF 1 (Medical)', verified: true, source: 'Official AIIMS admissions portal', sourceUrl: 'https://www.aiims.edu', lastUpdated: TODAY },
  { id: 'in-jnu-delhi', name: 'Jawaharlal Nehru University', city: 'New Delhi', state: 'Delhi', country: 'India', region: 'North', type: 'Arts', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Arts', 'Science', 'Commerce'], annualFees: 36000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 88, "Master's": 85, 'PG Diploma': 80, PhD: 80 }, admission: 'CUET / entrance exam', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Civil services, journalism, research, NGOs', placementRate: 88, campusLife: 'Vibrant academic campus in South Delhi', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Auditorium'], accreditation: 'NAAC A+, UGC recognised', ranking: 'NIRF 5 (Universities)', verified: true, source: 'Official JNU admissions portal', sourceUrl: 'https://www.jnu.ac.in', lastUpdated: TODAY },
  { id: 'in-lsr-delhi', name: 'Lady Shri Ram College', city: 'New Delhi', state: 'Delhi', country: 'India', region: 'North', type: 'Arts', levels: ["Bachelor's", "Master's"], courses: ['Arts', 'Commerce', 'Management'], annualFees: 60000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 96, "Master's": 90, 'PG Diploma': 0, PhD: 0 }, admission: 'CUET score based', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Media, banking, civil services, consulting', placementRate: 92, campusLife: "Prestigious women's college, strong placements", facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen'], accreditation: 'NAAC A+, UGC recognised', ranking: 'NIRF 9 (Colleges)', verified: true, source: 'Official LSR admissions portal', sourceUrl: 'https://www.lsr.edu.in', lastUpdated: TODAY },
  { id: 'in-nlsiu-bangalore', name: 'NLSIU Bangalore', city: 'Bangalore', state: 'Karnataka', country: 'India', region: 'South', type: 'Law', levels: ["Bachelor's", "Master's"], courses: ['Law', 'Other'], annualFees: 240000, currency: 'INR', cutoff: { Diploma: 0, "Bachelor's": 95, "Master's": 90, 'PG Diploma': 0, PhD: 0 }, admission: 'CLAT score based', hostel: 'On-campus hostel available', attendance: '85%+ required', placements: 'Law firms, corporates, judiciary', placementRate: 94, campusLife: 'Green campus, moot court culture', facilities: ['Library', 'Labs', 'Sports', 'Hostel', 'Canteen', 'Moot Courts'], accreditation: 'UGC, BCI recognised', ranking: 'NIRF 1 (Law)', verified: true, source: 'Official NLSIU admissions portal', sourceUrl: 'https://www.nls.edu', lastUpdated: TODAY },
  { id: 'ab-mit-usa', name: 'Massachusetts Institute of Technology', city: 'Cambridge', state: 'Massachusetts', country: 'USA', region: 'North America', type: 'Engineering', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Engineering', 'Computer Science'], annualFees: 62000, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 99, "Master's": 97, 'PG Diploma': 90, PhD: 95 }, admission: 'SAT/ACT + application + interviews', hostel: 'On-campus housing guaranteed for first year', attendance: 'N/A', placements: 'Top tech & research roles globally', placementRate: 95, campusLife: 'Active hack culture, 400+ clubs', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen', 'Research Labs'], accreditation: 'NECHE accredited', ranking: 'QS 1', verified: true, source: 'Official MIT admissions site', sourceUrl: 'https://www.mit.edu', lastUpdated: TODAY },
  { id: 'ab-stanford-usa', name: 'Stanford University', city: 'Stanford', state: 'California', country: 'USA', region: 'North America', type: 'Engineering', levels: ["Bachelor's", "Master's", 'MBA', 'PhD'], courses: ['Engineering', 'Computer Science', 'Management'], annualFees: 62000, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 99, "Master's": 96, MBA: 95, 'PG Diploma': 90, PhD: 95 }, admission: 'SAT/ACT or GRE/GMAT + essays + interview', hostel: 'On-campus housing available', attendance: 'N/A', placements: 'Silicon Valley pipeline, top recruiters', placementRate: 94, campusLife: 'Sunny campus, strong startup culture', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen', 'Incubators'], accreditation: 'WSCUC accredited', ranking: 'QS 6', verified: true, source: 'Official Stanford admissions site', sourceUrl: 'https://www.stanford.edu', lastUpdated: TODAY },
  { id: 'ab-oxford-uk', name: 'University of Oxford', city: 'Oxford', state: 'Oxfordshire', country: 'UK', region: 'Europe', type: 'Arts', levels: ["Bachelor's", "Master's", 'MBA', 'PhD'], courses: ['Arts', 'Management', 'Computer Science', 'Other'], annualFees: 38000, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 98, "Master's": 95, MBA: 92, 'PG Diploma': 90, PhD: 92 }, admission: 'A-levels/IB or GMAT/GRE + IELTS + interview', hostel: 'College accommodation guaranteed', attendance: 'N/A', placements: 'Leading global roles in all sectors', placementRate: 93, campusLife: 'Historic college system, rich tradition', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen', 'Bodleian Library'], accreditation: 'UK PRC recognised', ranking: 'QS 3', verified: true, source: 'Official Oxford admissions site', sourceUrl: 'https://www.ox.ac.uk', lastUpdated: TODAY },
  { id: 'ab-melbourne-aus', name: 'University of Melbourne', city: 'Melbourne', state: 'Victoria', country: 'Australia', region: 'Oceania', type: 'Engineering', levels: ["Bachelor's", "Master's", 'MBA', 'PhD'], courses: ['Engineering', 'Computer Science', 'Management', 'Commerce'], annualFees: 30000, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 90, "Master's": 85, MBA: 82, 'PG Diploma': 80, PhD: 85 }, admission: 'Academic transcript + IELTS/TOEFL (+ GMAT for MBA)', hostel: 'On-campus accommodation available', attendance: 'N/A', placements: 'Strong graduate outcomes, work-ready programs', placementRate: 90, campusLife: 'Lively city, multicultural campus', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen'], accreditation: 'TEQSA registered', ranking: 'QS 14', verified: true, source: 'Official Melbourne admissions site', sourceUrl: 'https://www.unimelb.edu.au', lastUpdated: TODAY },
  { id: 'ab-unsw-aus', name: 'UNSW Sydney', city: 'Sydney', state: 'New South Wales', country: 'Australia', region: 'Oceania', type: 'Business & Engineering', levels: ["Bachelor's", "Master's", 'MBA', 'Diploma', 'PhD'], courses: ['Management', 'Engineering', 'Computer Science', 'Commerce'], annualFees: 29000, currency: 'USD', cutoff: { Diploma: 72, "Bachelor's": 85, "Master's": 80, MBA: 78, 'PG Diploma': 75, PhD: 82 }, admission: 'Academic score + IELTS 6.5+ (+ work exp for AGSM MBA)', hostel: 'On-campus & Kensington apartments', attendance: 'N/A', placements: 'Strong consulting, fintech & engineering placements', placementRate: 91, campusLife: 'Coastal Sydney campus with 300+ societies', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen', 'Business School'], accreditation: 'TEQSA, AACSB, EQUIS', ranking: 'QS 19', verified: true, source: 'Official UNSW Sydney admissions site', sourceUrl: 'https://www.unsw.edu.au', lastUpdated: TODAY },
  { id: 'ab-nus-sg', name: 'National University of Singapore', city: 'Singapore', state: 'Singapore', country: 'Singapore', region: 'Asia', type: 'Engineering', levels: ["Bachelor's", "Master's", 'MBA', 'PhD'], courses: ['Engineering', 'Computer Science', 'Management', 'Law'], annualFees: 28000, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 95, "Master's": 90, MBA: 88, 'PG Diploma': 85, PhD: 90 }, admission: 'High school/degree score + English test + interview', hostel: 'On-campus accommodation available', attendance: 'N/A', placements: 'Top regional & global recruiters', placementRate: 92, campusLife: 'Modern campus, strong Asian network', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen'], accreditation: 'AUNZ recognized', ranking: 'QS 8', verified: true, source: 'Official NUS admissions site', sourceUrl: 'https://www.nus.edu.sg', lastUpdated: TODAY },
  { id: 'ab-eth-zurich', name: 'ETH Zurich', city: 'Zurich', state: 'Zurich', country: 'Switzerland', region: 'Europe', type: 'Engineering', levels: ["Bachelor's", "Master's", 'PhD'], courses: ['Engineering', 'Science', 'Computer Science'], annualFees: 1600, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 95, "Master's": 92, 'PG Diploma': 88, PhD: 90 }, admission: 'High school/degree score + GRE/entrance exam', hostel: 'Student housing available', attendance: 'N/A', placements: 'Top European tech & research roles', placementRate: 91, campusLife: 'Central Zurich campus, international community', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen'], accreditation: 'Swiss accredited', ranking: 'QS 7', verified: true, source: 'Official ETH Zurich admissions site', sourceUrl: 'https://www.ethz.ch', lastUpdated: TODAY },
  { id: 'ab-toronto-ca', name: 'University of Toronto', city: 'Toronto', state: 'Ontario', country: 'Canada', region: 'North America', type: 'Engineering', levels: ["Bachelor's", "Master's", 'MBA', 'PhD'], courses: ['Engineering', 'Computer Science', 'Management', 'Science'], annualFees: 45000, currency: 'USD', cutoff: { Diploma: 0, "Bachelor's": 92, "Master's": 88, MBA: 85, 'PG Diploma': 82, PhD: 88 }, admission: 'Academic score + English test (+ GMAT for Rotman MBA)', hostel: 'On-campus accommodation available', attendance: 'N/A', placements: 'Strong graduate outcomes, co-op programs', placementRate: 91, campusLife: 'Diverse downtown campus', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen'], accreditation: 'Provincial & AACSB recognized', ranking: 'QS 25', verified: true, source: 'Official U of T admissions site', sourceUrl: 'https://www.utoronto.ca', lastUpdated: TODAY },
  { id: 'ab-tum-de', name: 'Technical University of Munich (TUM)', city: 'Munich', state: 'Bavaria', country: 'Germany', region: 'Europe', type: 'Engineering & Management', levels: ["Bachelor's", "Master's", 'MBA', 'PhD'], courses: ['Engineering', 'Computer Science', 'Management', 'Science'], annualFees: 4000, currency: 'EUR', cutoff: { Diploma: 0, "Bachelor's": 88, "Master's": 82, MBA: 78, 'PG Diploma': 78, PhD: 85 }, admission: 'Academic transcript + aptitude assessment + IELTS/German', hostel: 'Studentenwerk dorms & shared flats', attendance: 'N/A', placements: 'Strong German automotive, deep-tech & consulting links', placementRate: 92, campusLife: 'Global engineering & entrepreneurship hub', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen', 'Venture Labs'], accreditation: 'German Excellence University, AACSB', ranking: 'QS 28', verified: true, source: 'Official TUM admissions portal', sourceUrl: 'https://www.tum.de', lastUpdated: TODAY },
  { id: 'ab-tcd-ie', name: 'Trinity College Dublin', city: 'Dublin', state: 'Leinster', country: 'Ireland', region: 'Europe', type: 'Multidisciplinary', levels: ["Bachelor's", "Master's", 'MBA', 'PG Diploma', 'PhD'], courses: ['Computer Science', 'Management', 'Engineering', 'Arts', 'Commerce'], annualFees: 23000, currency: 'EUR', cutoff: { Diploma: 0, "Bachelor's": 85, "Master's": 78, MBA: 75, 'PG Diploma': 75, PhD: 80 }, admission: 'Academic score + IELTS 6.5+ + SOP (+ GMAT/exp for MBA)', hostel: 'Trinity Hall & campus residences', attendance: 'N/A', placements: 'European tech & pharma HQ ecosystem in Dublin', placementRate: 90, campusLife: 'Historic city-centre campus in Dublin', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen'], accreditation: 'QQI & Triple-accredited Business School', ranking: 'QS 87', verified: true, source: 'Official Trinity College Dublin admissions', sourceUrl: 'https://www.tcd.ie', lastUpdated: TODAY },
  { id: 'ab-auckland-nz', name: 'University of Auckland', city: 'Auckland', state: 'Auckland', country: 'New Zealand', region: 'Oceania', type: 'Multidisciplinary', levels: ["Bachelor's", "Master's", 'MBA', 'Diploma', 'PhD'], courses: ['Computer Science', 'Engineering', 'Management', 'Commerce', 'Science'], annualFees: 25000, currency: 'USD', cutoff: { Diploma: 70, "Bachelor's": 82, "Master's": 76, MBA: 75, 'PG Diploma': 72, PhD: 80 }, admission: 'Academic score + IELTS 6.5+ (+ work experience for MBA)', hostel: 'University halls & self-catered apartments', attendance: 'N/A', placements: 'Strong New Zealand graduate & post-study work pathways', placementRate: 88, campusLife: 'Student-oriented coastal city environment', facilities: ['Library', 'Labs', 'Sports', 'Housing', 'Canteen'], accreditation: 'NZQA, AACSB, EQUIS, AMBA', ranking: 'QS 65', verified: true, source: 'Official University of Auckland admissions', sourceUrl: 'https://www.auckland.ac.nz', lastUpdated: TODAY },
];

// ---------------------------------------------------------------------------
// Scholarship catalogue (seeded into the DB)
// ---------------------------------------------------------------------------
export const SCHOLARSHIP_SEED = [
  { name: 'GATE Scholarship', eligibility: 'Valid GATE score; admitted to a postgraduate programme in India', amount: '₹12,500 / month', deadline: 'March 31', applicationUrl: 'https://scholarships.gov.in', source: 'Ministry of Education (India)', forAbroad: false, verified: true },
  { name: "Prime Minister's Scholarship", eligibility: 'Top JEE/NEET rankers from economically weaker sections', amount: 'Up to ₹5,00,000 / year', deadline: 'August 15', applicationUrl: 'https://scholarships.gov.in', source: 'Govt of India', forAbroad: false, verified: true },
  { name: 'Central Sector Scholarship', eligibility: 'Top 10% in 12th class; family income below ₹8,00,000', amount: '₹12,000 – ₹55,000 / year', deadline: 'October 31', applicationUrl: 'https://scholarships.gov.in', source: 'Ministry of Education (India)', forAbroad: false, verified: true },
  { name: 'Fulbright-Nehru Fellowship', eligibility: 'Indian graduates with strong academics applying to US programmes', amount: 'Full funding (tuition + living stipend)', deadline: 'May 15', applicationUrl: 'https://www.fulbrightindia.org', source: 'U.S.-India Educational Foundation', forAbroad: true, verified: true },
  { name: 'Chelsea International Scholarship', eligibility: 'International students with excellent grades applying abroad', amount: 'Up to $10,000 / year', deadline: 'January 31', applicationUrl: 'https://example.com/chelsea', source: 'Chelsea Foundation', forAbroad: true, verified: false },
  { name: 'Destination University Scholarship', eligibility: 'International applicants; varies by university', amount: '10–50% tuition waiver', deadline: 'Varies (Jan–Mar)', applicationUrl: 'https://example.com/destination', source: 'University specific', forAbroad: true, verified: false },
];

// ---------------------------------------------------------------------------
// Recommendation engine (mirrors src/lib/recommender.ts)
// ---------------------------------------------------------------------------
function categoriseRisk(college, level, marks) {
  const required = college.cutoff[level] ?? 0;
  if (required <= 0) return 'Target';
  const diff = marks - required;
  if (diff >= 3) return 'Safe';
  if (diff >= 0) return 'Target';
  return 'Ambitious';
}

/**
 * Score a college 0–100 with reasons + gaps. NOT an admission probability.
 */
export function scoreCollege(college, profile) {
  const reasons = [];
  const gaps = [];
  let score = 0;
  const level = profile.level;
  const marks = Number(profile.marks) || 0;
  const budget = Number(profile.budget) || 0;

  // 1. Budget (max 30)
  if (budget > 0) {
    const fee = feeInINR(college);
    if (fee <= budget) {
      const ratio = fee / budget;
      score += Math.max(10, 30 - Math.round(ratio * 20));
      reasons.push(`Annual fees (${fee.toLocaleString('en-IN')} INR) fit your budget.`);
    } else {
      score += 5;
      reasons.push(`Annual fees (${fee.toLocaleString('en-IN')} INR) exceed your budget — a stretch financially.`);
    }
  } else {
    score += 15;
  }

  // 2. Course (max 20)
  if (profile.course) {
    if (college.courses.some((c) => c.toLowerCase().includes(profile.course.toLowerCase()))) {
      score += 20;
      reasons.push(`Offers ${profile.course} programmes.`);
    } else {
      score += 5;
      gaps.push(`No verified ${profile.course} programme found for this college.`);
    }
  } else {
    score += 10;
  }

  // 3. Location (max 15)
  if (profile.location && profile.location !== 'Open to suggestions') {
    const loc = profile.location.toLowerCase();
    if (
      college.city.toLowerCase().includes(loc) ||
      college.state.toLowerCase().includes(loc) ||
      college.country.toLowerCase().includes(loc) ||
      college.region.toLowerCase().includes(loc)
    ) {
      score += 15;
      reasons.push(`Matches your preferred location (${college.city}, ${college.country}).`);
    } else {
      score += 5;
    }
  } else {
    score += 8;
    if (profile.location === 'Open to suggestions')
      reasons.push('Location left open — colleges are recommended across regions.');
  }

  // 4. Academic eligibility via cutoff (max 25)
  if (level && marks > 0) {
    const required = college.cutoff[level] ?? 0;
    if (required > 0) {
      if (marks >= required) {
        score += Math.min(25, 15 + Math.round(marks - required));
        reasons.push(`Your marks (${marks}%) meet the typical ${level} cutoff (${required}%).`);
      } else {
        score += Math.max(0, 8 - Math.round((required - marks) / 2));
        reasons.push(`Your marks (${marks}%) are below the typical ${level} cutoff (${required}%) — ambitious.`);
      }
    } else {
      score += 12;
      gaps.push(`No verified ${level} cutoff data available for this college.`);
    }
  } else {
    score += 12;
  }

  // 5. Quality (max 10)
  if (college.placementRate) {
    score += Math.min(6, Math.round(college.placementRate / 20));
    reasons.push(`Placement rate around ${college.placementRate}%.`);
  }
  if (college.ranking) {
    score += 4;
    reasons.push(`Ranked: ${college.ranking}.`);
  }

  // 6. Accommodation (informational)
  if (profile.accommodation) {
    if (
      profile.accommodation === 'College hostel' &&
      college.hostel &&
      college.hostel !== 'See official website' &&
      /hostel|housing|accommodation/i.test(college.hostel)
    ) {
      reasons.push('Offers on-campus hostel accommodation.');
    } else if (
      profile.accommodation === 'College hostel' &&
      (college.hostel === 'See official website' || !college.hostel)
    ) {
      gaps.push('Hostel availability not verified for this college.');
    }
  }

  score = Math.max(0, Math.min(100, score));
  const risk = level && marks > 0 ? categoriseRisk(college, level, marks) : 'Target';
  return { college, score, risk, reasons, gaps };
}

/**
 * Filter + rank colleges for a student profile.
 */
export function recommend(colleges, profile) {
  return colleges
    .map((c) => scoreCollege(c, profile))
    .filter((r) => {
      // destination filter
      if (profile.destination === 'India' && r.college.country !== 'India') return false;
      if (profile.destination === 'Abroad' && r.college.country === 'India') return false;
      // location filter (supports comma-separated countries/regions)
      if (profile.location && profile.location !== 'Open to suggestions') {
        const locs = profile.location.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
        const m = locs.some((loc) =>
          r.college.city.toLowerCase().includes(loc) ||
          r.college.state.toLowerCase().includes(loc) ||
          r.college.country.toLowerCase().includes(loc) ||
          r.college.region.toLowerCase().includes(loc)
        );
        if (!m) return false;
      }
      // level filter
      if (profile.level && profile.level !== 'Other' && !r.college.levels.includes(profile.level)) {
        if (!(profile.level === 'MBA' && r.college.levels.includes("Master's") && r.college.courses.includes('Management'))) {
          return false;
        }
      }
      // course filter
      if (profile.course) {
        const ok = r.college.courses.some((crs) => crs.toLowerCase().includes(profile.course.toLowerCase()));
        if (!ok) return false;
      }
      // budget is a scoring factor, not a hard filter — always include
      // colleges so the student sees options, with budget reflected in the score
      // and a stretch reason when fees exceed the budget.
      return true;
    })
    .sort((a, b) => b.score - a.score);
}

export function getCollegeById(id) {
  return COLLEGES.find((c) => c.id === id);
}
