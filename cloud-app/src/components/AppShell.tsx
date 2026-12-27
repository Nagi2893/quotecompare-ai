import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Building2, GitCompareArrows, Layers, LayoutDashboard, LogOut, Menu, Plus, ShieldCheck, TrendingUp, X } from 'lucide-react';
import { Logo } from './LogoAndBadges';
import { useAuth } from '../context/AuthContext';

const NAV = [
  { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/app/comparisons', label: 'Comparisons', icon: GitCompareArrows },
  { to: '/app/suppliers', label: 'Suppliers', icon: Building2 },
  { to: '/app/intelligence', label: 'Price Intelligence', icon: TrendingUp },
  { to: '/app/templates', label: 'Industry Templates', icon: Layers },
  { to: '/app/audit', label: 'Audit Trail', icon: ShieldCheck },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout, signInWithGoogle, authError, showBrowserLink } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const sidebar = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-100">
        <button onClick={() => navigate('/')}><Logo size={28} /></button>
        <button className="lg:hidden p-1 text-slate-500" onClick={() => setOpen(false)}><X className="w-5 h-5" /></button>
      </div>
      <div className="p-3">
        <button onClick={() => { setOpen(false); navigate('/app/comparisons/new'); }} className="qc-btn-primary w-full">
          <Plus className="w-4 h-4" /> New Comparison
        </button>
      </div>
      <nav className="flex-1 px-3 py-1 space-y-0.5 overflow-y-auto">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} onClick={() => setOpen(false)} className={({ isActive }) =>
            `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors ${isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`
          }>
            <item.icon className="w-4 h-4 shrink-0" />
            {item.label}
          </NavLink>
        ))}
      </nav>
      <div className="p-3.5 border-t border-slate-100">
        {user ? (
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-navy-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {(user.displayName || user.email || 'U').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-900 truncate">{user.displayName || 'Procurement User'}</p>
              <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
            </div>
            <button onClick={async () => { await logout(); navigate('/'); }} title="Sign out" className="p-1.5 text-slate-400 hover:text-red-600 rounded">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <button onClick={() => signInWithGoogle()} className="qc-btn-navy w-full text-xs">Sign in with Google</button>
            {authError && <p className="text-[11px] text-red-600">{authError}</p>}
            {showBrowserLink && (
              <a href={window.location.href} target="_blank" rel="noopener noreferrer" className="block text-center text-[11px] font-medium text-brand-600 underline">
                Open in Browser to Sign In
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      <aside className="hidden lg:block sticky top-0 h-screen shrink-0">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <div className="relative z-10 h-full">{sidebar}</div>
        </div>
      )}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button className="lg:hidden p-2 -ml-2 text-slate-600" onClick={() => setOpen(true)}><Menu className="w-5 h-5" /></button>
            <span className="text-sm font-semibold text-navy-900">Procurement Workspace</span>
          </div>
          <button onClick={() => navigate('/app/comparisons/new')} className="qc-btn-secondary py-1.5 px-3 text-xs hidden sm:inline-flex">
            <Plus className="w-3.5 h-3.5" /> New RFQ
          </button>
        </header>
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
