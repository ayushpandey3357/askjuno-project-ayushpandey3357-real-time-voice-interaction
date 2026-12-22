// ============================================================================
// ASK JUNO — My Documents
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import { Upload, Trash2, FileText, Download } from 'lucide-react';
import { api, type AcademicDocument } from '../lib/api';
import { Card, EmptyState, LoadingState, Button } from './ui';

export function Documents() {
  const [docs, setDocs] = useState<AcademicDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [report, setReport] = useState<{ csv?: string; filename?: string; message?: string } | null>(null);
  const [reportError, setReportError] = useState('');
  const [genLoading, setGenLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.documents.list();
      setDocs(res.documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your documents. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const onUpload = async (file: File) => {
    setError('');
    try {
      const res = await api.documents.upload(file);
      if (res.success) setDocs((d) => [res.document, ...d]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload the document. Please try again.');
    }
  };

  const remove = async (id: string) => {
    setError('');
    try {
      await api.documents.remove(id);
      setDocs((d) => d.filter((x) => x.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the document. Please try again.');
    }
  };

  const generate = async () => {
    setGenLoading(true);
    setReportError('');
    try {
      const res = await api.reports.generate();
      setReport({ csv: res.csv, filename: res.filename, message: `Generated via ${res.provider}.` });
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Generation failed. Please try again.');
    } finally {
      setGenLoading(false);
    }
  };

  const downloadReport = () => {
    if (!report?.csv || !report?.filename) return;
    const blob = new Blob([report.csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingState label="Loading documents…" />;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-neutral-800">My Documents</h1>
        <p className="text-sm text-neutral-500">Upload academic scorecards and generate admission reports.</p>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <span>{error}</span>
          <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">Retry</button>
        </div>
      )}

      {/* Reports */}
      <Card>
        <h2 className="mb-2 text-sm font-semibold text-neutral-700">Admission report</h2>
        <p className="mb-3 text-xs text-neutral-500">Generate a CSV summary of your profile, recommendations and scholarships.</p>
        <Button onClick={generate} disabled={genLoading}>
          {genLoading ? 'Generating…' : <><Download className="size-4" /> Generate CSV report</>}
        </Button>
        {reportError && (
          <div role="alert" className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <span className="flex-1">{reportError}</span>
            <button type="button" onClick={() => void generate()} disabled={genLoading} className="shrink-0 font-semibold underline disabled:opacity-50">
              Retry
            </button>
          </div>
        )}
        {report && (
          <div className="mt-3 flex items-center gap-3 rounded-lg bg-emerald-50 p-3 text-sm">
            <FileText className="size-4 text-emerald-600" />
            <span className="text-emerald-700">{report.message}</span>
            {report.csv && (
              <button onClick={downloadReport} className="ml-auto rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700">
                Download CSV
              </button>
            )}
          </div>
        )}
      </Card>

      {/* Uploaded documents */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-700">Academic scorecards</h2>
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-600">
            <Upload className="size-3.5" /> Upload
            <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
          </label>
        </div>
        {docs.length === 0 ? (
          error ? null : (
            <EmptyState icon={<FileText className="size-8" />} title="No documents uploaded"
              description="Upload your scorecards as PDF, PNG or JPEG to keep them securely stored." />
          )
        ) : (
          <div className="space-y-2">
            {docs.map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                  <FileText className="size-4 text-neutral-400" />
                  <div>
                    <div className="text-sm font-medium text-neutral-700">{d.documentName}</div>
                    <div className="text-xs text-neutral-400">{new Date(d.createdAt).toLocaleDateString()}</div>
                  </div>
                </div>
                <button onClick={() => remove(d.id)} className="text-neutral-400 hover:text-rose-600"><Trash2 className="size-4" /></button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
