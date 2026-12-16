// ============================================================================
// ASK JUNO — sidebar navigation with progress indicators
// ============================================================================
import {
  LayoutDashboard,
  MessageSquare,
  UserCircle2,
  Bookmark,
  GitCompare,
  GraduationCap,
  ClipboardList,
  FileText,
  Settings,
  LogOut,
  Sparkles,
  CheckCircle2,
  Circle,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';

export type NavKey =
  | 'dashboard'
  | 'counsellor'
  | 'profile'
  | 'colleges'
  | 'compare'
  | 'scholarships'
  | 'applications'
  | 'documents'
  | 'settings';

export type JourneyStep =
  | 'destination'
  | 'location'
  | 'programme'
  | 'course'
  | 'budget'
  | 'qualification'
  | 'scorecard'
  | 'profile-fit-work'
  | 'profile-fit-priorities'
  | 'profile-fit-english'
  | 'colleges';

interface NavItem {
  key: NavKey;
  label: string;
  icon: ComponentType<{ className?: string; size?: number | string }>;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { key: 'counsellor', label: 'AI Counsellor', icon: MessageSquare },
  { key: 'profile', label: 'My Profile', icon: UserCircle2 },
  { key: 'colleges', label: 'My Colleges', icon: Bookmark },
  { key: 'compare', label: 'College Comparison', icon: GitCompare },
  { key: 'scholarships', label: 'Scholarships & Loans', icon: GraduationCap },
  { key: 'applications', label: 'Application Tracker', icon: ClipboardList },
  { key: 'documents', label: 'My Documents', icon: FileText },
  { key: 'settings', label: 'Settings', icon: Settings },
];

// Mapping of nav items to journey steps that they represent.
const navToJourneyStep: Record<NavKey, JourneyStep | null> = {
  dashboard: 'colleges',
  counsellor: null,
  profile: 'qualification',
  colleges: 'colleges',
  compare: null,
  scholarships: null,
  applications: null,
  documents: null,
  settings: null,
};

interface SidebarProgressProps {
  completedSteps: JourneyStep[];
  currentStep: JourneyStep | null;
}

export function Sidebar({
  active,
  onNavigate,
  onLogout,
  userName,
  visibleKeys,
  progress,
  open,
  onClose,
}: {
  active: NavKey;
  onNavigate: (key: NavKey) => void;
  onLogout: () => void;
  userName: string;
  visibleKeys?: NavKey[];
  progress?: SidebarProgressProps;
  open: boolean;
  onClose?: () => void;
}) {
  const totalSteps = 11; // Journey step count
  const completedCount = Math.min(totalSteps, progress?.completedSteps?.length ?? 0);
  const completion = Math.round((completedCount / totalSteps) * 100);
  const closeNavigation = () => {
    // Move focus out of the drawer before it becomes aria-hidden.
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    onClose?.();
  };

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={closeNavigation}
          className="fixed inset-0 z-30 cursor-default bg-neutral-900/30"
        />
      )}
      <aside
        className="fixed left-0 top-0 z-40 flex h-screen w-60 shrink-0 flex-col border-r border-neutral-200 bg-white pt-14 transition-transform duration-300 ease-out"
        style={{ translate: open ? '0px' : '-100%' }}
        aria-label="Main navigation"
        aria-hidden={!open}
      >
      {onClose && (
        <button
          type="button"
          onClick={closeNavigation}
          aria-label="Close navigation"
          className="absolute right-2 top-2 grid size-9 place-items-center rounded-lg text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <X className="size-4" />
        </button>
      )}

      {/* Progress summary at top of sidebar */}
      <div className="border-b border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-medium text-neutral-700">
            {completedCount} of {totalSteps} steps completed
          </span>
          <span className="text-[10px] font-semibold text-neutral-400">{completion}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-neutral-200">
          <div
            className={`h-full rounded-full transition-all ease-out ${completion >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`}
            style={{ width: `${completion}%` }}
          />
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-0.5 px-3 py-2">
        {NAV_ITEMS.filter((item) => !visibleKeys || visibleKeys.includes(item.key)).map((item) => {
          const isActive = active === item.key;
          const stepMapping = navToJourneyStep[item.key];
          const isStepCompleted =
            stepMapping != null &&
            ((progress?.completedSteps?.includes(stepMapping) ?? false) as boolean);

          return (
            <button
              key={item.key}
              onClick={() => {
                onNavigate(item.key);
                closeNavigation();
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-indigo-50 text-indigo-700' : 'text-neutral-500 hover:bg-neutral-50 hover:text-neutral-800'}`}
            >
              <item.icon className="size-[18px]" />
              <span>{item.label}</span>
              {stepMapping && (
                <span className="ml-auto text-[10px]">
                  {isStepCompleted ? (
                    <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                  ) : (
                    <Circle className="size-3.5 shrink-0 text-neutral-300" />
                  )}
                </span>
              )}
              {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-indigo-500" />}
            </button>
          );
        })}
      </nav>

      {/* User + logout */}
      <div className="border-t border-neutral-100 p-3">
        <div className="mb-1 flex items-center gap-2.5 rounded-lg px-2 py-1.5">
          <div className="grid h-8 w-8 place-items-center rounded-full bg-neutral-100 text-xs font-semibold text-neutral-600">
            {userName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-xs font-medium text-neutral-700">{userName}</div>
            <div className="truncate text-[10px] text-neutral-400">My account</div>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-neutral-500 transition hover:bg-rose-50 hover:text-rose-600"
        >
          <LogOut className="size-[18px]" /> Logout
        </button>
      </div>
      </aside>
    </>
  );
}

export function MobileNav({
  active,
  onNavigate,
  visibleKeys,
  onLogout,
}: {
  active: NavKey;
  onNavigate: (key: NavKey) => void;
  visibleKeys?: NavKey[];
  onLogout?: () => void;
}) {
  return (
    <nav
      aria-label="Main navigation"
      className="sticky top-0 z-20 flex gap-1 overflow-x-auto border-b border-neutral-200 bg-white px-2 py-2 md:hidden"
    >
      {NAV_ITEMS.filter((item) => !visibleKeys || visibleKeys.includes(item.key)).map((item) => {
        const isActive = active === item.key;
        return (
          <button
            key={item.key}
            type="button"
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onNavigate(item.key)}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${isActive ? 'bg-indigo-50 text-indigo-700' : 'text-neutral-500 hover:bg-neutral-50 hover:text-neutral-800'}`}
          >
            <item.icon className="size-4" aria-hidden="true" />
            {item.label}
          </button>
        );
      })}
      {onLogout && (
        <button
          type="button"
          onClick={onLogout}
          className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-neutral-500 hover:bg-rose-50 hover:text-rose-600"
        >
          <LogOut className="size-4" aria-hidden="true" /> Log out
        </button>
      )}
    </nav>
  );
}

export { Sparkles };