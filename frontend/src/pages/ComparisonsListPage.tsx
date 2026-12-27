import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Trash2, ArrowRight, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtCompact, fmtDate, humanize } from '../lib/format';
import { StatusBadge } from '../components/Badges';
import { useAuth } from '../context/AuthContext';

export const ComparisonsListPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (status) qs.set('status', status);
      const data = await apiRequest(`/comparisons?${qs.toString()}`);
      setItems(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [status]);

  const handleDelete = async (e: React.MouseEvent, id: string, name: string) => {
    e.stopPropagation();
    if (!window.confirm(`Delete comparison "${name}" and its uploaded documents?`)) return;
    await apiRequest(`/comparisons/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Quotation Comparisons</h1>
          <p className="text-sm text-slate-500 mt-0.5">Manage active RFQs, supplier quotation sets, and approval decisions.</p>
        </div>
        <button onClick={() => navigate('/app/comparisons/new')} className="qc-btn-primary">
          <Plus className="w-4 h-4" />
          New Comparison
        </button>
      </div>

      <div className="qc-card p-3.5 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            className="qc-input pl-9"
            placeholder="Search by comparison name or RFQ number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
          />
        </div>
        <select className="qc-input w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="verification_required">Verification Required</option>
          <option value="ready">Ready</option>
          <option value="pending_approval">Pending Approval</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
        <button onClick={load} className="qc-btn-secondary">Apply</button>
      </div>

      <div className="qc-card overflow-x-auto">
        <table className="w-full text-left min-w-[820px]">
          <thead>
            <tr>
              <th className="qc-th">Comparison / RFQ</th>
              <th className="qc-th">Industry / Qty</th>
              <th className="qc-th text-center">Quotes</th>
              <th className="qc-th text-right">Lowest Landed</th>
              <th className="qc-th text-right">Cost Spread</th>
              <th className="qc-th">Status</th>
              <th className="qc-th">Updated</th>
              <th className="qc-th text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id} onClick={() => navigate(`/app/comparisons/${c.id}`)} className="hover:bg-slate-50 cursor-pointer">
                <td className="qc-td">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-navy-900">{c.name}</span>
                    {c.is_test_data && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">TEST</span>
                    )}
                    {c.has_unverified_critical_fields && (
                      <span title="Unverified extracted fields" className="text-amber-600"><AlertTriangle className="w-3.5 h-3.5" /></span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">{c.rfq_number} {c.project_name ? `· ${c.project_name}` : ''}</p>
                </td>
                <td className="qc-td text-xs">
                  <p className="text-slate-700">{humanize(c.industry_code)}</p>
                  <p className="text-slate-500 tabular-nums">{c.required_quantity} {c.unit_of_measure}</p>
                </td>
                <td className="qc-td text-center tabular-nums font-medium">{c.supplier_count}</td>
                <td className="qc-td text-right tabular-nums font-semibold text-navy-900">{fmtCompact(c.lowest_landed_cost, c.base_currency)}</td>
                <td className="qc-td text-right tabular-nums text-emerald-700 font-medium">{fmtCompact(c.potential_savings, c.base_currency)}</td>
                <td className="qc-td"><StatusBadge status={c.status} /></td>
                <td className="qc-td text-xs text-slate-500">{fmtDate(c.updated_at)}</td>
                <td className="qc-td text-right whitespace-nowrap">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/app/comparisons/${c.id}`);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline mr-3"
                  >
                    Open <ArrowRight className="w-3 h-3" />
                  </button>
                  {(user?.role === 'admin' || user?.role === 'procurement_manager') && (
                    <button
                      onClick={(e) => handleDelete(e, c.id, c.name)}
                      className="p-1 text-slate-400 hover:text-red-600 rounded"
                      title="Delete comparison"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!loading && !items.length && (
              <tr><td colSpan={8} className="qc-td text-center py-10 text-slate-400">No comparisons found. Create your first RFQ comparison.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
