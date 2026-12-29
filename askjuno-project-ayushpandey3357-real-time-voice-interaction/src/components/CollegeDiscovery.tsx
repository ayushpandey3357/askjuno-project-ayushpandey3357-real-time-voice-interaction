// ============================================================================
// ASK JUNO — College Discovery
// ============================================================================

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BadgeCheck,
  Heart,
  MapPin,
  Search,
  Wallet,
  SlidersHorizontal,
} from 'lucide-react';
import { getColleges, CollegeProviderError, PORTAL_UNAVAILABLE_MESSAGE } from '../lib/collegeService';
import { recommend } from '../lib/recommender';
import { annualCostINR, displayUniversityName, feeInINR, formatCollegeLocation, formatCourseFee, formatFees } from '../data';
import type { College, StudentProfile } from '../types';
import { Badge, Button, Card, EmptyState, LoadingState } from './ui';
import { formatLocationDisplay } from '../lib/valueFirst';
import { hasUniversityRankingPriority, sortByUniversityRanking } from '../lib/universityRanking';

type SortKey = 'relevance' | 'ranking' | 'fees-low' | 'fees-high' | 'placement';

export function CollegeDiscovery({
  profile,
  saved,
  setSaved,
  onOpenDetails,
}: {
  profile: StudentProfile;
  saved: Set<string>;
  setSaved: (s: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  onOpenDetails: (c: College) => void;
}) {
  const [query, setQuery] = useState('');
  const rankingPriority = hasUniversityRankingPriority(profile);
  const [sort, setSort] = useState<SortKey>(rankingPriority ? 'ranking' : 'relevance');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [colleges, setColleges] = useState<College[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    getColleges({
      destination: profile.destination || 'Both',
      location: profile.location,
      level: profile.level,
      course: profile.course,
      budget: Number(profile.budget) || 0,
    })
      .then((c) => {
        setColleges(c);
        setLoading(false);
      })
      .catch((error: unknown) => {
        setError(
          error instanceof CollegeProviderError
            ? PORTAL_UNAVAILABLE_MESSAGE
            : 'Could not load colleges. Please try again.',
        );
        setLoading(false);
      });
  }, [profile.budget, profile.course, profile.destination, profile.level, profile.location]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    let list = colleges;
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (c) =>
          displayUniversityName(c).toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q) ||
          c.country.toLowerCase().includes(q) ||
          c.courses.some((crs) => crs.toLowerCase().includes(q))
      );
    }
    const recs = recommend(list, profile);
    const scored = recs.map((r) => r.college);
    switch (sort) {
      case 'ranking':
        return sortByUniversityRanking(scored, (college) => college);
      case 'fees-low':
        return scored.sort((a, b) => feeInINR(a) - feeInINR(b));
      case 'fees-high':
        return scored.sort((a, b) => feeInINR(b) - feeInINR(a));
      case 'placement':
        return scored.sort(
          (a, b) => (b.placementRate ?? 0) - (a.placementRate ?? 0)
        );
      default:
        return scored;
    }
  }, [colleges, query, sort, profile]);

  const toggleSave = (id: string) =>
    setSaved((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="space-y-5">
      {/* Search + sort */}
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-neutral-300 bg-white px-3 py-2">
            <Search className="size-4 text-neutral-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search college, city, country or course…"
              className="flex-1 bg-transparent text-sm outline-none placeholder:text-neutral-400"
            />
          </div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 text-neutral-400" />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm outline-none"
            >
              <option value="relevance">Relevance</option>
              <option value="ranking">University ranking (best first)</option>
              <option value="fees-low">Fees: Low to High</option>
              <option value="fees-high">Fees: High to Low</option>
              <option value="placement">Placement</option>
            </select>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {profile.destination && (
            <Badge tone="indigo">{profile.destination}</Badge>
          )}
          {profile.location && <Badge>{formatLocationDisplay(profile.location) || profile.location}</Badge>}
          {profile.level && <Badge>{profile.level}</Badge>}
          {profile.course && <Badge>{profile.course}</Badge>}
          {profile.budget && (
            <Badge tone="emerald">
              Budget: ₹{Number(profile.budget).toLocaleString('en-IN')}
            </Badge>
          )}
        </div>
      </Card>

      {/* Results */}
      {loading ? (
        <LoadingState label="Loading colleges…" />
      ) : error ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-rose-200 bg-rose-50 text-sm text-rose-700">
          <span>{error}</span>
          <Button onClick={load} variant="secondary">Retry</Button>
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search className="size-10" />}
          title="No results found."
          description="Try adjusting your search, filters, or restart the journey with different preferences."
          action={<Button onClick={load}>Retry</Button>}
        />
      ) : (
        <>
          <p className="text-sm text-neutral-500">
            {filtered.length} college{filtered.length !== 1 ? 's' : ''} found
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((c) => {
              const rec = recommend([c], profile)[0];
              const listedTuition = annualCostINR(c);
              const budgetNumber = Number(profile.budget) || 0;
              const tuitionFits = listedTuition > 0 && budgetNumber > 0 && listedTuition <= budgetNumber;
              const affordable = tuitionFits;
              return (
                <Card key={c.id} className="flex flex-col gap-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold leading-tight">
                        {displayUniversityName(c)}
                      </h3>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-neutral-500">
                        <MapPin className="size-3" /> {formatCollegeLocation(c)}
                      </p>
                    </div>
                    <button
                      onClick={() => toggleSave(c.id)}
                      className={`rounded-full p-1.5 transition ${
                        saved.has(c.id)
                          ? 'bg-rose-500 text-white'
                          : 'bg-neutral-100 text-neutral-400 hover:bg-rose-100 hover:text-rose-500'
                      }`}
                    >
                      <Heart className="size-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="indigo">{c.type}</Badge>
                    {c.courses.slice(0, 2).map((crs) => (
                      <Badge key={crs}>{crs}</Badge>
                    ))}
                    {c.verified && (
                      <Badge tone="emerald">
                        <BadgeCheck className="size-3" /> Verified
                      </Badge>
                    )}
                  </div>
                  {c.courseDetails && c.courseDetails.length > 0 && (
                    <ul className="space-y-1">
                      {c.courseDetails.slice(0, 2).map((course) => (
                        <li
                          key={`${course.name}-${course.level ?? ''}`}
                          className="flex items-start justify-between gap-2 text-xs"
                        >
                          <span className="truncate text-neutral-700">{course.name}</span>
                          <span className="shrink-0 text-neutral-400">
                            {[course.level, course.fee ? formatCourseFee(course) : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </li>
                      ))}
                      {c.courseDetails.length > 2 && (
                        <li className="text-[11px] text-neutral-400">
                          +{c.courseDetails.length - 2} more course
                          {c.courseDetails.length - 2 > 1 ? 's' : ''}
                        </li>
                      )}
                    </ul>
                  )}
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex flex-col gap-0.5 text-neutral-500">
                      <span className="flex items-center gap-1">
                        <Wallet className="size-3" /> {formatFees(c)}
                      </span>
                      <span className="text-[11px] text-neutral-400">
                        {tuitionFits
                          ? `Listed tuition ≈ ₹${listedTuition.toLocaleString('en-IN')}/yr · living costs: Information currently unavailable.`
                          : listedTuition > 0 && budgetNumber > 0
                            ? `Listed tuition ≈ ₹${listedTuition.toLocaleString('en-IN')}/yr · above budget before living costs`
                            : rec.budgetStatusLabel}
                      </span>
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 font-medium ${
                        affordable
                          ? 'bg-emerald-50 text-emerald-700'
                          : rec.budgetStatus === 'above_budget'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-neutral-100 text-neutral-600'
                      }`}
                    >
                      {rec.budgetStatusLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="truncate text-xs text-neutral-400">
                      {rec.eligibilityStatus === 'eligible'
                        ? 'Eligible (published criteria)'
                        : rec.eligibilityStatus === 'potentially_eligible'
                          ? 'Potentially eligible'
                          : rec.eligibilityStatus === 'does_not_meet_published_requirements'
                            ? 'Does not meet published requirements'
                            : 'Missing eligibility information'}
                    </span>
                    <Button
                      variant="ghost"
                      onClick={() => onOpenDetails(c)}
                      className="gap-1"
                    >
                      Details <ArrowUpRight className="size-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
