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
      // level filter. MBA requires a verified MBA-titled postgraduate row.
      if (profile.level === 'MBA') {
        const details = Array.isArray(r.college.courseDetails) ? r.college.courseDetails : [];
        const hasVerifiedMba = details.some((course) =>
          /\bMBA\b|master of business administration/i.test(String(course.name || '')) &&
          (course.level === "Master's" || course.level === 'MBA'),
        );
        if (!hasVerifiedMba) return false;
      } else if (profile.level && profile.level !== 'Other' && !r.college.levels.includes(profile.level)) {
        return false;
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

