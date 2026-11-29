import React, { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCheck,
  CreditCard,
  ExternalLink,
  FolderKanban,
  Globe,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ThemeToggle } from '../components/ThemeToggle';
import {
  clearAllNotifications,
  clearNotification,
  markAllNotificationsRead,
  markNotificationRead,
} from '../services/firebase/rtdbService';
import { updateUserDisplayName } from '../services/firebase/authService';
import {
  getNotificationEnvironmentStatus,
  requestDeviceNotificationPermission,
  triggerDevicePushNotification,
} from '../utils/sound';

interface AppShellProps {
  title: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  fullBleed?: boolean;
  collapsibleDesktopSidebar?: boolean;
  compactHeader?: boolean;
}

export function AppShell({
  title,
  breadcrumb,
  actions,
  children,
  fullBleed = false,
  collapsibleDesktopSidebar = false,
  compactHeader = false,
}: AppShellProps) {
  const {
    firebaseUser,
    profile,
    isPremium,
    isAdmin,
    maintenance,
    announcements,
    notifications,
    refreshUserData,
    signOut,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState<string | null>(null);
  const [pushPerm, setPushPerm] = useState(() =>
    getNotificationEnvironmentStatus().permission
  );

  const unreadNotifications = notifications.filter((n) => !n.read);
  const unreadCount = unreadNotifications.length;

  const handleEnablePushFromBell = async () => {
    const res = await requestDeviceNotificationPermission();
    setPushPerm(res.permission);
    if (res.permission === 'granted') {
      if (firebaseUser && profile) {
        await updateUserDisplayName(firebaseUser.uid, profile.name, {
          browserNotifications: true,
        }).catch(() => {});
        await refreshUserData().catch(() => {});
      }
      await triggerDevicePushNotification({
        enabled: true,
        title: 'CraftSite Device Push Active',
        body: 'Device push alerts are now turned on.',
        url: '/dashboard',
        tag: `craftsite-bell-enable-${Date.now()}`,
      });
      setPushStatusMsg('Device notifications active.');
    } else if (res.permission === 'denied') {
      setPushStatusMsg(
        res.inIframe
          ? 'Blocked in iframe preview. Allow in a standalone tab.'
          : 'Blocked in browser Site Settings.'
      );
    }
  };

  const handleTestPushFromBell = async () => {
    const sent = await triggerDevicePushNotification({
      enabled: true,
      title: 'CraftSite Test Alert',
      body: 'Your device push notification system is working.',
      url: '/dashboard',
      tag: `craftsite-bell-test-${Date.now()}`,
    });
    setPushStatusMsg(sent ? 'Test alert sent.' : 'Allow notifications first.');
  };

  const handleLogout = async () => {
    await signOut();
    navigate('/login');
  };

  const handleOpenProject = (projectId?: string, notifId?: string, isRead?: boolean) => {
    if (!projectId) return;
    if (firebaseUser && notifId && !isRead) {
      markNotificationRead(firebaseUser.uid, notifId).catch(() => {});
    }
    setNotifOpen(false);
    const targetPath = `/editor/${projectId}`;
    if (location.pathname === targetPath) {
      window.focus();
      return;
    }
    navigate(targetPath);
  };

  if (maintenance.enabled && !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 p-6">
        <div className="max-w-md w-full border border-zinc-200 dark:border-zinc-800 rounded-xl p-8 bg-zinc-50 dark:bg-zinc-900">
          <div className="flex items-center gap-3 mb-4">
            <AlertTriangle className="w-6 h-6 text-amber-600" />
            <h1 className="font-display text-xl font-bold">Scheduled Maintenance</h1>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed mb-6">
            {maintenance.message ||
              'CraftSite is temporarily under maintenance. Published sites remain accessible while studio controls are paused.'}
          </p>
          <div className="flex items-center justify-between gap-3">
            <Link
              to="/admin/login"
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Administrator Sign In
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/projects', label: 'Projects', icon: FolderKanban },
    { to: '/projects/new', label: 'New Website', icon: Plus },
    { to: '/discover', label: 'Discover Sites', icon: Globe },
    { to: '/settings/api-keys', label: 'AI Connections & Keys', icon: KeyRound },
    { to: '/integrations', label: 'Account Integrations', icon: Plug },
    { to: '/settings/integrations/companion', label: 'AI Agent Companion', icon: Bot },
    { to: '/billing', label: 'Billing & Plan', icon: CreditCard },
    { to: '/settings', label: 'Settings', icon: Settings },
    { to: '/account', label: 'Account', icon: UserIcon },
  ];

  const renderSidebarLinks = () => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-5 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800">
        <Link
          to="/dashboard"
          className="inline-flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-zinc-950 dark:text-zinc-50"
        >
          <img
            src="/assets/aistudio/1795445216464_0c469b6e.png"
            alt="CraftSite logo"
            className="w-7 h-7 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
          />
          <span>CraftSite</span>
        </Link>
        <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
          {isPremium ? 'PREMIUM' : 'FREE'}
        </span>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/settings' || item.to === '/projects'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-950 dark:hover:text-zinc-50'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}

        {isAdmin && (
          <div className="pt-4 mt-4 border-t border-zinc-200 dark:border-zinc-800">
            <NavLink
              to="/admin"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-zinc-900'
                }`
              }
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Admin Console</span>
            </NavLink>
          </div>
        )}
      </nav>

      <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
        <div className="px-3 py-2">
          <p className="text-xs font-semibold text-zinc-950 dark:text-zinc-50 truncate">
            {profile?.name || firebaseUser?.displayName || 'Account'}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
            {profile?.email || firebaseUser?.email}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-white text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      {/* Desktop Sidebar (hidden behind top-left menu toggle when collapsibleDesktopSidebar is active) */}
      {!collapsibleDesktopSidebar && (
        <aside className="hidden lg:block w-60 shrink-0 border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950">
          <div className="sticky top-0 h-screen">{renderSidebarLinks()}</div>
        </aside>
      )}

      {/* Slide-over Navigation Drawer (mobile always, desktop when collapsibleDesktopSidebar=true) */}
      {sidebarOpen && (
        <div className={`fixed inset-0 z-50 flex ${collapsibleDesktopSidebar ? '' : 'lg:hidden'}`}>
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 h-full">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close sidebar"
              className="absolute top-3 right-3 p-2 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-50"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebarLinks()}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`sticky top-0 z-30 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm flex items-center justify-between gap-3 ${
            compactHeader ? 'h-10 px-2.5' : 'h-14 px-3 sm:px-5'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open workspace navigation"
              className={`${
                collapsibleDesktopSidebar ? 'inline-flex' : 'inline-flex lg:hidden'
              } items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 shrink-0 ${
                compactHeader ? 'w-7 h-7' : 'w-9 h-9'
              }`}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              {breadcrumb && !compactHeader && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {breadcrumb}
                </p>
              )}
              <h1 className="font-display text-sm sm:text-base font-semibold truncate">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {actions}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-mono flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[92vw] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-xl p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-zinc-200 dark:border-zinc-800">
                    <div>
                      <span className="text-xs font-semibold">Notifications</span>
                      <span className="ml-2 text-[11px] text-zinc-500 tabular-nums">
                        {unreadCount} unread
                      </span>
                    </div>
                    {notifications.length > 0 && firebaseUser && (
                      <div className="flex items-center gap-2 text-[11px]">
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              markAllNotificationsRead(
                                firebaseUser.uid,
                                unreadNotifications.map((u) => u.id)
                              ).catch(() => {})
                            }
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                          >
                            <CheckCheck className="w-3 h-3" />
                            <span>Mark all read</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            clearAllNotifications(firebaseUser.uid).catch(() => {})
                          }
                          className="text-zinc-500 hover:text-red-600 font-medium"
                        >
                          Clear all
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Device Push Notification Quick Bar */}
                  {pushPerm !== 'unsupported' && (
                    <div className="mb-2.5 p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <p className="font-semibold">
                          Device Push:{' '}
                          <span className="font-mono">
                            {pushPerm === 'granted' && profile?.preferences?.browserNotifications
                              ? 'ON'
                              : pushPerm === 'denied'
                                ? 'BLOCKED'
                                : 'OFF'}
                          </span>
                        </p>
                        {pushStatusMsg && (
                          <p className="text-[10px] text-blue-600 dark:text-blue-400 truncate">
                            {pushStatusMsg}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {pushPerm !== 'granted' || !profile?.preferences?.browserNotifications ? (
                          <button
                            type="button"
                            onClick={handleEnablePushFromBell}
                            className="px-2 py-1 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 font-semibold"
                          >
                            Enable
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleTestPushFromBell}
                            className="px-2 py-1 rounded border border-zinc-200 dark:border-zinc-700 font-semibold hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          >
                            Test Push
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {notifications.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-5 text-center">
                      No notifications yet. Completed AI builds and site publications appear here.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-80 overflow-y-auto">
                      {notifications.slice(0, 20).map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-lg border text-xs transition-colors ${
                            n.read
                              ? 'border-zinc-100 dark:border-zinc-900 opacity-75'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (firebaseUser && !n.read) {
                                  markNotificationRead(firebaseUser.uid, n.id).catch(
                                    () => {}
                                  );
                                }
                              }}
                              className="text-left flex-1 min-w-0"
                            >
                              <div className="flex items-center gap-1.5">
                                {!n.read && (
                                  <span
                                    aria-hidden="true"
                                    className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"
                                  />
                                )}
                                <span className="font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                                  {n.title}
                                </span>
                              </div>
                              <p className="text-zinc-600 dark:text-zinc-400 mt-1 leading-snug">
                                {n.message}
                              </p>
                            </button>

                            {firebaseUser && (
                              <button
                                type="button"
                                onClick={() =>
                                  clearNotification(firebaseUser.uid, n.id).catch(
                                    () => {}
                                  )
                                }
                                aria-label={`Clear notification ${n.title}`}
                                className="p-1 text-zinc-400 hover:text-red-500 shrink-0"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[10px] text-zinc-500 tabular-nums font-mono">
                              {new Date(n.createdAt).toLocaleString()}
                            </span>
                            {n.projectId && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenProject(n.projectId, n.id, n.read)
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-[11px] font-semibold"
                              >
                                <span>Open Project</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <ThemeToggle compact />
          </div>
        </header>

        {announcements.length > 0 && !fullBleed && (
          <div className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-4 sm:px-6 py-2.5">
            {announcements.slice(0, 1).map((a) => (
              <div
                key={a.id}
                className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    {a.title}:
                  </span>
                  <span className="text-zinc-700 dark:text-zinc-300">{a.message}</span>
                </div>
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {new Date(a.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}

        <main className={fullBleed ? 'flex-1 flex flex-col min-h-0' : 'flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto'}>
          {children}
        </main>
      </div>
    </div>
  );
}
