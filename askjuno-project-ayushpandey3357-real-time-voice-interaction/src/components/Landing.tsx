import { useState } from 'react';
import { Bot, GraduationCap, HeartHandshake } from 'lucide-react';
import { VoiceAssistant } from './VoiceAssistant';
import { JunoMark } from './JunoMark';
import { audienceRoleFromTranscript, type AudienceRole } from '../lib/roles';

const ROLE_PROMPT = 'Who are you exploring college admissions for?';

export function Landing({
  onStart,
  onAccount,
  onOpenDashboard,
  authError,
  onRetryAuth,
  backendOffline,
  onContinueDemo,
  showBrand = true,
}: {
  onStart: (role: AudienceRole) => void;
  onAccount: () => void;
  onOpenDashboard?: () => void;
  authError?: string;
  onRetryAuth?: () => void;
  backendOffline?: boolean;
  onContinueDemo?: () => void;
  showBrand?: boolean;
}) {
  const [voiceMessageId, setVoiceMessageId] = useState(1);
  const [voiceError, setVoiceError] = useState('');
  const chooseRole = (role: AudienceRole) => {
    setVoiceError('');
    onStart(role);
  };
  const onVoiceTranscript = (transcript: string) => {
    const role = audienceRoleFromTranscript(transcript);
    if (!role) {
      setVoiceError('Please say “student” or “parent”, or choose a card.');
      setVoiceMessageId((id) => id + 1);
      return false;
    }
    chooseRole(role);
    return true;
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col items-center justify-center px-5 py-10">
      {showBrand && (
        <button
          type="button"
          onClick={onOpenDashboard}
          aria-label="Open Ask Juno Dashboard"
          className="group mb-8 flex items-center gap-2.5 rounded-full py-1 pr-3 text-left transition hover:bg-white/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
        >
          <span className="transition group-hover:brightness-110">
            <JunoMark size={40} />
          </span>
          <span>
            <span className="block font-serif text-lg leading-none text-neutral-900">Ask Juno</span>
            <span className="mt-1 block text-xs text-neutral-500">A thoughtful guide to your next step</span>
          </span>
        </button>
      )}

      <header className="mb-7 text-center">
        <h1 className="font-serif text-4xl leading-[1.05] tracking-tight text-neutral-900 sm:text-5xl">
          Hi, I’m Juno.
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-neutral-600">
          Universities, scholarships and next steps — explained one question at a time.
        </p>
      </header>

      <section className="w-full max-w-2xl rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm sm:p-8" aria-labelledby="role-selection-title">
        {backendOffline && (
          <div role="status" className="mb-5 flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Backend server is offline. You can keep exploring as a guest, or start it with{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 text-[12px]">npm run server</code>.
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {onContinueDemo && (
                <button
                  type="button"
                  onClick={onContinueDemo}
                  className="rounded-full bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  Continue in Local Demo Mode
                </button>
              )}
              {onRetryAuth && (
                <button type="button" onClick={onRetryAuth} className="text-xs font-semibold underline">
                  Retry
                </button>
              )}
            </span>
          </div>
        )}
        {authError && (
          <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <span>{authError}</span>
            {onRetryAuth && <button type="button" onClick={onRetryAuth} className="shrink-0 font-semibold underline">Retry</button>}
          </div>
        )}
        <div className="flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-full bg-indigo-600 text-white">
            <Bot className="size-5" aria-hidden="true" />
          </div>
          <div className="rounded-2xl rounded-tl-sm bg-indigo-50 px-4 py-3 text-sm leading-relaxed text-neutral-800">
            <h2 id="role-selection-title" className="font-semibold">{ROLE_PROMPT}</h2>
            <p className="mt-1 text-neutral-600">Choose a perspective to get started. Juno will keep one shared student admissions profile.</p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <RoleCard
            title="I'm a Student"
            action="Continue as Student"
            description="Explore options for your own studies."
            icon={<GraduationCap className="size-6" aria-hidden="true" />}
            onClick={() => chooseRole('student')}
          />
          <RoleCard
            title="I'm a Parent"
            action="Continue as Parent"
            description="Explore college options with your student in mind."
            icon={<HeartHandshake className="size-6" aria-hidden="true" />}
            onClick={() => chooseRole('parent')}
          />
        </div>

      </section>

      <div className="mt-4 w-full max-w-2xl">
        <VoiceAssistant
          latestMessage={{ id: voiceMessageId, text: ROLE_PROMPT }}
          onTranscript={onVoiceTranscript}
        />
        {voiceError && <p role="alert" className="mt-2 text-center text-xs text-rose-600">{voiceError}</p>}
      </div>
      <p className="mt-5 text-center text-xs text-neutral-400">
        Explore freely as a guest. College examples are illustrative, not admissions guarantees.
      </p>
      <p className="mt-4 text-center text-sm text-neutral-500">
        Already have an account?{' '}
        <button type="button" onClick={onAccount} className="font-semibold text-indigo-600 hover:underline">
          Sign in
        </button>
        {' · '}
        <button type="button" onClick={onAccount} className="font-semibold text-indigo-600 hover:underline">
          Create account
        </button>
      </p>
    </main>
  );
}

function RoleCard({
  title,
  action,
  description,
  icon,
  onClick,
}: {
  title: string;
  action: string;
  description: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-44 flex-col items-start rounded-2xl border border-neutral-200 bg-white p-5 text-left transition hover:border-indigo-400 hover:bg-indigo-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
      aria-label={action}
    >
      <span className="grid size-11 place-items-center rounded-xl bg-indigo-50 text-indigo-600 transition group-hover:bg-white">{icon}</span>
      <span className="mt-4 font-semibold text-neutral-800">{title}</span>
      <span className="mt-1 text-sm text-neutral-500">{description}</span>
      <span className="mt-auto pt-4 text-sm font-semibold text-indigo-600">{action}</span>
    </button>
  );
}
