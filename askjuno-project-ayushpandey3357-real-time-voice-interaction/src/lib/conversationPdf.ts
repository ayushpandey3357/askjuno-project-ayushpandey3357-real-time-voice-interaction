// ============================================================================
// ASK JUNO — conversation transcript PDF
// ============================================================================
// Turns the visible chat into a printable PDF: the student's preferences,
// then the messages in order. Illustrative content keeps its caveat.
// ============================================================================
import type { ConversationEntry, StudentProfile } from '../types';
import type { AudienceRole } from './roles';
import { buildTextPDF } from './report.ts';
import { formatLocationDisplay } from './valueFirst.ts';

export function conversationPdfFilename(name?: string): string {
  const slug = (name || 'student')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'student';
  return `askjuno-chat-${slug}.pdf`;
}

export function buildConversationPDF(
  messages: ConversationEntry[],
  profile: StudentProfile,
  role: AudienceRole = 'student',
): string {
  const name = role === 'parent' ? profile.parentName : profile.studentName;
  const transcript: string[] = [];
  for (const message of messages) {
    const speaker = message.role === 'juno' ? 'Juno' : 'You';
    const paragraphs = (message.text || '').split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
    if (paragraphs.length === 0) {
      transcript.push(`${speaker}: (attachment or summary card)`);
    } else {
      paragraphs.forEach((part, index) => transcript.push(index === 0 ? `${speaker}: ${part}` : part));
    }
    if (message.richCard) transcript.push(`[Summary card] ${message.richCard.title}`);
  }

  const lines = [
    'ASK JUNO - CONVERSATION TRANSCRIPT',
    `Exported: ${new Date().toLocaleString('en-IN')}`,
    '',
    `Name: ${name || 'Not provided'}`,
    `Role: ${role === 'parent' ? 'Parent or guardian' : 'Student'}`,
    `Study destination: ${profile.destination || 'Not provided'}`,
    `Preferred location: ${formatLocationDisplay(profile.location) || profile.location || 'Not provided'}`,
    `Programme: ${profile.level || 'Not provided'}`,
    `Course: ${profile.course || 'Not provided'}`,
    `Specialization: ${profile.specialization || 'Not provided'}`,
    `Annual budget: ${profile.budget ? `INR ${Number(profile.budget).toLocaleString('en-IN')}` : 'Not provided'}`,
    '',
    'CONVERSATION',
    ...(transcript.length ? transcript : ['No messages were recorded in this chat.']),
    '',
    'This transcript is a planning aid. College, fee, cutoff, scholarship and loan information may be incomplete or illustrative. Confirm details with the official provider before you act.',
  ];
  return buildTextPDF(lines);
}
