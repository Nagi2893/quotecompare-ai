import React, { useEffect, useState } from 'react';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { fmtDate, humanize } from '../lib/format';
import { StatusBadge } from '../components/Badges';

export const SettingsPage: React.FC = () => {
  const { user, organisation, refreshSession } = useAuth();
  const [members, setMembers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [orgForm, setOrgForm] = useState({ name: '', default_currency: 'INR', default_tax_rate: 18, tax_recoverable_default: true });
  const [invite, setInvite] = useState({ full_name: '', email: '', role: 'purchasing_engineer' });
  const [msg, setMsg] = useState('');

  const load = async () => {
    const [m, l] = await Promise.all([apiRequest('/org/members'), apiRequest('/audit-logs')]);
    setMembers(m);
    setLogs(l);
  };

  useEffect(() => {
    if (organisation) {
      setOrgForm({
        name: organisation.name,
        default_currency: organisation.default_currency,
        default_tax_rate: organisation.default_tax_rate,
        tax_recoverable_default: organisation.tax_recoverable_default,
      });
    }
    load();
  }, [organisation?.id]);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/org', { method: 'PATCH', body: JSON.stringify(orgForm) });
    await refreshSession();
    setMsg('Organisation profile saved.');
    setTimeout(() => setMsg(''), 3000);
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/org/members', { method: 'POST', body: JSON.stringify(invite) });
    setInvite({ full_name: '', email: '', role: 'purchasing_engineer' });
    setMsg('Team member added to organisation.');
    load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-900">Team, Organisation & Security</h1>
        <p className="text-sm text-slate-500 mt-0.5">Manage organisation defaults, role-based access control, plan limits, and audit logs.</p>
      </div>

      {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs text-emerald-800">{msg}</div>}

      <div className="grid lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveOrg} className="qc-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-navy-900">Organisation Profile & Tax Defaults</h2>
          <div>
            <label className="qc-label">Organisation Name</label>
            <input className="qc-input" value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="qc-label">Default Currency</label>
              <select className="qc-input" value={orgForm.default_currency} onChange={(e) => setOrgForm({ ...orgForm, default_currency: e.target.value })}>
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div>
              <label className="qc-label">Default Tax / GST %</label>
              <input type="number" step="0.1" className="qc-input" value={orgForm.default_tax_rate} onChange={(e) => setOrgForm({ ...orgForm, default_tax_rate: Number(e.target.value) })} />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input type="checkbox" checked={orgForm.tax_recoverable_default} onChange={(e) => setOrgForm({ ...orgForm, tax_recoverable_default: e.target.checked })} className="rounded text-brand-600" />
            Treat GST/VAT as recoverable (Input Tax Credit) by default
          </label>
          <div className="pt-1">
            <button type="submit" disabled={user?.role !== 'admin' && user?.role !== 'procurement_manager'} className="qc-btn-primary text-xs">Save Settings</button>
          </div>
        </form>

        <div className="qc-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy-900">Plan & Billing Readiness</h2>
            <StatusBadge status={organisation?.billing_enabled ? 'approved' : 'pending'} />
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
            <p><b>Active Plan:</b> {organisation?.plan_name} ({organisation?.plan_tier})</p>
            <p><b>Monthly Comparisons Used:</b> {organisation?.comparisons_this_month} / {organisation?.monthly_comparison_limit}</p>
            <p><b>Max Quotations per RFQ:</b> {organisation?.max_quotes_per_comparison}</p>
            <p><b>Live Billing:</b> Disabled until Razorpay or Stripe credentials are configured in <code className="font-mono">.env</code>.</p>
          </div>
        </div>
      </div>

      {/* Team Members */}
      <div className="qc-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-navy-900">Team Members & RBAC</h2>
        {user?.role === 'admin' && (
          <form onSubmit={handleInvite} className="grid sm:grid-cols-4 gap-2.5">
            <input required className="qc-input text-xs" placeholder="Full Name" value={invite.full_name} onChange={(e) => setInvite({ ...invite, full_name: e.target.value })} />
            <input required type="email" className="qc-input text-xs" placeholder="Email Address" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
            <select className="qc-input text-xs" value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>
              <option value="admin">Admin</option>
              <option value="procurement_manager">Procurement Manager</option>
              <option value="purchasing_engineer">Purchasing Engineer</option>
              <option value="approver">Approver</option>
              <option value="viewer">Viewer</option>
            </select>
            <button type="submit" className="qc-btn-navy text-xs"><UserPlus className="w-3.5 h-3.5" /> Add Member</button>
          </form>
        )}
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="qc-th">Name</th>
                <th className="qc-th">Email</th>
                <th className="qc-th">Role</th>
                <th className="qc-th">Status</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="qc-td text-xs font-medium text-navy-900">{m.full_name}</td>
                  <td className="qc-td text-xs text-slate-600">{m.email}</td>
                  <td className="qc-td text-xs">{humanize(m.role)}</td>
                  <td className="qc-td"><StatusBadge status={m.status === 'active' ? 'verified' : m.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Log */}
      <div className="qc-card overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand-600" />
          <h2 className="text-sm font-semibold text-navy-900">Organisation Audit Trail</h2>
        </div>
        <table className="w-full text-left min-w-[700px]">
          <thead>
            <tr>
              <th className="qc-th">Timestamp</th>
              <th className="qc-th">User</th>
              <th className="qc-th">Action</th>
              <th className="qc-th">Entity</th>
              <th className="qc-th">Details</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((a) => (
              <tr key={a.id}>
                <td className="qc-td text-[11px] text-slate-500 whitespace-nowrap">{fmtDate(a.created_at)}</td>
                <td className="qc-td text-xs font-medium text-navy-900">{a.user_name}</td>
                <td className="qc-td text-xs font-mono text-brand-700">{a.action}</td>
                <td className="qc-td text-xs text-slate-600">{a.entity_type}</td>
                <td className="qc-td text-[11px] font-mono text-slate-500 max-w-xs truncate">{JSON.stringify(a.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
