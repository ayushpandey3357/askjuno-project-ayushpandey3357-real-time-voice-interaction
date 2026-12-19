// ============================================================================
// ASK JUNO — recommendation engine
// ============================================================================
//
// Computes a transparent RECOMMENDATION SCORE (0–100) for each college
// based on budget compatibility, course availability, location preference,
// academic eligibility, cutoffs, accreditation and placement performance.
//
// IMPORTANT: this is NOT an admission probability. It tells the student how
// well a college matches their stated preferences — not whether they will be
// admitted. Colleges missing data are not penalised; the gap is explained.
// ============================================================================

import { annualCostINR, displayUniversityName, feeInINR } from '../data';
import type {
  College,
  ProgrammeLevel,
  Recommendation,
  RiskCategory,
  StudentProfile,
} from '../types';

/**
 * Categorise a college by how the student's marks compare to the cutoff.
 */
export function categoriseRisk(
  college: College,
  level: ProgrammeLevel,
  marks: number
): RiskCategory {
  const required = college.cutoff[level] ?? 0;
  if (required <= 0) return 'Target'; // no cutoff data
  const diff = marks - required;
  if (diff >= 3) return 'Safe';
  if (diff >= 0) return 'Target';
  return 'Ambitious';
}

/**
 * Compute a 0–100 recommendation score with reasons and caveats.
 */
export function scoreCollege(
  college: College,
  profile: StudentProfile
): Recommendation {
  const reasons: string[] = [];
  const gaps: string[] = [];
  let score = 0;

  const level = profile.level;
  const marks = Number(profile.marks) || 0;
  const budget = Number(profile.budget) || 0;

  // 1. Budget compatibility (max 30)
  if (budget > 0) {
    // Compare all-in annual cost (tuition + living) with the stated budget.
    const fee = annualCostINR(college);
    if (fee <= budget) {
      const ratio = fee / budget;
      const pts = 30 - Math.round(ratio * 20);
      score += Math.max(10, pts);
      reasons.push(
        `Estimated annual cost, tuition + living (${fee.toLocaleString('en-IN')} INR) fits your budget.`
      );
    } else {
      score += 5;
      reasons.push(
        `Estimated annual cost, tuition + living (${fee.toLocaleString('en-IN')} INR) exceeds your budget — this is a stretch financially.`
      );
    }
  } else {
    score += 15; // no budget specified — neutral
  }

  // 2. Course availability (max 20)
  if (profile.course) {
    if (college.courses.some((c) => c.toLowerCase().includes(profile.course!.toLowerCase()))) {
      score += 20;
      reasons.push(`Offers ${profile.course} programmes.`);
    } else {
      score += 5;
      gaps.push(`No verified ${profile.course} programme found for this college.`);
    }
  } else {
    score += 10;
  }

  // 3. Location preference (max 15)
  if (
    profile.location &&
    profile.location !== 'Open to suggestions' &&
    profile.location !== 'Other' &&
    profile.location !== 'Other countries'
  ) {
    const locs = profile.location.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
    if (
      locs.some((loc) =>
        college.city.toLowerCase().includes(loc) ||
        college.state.toLowerCase().includes(loc) ||
        college.country.toLowerCase().includes(loc) ||
        college.region.toLowerCase().includes(loc)
      )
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
        const margin = marks - required;
        score += Math.min(25, 15 + Math.round(margin));
        reasons.push(
          `Your marks (${marks}%) meet the typical ${level} cutoff (${required}%).`
        );
      } else {
        score += Math.max(0, 8 - Math.round((required - marks) / 2));
        reasons.push(
          `Your marks (${marks}%) are below the typical ${level} cutoff (${required}%) — this is an ambitious option.`
        );
      }
    } else {
      score += 12;
      gaps.push(`No verified ${level} cutoff data available for this college.`);
    }
  } else {
    score += 12;
  }

  // 5. Quality signals (max 10)
  if (college.placementRate) {
    score += Math.min(6, Math.round(college.placementRate / 20));
    reasons.push(`Placement rate around ${college.placementRate}%.`);
  }
  if (college.ranking) {
    score += 4;
    reasons.push(`Ranked: ${college.ranking}.`);
  }
  if (college.accreditation && college.accreditation !== 'See official website') {
    reasons.push(`${college.accreditation}.`);
  }

  // 6. Accommodation preference (informational, max 0 — does not penalise)
  // Accommodation is a preference, not a hard filter. We note alignment
  // transparently but do not reduce the score for mismatches (explained as
  // a gap instead), per the "don't penalise missing data" principle.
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
  const risk =
    level && marks > 0 ? categoriseRisk(college, level, marks) : 'Target';

  return {
    college,
    score,
    risk,
    reasons,
    gaps,
  };
}

/**
 * Score and rank a list of colleges against the student profile.
 */
export function recommend(
  colleges: College[],
  profile: StudentProfile
): Recommendation[] {
  return colleges
    .map((c) => scoreCollege(c, profile))
    .sort((a, b) => b.score - a.score);
}

/**
 * Build side-by-side comparison rows for three colleges.
 */
export function buildComparison(colleges: College[]): {
  label: string;
  values: string[];
}[] {
  return [
    {
      label: 'Tuition fees',
      values: colleges.map(
        (c) =>
          `${c.currency === 'INR' ? '₹' : c.currency === 'EUR' ? '€' : c.currency === 'GBP' ? '£' : '$'}${c.annualFees.toLocaleString('en-IN')} / yr`
      ),
    },
    {
      label: 'Programme duration',
      values: colleges.map((c) => c.programmeDuration || (c.country === 'UK' || c.country === 'Ireland' ? '1–2 yrs (PG) · 3–4 yrs (UG)' : '1.5–2 yrs (PG) · 3–4 yrs (UG)')),
    },
    {
      label: 'Eligibility',
      values: colleges.map((c) => c.admission),
    },
    {
      label: 'Scholarships',
      values: colleges.map((c) => c.scholarshipInfo || 'Merit & need-based awards (check official portal)'),
    },
    {
      label: 'Application deadline',
      values: colleges.map((c) => c.applicationDeadline || 'Check official admissions calendar'),
    },
    {
      label: 'Location',
      values: colleges.map((c) => `${c.city}, ${c.country}`),
    },
    {
      label: 'Accommodation estimates',
      values: colleges.map((c) => c.accommodationEstimate || c.hostel),
    },
    {
      label: 'Placements',
      values: colleges.map((c) => c.placements),
    },
    {
      label: 'Ranking',
      values: colleges.map((c) => c.ranking || '—'),
    },
    {
      label: 'Accreditation',
      values: colleges.map((c) => c.accreditation),
    },
  ];
}

/**
 * Identify strengths and weaknesses across a comparison set.
 */
export function compareStrengths(colleges: College[]): {
  strengths: string[];
  weaknesses: string[];
} {
  const strengths: string[] = [];
  const weaknesses: string[] = [];

  // Cheapest
  const cheapest = [...colleges].sort(
    (a, b) => feeInINR(a) - feeInINR(b)
  )[0];
  if (cheapest)
    strengths.push(`${displayUniversityName(cheapest)} has the lowest annual fees.`);

  // Best placement
  const bestPlacement = [...colleges]
    .filter((c) => c.placementRate)
    .sort((a, b) => (b.placementRate ?? 0) - (a.placementRate ?? 0))[0];
  if (bestPlacement?.placementRate)
    strengths.push(
      `${displayUniversityName(bestPlacement)} has the highest placement rate (${bestPlacement.placementRate}%).`
    );

  // Best ranking
  const ranked = colleges.filter((c) => c.ranking).sort((a, b) => {
    const ra = parseRank(a.ranking);
    const rb = parseRank(b.ranking);
    return ra - rb;
  })[0];
  if (ranked?.ranking)
    strengths.push(`${displayUniversityName(ranked)} has the strongest ranking (${ranked.ranking}).`);

  // Gaps
  colleges.forEach((c) => {
    if (!c.placementRate) weaknesses.push(`${displayUniversityName(c)}: placement data not verified.`);
    if (!c.accreditation || c.accreditation === 'See official website')
      weaknesses.push(`${displayUniversityName(c)}: accreditation not verified.`);
    if (!c.ranking) weaknesses.push(`${displayUniversityName(c)}: no verified ranking available.`);
  });

  return { strengths, weaknesses };
}

function parseRank(rank?: string): number {
  if (!rank) return 9999;
  const m = rank.match(/\d+/);
  return m ? parseInt(m[0], 10) : 9999;
}
