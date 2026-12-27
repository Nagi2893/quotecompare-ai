import React, { useEffect, useState } from 'react';
import { Building2, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { humanize } from '../lib/format';

export const SuppliersPage: React.FC = () => {
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', vendor_code: '', industry: 'manufacturing', location: '', quality_rating: 85, delivery_rating: 85, contact_name: '', contact_email: '' });

  const load = async () => {
    const res = await apiRequest(`/suppliers${search ? `?search=${encodeURIComponent(search)}` : ''}`);
    setSuppliers(res);
  };

  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/suppliers', { method: 'POST', body: JSON.stringify({ ...form, quality_rating: Number(form.quality_rating), delivery_rating: Number(form.delivery_rating) }) });
    setShowAdd(false);
    setForm({ name: '', vendor_code: '', industry: 'manufacturing', location: '', quality_rating: 85, delivery_rating: 85, contact_name: '', contact_email: '' });
    load();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remove this supplier record?')) return;
    await apiRequest(`/suppliers/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Suppliers Directory</h1>
          <p className="text-sm text-slate-500 mt-0.5">Track approved vendors, contacts, and historical quality/delivery performance ratings.</p>
        </div>
        <button onClick={() => setShowAdd(!showAdd)} className="qc-btn-primary"><Plus className="w-4 h-4" /> Add Supplier</button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="qc-card p-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <input required className="qc-input" placeholder="Supplier Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="qc-input" placeholder="Vendor Code" value={form.vendor_code} onChange={(e) => setForm({ ...form, vendor_code: e.target.value })} />
          <input className="qc-input" placeholder="City / Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          <input className="qc-input" placeholder="Contact Name" value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} />
          <input type="email" className="qc-input" placeholder="Contact Email" value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })} />
          <input type="number" min="0" max="100" className="qc-input" placeholder="Quality (0-100)" value={form.quality_rating} onChange={(e) => setForm({ ...form, quality_rating: Number(e.target.value) })} />
          <input type="number" min="0" max="100" className="qc-input" placeholder="Delivery (0-100)" value={form.delivery_rating} onChange={(e) => setForm({ ...form, delivery_rating: Number(e.target.value) })} />
          <button type="submit" className="qc-btn-navy">Save Supplier</button>
        </form>
      )}

      <div className="qc-card p-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input className="qc-input pl-9" placeholder="Search suppliers..." value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} />
        </div>
        <button onClick={load} className="qc-btn-secondary">Filter</button>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {suppliers.map((s) => (
          <div key={s.id} className="qc-card p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-slate-100 text-navy-900 flex items-center justify-center shrink-0"><Building2 className="w-4 h-4" /></div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-navy-900 truncate">{s.name}</h3>
                  <p className="text-[11px] text-slate-500">{s.vendor_code || '—'} · {s.location || '—'}</p>
                </div>
              </div>
              <button onClick={() => handleDelete(s.id)} className="text-slate-300 hover:text-red-600 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
              <div><span className="text-slate-400">Quality</span><p className="font-bold text-navy-900 tabular-nums">{s.quality_rating}/100</p></div>
              <div><span className="text-slate-400">Delivery</span><p className="font-bold text-brand-700 tabular-nums">{s.delivery_rating}/100</p></div>
            </div>
            <div className="text-[11px] text-slate-500">
              {humanize(s.industry)} {s.contacts?.[0] ? `· ${s.contacts[0].name} (${s.contacts[0].email})` : ''}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
