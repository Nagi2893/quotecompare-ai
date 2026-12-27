import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  GitCompareArrows,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  TrendingUp,
  Webhook,
  X,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { humanize } from '../lib/format';

const NAV_ITEMS = [
  { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/comparisons', label: 'Comparisons', icon: GitCompareArrows },
  { to: '/app/suppliers', label: 'Suppliers', icon: Building2 },
  { to: '/app/intelligence', label: 'Price Intelligence', icon: TrendingUp },
  { to: '/app/templates', label: 'Industry Templates', icon: Layers },
  { to: '/app/integrations', label: 'Integrations & n8n', icon: Webhook },
  { to: '/app/settings', label: 'Team & Settings', icon: Settings },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, organisation, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const used = organisation?.comparisons_this_month ?? 0;
  const limit = organisation?.monthly_comparison_limit ?? 100;
  const usagePct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-100">
        <button onClick={() => navigate('/app/dashboard')} className="text-left">
          <Logo size={28} />
        </button>
        <button className="lg:hidden p-1 text-slate-500" onClick={() => setMobileOpen(false)} aria-label="Close navigation">
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-3">
        <button
          id="nav-new-comparison-btn"
          onClick={() => {
            setMobileOpen(false);
            navigate('/app/comparisons/new');
          }}
          className="qc-btn-primary w-full justify-center shadow-sm"
        >
          <Plus className="w-4 h-4" />
          New Comparison
        </button>
      </div>

      <nav className="flex-1 px-3 py-1 space-y-0.5 overflow-y-auto">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors ${
                isActive
                  ? 'bg-brand-50 text-brand-700'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`
            }
          >
            <item.icon className="w-4 h-4 shrink-0" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="p-3.5 border-t border-slate-100 space-y-3">
        <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 mb-1.5">
            <span>{organisation?.plan_name || 'Demo'} Plan Usage</span>
            <span className="tabular-nums text-slate-900">{used}/{limit}</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
            <div className="h-full bg-brand-600 rounded-full transition-all" style={{ width: `${usagePct}%` }} />
          </div>
          <p className="text-[10.5px] text-slate-500 mt-1.5">Comparisons this month</p>
        </div>

        <div className="flex items-center gap-2.5 px-1">
          <div className="w-8 h-8 rounded-full bg-navy-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
            {(user?.full_name || 'U').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 truncate">{user?.full_name}</p>
            <p className="text-[11px] text-slate-500 truncate">{humanize(user?.role)}</p>
          </div>
          <button
            id="logout-btn"
            onClick={() => {
              logout();
              navigate('/');
            }}
            title="Sign out"
            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block sticky top-0 h-screen shrink-0">{sidebarContent}</aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <BarChart3 className="w-4 h-4 text-slate-400 hidden sm:block shrink-0" />
              <span className="text-sm font-semibold text-slate-900 truncate">{organisation?.name}</span>
              {user?.is_demo && (
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-brand-700 border border-blue-200 text-[10.5px] font-medium">
                  DEMO
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-600 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Deterministic Engine Active
            </span>
            <button onClick={() => navigate('/app/comparisons')} className="qc-btn-secondary py-1.5 px-3 text-xs hidden sm:inline-flex">
              All RFQs
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
