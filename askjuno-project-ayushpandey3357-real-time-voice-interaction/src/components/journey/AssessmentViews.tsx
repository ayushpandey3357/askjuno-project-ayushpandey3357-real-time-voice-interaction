// ============================================================================
// ASK JUNO — Stage 2 assessment preview and report layout
// ============================================================================
// The preview shows only what the student has actually told us. The report is a
// professional layout for the expert's findings: every reviewer-generated
// section stays an explicitly labelled placeholder until a real assessment
// service exists. No score, ranking, prediction or recommendation is invented.
// ============================================================================

import { AlertCircle, ClipboardList, FileText, Info, Sparkles } from 'lucide-react';
import { Card } from '../ui';
import {
  assessValueOf,
  assessMultiOf,
  checklistStates,
  present,
  stageTwoProgress,
  studentGoal,
  type StageTwoDraft,
} from '../../lib/threeStageJourney.ts';
import type { AcademicDocument, StudentProfile } from '../../types.ts';
import { InlineNote, SectionCard, StatePill } from './primitives.tsx';
import type { DocumentLibraryState } from './DocumentChecklist.tsx';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-neutral-400">{label}</dt>
      <dd className="break-words text-sm font-medium text-neutral-800">{present(value)}</dd>
    </div>
  );
}

function previewFacts(profile: StudentProfile, draft: StageTwoDraft) {
  const multi = (id: string) => assessMultiOf(profile, draft, id).join(', ');
  const value = (id: string) => assessValueOf(profile, draft, id);
  return { value, multi };
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export function AssessmentPreview({
  profile,
  draft,
  documents,
  libraryState,
}: {
  profile: StudentProfile;
  draft: StageTwoDraft;
  documents: AcademicDocument[] | null;
  libraryState: DocumentLibraryState;
}) {
  const { value, multi } = previewFacts(profile, draft);
  const progress = stageTwoProgress(profile, draft);
  const checklist = checklistStates(profile, draft.files, libraryState === 'ready' ? documents ?? [] : null);
  const pendingDocs = checklist.filter((item) => item.state === 'pending').map((item) => item.doc.name);
  const selectedDocs = checklist.filter((item) => item.state === 'selected').map((item) => item.doc.name);
  const uploadedDocs = checklist.filter((item) => item.state === 'uploaded').map((item) => item.doc.name);

  const missing: string[] = [...progress.missingLabels];
  if (pendingDocs.length > 0) missing.push(`Documents: ${pendingDocs.join(', ')}`);
  if (!String(profile.studentName ?? '').trim()) missing.push('Student name');

  return (
    <SectionCard
      eyebrow="Assessment preview"
      title="What the expert will see when the assessment starts"
      description="Everything below comes from your answers. Nothing here is a score or a judgement — it is the brief."
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-neutral-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Student goal</p>
          <p className="mt-1 text-sm font-medium text-neutral-900">{studentGoal(profile)}</p>
          <dl className="mt-2 grid grid-cols-2 gap-2">
            <Fact label="Destination" value={String(profile.destination || '')} />
            <Fact label="Intake" value={String(profile.preferredIntake || '')} />
            <Fact label="Budget" value={profile.totalBudgetSkipped ? 'Not decided yet' : String(profile.totalBudget || '')} />
            <Fact label="Scholarship need" value={profile.scholarshipAnswered ? (profile.needsScholarship ? 'Yes' : 'No') : ''} />
          </dl>
        </div>

        <div className="rounded-xl border border-neutral-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Academic background</p>
          <p className="mt-1 text-sm font-medium text-neutral-900">
            {present(profile.level)} · {present(profile.course)}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-2">
            <Fact
              label="Qualification"
              value={String(profile.academicQualification || profile.academicDetails?.qualification || '')}
            />
            <Fact
              label="Marks / CGPA"
              value={String(profile.marks || profile.academicDetails?.percentageOrCgpa || '')}
            />
            <Fact label="Board / university" value={String(profile.academicDetails?.universityBoard || '')} />
            <Fact label="Specialisation" value={String(profile.specialization || '')} />
          </dl>
        </div>

        <div className="rounded-xl border border-neutral-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Experience and projects</p>
          <dl className="mt-2 space-y-2">
            <Fact label="Work experience" value={value('workExperience')} />
            <Fact label="Internships / projects" value={multi('projects')} />
            <Fact label="Certifications" value={value('certifications')} />
            <Fact label="Extracurriculars" value={value('extracurriculars')} />
          </dl>
        </div>

        <div className="rounded-xl border border-neutral-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Test readiness</p>
          <dl className="mt-2 space-y-2">
            <Fact label="English test" value={value('englishStatus')} />
            <Fact label="English score" value={value('englishScore') || value('englishPlan')} />
            <Fact label="Entrance test" value={value('entranceStatus')} />
            <Fact label="Planned tests" value={multi('plannedTests')} />
          </dl>
        </div>

        <div className="rounded-xl border border-neutral-200 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Document readiness</p>
          <dl className="mt-2 space-y-2">
            <Fact label="Uploaded" value={uploadedDocs.join(', ')} />
            <Fact label="Selected on this device" value={selectedDocs.join(', ')} />
            <Fact label="Still to collect" value={pendingDocs.join(', ')} />
            <Fact label="CV / SOP" value={[value('cvReadiness'), value('sopReadiness')].filter(Boolean).join(' · ')} />
          </dl>
          {libraryState !== 'ready' && (
            <p className="mt-2 text-[11px] leading-relaxed text-neutral-500">
              The document library could not be read, so “still to collect” reflects only what you selected here.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            <AlertCircle className="size-3.5" aria-hidden="true" /> Missing information
          </p>
          {missing.length === 0 ? (
            <p className="mt-2 text-sm text-amber-900">
              Nothing required is missing. Optional items can still be added later.
            </p>
          ) : (
            <ul className="mt-2 space-y-1">
              {missing.map((item) => (
                <li key={item} className="text-xs leading-relaxed text-amber-900">
                  · {item}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
        <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        <span>
          This preview is generated locally from your own answers. It is not an assessment result and it is not sent
          anywhere.
        </span>
      </p>
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// Report layout
// ---------------------------------------------------------------------------

type ReportSection = {
  n: number;
  title: string;
  /* Factual inputs we can show, or null when the section is expert-only. */
  facts?: { label: string; value: string }[];
  awaiting: string;
};

export function AssessmentReport({
  profile,
  draft,
  documents,
  libraryState,
}: {
  profile: StudentProfile;
  draft: StageTwoDraft;
  documents: AcademicDocument[] | null;
  libraryState: DocumentLibraryState;
}) {
  const { value, multi } = previewFacts(profile, draft);
  const checklist = checklistStates(profile, draft.files, libraryState === 'ready' ? documents ?? [] : null);
  const pendingDocs = checklist.filter((item) => item.state === 'pending').map((item) => item.doc.name);
  const progress = stageTwoProgress(profile, draft);

  const sections: ReportSection[] = [
    {
      n: 1,
      title: 'Student goals',
      facts: [
        { label: 'Goal', value: studentGoal(profile) },
        { label: 'Intake', value: String(profile.preferredIntake || '') },
        { label: 'Scholarship need', value: profile.scholarshipAnswered ? (profile.needsScholarship ? 'Yes' : 'No') : '' },
      ],
      awaiting: 'Expert commentary on goal realism and fit will appear here.',
    },
    {
      n: 2,
      title: 'Academic and subject fit',
      facts: [
        { label: 'Qualification', value: String(profile.academicQualification || profile.academicDetails?.qualification || '') },
        { label: 'Marks / CGPA', value: String(profile.marks || '') },
        { label: 'Subject', value: String(profile.specialization || profile.course || '') },
      ],
      awaiting: 'Subject-fit findings are written by the reviewer after checking target programmes.',
    },
    {
      n: 3,
      title: 'Experience and projects',
      facts: [
        { label: 'Work experience', value: value('workExperience') },
        { label: 'Internships / projects', value: multi('projects') },
        { label: 'Certifications', value: value('certifications') },
        { label: 'Extracurriculars', value: value('extracurriculars') },
      ],
      awaiting: 'Strength-of-evidence commentary will appear here.',
    },
    {
      n: 4,
      title: 'Test readiness',
      facts: [
        { label: 'English test', value: value('englishStatus') },
        { label: 'English score', value: value('englishScore') },
        { label: 'Entrance test', value: value('entranceStatus') },
        { label: 'Planned tests', value: multi('plannedTests') },
      ],
      awaiting: 'Score-band guidance depends on the programmes you shortlist.',
    },
    {
      n: 5,
      title: 'Document readiness',
      facts: [
        { label: 'Uploaded', value: checklist.filter((item) => item.state === 'uploaded').map((item) => item.doc.name).join(', ') },
        { label: 'Selected on this device', value: checklist.filter((item) => item.state === 'selected').map((item) => item.doc.name).join(', ') },
        { label: 'Pending', value: pendingDocs.join(', ') },
      ],
      awaiting: 'A reviewer confirms which documents are application-ready.',
    },
    {
      n: 6,
      title: 'University competitiveness',
      awaiting: 'No competitiveness score is generated here. The reviewer compares your profile with the published requirements of your shortlisted programmes.',
    },
    {
      n: 7,
      title: 'Scholarship readiness',
      awaiting: 'Eligibility commentary is written after the Scholarship Engine matches are reviewed.',
    },
    {
      n: 8,
      title: 'Priority gaps',
      facts:
        pendingDocs.length > 0 || progress.missingLabels.length > 0
          ? [
              { label: 'Outstanding answers', value: progress.missingLabels.join(', ') },
              { label: 'Outstanding documents', value: pendingDocs.join(', ') },
            ]
          : [{ label: 'Checklist', value: 'No required item is outstanding' }],
      awaiting: 'The reviewer ranks these gaps by impact on your target universities.',
    },
    {
      n: 9,
      title: 'Recommended improvements',
      awaiting: 'Recommendations are written by the reviewer. Nothing is suggested automatically.',
    },
    {
      n: 10,
      title: 'Next steps',
      awaiting: 'The reviewer confirms what to do first — usually shortlist, documents, then tests.',
    },
  ];

  return (
    <Card className="overflow-hidden p-0">
      <div className="border-b border-neutral-200 bg-neutral-50/70 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
              <ClipboardList className="size-3.5" aria-hidden="true" /> Stage 2 · Report layout
            </p>
            <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">Profile Strength Assessment</h2>
            <p className="mt-1 text-sm text-neutral-600">
              Prepared for {present(profile.studentName)} · {studentGoal(profile)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <StatePill state="pending" label="Awaiting expert review" />
            <span className="text-[11px] text-neutral-500">Layout preview — not a finished assessment</span>
          </div>
        </div>
        <div className="mt-3">
          <InlineNote tone="warning" title="Nothing in this report is generated">
            Scores, rankings, recommendations and reviewer comments are intentionally left blank. They will be filled
            only by a real assessment workflow, which is not part of this build.
          </InlineNote>
        </div>
      </div>

      <ol className="divide-y divide-neutral-100">
        {sections.map((section) => (
          <li key={section.n} className="px-5 py-4">
            <div className="flex items-start gap-3">
              <span
                className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-neutral-100 text-[11px] font-bold text-neutral-600"
                aria-hidden="true"
              >
                {section.n}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-neutral-900">{section.title}</h3>
                {section.facts && section.facts.length > 0 && (
                  <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                    {section.facts.map((fact) => (
                      <Fact key={fact.label} label={fact.label} value={fact.value} />
                    ))}
                  </dl>
                )}
                <div className="mt-2 rounded-xl border border-dashed border-neutral-300 bg-neutral-50/60 px-3 py-2">
                  <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
                    <FileText className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                    <span>{section.awaiting}</span>
                  </p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                    Awaiting expert review
                  </p>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>

      <div className="border-t border-neutral-200 bg-neutral-50/70 px-5 py-3">
        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-neutral-500">
          <Sparkles className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          <span>
            The completed assessment will be delivered by the expert after Stage 2 is connected. This build shows the
            layout only — no report has been generated, stored or delivered.
          </span>
        </p>
      </div>
    </Card>
  );
}
