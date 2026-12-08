// ============================================================================
// ASK JUNO — Settings
// ============================================================================
import { LogOut, Shield, CheckCircle2, XCircle } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Card, Button } from './ui';

export function Settings({ onLogout }: { onLogout: () => void }) {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-neutral-800">Settings</h1>
        <p className="text-sm text-neutral-500">Manage your account and security.</p>
      </div>

      <Card>
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-full bg-indigo-50 font-semibold text-indigo-600">
            {user?.fullName?.charAt(0).toUpperCase()}
          </div>
          <div>
            <div className="font-semibold text-neutral-800">{user?.fullName}</div>
            <div className="text-sm text-neutral-500">{user?.email}</div>
            <div className="mt-0.5 flex items-center gap-1">
              {user?.isVerified ? (
                <><CheckCircle2 className="size-3.5 text-emerald-500" /> <span className="text-xs text-emerald-600">Verified</span></>
              ) : (
                <><XCircle className="size-3.5 text-amber-500" /> <span className="text-xs text-amber-600">Not verified</span></>
              )}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <Shield className="size-5 text-neutral-400" />
          <h2 className="text-sm font-semibold text-neutral-700">Security</h2>
        </div>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between border-b border-neutral-100 py-2">
            <span className="text-neutral-500">Session</span>
            <span className="font-medium text-neutral-800">Active (JWT, 7-day expiry)</span>
          </div>
          <div className="flex justify-between border-b border-neutral-100 py-2">
            <span className="text-neutral-500">Password</span>
            <span className="font-medium text-neutral-800">Bcrypt-hashed</span>
          </div>
          <div className="flex justify-between border-b border-neutral-100 py-2">
            <span className="text-neutral-500">Data isolation</span>
            <span className="font-medium text-neutral-800">Per-account</span>
          </div>
        </div>
        {!user?.isVerified && (
          <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-700">
            Verify your email to confirm your account. Check your inbox for the verification link, or use the token below.
          </p>
        )}
      </Card>

      <div className="flex justify-end">
        <Button variant="secondary" onClick={onLogout} className="text-rose-600 hover:text-rose-700">
          <LogOut className="size-4" /> Log out
        </Button>
      </div>
    </div>
  );
}
