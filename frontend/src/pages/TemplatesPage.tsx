import React, { useEffect, useState } from 'react';
import { Layers, Plus } from 'lucide-react';
import { apiRequest } from '../lib/api';

export const TemplatesPage: React.FC = () => {
  const [templates, setTemplates] = useState<any[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', description: '' });

  const load = () => apiRequest('/templates').then(setTemplates);
  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/templates', {
      method: 'POST',
      body: JSON.stringify({
        ...form,
        technical_attributes_json: [{ key: 'spec_compliance', label: 'Specification Compliance', critical: true }],
        commercial_attributes_json: [{ key: 'unit_price', label: 'Unit Price' }, { key: 'delivery_lead_time_days', label: 'Lead Time' }],
      }),
    });
    setShowAdd(false);
    setForm({ code: '', name: '', description: '' });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Industry Templates</h1>
          <p className="text-sm text-slate-500 mt-0.5">Configurable comparison attributes, technical parameters, and default scoring weights across 8 verticals.</p>
        </div>
        <button onClick={() => setShowAdd(!showAdd)} className="qc-btn-primary"><Plus className="w-4 h-4" /> Custom Template</button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="qc-card p-5 grid sm:grid-cols-4 gap-3">
          <input required className="qc-input" placeholder="Code (e.g., textiles)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <input required className="qc-input" placeholder="Template Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="qc-input" placeholder="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <button type="submit" className="qc-btn-navy">Create Template</button>
        </form>
      )}

      <div className="grid md:grid-cols-2 gap-5">
        {templates.map((t) => (
          <div key={t.id} className="qc-card p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-brand-50 text-brand-700 flex items-center justify-center"><Layers className="w-4 h-4" /></div>
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">{t.name}</h3>
                  <p className="text-[11px] font-mono text-slate-400">{t.code}</p>
                </div>
              </div>
              <span className="text-[10.5px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">{t.is_system ? 'System' : 'Custom'}</span>
            </div>
            <p className="text-xs text-slate-600">{t.description}</p>
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase mb-1.5">Technical Attributes</p>
              <div className="flex flex-wrap gap-1.5">
                {(t.technical_attributes || []).map((a: any) => (
                  <span key={a.key} className={`text-[11px] px-2 py-0.5 rounded border ${a.critical ? 'bg-blue-50 text-brand-700 border-blue-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                    {a.label}
                  </span>
                ))}
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-3 text-[11px] text-slate-600 tabular-nums">
              {Object.entries(t.default_weights || {}).map(([k, v]) => (
                <span key={k}><b>{k.replace(/_/g, ' ')}:</b> {String(v)}%</span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
