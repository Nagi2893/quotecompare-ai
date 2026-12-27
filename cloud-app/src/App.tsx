import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { AppShell } from './components/AppShell';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { NewComparisonWizard } from './pages/NewComparisonWizard';
import { ComparisonWorkspace } from './pages/ComparisonWorkspace';
import { AuditPage, ComparisonsListPage, IntelligencePage, SuppliersPage, TemplatesPage } from './pages/DirectoryPages';
import { GuidesPage } from './pages/GuidesPage';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/guides/:slug" element={<GuidesPage />} />
          <Route path="/app" element={<Navigate to="/app/dashboard" replace />} />
          <Route path="/app/dashboard" element={<AppShell><DashboardPage /></AppShell>} />
          <Route path="/app/comparisons" element={<AppShell><ComparisonsListPage /></AppShell>} />
          <Route path="/app/comparisons/new" element={<AppShell><NewComparisonWizard /></AppShell>} />
          <Route path="/app/comparisons/:id" element={<AppShell><ComparisonWorkspace /></AppShell>} />
          <Route path="/app/suppliers" element={<AppShell><SuppliersPage /></AppShell>} />
          <Route path="/app/intelligence" element={<AppShell><IntelligencePage /></AppShell>} />
          <Route path="/app/templates" element={<AppShell><TemplatesPage /></AppShell>} />
          <Route path="/app/audit" element={<AppShell><AuditPage /></AppShell>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
