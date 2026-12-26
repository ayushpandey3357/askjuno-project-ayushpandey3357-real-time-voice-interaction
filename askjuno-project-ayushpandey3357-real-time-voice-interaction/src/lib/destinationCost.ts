// ============================================================================
// ASK JUNO — generic budget bands
// ============================================================================
// No country tuition or living-cost figures live here. The onboarding budget
// question uses these neutral INR bands only; live tuition comes from
// MeetUniversity and living costs are shown as "Information currently
// unavailable." because no connected API provides them.
// ============================================================================

export type CostBand = {
  label: string;
  /** Lower edge in ₹ lakh. */
  fromLakh: number;
  /** Value stored when the band is picked (the band's upper cap in ₹). */
  capINR: number;
};

const lakh = (value: number) => Math.round(value * 100000);

const band = (label: string, fromLakh: number, capLakh: number): CostBand => ({
  label,
  fromLakh,
  capINR: lakh(capLakh),
});

export const BUDGET_PRESETS: CostBand[] = [
  band('Under ₹10 lakh', 0, 10),
  band('₹10–20 lakh', 10, 20),
  band('₹20–35 lakh', 20, 35),
  band('₹35–50 lakh', 35, 50),
  band('₹50 lakh+', 50, 75),
];

export const BUDGET_PRESETS_ABROAD = BUDGET_PRESETS;

export function budgetPresetsFor(
  _destination?: string,
  _location?: string,
): CostBand[] {
  return BUDGET_PRESETS;
}

export function budgetLabelFor(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return 'Not shared';
  const match = BUDGET_PRESETS.find((item) => value <= item.capINR);
  return match ? match.label : '₹75 lakh+';
}

/** No live floor is known before the API is called. */
export function abroadCostFloorINR(_location?: string): number | null {
  return null;
}

/** Living costs are not provided by the connected APIs. */
export function livingPerYearFor(_countryKey: string | null, _currency?: string): number | null {
  return null;
}
