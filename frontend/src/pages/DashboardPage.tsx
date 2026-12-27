import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpRight,
  Building2,
  Clock,
  FileCheck2,
  Filter,
  GitCompareArrows,
  Plus,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtCompact, fmtDate, humanize } from '../lib/format';
import { ModeBanner, StatusBadge } from '../components/Badges';
import { useAuth } from '../context/AuthContext';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { aiStatus } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    date_from: '',
    date_to: '',
    industry: '',
    supplier: '',
    category: '',
    project: '',
    status: '',
  });

  const load = async (f = filters) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      Object.entries(f).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const res = await apiRequest(`/dashboard/summary?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const updateFilter = (key: string, val: string) => {
    const next = { ...filters, [key]: val };
    setFilters(next);
    load(next);
  };

  const resetFilters = () => {
    const empty = { date_from: '', date_to: '', industry: '', supplier: '', category: '', project: '', status: '' };
    setFilters(empty);
    load(empty);
  };

  const kpis = data?.kpis || {};
  const ccy = kpis.currency || 'INR';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Procurement Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">Live metrics computed from your organisation’s comparisons, quotations, and purchase history.</p>
        </div>
        <button id="dashboard-new-comparison-btn" onClick={() => navigate('/app/comparisons/new')} className="qc-btn-primary">
          <Plus className="w-4 h-4" />
          New Comparison
        </button>
      </div>

      <ModeBanner mode={aiStatus?.active_mode} />

      {/* Filter Bar */}
      <div className="qc-card p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-2.5">
          <Filter className="w-3.5 h-3.5" />
          Filters
          {Object.values(filters).some(Boolean) && (
            <button onClick={resetFilters} className="ml-auto text-brand-600 hover:underline">Reset all</button>
          )}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-2.5">
          <input type="date" className="qc-input py-1.5 text-xs" value={filters.date_from} onChange={(e) => updateFilter('date_from', e.target.value)} aria-label="Date from" />
          <input type="date" className="qc-input py-1.5 text-xs" value={filters.date_to} onChange={(e) => updateFilter('date_to', e.target.value)} aria-label="Date to" />
          <select className="qc-input py-1.5 text-xs" value={filters.industry} onChange={(e) => updateFilter('industry', e.target.value)}>
            <option value="">All Industries</option>
            {(data?.filter_options?.industries || []).map((i: string) => <option key={i} value={i}>{humanize(i)}</option>)}
          </select>
          <select className="qc-input py-1.5 text-xs" value={filters.supplier} onChange={(e) => updateFilter('supplier', e.target.value)}>
            <option value="">All Suppliers</option>
            {(data?.filter_options?.suppliers || []).map((s: string) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="qc-input py-1.5 text-xs" value={filters.category} onChange={(e) => updateFilter('category', e.target.value)}>
            <option value="">All Categories</option>
            {(data?.filter_options?.categories || []).map((c: string) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="qc-input py-1.5 text-xs" value={filters.project} onChange={(e) => updateFilter('project', e.target.value)}>
            <option value="">All Projects</option>
            {(data?.filter_options?.projects || []).map((p: string) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select className="qc-input py-1.5 text-xs" value={filters.status} onChange={(e) => updateFilter('status', e.target.value)}>
            <option value="">All Statuses</option>
            {(data?.filter_options?.statuses || []).map((s: string) => <option key={s} value={s}>{humanize(s)}</option>)}
          </select>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        {[
          { label: 'Comparisons', value: kpis.total_comparisons ?? 0, icon: GitCompareArrows, tone: 'text-brand-600' },
          { label: 'Active RFQs', value: kpis.active_rfqs ?? 0, icon: FileCheck2, tone: 'text-slate-700' },
          { label: 'Suppliers Evaluated', value: kpis.suppliers_evaluated ?? 0, icon: Building2, tone: 'text-indigo-600' },
          { label: 'Quoted Value', value: fmtCompact(kpis.total_quoted_value, ccy), icon: Wallet, tone: 'text-navy-900' },
          { label: 'Cost Spread / Savings', value: fmtCompact(kpis.potential_savings, ccy), icon: TrendingDown, tone: 'text-emerald-600' },
          { label: 'Pending Approvals', value: kpis.pending_approvals ?? 0, icon: Clock, tone: 'text-amber-600' },
        ].map((card) => (
          <div key={card.label} className="qc-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-medium text-slate-500">{card.label}</span>
              <card.icon className={`w-4 h-4 ${card.tone}`} />
            </div>
            <p className="mt-2.5 text-2xl font-bold text-navy-900 tabular-nums">{loading ? '…' : card.value}</p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="qc-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-navy-900">Monthly Purchasing & Quoted Trends</h2>
            <p className="text-xs text-slate-500">Derived from recorded purchase orders, historical quotes, and active comparisons.</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data?.monthly_trends || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={(v) => fmtCompact(v, ccy)} width={72} />
                <Tooltip formatter={(val: any) => fmtCompact(Number(val), ccy)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line isAnimationActive={false} type="monotone" dataKey="quoted_value" name="Quoted Value" stroke="#2563EB" strokeWidth={2} dot={{ r: 3 }} />
                <Line isAnimationActive={false} type="monotone" dataKey="po_spend" name="Historical PO Spend" stroke="#0F172A" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="qc-card p-5">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-navy-900">Supplier Performance Overview</h2>
            <p className="text-xs text-slate-500">Quality and delivery reliability ratings (0–100 scale).</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={(data?.supplier_performance || []).slice(0, 6)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748B' }} tickFormatter={(v) => v.split(' ')[0]} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="quality_rating" name="Quality" fill="#0F172A" radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="delivery_rating" name="Delivery" fill="#2563EB" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Row: Recent Comparisons & Activity */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="qc-card lg:col-span-2 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy-900">Recent Comparisons</h2>
            <button onClick={() => navigate('/app/comparisons')} className="text-xs font-medium text-brand-600 hover:underline flex items-center gap-1">
              View all <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr>
                  <th className="qc-th">Comparison / RFQ</th>
                  <th className="qc-th">Industry</th>
                  <th className="qc-th text-right">Lowest Landed</th>
                  <th className="qc-th text-right">Savings Spread</th>
                  <th className="qc-th">Status</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recent_comparisons || []).map((c: any) => (
                  <tr key={c.id} onClick={() => navigate(`/app/comparisons/${c.id}`)} className="hover:bg-slate-50 cursor-pointer">
                    <td className="qc-td">
                      <p className="font-medium text-navy-900">{c.name}</p>
                      <p className="text-[11px] text-slate-500">{c.rfq_number} {c.project_name ? `· ${c.project_name}` : ''}</p>
                    </td>
                    <td className="qc-td text-xs text-slate-600">{humanize(c.industry_code)}</td>
                    <td className="qc-td text-right tabular-nums font-medium">{fmtCompact(c.lowest_landed_cost, c.base_currency)}</td>
                    <td className="qc-td text-right tabular-nums text-emerald-700 font-medium">{fmtCompact(c.potential_savings, c.base_currency)}</td>
                    <td className="qc-td"><StatusBadge status={c.status} /></td>
                  </tr>
                ))}
                {!loading && !(data?.recent_comparisons || []).length && (
                  <tr><td colSpan={5} className="qc-td text-center text-slate-400 py-8">No comparisons match the active filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="qc-card overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
            <Activity className="w-4 h-4 text-slate-400" />
            <h2 className="text-sm font-semibold text-navy-900">Recent Activity</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.recent_activity || []).map((a: any) => (
              <div key={a.id} className="px-5 py-3">
                <p className="text-xs font-medium text-navy-900">{humanize(a.action.replace('.', ' — '))}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">{a.user_name} · {fmtDate(a.created_at)}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
