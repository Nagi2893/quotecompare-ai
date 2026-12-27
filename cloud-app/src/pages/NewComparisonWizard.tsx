import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, FileUp, Upload } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export const NewComparisonWizard: React.FC = () => {
  const navigate = useNavigate();
  const { user, signInWithGoogle } = useAuth();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [compId, setCompId] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [emailText, setEmailText] = useState('');
  const [form, setForm] = useState({
    name: '',
    projectName: '',
    rfqNumber: `RFQ-2026-${Math.floor(1000 + Math.random() * 9000)}`,
    industryCode: 'manufacturing',
    category: 'Machined Components',
    requiredQuantity: 1000,
    unitOfMeasure: 'pcs',
    baseCurrency: 'INR',
    defaultTaxRate: 18,
    taxRecoverable: true,
    material_grade: 'EN8',
    tolerance: '±0.05 mm',
    surface_treatment: 'Zinc Plating',
  });

  const ensureAuth = async () => {
    if (user) return true;
    const u = await signInWithGoogle();
    return Boolean(u);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      const res = await apiRequest('/comparisons', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          requiredQuantity: Number(form.requiredQuantity),
          defaultTaxRate: Number(form.defaultTaxRate),
          requiredSpecs: { material_grade: form.material_grade, tolerance: form.tolerance, surface_treatment: form.surface_treatment },
        }),
      });
      setCompId(res.comparison.id);
      setStep(1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async () => {
    setError('');
    setBusy(true);
    try {
      if (files.length > 0) {
        const fd = new FormData();
        files.forEach((f) => fd.append('files', f));
        await apiRequest(`/comparisons/${compId}/upload`, { method: 'POST', body: fd });
      }
      if (emailText.trim().length >= 10) {
        await apiRequest(`/comparisons/${compId}/paste-email`, { method: 'POST', body: JSON.stringify({ emailText }) });
      }
      navigate(`/app/comparisons/${compId}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <button onClick={() => navigate('/app/comparisons')} className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 mb-1"><ArrowLeft className="w-3.5 h-3.5" /> Back</button>
        <h1 className="text-2xl font-bold text-navy-900">Create New Comparison</h1>
      </div>
      {error && <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-2.5 text-xs text-red-700">{error}</div>}

      {step === 0 ? (
        <form onSubmit={handleCreate} className="qc-card p-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2"><label className="qc-label">Comparison Name *</label><input required className="qc-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Machined Shaft Assembly — Q1 Bids" /></div>
            <div><label className="qc-label">Project Name</label><input className="qc-input" value={form.projectName} onChange={(e) => setForm({ ...form, projectName: e.target.value })} /></div>
            <div><label className="qc-label">RFQ Number *</label><input required className="qc-input" value={form.rfqNumber} onChange={(e) => setForm({ ...form, rfqNumber: e.target.value })} /></div>
            <div><label className="qc-label">Required Quantity</label><input type="number" min="1" className="qc-input tabular-nums" value={form.requiredQuantity} onChange={(e) => setForm({ ...form, requiredQuantity: Number(e.target.value) })} /></div>
            <div><label className="qc-label">Base Currency</label><select className="qc-input" value={form.baseCurrency} onChange={(e) => setForm({ ...form, baseCurrency: e.target.value })}><option value="INR">INR</option><option value="USD">USD</option><option value="EUR">EUR</option></select></div>
            <div><label className="qc-label">Material Grade</label><input className="qc-input" value={form.material_grade} onChange={(e) => setForm({ ...form, material_grade: e.target.value })} /></div>
            <div><label className="qc-label">Tolerance</label><input className="qc-input" value={form.tolerance} onChange={(e) => setForm({ ...form, tolerance: e.target.value })} /></div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={form.taxRecoverable} onChange={(e) => setForm({ ...form, taxRecoverable: e.target.checked })} className="rounded text-brand-600" /> GST/Tax is recoverable (ITC)</label>
          <div className="flex justify-end"><button type="submit" disabled={busy} className="qc-btn-primary">{busy ? 'Saving…' : 'Continue to Upload'} <ArrowRight className="w-4 h-4" /></button></div>
        </form>
      ) : (
        <div className="qc-card p-6 space-y-5">
          <label className="border-2 border-dashed border-slate-300 hover:border-brand-500 bg-slate-50 rounded-xl p-8 flex flex-col items-center cursor-pointer">
            <Upload className="w-7 h-7 text-brand-600 mb-2" />
            <span className="text-sm font-medium text-navy-900">Drop PDF, XLSX, XLS, CSV, DOCX or TXT files</span>
            <input type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.txt" className="hidden" onChange={(e) => e.target.files && setFiles((p) => [...p, ...Array.from(e.target.files!)])} />
          </label>
          {files.length > 0 && (
            <div className="space-y-1.5">{files.map((f, i) => <div key={i} className="flex items-center gap-2 text-xs bg-slate-50 px-3 py-1.5 rounded border"><FileUp className="w-3.5 h-3.5 text-brand-600" /> {f.name}</div>)}</div>
          )}
          <div>
            <label className="qc-label">Or Paste Email Quotation Text</label>
            <textarea rows={4} className="qc-input font-mono text-xs" placeholder={"Supplier: Omega Precision\nQuotation No: OMP-2026-99\n1000 pcs 888.00\nGST: 18% | Freight: INR 16000 | Lead Time: 25 days | Payment Terms: 30 days net"} value={emailText} onChange={(e) => setEmailText(e.target.value)} />
          </div>
          <div className="flex justify-between">
            <button onClick={() => navigate(`/app/comparisons/${compId}`)} className="qc-btn-secondary">Skip Upload for Now</button>
            <button onClick={handleUpload} disabled={busy} className="qc-btn-primary">{busy ? 'Processing…' : 'Extract & Compare'}</button>
          </div>
        </div>
      )}
    </div>
  );
};
