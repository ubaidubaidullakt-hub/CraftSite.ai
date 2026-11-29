import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  BellRing,
  Bot,
  CreditCard,
  FileText,
  FolderKanban,
  Globe,
  Layers,
  Menu,
  ScrollText,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ThemeToggle } from '../components/ThemeToggle';

interface AdminShellProps {
  title: string;
  children: React.ReactNode;
}

export function AdminShell({ title, children }: AdminShellProps) {
  const { adminRecord, isSuperAdmin, hasAdminPermission, signOut } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navLinks = [
    { to: '/admin', label: 'Overview', icon: Activity, end: true, show: true },
    {
      to: '/admin/users',
      label: 'Users',
      icon: Users,
      show: hasAdminPermission('userManagement'),
    },
    {
      to: '/admin/administrators',
      label: 'Administrators',
      icon: Shield,
      show: isSuperAdmin,
    },
    {
      to: '/admin/subscriptions',
      label: 'Subscriptions',
      icon: CreditCard,
      show: hasAdminPermission('subscriptionManagement'),
    },
    {
      to: '/admin/plans',
      label: 'Plans & Quotas',
      icon: Layers,
      show: hasAdminPermission('planManagement'),
    },
    {
      to: '/admin/projects',
      label: 'Projects',
      icon: FolderKanban,
      show: hasAdminPermission('analyticsAccess') || hasAdminPermission('userManagement'),
    },
    {
      to: '/admin/published-sites',
      label: 'Published Sites',
      icon: Globe,
      show: hasAdminPermission('siteModeration'),
    },
    {
      to: '/admin/providers',
      label: 'AI Providers',
      icon: Bot,
      show: hasAdminPermission('providerConfig'),
    },
    {
      to: '/admin/prompts',
      label: 'Prompt Templates',
      icon: FileText,
      show: hasAdminPermission('promptManagement'),
    },
    {
      to: '/admin/announcements',
      label: 'Announcements',
      icon: BellRing,
      show: hasAdminPermission('announcementManagement'),
    },
    {
      to: '/admin/settings',
      label: 'Platform & Telegram',
      icon: Settings,
      show: hasAdminPermission('providerConfig') || isSuperAdmin,
    },
    {
      to: '/admin/audit-logs',
      label: 'Audit Logs',
      icon: ScrollText,
      show: hasAdminPermission('analyticsAccess'),
    },
    {
      to: '/admin/analytics',
      label: 'Analytics',
      icon: Activity,
      show: hasAdminPermission('analyticsAccess'),
    },
  ].filter((item) => item.show);

  const renderNav = () => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-5 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800">
        <Link to="/admin" className="inline-flex items-center gap-2 font-display font-bold text-base">
          <img
            src="/assets/aistudio/1795445216464_0c469b6e.png"
            alt="CraftSite logo"
            className="w-7 h-7 rounded-lg object-cover shrink-0 border border-zinc-200 dark:border-zinc-800"
          />
          <span>CraftSite Admin</span>
        </Link>
        <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400">
          {isSuperAdmin ? 'SUPER' : 'ADMIN'}
        </span>
      </div>

      <nav aria-label="Administrator navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navLinks.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setDrawerOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-zinc-950 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2 text-xs">
        <p className="px-2 text-[11px] text-zinc-500 truncate">
          {adminRecord?.email}
        </p>
        <Link
          to="/dashboard"
          className="flex items-center gap-2 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>User Studio</span>
        </Link>
        <button
          type="button"
          onClick={async () => {
            await signOut();
            navigate('/admin/login');
          }}
          className="w-full text-left px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 font-medium"
        >
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-white text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <aside className="hidden lg:block w-60 shrink-0 border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950">
        <div className="sticky top-0 h-screen">{renderNav()}</div>
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 w-64 bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 h-full">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close admin menu"
              className="absolute top-3 right-3 p-2"
            >
              <X className="w-4 h-4" />
            </button>
            {renderNav()}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-sm flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden p-2 rounded-lg border border-zinc-200 dark:border-zinc-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-display text-sm sm:text-base font-semibold">{title}</h1>
          </div>
          <ThemeToggle compact />
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
