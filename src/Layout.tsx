/**
 * CuraFlow — Layout Component
 *
 * Main application shell with collapsible sidebar navigation,
 * auth redirect logic, theme injection, and admin/user menus.
 *
 * @module Layout
 */

import React, { useEffect, useState, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createPageUrl } from '@/utils';
import {
  CalendarDays,
  Users,
  Activity,
  LogOut,
  GraduationCap,
  LogIn,
  Eye,
  Lock,
  BarChart3,
  HelpCircle,
  LayoutDashboard,
  Flower2,
  MessageSquare,
  Menu,
  ChevronLeft,
  Palette,
  Table2,
} from 'lucide-react';
import { db } from '@/api/client';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/components/AuthProvider';
import { useAppBadge } from '@/hooks/useAppBadge';
import { useNewsFeed } from '@/hooks/useNewsFeed';
import AccountMenu from '@/components/auth/AccountMenu';
import ThemeToggle from '@/components/ThemeToggle';
import ForcePasswordChangeDialog from '@/components/auth/ForcePasswordChangeDialog';
import AbsenceAssignmentConflictDialog from '@/components/AbsenceAssignmentConflictDialog';
import AssistantWidget from '@/components/assistant/AssistantWidget';
import { useAbsenceAssignmentConflicts } from '@/hooks/useAbsenceAssignmentConflicts';
import { generateThemeCss } from '@/components/themeConfig';
import ThemeSelector from '@/components/ThemeSelector';
import { usePageLabel } from '@/hooks/usePageLabel';
import { getActiveDbToken } from '@/components/dbTokenStorage';
import TicketDialog from '@/components/TicketDialog';

// ─── LayoutContent ───────────────────────────────────────────────────────────

function LayoutContent({ children }: { children: React.ReactNode }) {
  const {
    isAuthenticated,
    isReadOnly,
    isLoading,
    mustChangePassword,
    setMustChangePassword,
    needsTenantSelection,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isThemeOpen, setIsThemeOpen] = useState(false);
  const [isTicketDialogOpen, setIsTicketDialogOpen] = useState(false);
  const [dismissedConflicts, setDismissedConflicts] = useState(false);
  const [ticketDialogType, setTicketDialogType] = useState<string | undefined>(
    undefined,
  );
  const [ticketDialogError, setTicketDialogError] = useState<Error | null | undefined>(null);
  // Pre-filled report text from another surface (the assistant). Cleared on
  // close so the next manual report does not inherit an old answer.
  const [ticketDialogContext, setTicketDialogContext] = useState<{ title?: string; description?: string } | null>(null);
  // Page labels come from one place so the sidebar and the assistant cannot
  // disagree about what a page is called. The hook reads the same section
  // config this file used to read directly.
  const pageLabel = usePageLabel();

  const { user } = useAuth();

  /**
   * Tenant-scoped requests need an active `x-db-token`.
   *
   * After login the auth state flips to "authenticated" before the tenant list
   * is fetched and before the user picks a tenant, so the hooks below would
   * otherwise query tenant tables on the master DB. The server rejects that
   * (403 on /api/db, and the absence scan would even hit tables the master DB
   * does not have), which surfaced as red error toasts during login.
   */
  const hasActiveTenantToken = Boolean(getActiveDbToken());

  // ── Init IndexedDB token storage ─────────────────────────────────────────

  useEffect(() => {
    import('@/components/dbTokenStorage').then(({ initDbToken }) => {
      initDbToken();
    });
  }, []);

  // ── Global ticket dialog opener (used by ErrorBoundary) ───────────────────

  useEffect(() => {
    const win = window as unknown as { __openTicketDialog?: (type: string, error: Error | null) => void };
    win.__openTicketDialog = (
      type: string,
      error: Error | null,
    ) => {
      setTicketDialogType(type || 'bug');
      setTicketDialogError(error || null);
      setIsTicketDialogOpen(true);
    };
    return () => {
      delete win.__openTicketDialog;
    };
  }, []);

  // ── Inject theme CSS ─────────────────────────────────────────────────────

  useEffect(() => {
    if (user?.theme) {
      const css = generateThemeCss(user.theme as string);
      const styleId = 'theme-override-style';
      let styleEl = document.getElementById(styleId);
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
      }
      styleEl.innerHTML = css;
    }
  }, [user?.theme]);

  // ── Dashboard alert (pending wishes / unviewed news) ─────────────────────
  //
  // Non-admins get the same aggregated unread count that the dashboard's
  // "Neuigkeiten" card shows (shifts + wish/absence decisions), so the sidebar
  // dot and the PWA badge agree with the feed. Admins keep the simpler
  // "pending wishes" signal, because they act on approvals rather than receive.

  const newsFeed = useNewsFeed((user?.doctor_id as string | undefined) ?? null, Boolean(isAuthenticated && isReadOnly && hasActiveTenantToken));

  const { data: adminPendingCount = 0 } = useQuery({
    queryKey: ['dashboardAlert', isAuthenticated, isReadOnly],
    queryFn: async () => {
      if (!isAuthenticated || isReadOnly) return 0;
      const pending = await db.WishRequest.filter({ status: 'pending' });
      return Array.isArray(pending) ? pending.length : 0;
    },
    enabled: isAuthenticated && !isReadOnly && hasActiveTenantToken,
    refetchInterval: 30000,
  });

  const alertCount = isReadOnly ? newsFeed.unreadCount : adminPendingCount;
  const hasDashboardAlert = alertCount > 0;
  useAppBadge(alertCount);

  // ── Post-login absence/assignment conflict reconcile (admins only) ───────
  //
  // The nightly Tisoware import writes central absences without touching tenant
  // assignments, so conflicts can pile up unattended. An admin is offered to
  // clear them right after login, once the tenant is resolved and no password
  // change is pending.

  const conflictsEnabled =
    isAuthenticated && !isReadOnly && !needsTenantSelection && !mustChangePassword
    && hasActiveTenantToken;
  const absenceConflicts = useAbsenceAssignmentConflicts(conflictsEnabled);
  const showConflictDialog =
    conflictsEnabled && !dismissedConflicts && absenceConflicts.current !== null;

  // ── Auto-collapse sidebar after 3s ───────────────────────────────────────

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    if (isSidebarOpen && !isSidebarHovered) {
      timeout = setTimeout(() => {
        setIsSidebarOpen(false);
      }, 3000);
    }
    return () => { clearTimeout(timeout); };
  }, [isSidebarOpen, isSidebarHovered, location.pathname]);

  // ── Auth redirect ────────────────────────────────────────────────────────

  const authLoginPath = createPageUrl('AuthLogin');
  const isAuthPage =
    location.pathname.toLowerCase() === authLoginPath.toLowerCase();
  const isEmbeddedSchedule = useMemo(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('embeddedSchedule') !== '1') return false;
    const schedulePath = createPageUrl('Schedule');
    return location.pathname === schedulePath || location.pathname === '/';
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated && !isAuthPage) {
      const redirectTarget = `${location.pathname}${location.search}${location.hash}`;
      const loginUrl = `${authLoginPath}?redirect=${encodeURIComponent(redirectTarget)}`;
      navigate(loginUrl, { replace: true });
    }
  }, [
    authLoginPath,
    isAuthenticated,
    isLoading,
    isAuthPage,
    location.hash,
    location.pathname,
    location.search,
    navigate,
  ]);

  const { logout } = useAuth();

  const handleLogout = () => {
    logout();
  };

  const handleLogin = () => {
    navigate(authLoginPath);
  };

  // ── Embedded schedule (no sidebar) ───────────────────────────────────────

  // Unauthenticated on a protected route: the redirect effect above is about to
  // navigate to the login page. Rendering the page for that one frame would run
  // its DB queries without a session — and, because logout/login clears the
  // tenant token, without an x-db-token — so the server answers 403 and the
  // console fills with failed requests the user never triggered.
  if (!isLoading && !isAuthenticated && !isAuthPage) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin" />
      </div>
    );
  }

  if (isEmbeddedSchedule) {
    return (
      <div
        className="min-h-screen bg-slate-50 font-sans text-slate-900 notranslate"
        translate="no"
      >
        <main className="p-0">{children}</main>
      </div>
    );
  }

  // ── Full layout ──────────────────────────────────────────────────────────

  return (
    <div
      className="min-h-screen bg-slate-50 font-sans text-slate-900 notranslate"
      translate="no"
      data-testid="app-shell"
    >
      {/* Mobile overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => { setIsSidebarOpen(false); }}
        />
      )}

      {/* Sidebar */}
      <aside
        data-testid="app-sidebar"
        className={`fixed left-0 top-0 z-40 flex h-screen w-64 flex-col border-r border-slate-200 bg-surface shadow-sm transition-transform duration-300 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        onMouseEnter={() => { setIsSidebarHovered(true); }}
        onMouseLeave={() => { setIsSidebarHovered(false); }}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-100 px-4">
          <Link
            to={createPageUrl('Home')}
            className="flex items-center hover:opacity-80 transition-opacity"
          >
            <img
              src="https://qtrypzzcjebvfcihiynt.supabase.co/storage/v1/object/public/base44-prod/public/6968fa78df93ab8a974bdc68/41f77f60e_Gemini_Generated_Image_184c7e184c7e184c.png"
              alt="CuraFlow"
              className="mr-2 h-8 w-8 object-contain"
            />
            <span className="text-lg font-bold tracking-tight text-slate-900">
              CuraFlow
            </span>
          </Link>
          <button
            onClick={() => { setIsSidebarOpen(false); }}
            className="text-slate-400 hover:text-slate-600"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable middle section so nav entries never slip under the footer */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          {isAuthenticated ? (
            <nav className="space-y-1">
              <Link
                to={createPageUrl('MyDashboard')}
                className="flex items-center justify-between rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <div className="flex items-center">
                  <LayoutDashboard className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                  <span className="font-medium">Mein Dashboard</span>
                </div>
                {hasDashboardAlert && (
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse shadow-sm"></span>
                )}
              </Link>

              <Link
                to={createPageUrl('Schedule')}
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <CalendarDays className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">Wochenplan</span>
              </Link>

              <Link
                to={createPageUrl('StaffPlan')}
                data-testid="nav-link-staff-plan"
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <Table2 className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">Mitarbeiterplan</span>
              </Link>

              <Link
                to={createPageUrl('ServiceStaffing')}
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <Activity className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">{pageLabel('ServiceStaffing') ?? 'Dienstbesetzung'}</span>
              </Link>

              {!isReadOnly && (
                <Link
                  to={createPageUrl('Staff')}
                  data-testid="nav-link-staff"
                  className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
                >
                  <Users className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                  <span className="font-medium">Team</span>
                </Link>
              )}

              <Link
                to={createPageUrl('Vacation')}
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <CalendarDays className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">
                  {pageLabel('Vacation') ?? 'Abwesenheiten'}
                </span>
              </Link>

              <Link
                to={createPageUrl('WishList')}
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <Flower2 className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">Wunschkiste</span>
              </Link>

              <Link
                to={createPageUrl('Training')}
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <GraduationCap className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">{pageLabel('Training') ?? 'Rotationsplaner'}</span>
              </Link>

              {!isReadOnly && (
                <Link
                  to={createPageUrl('Statistics')}
                  data-testid="nav-link-statistics"
                  className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
                >
                  <BarChart3 className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                  <span className="font-medium">Statistik</span>
                </Link>
              )}

              <Link
                to={createPageUrl('Help')}
                className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
              >
                <HelpCircle className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">Hilfe</span>
              </Link>

              <div className="my-2 border-t border-slate-100 mx-3" />

              <button
                onClick={() => {
                  setTicketDialogType(undefined);
                  setTicketDialogError(null);
                  setIsTicketDialogOpen(true);
                }}
                className="flex w-full items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors text-left"
              >
                <MessageSquare className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">
                  Feedback & Verbesserungen
                </span>
              </button>

              <button
                onClick={() => { setIsThemeOpen(true); }}
                className="flex w-full items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors text-left"
              >
                <Palette className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                <span className="font-medium">Design wählen</span>
              </button>

              {!isReadOnly && (
                <>
                  <div className="my-2 border-t border-slate-100 mx-3" />
                  <Link
                    data-testid="nav-link-admin"
                    to={createPageUrl('Admin')}
                    className="flex items-center rounded-lg px-3 py-2 text-slate-700 hover:bg-indigo-50 hover:text-indigo-600 group transition-colors"
                  >
                    <Lock className="h-5 w-5 mr-3 text-slate-500 group-hover:text-indigo-600" />
                    <span className="font-medium">Adminbereich</span>
                  </Link>
                </>
              )}
            </nav>
          ) : (
            <div className="px-3 py-4 text-sm text-slate-500 text-center">
              <Lock className="w-8 h-8 mx-auto mb-2 opacity-20" />
              <p>Bitte melden Sie sich an, um Zugriff zu erhalten.</p>
            </div>
          )}
        </div>

        {/* In-flow footer: never overlaps nav entries on short viewports */}
        <div className="shrink-0 border-t border-slate-100 p-4">
          {isAuthenticated ? (
            <button
              onClick={handleLogout}
              className="flex w-full items-center rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              <LogOut className="mr-3 h-4 w-4" />
              Abmelden
            </button>
          ) : (
            <button
              onClick={handleLogin}
              className="flex w-full items-center rounded-lg px-3 py-2 text-sm font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition-colors"
            >
              <LogIn className="mr-3 h-4 w-4" />
              Anmelden
            </button>
          )}

          <div className="mt-2 flex items-center justify-center gap-3 text-xs text-slate-400">
            <Link to="/impressum" className="hover:text-slate-600 hover:underline">
              Impressum
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/datenschutz" className="hover:text-slate-600 hover:underline">
              Datenschutz
            </Link>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div
        className={`transition-all duration-300 ${
          isSidebarOpen ? 'lg:ml-64' : 'ml-0'
        }`}
      >
        <header className="h-16 border-b border-slate-200 bg-surface flex items-center px-4 sticky top-0 z-30">
          {!isSidebarOpen && (
            <button
              data-testid="sidebar-open-button"
              onClick={() => { setIsSidebarOpen(true); }}
              className="mr-4 p-2 rounded-md text-slate-500 hover:bg-slate-100"
            >
              <Menu className="h-6 w-6" />
            </button>
          )}
          <div className="flex-1 flex justify-center items-center gap-4">
            {isReadOnly && (
              <div
                className="bg-amber-100 text-amber-800 px-4 py-1 rounded-full text-xs font-medium flex items-center gap-2"
                data-testid="readonly-mode-badge"
              >
                <Eye className="w-3 h-3" />
                Schreibgeschützter Modus
              </div>
            )}
          </div>

          {isAuthenticated && (
            <div className="flex items-center gap-1">
              <ThemeToggle />
              <AccountMenu />
            </div>
          )}
        </header>
        <main className="p-2 sm:p-4 lg:p-8 app-table-scroll-offset">{children}</main>
      </div>

      {/* Dialogs */}
      {mustChangePassword && (
        <ForcePasswordChangeDialog  
          isOpen={mustChangePassword}
          onPasswordChanged={() => { setMustChangePassword(false); }}
        />
      )}

      {/* Navigation assistant — reachable from every page (ADR-0006). */}
      <AssistantWidget
        onReportAnswer={(prefill) => {
          setTicketDialogError(null);
          setTicketDialogType('bug');
          setTicketDialogContext(prefill);
          setIsTicketDialogOpen(true);
        }}
      />
      <AbsenceAssignmentConflictDialog
        open={showConflictDialog}
        current={absenceConflicts.current}
        total={absenceConflicts.total}
        handled={absenceConflicts.handled}
        isRemoving={absenceConflicts.isRemoving}
        isKeeping={absenceConflicts.isKeeping}
        onRemove={absenceConflicts.remove}
        onKeep={absenceConflicts.keep}
        onSkip={absenceConflicts.skip}
        onSkipAll={() => setDismissedConflicts(true)}
      />
      <ThemeSelector open={isThemeOpen} onOpenChange={setIsThemeOpen} />
      <TicketDialog
        open={isTicketDialogOpen}
        onOpenChange={(open) => {
          setIsTicketDialogOpen(open);
          if (!open) setTicketDialogContext(null);
        }}
        initialType={ticketDialogType as 'bug' | 'feature'}
        initialError={ticketDialogError}
        initialContext={ticketDialogContext}
      />
    </div>
  );
}

// ─── Default Export ──────────────────────────────────────────────────────────

export default function Layout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return <LayoutContent>{children}</LayoutContent>;
}
