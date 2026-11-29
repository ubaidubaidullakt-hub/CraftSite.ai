import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import { AuthProvider } from './contexts/AuthContext';
import { AdminRoute, ProtectedRoute } from './components/ProtectedRoute';

const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const PricingPage = lazy(() =>
  import('./pages/PricingPage').then((m) => ({ default: m.PricingPage }))
);
const LoginPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.LoginPage }))
);
const SignupPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.SignupPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const NewProjectPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.NewProjectPage }))
);
const ProjectSettingsPage = lazy(() =>
  import('./pages/ProjectSettingsPage').then((m) => ({
    default: m.ProjectSettingsPage,
  }))
);
const ProjectAnalyticsPage = lazy(() =>
  import('./pages/ProjectAnalyticsPage').then((m) => ({
    default: m.ProjectAnalyticsPage,
  }))
);
const EditorWorkspacePage = lazy(() =>
  import('./pages/EditorWorkspacePage').then((m) => ({
    default: m.EditorWorkspacePage,
  }))
);
const ApiKeysPage = lazy(() =>
  import('./pages/ApiKeysPage').then((m) => ({ default: m.ApiKeysPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPages').then((m) => ({ default: m.SettingsPage }))
);
const BillingPage = lazy(() =>
  import('./pages/SettingsPages').then((m) => ({ default: m.BillingPage }))
);
const AccountPage = lazy(() =>
  import('./pages/SettingsPages').then((m) => ({ default: m.AccountPage }))
);
const PublishedSitePage = lazy(() =>
  import('./pages/PublishedSitePage').then((m) => ({
    default: m.PublishedSitePage,
  }))
);
const DiscoverPage = lazy(() =>
  import('./pages/DiscoverPage').then((m) => ({
    default: m.DiscoverPage,
  }))
);
const IntegrationsPage = lazy(() =>
  import('./pages/IntegrationsPage').then((m) => ({
    default: m.IntegrationsPage,
  }))
);
const JoinTeamPage = lazy(() =>
  import('./pages/JoinTeamPage').then((m) => ({
    default: m.JoinTeamPage,
  }))
);
const OAuthAuthorizePage = lazy(() =>
  import('./pages/OAuthAuthorizePage').then((m) => ({
    default: m.OAuthAuthorizePage,
  }))
);
const CompanionDashboardPage = lazy(() =>
  import('./pages/CompanionDashboardPage').then((m) => ({
    default: m.CompanionDashboardPage,
  }))
);

const AdminOverviewPage = lazy(() =>
  import('./pages/admin/AdminOverviewAndUsers').then((m) => ({
    default: m.AdminOverviewPage,
  }))
);
const AdminUsersPage = lazy(() =>
  import('./pages/admin/AdminOverviewAndUsers').then((m) => ({
    default: m.AdminUsersPage,
  }))
);
const AdminAdministratorsPage = lazy(() =>
  import('./pages/admin/AdminOverviewAndUsers').then((m) => ({
    default: m.AdminAdministratorsPage,
  }))
);
const AdminSubscriptionsPage = lazy(() =>
  import('./pages/admin/AdminOverviewAndUsers').then((m) => ({
    default: m.AdminSubscriptionsPage,
  }))
);
const AdminPlansPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminPlansPage,
  }))
);
const AdminProjectsPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminProjectsPage,
  }))
);
const AdminPublishedSitesPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminPublishedSitesPage,
  }))
);
const AdminProvidersPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminProvidersPage,
  }))
);
const AdminPromptsPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminPromptsPage,
  }))
);
const AdminAnnouncementsPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminAnnouncementsPage,
  }))
);
const AdminPlatformSettingsPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminPlatformSettingsPage,
  }))
);
const AdminAuditLogsPage = lazy(() =>
  import('./pages/admin/AdminGovernanceAndConfig').then((m) => ({
    default: m.AdminAuditLogsPage,
  }))
);

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50">
      <p className="text-xs font-mono text-zinc-500">Loading CraftSite…</p>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              {/* Public Platform Routes (highest priority) */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/discover" element={<DiscoverPage />} />

              {/* Authenticated User Workspace Routes */}
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects"
                element={
                  <ProtectedRoute>
                    <ProjectsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/new"
                element={
                  <ProtectedRoute>
                    <NewProjectPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId/settings"
                element={
                  <ProtectedRoute>
                    <ProjectSettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects/:projectId/analytics"
                element={
                  <ProtectedRoute>
                    <ProjectAnalyticsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/editor/:projectId"
                element={
                  <ProtectedRoute>
                    <EditorWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/api-keys"
                element={
                  <ProtectedRoute>
                    <ApiKeysPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/connections"
                element={
                  <ProtectedRoute>
                    <ApiKeysPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/billing"
                element={
                  <ProtectedRoute>
                    <BillingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/account"
                element={
                  <ProtectedRoute>
                    <AccountPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/integrations"
                element={
                  <ProtectedRoute>
                    <IntegrationsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="/oauth/authorize" element={<OAuthAuthorizePage />} />
              <Route
                path="/settings/integrations/companion"
                element={
                  <ProtectedRoute>
                    <CompanionDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team/join/:token"
                element={
                  <ProtectedRoute>
                    <JoinTeamPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/team/invite/:inviteId"
                element={
                  <ProtectedRoute>
                    <JoinTeamPage />
                  </ProtectedRoute>
                }
              />

              {/* Administrator Routes */}
              <Route path="/admin/login" element={<LoginPage adminMode />} />
              <Route
                path="/admin"
                element={
                  <AdminRoute>
                    <AdminOverviewPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <AdminRoute permission="userManagement">
                    <AdminUsersPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/administrators"
                element={
                  <AdminRoute>
                    <AdminAdministratorsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/subscriptions"
                element={
                  <AdminRoute permission="subscriptionManagement">
                    <AdminSubscriptionsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/plans"
                element={
                  <AdminRoute permission="planManagement">
                    <AdminPlansPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/projects"
                element={
                  <AdminRoute permission="analyticsAccess">
                    <AdminProjectsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/published-sites"
                element={
                  <AdminRoute permission="siteModeration">
                    <AdminPublishedSitesPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/providers"
                element={
                  <AdminRoute permission="providerConfig">
                    <AdminProvidersPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/prompts"
                element={
                  <AdminRoute permission="promptManagement">
                    <AdminPromptsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/announcements"
                element={
                  <AdminRoute permission="announcementManagement">
                    <AdminAnnouncementsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/settings"
                element={
                  <AdminRoute permission="providerConfig">
                    <AdminPlatformSettingsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/audit-logs"
                element={
                  <AdminRoute permission="analyticsAccess">
                    <AdminAuditLogsPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/admin/analytics"
                element={
                  <AdminRoute permission="analyticsAccess">
                    <AdminOverviewPage analyticsView />
                  </AdminRoute>
                }
              />

              {/* Published Website Routes (resolved only after platform routes) */}
              <Route path="/:siteSlug" element={<PublishedSitePage />} />
              <Route path="/:siteSlug/*" element={<PublishedSitePage />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
