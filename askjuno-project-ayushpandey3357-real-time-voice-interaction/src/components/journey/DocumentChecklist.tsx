// ============================================================================
// ASK JUNO — Stage 2 document checklist
// ============================================================================
// Shows the six documents an application needs and the honest state of each:
//
//   Uploaded      a real record exists in the student's document library
//   Selected      a file was picked on this device — NOT uploaded
//   Pending       required and not provided yet
//   Optional      not required for this pathway
//   Not needed    e.g. GRE/GMAT for an undergraduate profile
//   Could not check  the document library could not be read (guest / API down)
//
// Picking a file never claims storage: it records the file name on this device
// only, which is what the UI says next to it.
// ============================================================================

import { FileCheck2, Info, Upload, X } from 'lucide-react';
import { Button, Card } from '../ui';
import {
  checklistStates,
  type LocalFileSelection,
  type StageTwoDraft,
} from '../../lib/threeStageJourney.ts';
import type { AcademicDocument, StudentProfile } from '../../types.ts';
import { InlineNote, LocalFilePicker, StateIcon, StatePill } from './primitives.tsx';

export type DocumentLibraryState = 'loading' | 'ready' | 'unavailable';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DocumentChecklist({
  profile,
  draft,
  onChange,
  documents,
  libraryState,
  isGuest,
}: {
  profile: StudentProfile;
  draft: StageTwoDraft;
  onChange: (patch: Partial<StageTwoDraft>) => void;
  documents: AcademicDocument[] | null;
  libraryState: DocumentLibraryState;
  isGuest: boolean;
}) {
  const items = checklistStates(
    profile,
    draft.files,
    libraryState === 'ready' ? (documents ?? []) : null,
  );
  const uploadedCount = items.filter((item) => item.state === 'uploaded').length;
  const selectedCount = items.filter((item) => item.state === 'selected').length;
  const pendingCount = items.filter((item) => item.state === 'pending').length;

  const setFile = (id: string, file: LocalFileSelection) => {
    onChange({ files: { ...draft.files, [id]: file } });
  };
  const clearFile = (id: string) => {
    const next = { ...draft.files };
    delete next[id];
    onChange({ files: next });
  };

  return (
    <div id="stage-two-documents" className="scroll-mt-20">
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">Document checklist</p>
          <h2 className="mt-1 font-serif text-2xl leading-tight text-neutral-900">
            What you already have, and what is still missing
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-neutral-600">
            An application usually needs transcripts, a CV and your test scores first. The rest can follow while the
            assessment is prepared.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] text-neutral-500">
          {libraryState === 'ready' ? (
            <>
              <span className="rounded-full bg-neutral-100 px-2 py-1">{uploadedCount} uploaded</span>
              <span className="rounded-full bg-indigo-50 px-2 py-1 text-indigo-700">
                {selectedCount} selected here
              </span>
              <span className="rounded-full bg-amber-50 px-2 py-1 text-amber-700">{pendingCount} pending</span>
            </>
          ) : (
            <span className="rounded-full bg-neutral-100 px-2 py-1">Document library not checked</span>
          )}
        </div>
      </div>

      <div className="mt-3">
        <InlineNote tone="warning" title="Uploads are not connected in this build">
          Choosing a file only records its name on this device. Nothing is uploaded, stored, verified or shared with
          an expert. {isGuest ? 'Sign in to see files already in your document library.' : 'Files already in My Documents are shown as uploaded.'}
        </InlineNote>
      </div>

      <ul className="mt-4 space-y-2.5">
        {items.map((item) => {
          const requirementLabel =
            item.requirement === 'required'
              ? 'Required'
              : item.requirement === 'optional'
                ? 'Optional'
                : 'Not needed';
          return (
            <li
              key={item.doc.id}
              className="rounded-xl border border-neutral-200 bg-white p-3.5"
              data-document={item.doc.id}
              data-state={item.state}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5">
                    <StateIcon state={item.state} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900">{item.doc.name}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">{item.doc.description}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      requirementLabel === 'Required'
                        ? 'bg-rose-50 text-rose-700'
                        : requirementLabel === 'Optional'
                          ? 'bg-neutral-100 text-neutral-600'
                          : 'bg-neutral-100 text-neutral-400'
                    }`}
                  >
                    {requirementLabel}
                  </span>
                  <StatePill state={item.state} />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 text-xs text-neutral-600">
                  {item.state === 'uploaded' && (
                    <span className="inline-flex items-center gap-1.5">
                      <FileCheck2 className="size-3.5 text-emerald-600" aria-hidden="true" />
                      {item.uploadedName} — in your document library
                    </span>
                  )}
                  {item.state === 'selected' && item.localFile && (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <Upload className="size-3.5 text-indigo-600" aria-hidden="true" />
                      <span className="truncate">
                        {item.localFile.name} ({formatSize(item.localFile.size)})
                      </span>
                      <span className="text-[11px] font-medium text-amber-700">
                        selected on this device — not uploaded
                      </span>
                    </span>
                  )}
                  {item.state === 'pending' && (
                    <span className="text-amber-800">Required before an application can be sent.</span>
                  )}
                  {item.state === 'optional-missing' && (
                    <span className="text-neutral-500">Optional — add it when you have it.</span>
                  )}
                  {item.state === 'not-applicable' && (
                    <span className="text-neutral-400">Not required for your current pathway.</span>
                  )}
                  {item.state === 'unavailable' && libraryState === 'loading' && (
                    <span className="inline-flex items-center gap-1.5 text-neutral-500">
                      <Info className="size-3.5" aria-hidden="true" />
                      Checking your document library…
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {item.state !== 'not-applicable' && item.state !== 'uploaded' && (
                    <LocalFilePicker
                      id={`file-${item.doc.id}`}
                      label={item.localFile ? 'Choose another file' : 'Choose file'}
                      disabled={libraryState === 'loading'}
                      onPick={(file) =>
                        setFile(item.doc.id, { ...file, addedAt: new Date().toISOString() })
                      }
                    />
                  )}
                  {item.localFile && item.state !== 'uploaded' && (
                    <Button
                      variant="ghost"
                      onClick={() => clearFile(item.doc.id)}
                      className="gap-1 px-2 py-1 text-xs"
                    >
                      <X className="size-3" aria-hidden="true" /> Remove
                    </Button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 text-[11px] leading-relaxed text-neutral-500">
        A document count is not a score. Missing documents are shown as pending so you know what to collect — they do
        not change your university matches.
      </p>
    </Card>
    </div>
  );
}
