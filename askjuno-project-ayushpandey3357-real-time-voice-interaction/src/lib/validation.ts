// ============================================================================
// ASK JUNO — input validation & secure file handling
// ============================================================================

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------
export function validateMarks(value: number): ValidationResult {
  if (value === undefined || value === null || Number.isNaN(value))
    return { valid: false, error: 'Marks are required.' };
  if (value < 0 || value > 100)
    return { valid: false, error: 'Marks must be between 0 and 100.' };
  return { valid: true };
}

export function validateBudget(value: number): ValidationResult {
  if (!value || value <= 0)
    return { valid: false, error: 'Budget must be greater than zero.' };
  if (value > 1000000000)
    return { valid: false, error: 'Budget is unrealistic — please check.' };
  return { valid: true };
}

export function validateText(value: string, max: number): ValidationResult {
  if (value.length > max)
    return { valid: false, error: `Must be under ${max} characters.` };
  return { valid: true };
}

// ---------------------------------------------------------------------------
// Email + name validation (final email-collection step)
// ---------------------------------------------------------------------------
export function validateEmail(value: string): ValidationResult {
  if (!value || !value.trim())
    return { valid: false, error: 'Email address is required.' };
  // Practical, safe email check (not a full RFC validator — rejects obviously
  // invalid input while accepting real addresses).
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!re.test(value.trim()))
    return { valid: false, error: 'Please enter a valid email address.' };
  if (value.trim().length > 254)
    return { valid: false, error: 'Email address is too long.' };
  return { valid: true };
}

export function validateName(value: string): ValidationResult {
  if (!value || !value.trim())
    return { valid: false, error: 'Full name is required.' };
  if (value.trim().length > 100)
    return { valid: false, error: 'Name is too long.' };
  return { valid: true };
}

// ---------------------------------------------------------------------------
// Secure file handling for scorecard uploads
// ---------------------------------------------------------------------------
export const ALLOWED_FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
export const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export interface FileValidationResult extends ValidationResult {
  fileType?: string;
}

export function validateFile(file: File): FileValidationResult {
  if (!ALLOWED_FILE_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: 'Only PDF, PNG, or JPEG files are allowed.',
    };
  }
  if (file.size > MAX_FILE_SIZE) {
    return {
      valid: false,
      error: 'File is too large. Maximum size is 5 MB.',
    };
  }
  return { valid: true, fileType: file.type };
}

/**
 * Extract a numeric marks value from a scorecard filename or (in a real
 * deployment) from document-processing OCR. Here we simulate extraction:
 * if the filename contains a percentage, use it; otherwise return empty
 * so the student enters manually.
 */
export function extractMarksFromFilename(filename: string): number | '' {
  const m = filename.match(/(\d{1,3}(?:\.\d+)?)\s*%?/);
  if (m) {
    const v = parseFloat(m[1]);
    if (v >= 0 && v <= 100) return v;
  }
  return '';
}

// ---------------------------------------------------------------------------
// Scorecard field extraction
// ---------------------------------------------------------------------------
// Best-effort extraction of scorecard fields from a filename. In a production
// deployment this would be replaced by document OCR / PDF parsing. The
// student always reviews and corrects these before proceeding, so partial
// extraction is safe.
export interface ScorecardExtraction {
  studentName: string;
  examName: string;
  marks: number | '';
  passingYear: string;
  entranceScore: number | '';
}

export function extractScorecardFromFilename(
  filename: string
): ScorecardExtraction {
  const base = filename.replace(/\.[^.]+$/, ''); // strip extension
  const result: ScorecardExtraction = {
    studentName: '',
    examName: '',
    marks: extractMarksFromFilename(filename),
    passingYear: '',
    entranceScore: '',
  };

  // Passing year: look for a 4-digit year in the 1980-2035 range.
  const yearMatch = base.match(/\b(19[89]\d|20[0-3]\d)\b/);
  if (yearMatch) result.passingYear = yearMatch[1];

  // Entrance exam score + exam name from known exam keywords.
  const examKeywords =
    /\b(JEE|NEET|CAT|XAT|GATE|SAT|ACT|GRE|TOEFL|IELTS|CUET|CLAT|BITSAT)\b/i;
  const examMatch = base.match(examKeywords);
  if (examMatch) result.examName = examMatch[1].toUpperCase();

  const entMatch = base.match(
    /(?:JEE|NEET|CAT|XAT|GATE|SAT|ACT|GRE|CUET|CLAT|BITSAT)\s*(\d{1,3}(?:\.\d+)?)\s*%?/i
  );
  if (entMatch) {
    const v = parseFloat(entMatch[1]);
    if (v >= 0 && v <= 100) result.entranceScore = v;
  }

  // Student name: a leading capitalised word sequence.
  const nameMatch = base.match(/^([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)*)/);
  if (nameMatch) {
    if (!examKeywords.test(nameMatch[1])) result.studentName = nameMatch[1];
  }

  return result;
}

// ---------------------------------------------------------------------------
// Generic guard helpers
// ---------------------------------------------------------------------------
export function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

export function isValidNumber(v: unknown): v is number {
  return typeof v === 'number' && !Number.isNaN(v);
}
