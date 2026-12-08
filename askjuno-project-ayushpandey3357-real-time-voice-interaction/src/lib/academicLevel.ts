// ============================================================================
// Academic prompts that follow the student's persona (programme level)
// ============================================================================
// An MBA / Master's / PhD applicant already holds a bachelor's degree, so
// school-leaving answers (Class 12, school boards) are never the right options.

export function isPostgraduateLevel(level?: string): boolean {
  return (
    level === 'MBA' ||
    level === "Master's" ||
    level === 'PG Diploma' ||
    level === 'PhD' ||
    level === 'Doctorate'
  );
}

export function qualificationOptions(level?: string): { label: string; value: string }[] {
  if (isPostgraduateLevel(level)) {
    return [
      { label: "Bachelor's Degree", value: "Bachelor's Degree" },
      { label: "Master's Degree", value: "Master's Degree" },
      { label: 'Other', value: 'Other' },
    ];
  }
  if (level === "Bachelor's") {
    return [
      { label: 'Class 12', value: 'Class 12' },
      { label: 'Diploma', value: 'Diploma' },
      { label: "Bachelor's (pursuing)", value: "Bachelor's (pursuing)" },
      { label: 'Other', value: 'Other' },
    ];
  }
  return [
    { label: 'Class 12', value: 'Class 12' },
    { label: "Bachelor's Degree", value: "Bachelor's Degree" },
    { label: "Master's Degree", value: "Master's Degree" },
    { label: 'Other', value: 'Other' },
  ];
}

export function qualificationPlaceholder(level?: string): string {
  return isPostgraduateLevel(level)
    ? 'e.g. B.Tech / B.Com / BBA'
    : 'e.g. B.Tech / B.Com / Class 12';
}

export function examPlaceholder(level?: string): string {
  if (level === 'MBA') return 'e.g. CAT / GMAT / XAT';
  if (isPostgraduateLevel(level)) return 'e.g. GATE / GRE / CUET-PG';
  if (level === "Bachelor's") return 'e.g. JEE / CUET / NEET';
  return 'e.g. Class 12 / JEE';
}

export function universityPlaceholder(level?: string): string {
  return isPostgraduateLevel(level)
    ? 'e.g. University of Delhi / IIT Bombay'
    : 'e.g. Mumbai University / CBSE';
}
