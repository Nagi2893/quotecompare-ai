import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowUpRight, Building2, Clock, FileCheck2, GitCompareArrows, Plus, TrendingDown, Wallet } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtCompact, fmtDate, humanize } from '../lib/format';
import { StatusBadge } from '../components/LogoAndBadges';
import { useAuth } from '../context/AuthContext';

export const DashboardPage: React.FC = () => {
  const { user, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    try {
      await apiRequest('/workspace/seed', { method: 'POST' }).catch(() => {});
      setData(await apiRequest('/dashboard/summary'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [user?.uid]);

  if (!user) {
    return (
      <div className="qc-card p-10 text-center max-w-lg mx-auto mt-10">
        <h1 className="text-xl font-bold text-navy-900">Sign in to access your workspace</h1>
        <p className="text-sm text-slate-500 mt-2">Sign in with Google to save comparisons, upload quotations, track supplier history, and export reports.</p>
        <button onClick={() => signInWithGoogle()} className="qc-btn-primary mt-5">Sign in with Google</button>
      </div>
    );
  }

  const k = data?.kpis || {};
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Procurement Dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">Live metrics computed from your saved comparisons, quotations, and purchase history.</p>
        </div>
        <button onClick={() => navigate('/app/comparisons/new')} className="qc-btn-primary"><Plus className="w-4 h-4" /> New Comparison</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
        {[
          { label: 'Comparisons', value: k.totalComparisons ?? 0, icon: GitCompareArrows, tone: 'text-brand-600' },
          { label: 'Active RFQs', value: k.activeRfqs ?? 0, icon: FileCheck2, tone: 'text-slate-700' },
          { label: 'Suppliers', value: k.suppliersEvaluated ?? 0, icon: Building2, tone: 'text-indigo-600' },
          { label: 'Quoted Value', value: fmtCompact(k.totalQuotedValue, k.currency), icon: Wallet, tone: 'text-navy-900' },
          { label: 'Cost Spread', value: fmtCompact(k.potentialSavings, k.currency), icon: TrendingDown, tone: 'text-emerald-600' },
          { label: 'Pending Approvals', value: k.pendingApprovals ?? 0, icon: Clock, tone: 'text-amber-600' },
        ].map((c) => (
          <div key={c.label} className="qc-card p-4">
            <div className="flex items-center justify-between"><span className="text-[11.5px] font-medium text-slate-500">{c.label}</span><c.icon className={`w-4 h-4 ${c.tone}`} /></div>
            <p className="mt-2.5 text-2xl font-bold text-navy-900 tabular-nums">{loading ? '…' : c.value}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="qc-card p-5">
          <h2 className="text-sm font-semibold text-navy-900 mb-4">Monthly Purchasing & Quoted Trends</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data?.monthlyTrends || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => fmtCompact(v, 'INR')} width={70} />
                <Tooltip formatter={(v: any) => fmtCompact(Number(v), 'INR')} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line isAnimationActive={false} connectNulls type="monotone" dataKey="quoted" name="Quoted" stroke="#2563EB" strokeWidth={2} />
                <Line isAnimationActive={false} connectNulls type="monotone" dataKey="poSpend" name="PO Spend" stroke="#0F172A" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="qc-card p-5">
          <h2 className="text-sm font-semibold text-navy-900 mb-4">Supplier Performance Overview</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.supplierPerformance || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar isAnimationActive={false} dataKey="quality" name="Quality" fill="#0F172A" radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="delivery" name="Delivery" fill="#2563EB" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="qc-card overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-navy-900">Your Comparisons</h2>
          <button onClick={() => navigate('/app/comparisons')} className="text-xs font-medium text-brand-600 hover:underline flex items-center gap-1">View all <ArrowUpRight className="w-3.5 h-3.5" /></button>
        </div>
        <table className="w-full text-left min-w-[700px]">
          <thead><tr><th className="qc-th">Comparison</th><th className="qc-th">Industry</th><th className="qc-th text-right">Lowest Landed</th><th className="qc-th text-right">Cost Spread</th><th className="qc-th">Status</th><th className="qc-th">Updated</th></tr></thead>
          <tbody>
            {(data?.comparisons || []).map((c: any) => (
              <tr key={c.id} onClick={() => navigate(`/app/comparisons/${c.id}`)} className="hover:bg-slate-50 cursor-pointer">
                <td className="qc-td"><p className="font-semibold text-navy-900">{c.name}</p><p className="text-xs text-slate-500">{c.rfqNumber}</p></td>
                <td className="qc-td text-xs">{humanize(c.industryCode)}</td>
                <td className="qc-td text-right tabular-nums font-medium">{fmtCompact(c.lowestLandedCost, c.baseCurrency)}</td>
                <td className="qc-td text-right tabular-nums text-emerald-700 font-medium">{fmtCompact(c.potentialSavings, c.baseCurrency)}</td>
                <td className="qc-td"><StatusBadge status={c.status} /></td>
                <td className="qc-td text-xs text-slate-500">{fmtDate(c.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
