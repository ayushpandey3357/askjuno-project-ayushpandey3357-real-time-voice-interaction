// ============================================================================
// ASK JUNO — student profile
// ============================================================================
// Editable personal, academic, admission-preferences, financial and
// accommodation details — all persisted to the database via the API.
// ============================================================================
import { useEffect, useState, useCallback } from 'react';
import { Save, Upload, Trash2, Check } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Card, Button, LoadingState } from './ui';
import { ACCOMMODATION_OPTIONS } from '../data';
import { academicStage, examPlaceholder, qualificationPlaceholder } from '../lib/academicLevel';
import type { ProgrammeLevel, CourseCategory } from '../types';

const PROGRAMMES: ProgrammeLevel[] = ['Diploma', "Bachelor's", 'MBA', "Master's", 'PG Diploma', 'PhD'];
const COURSES: CourseCategory[] = ['Engineering', 'Computer Science', 'Management', 'Medical', 'Arts', 'Commerce', 'Science', 'Law', 'Other'];

export function Profile() {
  const { user, refresh } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [docs, setDocs] = useState<{ id: string; documentName: string }[]>([]);

  // Profile
  const [phone, setPhone] = useState('');
  const [qualification, setQualification] = useState('');
  const [examName, setExamName] = useState('');
  const [marks, setMarks] = useState('');
  const [passingYear, setPassingYear] = useState('');
  const [entranceExam, setEntranceExam] = useState('');
  const [entranceScore, setEntranceScore] = useState('');

  // Preferences
  const [destination, setDestination] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [nationality, setNationality] = useState('');
  const [programme, setProgramme] = useState('');
  const [course, setCourse] = useState('');
  const [budget, setBudget] = useState('');
  const [totalBudget, setTotalBudget] = useState('');
  const [accommodation, setAccommodation] = useState('');
  const [accomBudget, setAccomBudget] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setLoadFailed(false);
    try {
      const [res, docRes] = await Promise.all([api.profile.get(), api.documents.list()]);
      const p = res.profile;
      const pre = res.preferences;
      if (p) {
        setPhone(p.phone || '');
        setQualification(p.highestQualification || '');
        setExamName(p.examinationName || '');
        setMarks(p.marks != null ? String(p.marks) : '');
        setPassingYear(p.passingYear || '');
        setEntranceExam(p.entranceExam || '');
        setEntranceScore(p.entranceScore != null ? String(p.entranceScore) : '');
      }
      if (pre) {
        setDestination(pre.destination || '');
        setCountry(pre.preferredCountry || '');
        setCity(pre.preferredCity || '');
        setNationality(pre.nationality || '');
        setProgramme(pre.programmeLevel || '');
        setCourse(pre.preferredCourse || '');
        setBudget(pre.annualTuitionBudget != null ? String(pre.annualTuitionBudget) : '');
        setTotalBudget(pre.totalBudget != null ? String(pre.totalBudget) : '');
        setAccommodation(pre.accommodationType || '');
        setAccomBudget(pre.accommodationBudget != null ? String(pre.accommodationBudget) : '');
      }
      setDocs(docRes.documents);
    } catch (err) {
      setLoadFailed(true);
      setError(err instanceof Error ? err.message : 'Could not load your profile. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (saving || loadFailed) return;
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      await Promise.all([
        api.profile.update({
          phone, highestQualification: qualification, examinationName: examName,
          marks: marks ? Number(marks) : null, passingYear, entranceExam,
          entranceScore: entranceScore ? Number(entranceScore) : null,
        }),
        api.profile.updatePreferences({
          destination, preferredCountry: country, preferredCity: city, nationality,
          programmeLevel: programme, preferredCourse: course,
          annualTuitionBudget: budget ? Number(budget) : null,
          totalBudget: totalBudget ? Number(totalBudget) : null,
          accommodationType: accommodation,
          accommodationBudget: accomBudget ? Number(accomBudget) : null,
        }),
      ]);
      // Refresh the shared account state so the dashboard and sidebar show the
      // new details at once, without a page reload.
      await refresh();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const onUpload = async (file: File) => {
    try {
      const res = await api.documents.upload(file);
      if (res.success) setDocs((d) => [...d, res.document]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload the document. Please try again.');
    }
  };

  if (loading) return <LoadingState label="Loading profile…" />;

  const stage = academicStage(programme);
  const qualificationFieldLabel =
    stage === 'postgraduate'
      ? "Bachelor's degree"
      : stage === 'doctoral'
        ? "Master's degree"
        : 'Highest qualification';
  const scoreFieldLabel = stage === 'undergraduate' ? 'Marks / percentage (%)' : 'Percentage / CGPA';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-800">My Profile</h1>
          <p className="text-sm text-neutral-500">Keep your details current — they power your recommendations.</p>
        </div>
        <Button onClick={save} disabled={saving || loadFailed}>
          {saved ? <><Check className="size-4" /> Saved</> : saving ? 'Saving…' : <><Save className="size-4" /> Save changes</>}
        </Button>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <span className="flex-1">{error}</span>
          {loadFailed && (
            <button type="button" onClick={() => void load()} className="shrink-0 font-semibold underline">
              Retry
            </button>
          )}
        </div>
      )}

      {/* Personal */}
      <Card>
        <SectionTitle title="Personal" />
        <Grid>
          <Field label="Full name">
            <input value={user?.fullName || ''} disabled className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-500" />
          </Field>
          <Field label="Email">
            <input value={user?.email || ''} disabled className="w-full rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm text-neutral-500" />
          </Field>
          <Field label="Phone (optional)">
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91…" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
        </Grid>
      </Card>

      {/* Academic */}
      <Card>
        <SectionTitle title="Academic" />
        <Grid>
          <Field label={qualificationFieldLabel}>
            <input value={qualification} onChange={(e) => setQualification(e.target.value)} placeholder={qualificationPlaceholder(programme, course)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Examination">
            <input value={examName} onChange={(e) => setExamName(e.target.value)} placeholder={examPlaceholder(programme, course)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label={scoreFieldLabel}>
            <input type="number" value={marks} onChange={(e) => setMarks(e.target.value)} placeholder="e.g. 94" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Passing year">
            <input value={passingYear} onChange={(e) => setPassingYear(e.target.value)} placeholder="e.g. 2025" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Entrance exam">
            <input value={entranceExam} onChange={(e) => setEntranceExam(e.target.value)} placeholder={examPlaceholder(programme, course)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Entrance score (%)">
            <input type="number" value={entranceScore} onChange={(e) => setEntranceScore(e.target.value)} placeholder="e.g. 91" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
        </Grid>
        <div className="mt-4 border-t border-neutral-100 pt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-neutral-700">Academic scorecards</span>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-600">
              <Upload className="size-3.5" /> Upload
              <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
            </label>
          </div>
          {docs.length === 0 ? (
            <p className="text-xs text-neutral-400">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-1.5">
              {docs.map((d) => (
                <div key={d.id} className="flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-1.5 text-sm">
                  <span className="text-neutral-700">📄 {d.documentName}</span>
                  <button onClick={async () => {
                    setError('');
                    try {
                      await api.documents.remove(d.id);
                      setDocs((x) => x.filter((y) => y.id !== d.id));
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Could not remove the document. Please try again.');
                    }
                  }} className="text-neutral-400 hover:text-rose-600">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Admission preferences */}
      <Card>
        <SectionTitle title="Admission Preferences" />
        <Grid>
          <Field label="Destination">
            <select value={destination} onChange={(e) => setDestination(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
              <option value="">Select…</option>
              <option value="India">India</option>
              <option value="Abroad">Abroad</option>
            </select>
          </Field>
          <Field label="Country">
            <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. USA" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="City">
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Mumbai" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Nationality">
            <input value={nationality} onChange={(e) => setNationality(e.target.value)} placeholder="e.g. India" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Target programme level">
            <select value={programme} onChange={(e) => setProgramme(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
              <option value="">Select…</option>
              {PROGRAMMES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Course">
            <select value={course} onChange={(e) => setCourse(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
              <option value="">Select…</option>
              {COURSES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </Grid>
      </Card>

      {/* Financial + Accommodation */}
      <Card>
        <SectionTitle title="Financial & Accommodation" />
        <Grid>
          <Field label="Annual tuition budget (₹)">
            <input type="number" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 200000" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Total budget (₹)">
            <input type="number" value={totalBudget} onChange={(e) => setTotalBudget(e.target.value)} placeholder="e.g. 1000000" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
          <Field label="Accommodation">
            <select value={accommodation} onChange={(e) => setAccommodation(e.target.value)} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
              <option value="">Select…</option>
              {ACCOMMODATION_OPTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
          <Field label="Monthly accommodation budget (₹)">
            <input type="number" value={accomBudget} onChange={(e) => setAccomBudget(e.target.value)} placeholder="e.g. 15000" className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
          </Field>
        </Grid>
      </Card>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving || loadFailed}>
          {saved ? <><Check className="size-4" /> Saved</> : saving ? 'Saving…' : <><Save className="size-4" /> Save all changes</>}
        </Button>
      </div>
    </div>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-neutral-400">{title}</h2>;
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-neutral-500">{label}</span>
      {children}
    </label>
  );
}
