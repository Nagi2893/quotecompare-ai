import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, TrendingUp } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtDate, fmtMoney } from '../lib/format';

const COLORS = ['#0F172A', '#2563EB', '#059669', '#D97706', '#DC2626'];

export const IntelligencePage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    supplier_name: '',
    item_key: 'shaft_en8_45x320',
    item_description: 'Machined Steel Shaft Assembly EN8',
    record_type: 'purchase_order',
    unit_price: '',
    quantity: 500,
    currency: 'INR',
    recorded_date: new Date().toISOString().slice(0, 10),
    source_ref: '',
  });

  const load = async () => {
    const res = await apiRequest('/intelligence/trends');
    setData(res);
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/intelligence/history', {
      method: 'POST',
      body: JSON.stringify({ ...form, unit_price: Number(form.unit_price), quantity: Number(form.quantity) }),
    });
    setShowAdd(false);
    load();
  };

  // Build chart series grouped by date across suppliers
  const records: any[] = data?.records || [];
  const suppliers = data?.distinct_suppliers || [];
  const byDate: Record<string, any> = {};
  records.forEach((r) => {
    if (!byDate[r.recorded_date]) byDate[r.recorded_date] = { date: r.recorded_date };
    byDate[r.recorded_date][r.supplier_name] = r.unit_price;
  });
  const chartData = Object.values(byDate).sort((a: any, b: any) => a.date.localeCompare(b.date));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Historical Price Intelligence</h1>
          <p className="text-sm text-slate-500 mt-0.5">Variance tracking calculated strictly from actual recorded purchase orders and quotations — zero fabricated history.</p>
        </div>
        <button onClick={() => setShowAdd(!showAdd)} className="qc-btn-primary"><Plus className="w-4 h-4" /> Record Historical Price</button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="qc-card p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input required className="qc-input" placeholder="Supplier Name" value={form.supplier_name} onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} />
          <input required className="qc-input" placeholder="Item Key" value={form.item_key} onChange={(e) => setForm({ ...form, item_key: e.target.value })} />
          <input required className="qc-input" placeholder="Description" value={form.item_description} onChange={(e) => setForm({ ...form, item_description: e.target.value })} />
          <select className="qc-input" value={form.record_type} onChange={(e) => setForm({ ...form, record_type: e.target.value })}>
            <option value="purchase_order">Purchase Order</option>
            <option value="quotation">Quotation</option>
          </select>
          <input required type="number" step="0.01" className="qc-input" placeholder="Unit Price" value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} />
          <input required type="date" className="qc-input" value={form.recorded_date} onChange={(e) => setForm({ ...form, recorded_date: e.target.value })} />
          <input className="qc-input" placeholder="PO / Quote Ref" value={form.source_ref} onChange={(e) => setForm({ ...form, source_ref: e.target.value })} />
          <button type="submit" className="qc-btn-navy">Save Record</button>
        </form>
      )}

      {/* Variance Insight Cards */}
      <div className="grid md:grid-cols-3 gap-4">
        {(data?.insights || []).map((ins: any, i: number) => (
          <div key={i} className="qc-card p-4">
            <div className="flex items-center justify-between mb-1.5">
              <TrendingUp className={`w-4 h-4 ${ins.variance_pct > 0 ? 'text-amber-600' : 'text-emerald-600'}`} />
              <span className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded ${ins.variance_pct > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                {ins.variance_pct > 0 ? '+' : ''}{ins.variance_pct}%
              </span>
            </div>
            <h3 className="text-xs font-semibold text-navy-900">{ins.supplier_name}</h3>
            <p className="text-xs text-slate-600 mt-1 leading-relaxed">{ins.narrative}</p>
          </div>
        ))}
      </div>

      {/* Price Trend Chart */}
      <div className="qc-card p-5">
        <h2 className="text-sm font-semibold text-navy-900 mb-4">Unit Price Trend Over Time</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(val: any) => fmtMoney(Number(val), 'INR', 2)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {suppliers.map((s: string, idx: number) => (
                <Line key={s} isAnimationActive={false} connectNulls type="monotone" dataKey={s} stroke={COLORS[idx % COLORS.length]} strokeWidth={2.2} dot={{ r: 4 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="qc-card overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              <th className="qc-th">Date</th>
              <th className="qc-th">Supplier</th>
              <th className="qc-th">Item</th>
              <th className="qc-th">Type</th>
              <th className="qc-th text-right">Qty</th>
              <th className="qc-th text-right">Unit Price</th>
              <th className="qc-th">Ref</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id}>
                <td className="qc-td text-xs">{fmtDate(r.recorded_date)}</td>
                <td className="qc-td text-xs font-medium text-navy-900">{r.supplier_name}</td>
                <td className="qc-td text-xs text-slate-600">{r.item_description}</td>
                <td className="qc-td text-xs capitalize">{r.record_type.replace('_', ' ')}</td>
                <td className="qc-td text-xs text-right tabular-nums">{r.quantity}</td>
                <td className="qc-td text-xs text-right font-semibold tabular-nums">{fmtMoney(r.unit_price, r.currency, 2)}</td>
                <td className="qc-td text-[11px] font-mono text-slate-500">{r.source_ref || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
