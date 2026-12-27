import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './components/AppShell';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { ComparisonsListPage } from './pages/ComparisonsListPage';
import { NewComparisonWizard } from './pages/NewComparisonWizard';
import { ComparisonWorkspace } from './pages/ComparisonWorkspace';
import { SuppliersPage } from './pages/SuppliersPage';
import { IntelligencePage } from './pages/IntelligencePage';
import { TemplatesPage } from './pages/TemplatesPage';
import { SettingsPage } from './pages/SettingsPage';
import { IntegrationsPage } from './pages/IntegrationsPage';

const Protected: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading QuoteCompare AI…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <AppShell>{children}</AppShell>;
};

export const App: React.FC = () => (
  <AuthProvider>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/reset-password" element={<AuthPage mode="reset" />} />

        <Route path="/app" element={<Navigate to="/app/dashboard" replace />} />
        <Route path="/app/dashboard" element={<Protected><DashboardPage /></Protected>} />
        <Route path="/app/comparisons" element={<Protected><ComparisonsListPage /></Protected>} />
        <Route path="/app/comparisons/new" element={<Protected><NewComparisonWizard /></Protected>} />
        <Route path="/app/comparisons/:id" element={<Protected><ComparisonWorkspace /></Protected>} />
        <Route path="/app/suppliers" element={<Protected><SuppliersPage /></Protected>} />
        <Route path="/app/intelligence" element={<Protected><IntelligencePage /></Protected>} />
        <Route path="/app/templates" element={<Protected><TemplatesPage /></Protected>} />
        <Route path="/app/integrations" element={<Protected><IntegrationsPage /></Protected>} />
        <Route path="/app/settings" element={<Protected><SettingsPage /></Protected>} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </AuthProvider>
);

export default App;
