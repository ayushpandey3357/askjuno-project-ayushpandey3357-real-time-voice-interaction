// ============================================================================
// ASK JUNO — CSV report generator
// ============================================================================
//
// Builds a downloadable CSV report containing the student's complete admission
// preferences, college recommendations and scholarship information.
//
// Student preferences are collected from the conversation. Catalogue values
// are illustrative examples and must not be presented as verified facts.
// ============================================================================

import type {
  Recommendation,
  Scholarship,
  StudentProfile,
} from '../types';
import { displayUniversityName, feeInINR } from '../data.ts';
import type { AudienceRole } from './roles.ts';
import { evaluateProfileFit, formatLocationDisplay, resolveProfileFitAnswers } from './valueFirst.ts';

/**
 * Escape a single CSV field per RFC 4180: wrap in quotes if it contains a
 * comma, quote, or newline; double any embedded quotes.
 */
function escapeCsv(value: string | number): string {
  if (value == null) return '';
  const s = String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Build a single CSV row from an array of values. */
function row(values: (string | number)[]): string {
  return values.map(escapeCsv).join(',');
}

/** Format a budget value in INR with grouping, or blank if empty. */
function formatINR(value: number | '' | undefined): string {
  if (value === '' || value == null || Number.isNaN(Number(value))) return '';
  return `₹${Number(value).toLocaleString('en-IN')}`;
}

/**
 * Generate the full admission report as a CSV string.
 *
 * Sections:
 *   1. Student Information
 *   2. College Recommendations
 *   3. Scholarship Information
 */
export function buildReportCSV(
  profile: StudentProfile,
  recommendations: Recommendation[],
  scholarships: Scholarship[],
  role: AudienceRole = 'student',
): string {
  const lines: string[] = [];

  // -------------------------------------------------------------------------
  // Section 1: Student Information
  // -------------------------------------------------------------------------
  lines.push(row(['Section', 'Field', 'Value']));
  if (role === 'parent') {
    lines.push(row(['Family Information', 'Parent / guardian', profile.parentName || '']));
    lines.push(row(['Family Information', 'Relationship to student', profile.parentRelationship || '']));
  }
  const section = 'Student Information';
  lines.push(row([section, role === 'parent' ? "Student's name" : 'Full name', profile.studentName || '']));
  lines.push(row([section, 'Email address', profile.studentEmail || '']));
  lines.push(row([section, 'Study destination', profile.destination || '']));
  lines.push(row([section, 'Preferred country', profile.destination === 'India' ? 'India' : profile.destination === 'Both' ? formatLocationDisplay(profile.location) || profile.destination || '' : profile.location && profile.destination === 'Abroad' ? profile.location : profile.destination || '']));
  lines.push(row([section, 'Preferred state / city', formatLocationDisplay(profile.location) || profile.location || '']));
  lines.push(row([section, 'Programme level', profile.level || '']));
  lines.push(row([section, 'Preferred course', profile.course || '']));
  lines.push(row([section, 'Specialization', profile.specialization || '']));
  lines.push(row([section, 'Latest qualification', profile.academicQualification || profile.academicDetails?.degreeName || '']));
  lines.push(row([section, 'Career interest', profile.careerInterest || '']));
  lines.push(row([section, 'Examination name', profile.examName || '']));
  lines.push(
    row([
      section,
      'Academic marks / percentage / CGPA',
      profile.marks !== '' ? `${profile.marks}%` : profile.academicDetails?.percentageOrCgpa || '',
    ])
  );
  lines.push(row([section, 'Passing year', profile.passingYear || profile.academicDetails?.graduationYear || '']));
  if (profile.entranceScore !== '' && profile.entranceScore != null) {
    lines.push(
      row([section, 'Entrance examination score', `${profile.entranceScore}%`])
    );
  } else {
    lines.push(row([section, 'Entrance examination score', '']));
  }
  lines.push(row([section, 'Annual budget (tuition + living)', profile.budgetSkipped ? 'Prefer not to share' : formatINR(profile.budget)]));
  const fitAnswers = resolveProfileFitAnswers(profile);
  const fitResult = evaluateProfileFit(fitAnswers);
  if (fitResult) {
    lines.push(row([section, 'Profile clarity snapshot', `${fitResult.specific}/5 details — ${fitResult.label}`]));
    lines.push(row([section, 'Profile-fit evaluation caveat', 'Planning aid only; not a psychometric test, ability assessment, or admission / visa prediction']));
    lines.push(row([section, 'Work experience', fitAnswers.workExperience]));
    lines.push(row([section, 'Study priority', fitAnswers.priorities]));
    lines.push(row([section, 'English proficiency', fitAnswers.englishProficiency]));
  }
  lines.push(
    row([section, 'Accommodation preference', profile.accommodation || ''])
  );
  lines.push(
    row([
      section,
      'Monthly accommodation budget',
      formatINR(profile.hostelBudget),
    ])
  );
  if (profile.services && profile.services.length > 0) {
    const svcLabels: Record<string, string> = {
      scholarship: 'Scholarship search checklist',
      loan: 'Loan comparison checklist',
      sop: 'SOP outline checklist',
      ielts: 'English-test planning checklist',
      internship: 'Internship search checklist',
      lor: 'Recommendation-letter checklist',
    };
    lines.push(
      row([
        'Student Information',
        'Additional services',
        profile.services.map((sv) => svcLabels[sv] || sv).join(', '),
      ])
    );
  }
  lines.push(''); // blank separator

  // -------------------------------------------------------------------------
  // Section 2: College Recommendations
  // -------------------------------------------------------------------------
  lines.push(
    row([
      'College',
      'College name',
      'Location',
      'Course availability',
      'Annual tuition fees',
      'Hostel / accommodation fees',
      'Admission eligibility',
      'Illustrative cutoff',
      'Placement information',
      'College website',
      'Data source',
    ])
  );
  for (const rec of recommendations) {
    const c = rec.college;
    const cutoff = (profile.level ? c.cutoff[profile.level] : 0) ?? 0;
    lines.push(
      row([
        'College',
        displayUniversityName(c),
        `${c.city}, ${c.state}, ${c.country}`,
        c.courses.join(', '),
        feeInINR(c).toLocaleString('en-IN'),
        c.hostel && c.hostel !== 'See official website' ? c.hostel : '',
        c.admission,
        cutoff > 0 ? `${cutoff}%` : '',
        c.placements && c.placements !== 'See official website' ? c.placements : '',
        c.sourceUrl,
        c.source,
      ])
    );
  }
  if (recommendations.length === 0) {
    lines.push(
      row(['College', '(no recommendations were generated)', '', '', '', '', '', '', '', '', ''])
    );
  }
  lines.push(''); // blank separator

  // -------------------------------------------------------------------------
  // Section 3: Scholarship Information
  // -------------------------------------------------------------------------
  lines.push(
    row([
      'Scholarship',
      'Scholarship name',
      'Eligibility',
      'Scholarship amount',
      'Application deadline',
      'Official application link',
    ])
  );
  for (const s of scholarships) {
    lines.push(
      row([
        'Scholarship',
        s.name,
        s.eligibility,
        s.amount,
        s.deadline,
        s.link,
      ])
    );
  }
  if (scholarships.length === 0) {
    lines.push(row(['Scholarship', '(no scholarships matched)', '', '', '', '']));
  }

  return lines.join('\n');
}

/**
 * Generate a suggested filename for the CSV report.
 */
export function reportFilename(email?: string): string {
  const slug = (email || 'student')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'student';
  return `askjuno-admission-report-${slug}.csv`;
}

export function pdfReportFilename(name?: string): string {
  const slug = (name || 'student')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'student';
  return `askjuno-admission-report-${slug}.pdf`;
}

function pdfSafeText(value: string): string {
  return value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/₹/g, 'INR ')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapPdfLine(line: string, width = 88): string[] {
  const words = pdfSafeText(line).split(/\s+/).filter(Boolean);
  const wrapped: string[] = [];
  let current = '';
  for (const word of words) {
    if (current && `${current} ${word}`.length > width) {
      wrapped.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) wrapped.push(current);
  return wrapped.length ? wrapped : [''];
}

export function buildReportPDF(
  profile: StudentProfile,
  recommendations: Recommendation[],
  scholarships: Scholarship[],
  role: AudienceRole = 'student',
): string {
  const fitResult = evaluateProfileFit(resolveProfileFitAnswers(profile));
  const lines = [
    role === 'parent'
      ? 'ASK JUNO - FAMILY COLLEGE EXPLORATION'
      : 'ASK JUNO - PERSONALIZED ADMISSION EXPLORATION',
    'Illustrative examples only. Verify current details with official providers.',
    '',
    ...(role === 'parent' ? [
      `Parent or guardian: ${profile.parentName || 'Not provided'}`,
      `Relationship: ${profile.parentRelationship || 'Not provided'}`,
      `Student: ${profile.studentName || 'Not provided'}`,
    ] : [`Student: ${profile.studentName || 'Not provided'}`]),
    `Role: ${role === 'parent' ? 'Parent or guardian' : 'Student'}`,
    `Study destination: ${profile.destination || 'Not provided'}`,
    `Preferred location: ${profile.location || 'Not provided'}`,
    `Programme: ${profile.level || 'Not provided'}`,
    `Course: ${profile.course || 'Not provided'}`,
    `Specialization: ${profile.specialization || 'Not provided'}`,
    `Latest qualification: ${profile.academicQualification || profile.academicDetails?.degreeName || 'Not provided'}`,
    `Career interest: ${profile.careerInterest || 'Not provided'}`,
    `Academic marks: ${profile.marks !== '' ? `${profile.marks}%` : profile.academicDetails?.percentageOrCgpa || 'Not provided'}`,
    `Annual budget (tuition + living): ${profile.budgetSkipped ? 'Not shared' : formatINR(profile.budget) || 'Not provided'}`,
    ...(fitResult ? [
      `Profile clarity snapshot: ${fitResult.specific}/5 specific details - ${fitResult.label}`,
      'Profile-fit note: planning aid only; not a psychometric test, ability assessment, or admission / visa prediction.',
    ] : []),
    `Accommodation: ${profile.accommodation || 'Not provided'}`,
    '',
    role === 'parent' ? 'COLLEGE EXAMPLES FOR YOUR STUDENT' : 'COLLEGE EXAMPLES',
    ...(recommendations.length ? recommendations.map((rec, index) => {
      const college = rec.college;
      return [
        `${index + 1}. ${displayUniversityName(college)} - ${college.city}, ${college.country}`,
        rec.matchPercent != null
          ? `   Verified match: ${rec.matchPercent}% (not admission probability)`
          : `   Eligibility: ${rec.eligibilitySummary || 'Missing eligibility information.'}`,
        `   Cost status: ${rec.budgetStatusLabel || 'Insufficient cost information'}`,
        `   Sample annual tuition: ${formatINR(feeInINR(college))}`,
        `   Why it appeared: ${rec.reasons.slice(0, 2).join(' ') || 'Matches the provided preferences.'}`,
        `   Check details: ${college.sourceUrl}`,
      ].join('\n');
    }) : ['No college examples were generated.']),
    '',
    'SCHOLARSHIP EXAMPLES',
    ...(scholarships.length ? scholarships.map((item, index) =>
      `${index + 1}. ${item.name} - ${item.amount}. ${item.eligibility} Deadline example: ${item.deadline}. Verify at ${item.link}`
    ) : ['No scholarship examples were included.']),
    '',
    'This report is generated in your browser. Profile clarity is based only on the five voluntary answers and is not a psychometric test or admission / visa prediction. College, fee, cutoff, scholarship and loan information may be incomplete, illustrative or outdated. Confirm directly with the institution or provider.',
  ];
  return buildTextPDF(lines);
}

/** Build a simple text-only PDF (Helvetica, A4) from plain text lines. */
export function buildTextPDF(lines: string[]): string {
  const wrapped = lines.flatMap((line) => wrapPdfLine(line));
  const pageLines: string[][] = [];
  for (let index = 0; index < wrapped.length; index += 48) {
    pageLines.push(wrapped.slice(index, index + 48));
  }

  const objects: string[] = [];
  const pageIds = pageLines.map((_, index) => 4 + index * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pageLines.forEach((page, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    const text = [
      'BT',
      '/F1 10 Tf',
      '50 792 Td',
      '14 TL',
      ...page.flatMap((line) => [`(${line}) Tj`, 'T*']),
      'ET',
    ].join('\n');
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  });

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  return `${pdf}trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
}

/**
 * Trigger a browser download of the CSV content.
 */
export function downloadCSV(filename: string, csv: string): void {
  // Prepend BOM so Excel renders UTF-8 correctly.
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadPDF(filename: string, pdf: string): void {
  const blob = new Blob([pdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
