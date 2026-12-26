// ============================================================================
// ASK JUNO — College Details
// ============================================================================

import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  GraduationCap,
  Home,
  MapPin,
  Trophy,
  ShieldCheck,
} from 'lucide-react';
import { scoreCollege } from '../lib/recommender';
import { annualCostINR, displayUniversityName, formatCollegeLocation, formatCourseFee, formatFees } from '../data';
import type { College, StudentProfile } from '../types';
import { Badge, Button, Card } from './ui';

export function CollegeDetails({
  college,
  profile,
  onBack,
  onCompare,
}: {
  college: College;
  profile: StudentProfile;
  onBack: () => void;
  onCompare: (c: College) => void;
}) {
  const rec = scoreCollege(college, profile);

  const sections = [
    {
      label: 'Overview',
      icon: <Building2 className="size-4 text-indigo-600" />,
      content: college.campusLife,
    },
    // When the provider lists individual courses, they get their own card below.
    ...(college.courseDetails?.length
      ? []
      : [
          {
            label: 'Programmes & courses',
            icon: <GraduationCap className="size-4 text-indigo-600" />,
            content: college.levels.join(', ') + ' · ' + college.courses.join(', '),
          },
        ]),
    {
      label: 'Eligibility',
      icon: <ShieldCheck className="size-4 text-indigo-600" />,
      content: `${rec.eligibilitySummary} ${rec.programmeEligibility.map((item) => `${item.programmeName}: ${item.label}.`).join(' ')}`,
    },
    {
      label: 'Admission',
      icon: <ShieldCheck className="size-4 text-indigo-600" />,
      content: 'Information currently unavailable. The connected API does not return admission requirements.',
    },
    {
      label: 'Hostel & accommodation',
      icon: <Home className="size-4 text-indigo-600" />,
      content: college.hostel,
    },
    {
      label: 'Placements',
      icon: <Trophy className="size-4 text-indigo-600" />,
      content: college.placements,
    },
    {
      label: 'Accreditation',
      icon: <ShieldCheck className="size-4 text-indigo-600" />,
      content: college.accreditation,
    },
  ];

  return (
    <div className="space-y-5">
      <Button variant="ghost" onClick={onBack} className="gap-1">
        <ArrowLeft className="size-4" /> Back
      </Button>

      {/* Header card */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-serif text-2xl font-semibold">{displayUniversityName(college)}</h2>
              {college.verified ? (
                <Badge tone="emerald">
                  <BadgeCheck className="size-3" /> Verified
                </Badge>
              ) : (
                <Badge tone="amber">Unverified</Badge>
              )}
            </div>
            <p className="mt-1 flex items-center gap-1 text-sm text-neutral-500">
              <MapPin className="size-3.5" /> {formatCollegeLocation(college)}
            </p>
            <p className="mt-1 text-xs text-neutral-400">
              Data source: {college.source} · Last updated {college.lastUpdated}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="text-xs text-neutral-400">Eligibility & cost</span>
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
          </div>
        </div>

        {/* Quick stats */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Annual fees" value={formatFees(college)} />
          <Stat label="Listed tuition (INR)" value={rec.matchPercent === null && annualCostINR(college) <= 0 ? 'Information currently unavailable.' : `₹${annualCostINR(college).toLocaleString('en-IN')}`} />
          <Stat
            label="Placement rate"
            value={college.placementRate ? `${college.placementRate}%` : '—'}
          />
          <Stat label="Ranking" value={college.ranking || '—'} />
          <Stat label="Type" value={college.type} />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onCompare(college)}>Compare</Button>
          <Button variant="secondary" onClick={() => window.open(college.sourceUrl, '_blank')}>
            Official site <ArrowUpRight className="size-3.5" />
          </Button>
        </div>
      </Card>

      {/* Why recommended */}
      {rec.reasons.length > 0 && (
        <Card className="bg-indigo-50/50 border-indigo-100">
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <Sparkles /> Why this college is recommended
          </h3>
          <ul className="space-y-1 text-sm text-neutral-700">
            {rec.reasons.map((r, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-indigo-500">•</span>
                {r}
              </li>
            ))}
          </ul>
          {rec.gaps.length > 0 && (
            <div className="mt-3 rounded-lg bg-amber-50 p-3">
              <p className="text-xs font-medium text-amber-700">Data limitations</p>
              <ul className="mt-1 space-y-1 text-xs text-amber-700">
                {rec.gaps.map((g, i) => (
                  <li key={i}>• {g}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      {/* Courses listed by the provider (portal/API rows) */}
      {college.courseDetails && college.courseDetails.length > 0 && (
        <Card>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
            <GraduationCap className="size-4 text-indigo-600" /> Courses listed by {college.source}
          </h3>
          <div className="divide-y divide-neutral-100">
            {college.courseDetails.map((course) => (
              <div
                key={`${course.name}-${course.level ?? ''}`}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-neutral-800">{course.name}</p>
                  <p className="text-xs text-neutral-400">
                    {[course.level, course.duration].filter(Boolean).join(' · ') || 'Level not listed'}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-neutral-600">{formatCourseFee(course)}</span>
                  {course.url && (
                    <a
                      href={course.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      Course page
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
          <p className="pt-2 text-[11px] text-neutral-400">
            Names, durations and fees are as listed by the provider; confirm current details with the
            university before applying.
          </p>
        </Card>
      )}

      {/* Detail sections */}
      <div className="grid gap-3 sm:grid-cols-2">
        {sections.map((s) => (
          <Card key={s.label} className="p-4">
            <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
              {s.icon} {s.label}
            </h3>
            <p className="text-sm text-neutral-600">{s.content}</p>
          </Card>
        ))}
      </div>

      {/* Facilities */}
      <Card>
        <h3 className="mb-2 text-sm font-semibold">Campus facilities</h3>
        <div className="flex flex-wrap gap-2">
          {college.facilities.length > 0 ? (
            college.facilities.map((f) => (
              <Badge key={f} tone="indigo">
                {f}
              </Badge>
            ))
          ) : (
            <span className="text-sm text-neutral-400">Not verified</span>
          )}
        </div>
      </Card>

      {/* Official links */}
      <Card className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">Official admissions</p>
          <p className="text-xs text-neutral-400">{college.source}</p>
        </div>
        <Button variant="secondary" onClick={() => window.open(college.sourceUrl, '_blank')}>
          Visit <ArrowUpRight className="size-3.5" />
        </Button>
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-neutral-50 p-3">
      <p className="text-[11px] text-neutral-400">{label}</p>
      <p className="mt-0.5 font-semibold text-neutral-800">{value}</p>
    </div>
  );
}

// local sparkles to avoid extra import noise
function Sparkles() {
  return (
    <span className="text-indigo-500">✦</span>
  );
}
