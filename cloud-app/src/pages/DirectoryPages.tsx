import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Building2, Layers, Plus, ShieldCheck, Trash2, TrendingUp } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtCompact, fmtDate, fmtMoney } from '../lib/format';
import { StatusBadge } from '../components/LogoAndBadges';

export const ComparisonsListPage: React.FC = () => {
  const nav = useNavigate();
  const [rows, setRows] = useState<any[]>([]);
  const load = () => apiRequest('/comparisons').then(setRows);
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-bold text-navy-900">Comparisons</h1><button onClick={() => nav('/app/comparisons/new')} className="qc-btn-primary"><Plus className="w-4 h-4" /> New Comparison</button></div>
      <div className="qc-card overflow-x-auto">
        <table className="w-full text-left min-w-[700px]">
          <thead><tr><th className="qc-th">Comparison</th><th className="qc-th text-right">Lowest Landed</th><th className="qc-th text-right">Spread</th><th className="qc-th">Status</th><th className="qc-th text-right">Actions</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} onClick={() => nav(`/app/comparisons/${c.id}`)} className="hover:bg-slate-50 cursor-pointer">
                <td className="qc-td"><p className="font-semibold text-navy-900">{c.name}</p><p className="text-xs text-slate-500">{c.rfqNumber}</p></td>
                <td className="qc-td text-right tabular-nums">{fmtCompact(c.lowestLandedCost, c.baseCurrency)}</td>
                <td className="qc-td text-right tabular-nums text-emerald-700">{fmtCompact(c.potentialSavings, c.baseCurrency)}</td>
                <td className="qc-td"><StatusBadge status={c.status} /></td>
                <td className="qc-td text-right"><button onClick={async (e) => { e.stopPropagation(); await apiRequest(`/comparisons/${c.id}`, { method: 'DELETE' }); load(); }} className="p-1 text-slate-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const SuppliersPage: React.FC = () => {
  const [rows, setRows] = useState<any[]>([]);
  const [form, setForm] = useState({ name: '', vendorCode: '', location: '', qualityRating: 85, deliveryRating: 85 });
  const load = () => apiRequest('/suppliers').then(setRows);
  useEffect(() => { load(); }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Suppliers Directory</h1>
      <form onSubmit={async (e) => { e.preventDefault(); await apiRequest('/suppliers', { method: 'POST', body: JSON.stringify(form) }); setForm({ name: '', vendorCode: '', location: '', qualityRating: 85, deliveryRating: 85 }); load(); }} className="qc-card p-4 grid sm:grid-cols-5 gap-2.5">
        <input required className="qc-input text-xs" placeholder="Supplier Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="qc-input text-xs" placeholder="Code" value={form.vendorCode} onChange={(e) => setForm({ ...form, vendorCode: e.target.value })} />
        <input className="qc-input text-xs" placeholder="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
        <input type="number" className="qc-input text-xs" placeholder="Quality (0-100)" value={form.qualityRating} onChange={(e) => setForm({ ...form, qualityRating: Number(e.target.value) })} />
        <button type="submit" className="qc-btn-primary text-xs">Add Supplier</button>
      </form>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {rows.map((s) => (
          <div key={s.id} className="qc-card p-5 space-y-2">
            <div className="flex items-center justify-between"><span className="font-semibold text-sm text-navy-900 flex items-center gap-2"><Building2 className="w-4 h-4 text-brand-600" /> {s.name}</span><button onClick={async () => { await apiRequest(`/suppliers/${s.id}`, { method: 'DELETE' }); load(); }} className="text-slate-300 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button></div>
            <p className="text-xs text-slate-500">{s.vendorCode} · {s.location}</p>
            <div className="text-xs flex gap-4 pt-2 border-t border-slate-100"><span>Quality: <b>{s.qualityRating}</b></span><span>Delivery: <b>{s.deliveryRating}</b></span></div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const IntelligencePage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  useEffect(() => { apiRequest('/intelligence/trends').then(setData); }, []);
  const byDate: Record<string, any> = {};
  (data?.records || []).forEach((r: any) => { (byDate[r.recordedDate] ||= { date: r.recordedDate })[r.supplierName] = r.unitPrice; });
  const chart = Object.values(byDate).sort((a: any, b: any) => a.date.localeCompare(b.date));
  const colors = ['#0F172A', '#2563EB', '#059669', '#D97706'];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Historical Price Intelligence</h1>
      <div className="grid md:grid-cols-3 gap-4">
        {(data?.insights || []).map((ins: any, i: number) => (
          <div key={i} className="qc-card p-4">
            <div className="flex justify-between mb-1"><TrendingUp className="w-4 h-4 text-amber-600" /><span className="text-xs font-bold text-amber-800">{ins.variancePct > 0 ? '+' : ''}{ins.variancePct}%</span></div>
            <p className="text-xs font-semibold text-navy-900">{ins.supplierName}</p>
            <p className="text-xs text-slate-600 mt-1">{ins.narrative}</p>
          </div>
        ))}
      </div>
      <div className="qc-card p-5 h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chart}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} /><Tooltip formatter={(v: any) => fmtMoney(Number(v), 'INR', 2)} /><Legend wrapperStyle={{ fontSize: 12 }} />
            {(data?.distinctSuppliers || []).map((s: string, i: number) => <Line key={s} isAnimationActive={false} connectNulls type="monotone" dataKey={s} stroke={colors[i % colors.length]} strokeWidth={2} dot={{ r: 4 }} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export const TemplatesPage: React.FC = () => {
  const [tpls, setTpls] = useState<any[]>([]);
  useEffect(() => { apiRequest('/templates').then(setTpls); }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Industry Templates</h1>
      <div className="grid md:grid-cols-2 gap-4">
        {tpls.map((t) => (
          <div key={t.code} className="qc-card p-5 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-navy-900"><Layers className="w-4 h-4 text-brand-600" /> {t.name}</div>
            <p className="text-xs text-slate-600">{t.description}</p>
            <div className="flex flex-wrap gap-1.5 pt-1">{t.technicalAttributes.map((a: string) => <span key={a} className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">{a}</span>)}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  useEffect(() => { apiRequest('/audit-logs').then(setLogs); }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900 flex items-center gap-2"><ShieldCheck className="w-6 h-6 text-brand-600" /> Audit Trail</h1>
      <div className="qc-card overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr><th className="qc-th">Date</th><th className="qc-th">Actor</th><th className="qc-th">Action</th><th className="qc-th">Entity</th></tr></thead>
          <tbody>
            {logs.map((l) => <tr key={l.id}><td className="qc-td text-xs">{fmtDate(l.createdAt)}</td><td className="qc-td text-xs">{l.actorEmail}</td><td className="qc-td text-xs font-mono text-brand-700">{l.action}</td><td className="qc-td text-xs">{l.entityType}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
};
