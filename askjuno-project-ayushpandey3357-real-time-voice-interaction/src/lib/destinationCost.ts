// ============================================================================
// ASK JUNO — destination cost table
// ============================================================================
//
// Single source of truth for what studying in a destination costs (INR per
// year, tuition + living). The budget chips, the Affordability & Cost Snapshot
// card, the "fit with your stated budget" row and the per-college all-in
// comparison all read from here, so they cannot contradict each other.
//
// Ranges are illustrative planning figures, not verified fee quotes. Keep the
// bands starting at each destination's real floor: a country whose cheapest
// year is ~₹28 lakh must never offer a "Under ₹15 lakh" option.
// ============================================================================

export type CostBand = {
  label: string;
  /** Lower edge in ₹ lakh — must equal the destination floor for the first band. */
  fromLakh: number;
  /** Value stored when the band is picked (the band's upper cap in ₹). */
  capINR: number;
};

export type DestinationCostProfile = {
  name: string;
  tuitionLakh: [number, number];
  livingLakh: [number, number];
  tuitionNote?: string;
  livingNote?: string;
  totalNote?: string;
  scholarship: string;
  /** Living cost used for per-college all-in comparisons (INR / year). */
  livingPerYearINR: number;
  bands: CostBand[];
};

const lakh = (value: number) => Math.round(value * 100000);

const band = (label: string, fromLakh: number, capLakh: number): CostBand => ({
  label,
  fromLakh,
  capINR: lakh(capLakh),
});

export const BUDGET_PRESETS = [
  band('Under ₹10 lakh', 1, 10),
  band('₹10–20 lakh', 10, 20),
  band('₹20–35 lakh', 20, 35),
  band('₹35–50 lakh', 35, 50),
  band('₹50 lakh+', 50, 75),
];

const UK_IRELAND_BANDS = [
  band('₹25–35 lakh', 25, 35),
  band('₹35–45 lakh', 35, 45),
  band('₹45–60 lakh', 45, 60),
  band('₹60 lakh+', 60, 75),
];

const AUSTRALIA_NZ_BANDS = [
  band('₹28–38 lakh', 28, 38),
  band('₹38–48 lakh', 38, 48),
  band('₹48–60 lakh', 48, 60),
  band('₹60 lakh+', 60, 75),
];

const CANADA_BANDS = [
  band('₹28–40 lakh', 28, 40),
  band('₹40–50 lakh', 40, 50),
  band('₹50–60 lakh', 50, 60),
  band('₹60 lakh+', 60, 75),
];

export const DESTINATION_COSTS: Record<string, DestinationCostProfile> = {
  india: {
    name: 'India',
    tuitionLakh: [1, 8],
    livingLakh: [1.2, 3],
    tuitionNote: '(varies widely by public vs private institutions)',
    livingNote: '(hostel or shared PG + meals)',
    scholarship: 'Merit-cum-Means, Central Sector, GATE/CUET & institute fee waivers',
    livingPerYearINR: lakh(2),
    bands: BUDGET_PRESETS,
  },
  germany: {
    name: 'Germany',
    tuitionLakh: [0, 4],
    livingLakh: [9, 12],
    tuitionNote: 'at many public universities; higher at private/MBA schools',
    livingNote: '(blocked account / living benchmark)',
    scholarship: 'DAAD scholarships, Deutschlandstipendium & university waivers',
    livingPerYearINR: lakh(10),
    bands: [
      band('Under ₹15 lakh', 9, 15),
      band('₹15–25 lakh', 15, 25),
      band('₹25–35 lakh', 25, 35),
      band('₹35 lakh+', 35, 50),
    ],
  },
  uk: {
    name: 'UK',
    tuitionLakh: [15, 35],
    livingLakh: [10, 15],
    tuitionNote: '(1-year Master’s reduces total living cost)',
    totalNote: '(total for a 1-year PG)',
    scholarship: 'Chevening, Commonwealth, GREAT & university merit bursaries',
    livingPerYearINR: lakh(12.5),
    bands: UK_IRELAND_BANDS,
  },
  ireland: {
    name: 'Ireland',
    tuitionLakh: [15, 35],
    livingLakh: [10, 15],
    totalNote: '(total for a 1-year PG)',
    scholarship: 'Government of Ireland IES & Trinity/UCD Global Excellence awards',
    livingPerYearINR: lakh(12.5),
    bands: UK_IRELAND_BANDS,
  },
  canada: {
    name: 'Canada',
    tuitionLakh: [18, 35],
    livingLakh: [10, 14],
    scholarship: 'Lester B. Pearson, university merit awards & assistantships',
    livingPerYearINR: lakh(12),
    bands: CANADA_BANDS,
  },
  australia: {
    name: 'Australia',
    tuitionLakh: [18, 32],
    livingLakh: [10, 14],
    scholarship: 'Destination Australia & 10–30% university merit bursaries',
    livingPerYearINR: lakh(12),
    bands: AUSTRALIA_NZ_BANDS,
  },
  'new zealand': {
    name: 'New Zealand',
    tuitionLakh: [18, 32],
    livingLakh: [10, 14],
    scholarship: 'Manaaki New Zealand & university merit bursaries',
    livingPerYearINR: lakh(12),
    bands: AUSTRALIA_NZ_BANDS,
  },
  usa: {
    name: 'USA',
    tuitionLakh: [18, 50],
    livingLakh: [10, 16],
    scholarship: 'Fulbright-Nehru, university assistantships & merit awards',
    livingPerYearINR: lakh(13),
    bands: [
      band('₹28–40 lakh', 28, 40),
      band('₹40–55 lakh', 40, 55),
      band('₹55–70 lakh', 55, 70),
      band('₹70 lakh+', 70, 85),
    ],
  },
};

// Used when the student has not narrowed the destination to a country yet.
// Its bands must start at this profile's own floor (₹28 lakh), otherwise the
// chips would offer a budget the ₹28–66 lakh snapshot says is impossible.
// Germany stays reachable by naming the country (or typing a custom figure).
export const ABROAD_COST_FALLBACK: DestinationCostProfile = {
  name: 'Abroad',
  tuitionLakh: [18, 50],
  livingLakh: [10, 16],
  scholarship: 'University merit awards, assistantships & need-based aid',
  livingPerYearINR: lakh(12),
  bands: [
    band('₹28–40 lakh', 28, 40),
    band('₹40–50 lakh', 40, 50),
    band('₹50–60 lakh', 50, 60),
    band('₹60 lakh+', 60, 90),
  ],
};

export const BUDGET_PRESETS_ABROAD = ABROAD_COST_FALLBACK.bands;

export function countryKeyFromLocation(location?: string): string | null {
  const matches = (location ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item in DESTINATION_COSTS && item !== 'india');
  return matches.length ? matches[0] : null;
}

/** All recognised university destinations in a location string (lower-case keys). */
export function countriesFromLocation(location?: string): string[] {
  return (location ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item in DESTINATION_COSTS && item !== 'india');
}

/** Lowest realistic all-in annual cost (INR) for the chosen abroad destination(s). */
export function abroadCostFloorINR(location?: string): number | null {
  const countries = countriesFromLocation(location);
  if (countries.length === 0) return null;
  return Math.min(...countries.map((country) => costFloorForProfile(DESTINATION_COSTS[country])));
}

export function costFloorForProfile(profile: DestinationCostProfile): number {
  return lakh(profile.tuitionLakh[0] + profile.livingLakh[0]);
}

export function costCeilingForProfile(profile: DestinationCostProfile): number {
  return lakh(profile.tuitionLakh[1] + profile.livingLakh[1]);
}

function bandsFromFloor(floorLakh: number): CostBand[] {
  const roundTo5 = (value: number) => Math.ceil(value / 5) * 5;
  const floor = roundTo5(floorLakh);
  const first = roundTo5(floor + 11);
  const second = roundTo5(first + 15);
  const third = roundTo5(second + 20);
  return [
    band(`₹${floor}–${first} lakh`, floor, first),
    band(`₹${first}–${second} lakh`, first, second),
    band(`₹${second}–${third} lakh`, second, third),
    band(`₹${third} lakh+`, third, third + 15),
  ];
}

/** Budget chips for the destination and country already chosen in the flow. */
export function budgetPresetsFor(
  destination: string | undefined,
  location?: string,
): { label: string; value: number }[] {
  const bands =
    destination === 'Abroad' ? bandsForAbroad(location) : BUDGET_PRESETS;
  return bands.map((item) => ({ label: item.label, value: item.capINR }));
}

function bandsForAbroad(location?: string): CostBand[] {
  const countries = countriesFromLocation(location);
  if (countries.length === 1) return DESTINATION_COSTS[countries[0]].bands;
  if (countries.length > 1) {
    const floor = Math.min(
      ...countries.map((country) => costFloorForProfile(DESTINATION_COSTS[country])),
    );
    return bandsFromFloor(floor / 100000);
  }
  return ABROAD_COST_FALLBACK.bands;
}

/** Human label for a stored budget value, whichever band list it came from. */
export function budgetLabelFor(value: number): string {
  // Country-specific labels win: a ₹40 lakh cap means "₹28–40 lakh" for
  // Canada/USA, not the wider generic "₹25–40 lakh" band.
  const allBands = [
    ...Object.values(DESTINATION_COSTS).flatMap((profile) => profile.bands),
    ...BUDGET_PRESETS,
    ...BUDGET_PRESETS_ABROAD,
  ];
  return allBands.find((item) => item.capINR === value)?.label ?? `₹${value.toLocaleString('en-IN')}`;
}

/** Annual living cost (INR) for a destination, falling back to its currency. */
export function livingPerYearFor(countryKey: string | null, currency: string): number {
  if (countryKey && DESTINATION_COSTS[countryKey]) {
    return DESTINATION_COSTS[countryKey].livingPerYearINR;
  }
  const byCurrency: Record<string, number> = {
    INR: lakh(2),
    USD: lakh(13),
    GBP: lakh(12.5),
    EUR: lakh(10),
    CAD: lakh(12),
    AUD: lakh(12),
  };
  return byCurrency[currency] ?? lakh(2);
}

export function formatLakh(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `₹${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded} lakh`;
}

export function formatLakhRange(range: [number, number]): string {
  const [low, high] = range.map((value) => Math.round(value * 10) / 10);
  return `₹${low}–${high} lakh`;
}
