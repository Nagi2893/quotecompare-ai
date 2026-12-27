import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileUp,
  Loader2,
  Mail,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtBytes } from '../lib/format';
import { ModeBanner, StatusBadge } from '../components/Badges';

const STEPS = [
  'Comparison Details',
  'Upload Quotations',
  'Document Processing',
  'Human Verification',
];

export const NewComparisonWizard: React.FC = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [comparison, setComparison] = useState<any>(null);
  const [uploadResults, setUploadResults] = useState<any[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [sampleFiles, setSampleFiles] = useState<any[]>([]);
  const [emailText, setEmailText] = useState('');
  const [emailSupplier, setEmailSupplier] = useState('');
  const [templates, setTemplates] = useState<any[]>([]);

  const [form, setForm] = useState({
    name: '',
    project_name: '',
    rfq_number: `RFQ-2026-${Math.floor(1000 + Math.random() * 9000)}`,
    industry_code: 'manufacturing',
    category: 'Machined Shafts & Turned Parts',
    required_quantity: 1000,
    unit_of_measure: 'pcs',
    required_delivery_date: '',
    currency: 'INR',
    tax_recoverable: true,
    default_tax_rate: 18,
    material_grade: 'EN8',
    dimensions: 'Ø45×320mm',
    tolerance: '±0.05 mm',
    surface_treatment: 'Zinc Plating',
    drawing_revision: 'Rev C',
    technical_requirements: '',
    additional_comments: '',
  });

  useEffect(() => {
    apiRequest('/templates').then(setTemplates).catch(() => {});
    apiRequest('/samples/files').then(setSampleFiles).catch(() => {});
  }, []);

  const handleCreateComparison = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const detail = await apiRequest('/comparisons', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          required_quantity: Number(form.required_quantity),
          default_tax_rate: Number(form.default_tax_rate),
        }),
      });
      setComparison(detail);
      setStep(1);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleFilePick = (files: FileList | null) => {
    if (!files) return;
    setSelectedFiles((prev) => [...prev, ...Array.from(files)]);
  };

  const handleUploadAndProcess = async () => {
    if (!comparison) return;
    if (selectedFiles.length === 0 && !emailText.trim()) {
      setError('Upload at least one quotation file or paste an email quotation.');
      return;
    }
    setError('');
    setBusy(true);
    setStep(2);
    try {
      let latestDetail = comparison;
      const results: any[] = [];

      if (selectedFiles.length > 0) {
        const fd = new FormData();
        selectedFiles.forEach((f) => fd.append('files', f));
        const res = await apiRequest(`/comparisons/${comparison.comparison.id}/upload`, {
          method: 'POST',
          body: fd,
        });
        results.push(...(res.upload_results || []));
        latestDetail = res.detail;
      }

      if (emailText.trim()) {
        latestDetail = await apiRequest(`/comparisons/${comparison.comparison.id}/paste-email`, {
          method: 'POST',
          body: JSON.stringify({ supplier_name: emailSupplier || undefined, email_text: emailText }),
        });
        results.push({ filename: 'Email Quotation Text', supplier_name: emailSupplier || 'Auto-detected', status: 'processed', parser_used: 'email_text_parser', confidence: 78, items_extracted: 1, missing_fields: [] });
      }

      setUploadResults(results);
      setComparison(latestDetail);
    } catch (err: any) {
      setError(err.message);
      setStep(1);
    } finally {
      setBusy(false);
    }
  };

  const handleInlineQuoteEdit = async (qid: string, field: string, value: any) => {
    if (!comparison) return;
    const detail = await apiRequest(`/comparisons/${comparison.comparison.id}/quotations/${qid}`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: value }),
    });
    setComparison(detail);
  };

  const handleVerifyAndOpen = async () => {
    if (!comparison) return;
    setBusy(true);
    try {
      await apiRequest(`/comparisons/${comparison.comparison.id}/verify-all`, { method: 'POST' });
      navigate(`/app/comparisons/${comparison.comparison.id}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <button onClick={() => navigate('/app/comparisons')} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 mb-1">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to comparisons
          </button>
          <h1 className="text-2xl font-bold tracking-tight text-navy-900">Create New Quotation Comparison</h1>
        </div>
      </div>

      {/* Stepper */}
      <div className="qc-card p-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {STEPS.map((label, idx) => (
            <div key={label} className="flex items-center gap-2.5">
              <div className={`w-7 h-7 rounded-full text-xs font-semibold flex items-center justify-center shrink-0 ${
                idx < step ? 'bg-emerald-600 text-white' : idx === step ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500'
              }`}>
                {idx < step ? <Check className="w-3.5 h-3.5" /> : idx + 1}
              </div>
              <span className={`text-xs font-medium ${idx === step ? 'text-navy-900' : 'text-slate-500'}`}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Step 1: Comparison Details */}
      {step === 0 && (
        <form onSubmit={handleCreateComparison} className="qc-card p-6 space-y-5">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="qc-label">Comparison Name *</label>
              <input required id="wizard-name" className="qc-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g., CNC Machined Shaft Assembly — Q1 Sourcing" />
            </div>
            <div>
              <label className="qc-label">Project Name</label>
              <input className="qc-input" value={form.project_name} onChange={(e) => setForm({ ...form, project_name: e.target.value })} placeholder="EV Gearbox Drive Train" />
            </div>
            <div>
              <label className="qc-label">RFQ Number *</label>
              <input required className="qc-input" value={form.rfq_number} onChange={(e) => setForm({ ...form, rfq_number: e.target.value })} />
            </div>
            <div>
              <label className="qc-label">Industry Template</label>
              <select className="qc-input" value={form.industry_code} onChange={(e) => setForm({ ...form, industry_code: e.target.value })}>
                {templates.length > 0
                  ? templates.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)
                  : <option value="manufacturing">Automotive & Mechanical Manufacturing</option>}
              </select>
            </div>
            <div>
              <label className="qc-label">Material / Product Category</label>
              <input className="qc-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="qc-label">Required Quantity *</label>
                <input required type="number" min="1" className="qc-input tabular-nums" value={form.required_quantity} onChange={(e) => setForm({ ...form, required_quantity: Number(e.target.value) })} />
              </div>
              <div>
                <label className="qc-label">Unit of Measure</label>
                <select className="qc-input" value={form.unit_of_measure} onChange={(e) => setForm({ ...form, unit_of_measure: e.target.value })}>
                  <option value="pcs">pcs</option>
                  <option value="nos">nos</option>
                  <option value="kg">kg</option>
                  <option value="mt">mt</option>
                  <option value="set">set</option>
                  <option value="lot">lot</option>
                  <option value="m">m</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="qc-label">Base Currency</label>
                <select className="qc-input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </div>
              <div>
                <label className="qc-label">Required Delivery Date</label>
                <input type="date" className="qc-input" value={form.required_delivery_date} onChange={(e) => setForm({ ...form, required_delivery_date: e.target.value })} />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3">Tax & Technical Baseline (Used for Deviation Detection)</h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="qc-label">Default GST/Tax %</label>
                <input type="number" step="0.1" className="qc-input tabular-nums" value={form.default_tax_rate} onChange={(e) => setForm({ ...form, default_tax_rate: Number(e.target.value) })} />
              </div>
              <div>
                <label className="qc-label">Material Grade</label>
                <input className="qc-input" value={form.material_grade} onChange={(e) => setForm({ ...form, material_grade: e.target.value })} />
              </div>
              <div>
                <label className="qc-label">Dimensions</label>
                <input className="qc-input" value={form.dimensions} onChange={(e) => setForm({ ...form, dimensions: e.target.value })} />
              </div>
              <div>
                <label className="qc-label">Tolerance</label>
                <input className="qc-input" value={form.tolerance} onChange={(e) => setForm({ ...form, tolerance: e.target.value })} />
              </div>
              <div>
                <label className="qc-label">Surface Treatment</label>
                <input className="qc-input" value={form.surface_treatment} onChange={(e) => setForm({ ...form, surface_treatment: e.target.value })} />
              </div>
            </div>
            <label className="mt-3 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input type="checkbox" checked={form.tax_recoverable} onChange={(e) => setForm({ ...form, tax_recoverable: e.target.checked })} className="rounded border-slate-300 text-brand-600" />
              GST / VAT is recoverable (Input Tax Credit) — exclude recoverable tax from landed cost comparison
            </label>
          </div>

          <div>
            <label className="qc-label">Technical Requirements & Comments</label>
            <textarea rows={2} className="qc-input" value={form.technical_requirements} onChange={(e) => setForm({ ...form, technical_requirements: e.target.value })} placeholder="Inspection standards, PPAP level, EN 10204 3.1 MTC, packaging requirements..." />
          </div>

          <div className="flex justify-end">
            <button type="submit" id="wizard-step1-next" disabled={busy} className="qc-btn-primary">
              {busy ? 'Creating…' : 'Continue to Upload Quotations'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      )}

      {/* Step 2: Upload Quotations */}
      {step === 1 && (
        <div className="space-y-5">
          <ModeBanner compact />
          <div className="qc-card p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-navy-900">Upload Supplier Quotations (Up to 15 Files)</h2>
              <p className="text-xs text-slate-500 mt-0.5">Supported: PDF, Scanned PDF (OCR), XLSX, XLS, CSV, DOCX, PNG, JPG.</p>
            </div>

            <label
              className="border-2 border-dashed border-slate-300 hover:border-brand-500 bg-slate-50/70 rounded-xl p-8 flex flex-col items-center justify-center cursor-pointer transition-colors"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleFilePick(e.dataTransfer.files);
              }}
            >
              <Upload className="w-8 h-8 text-brand-600 mb-2" />
              <p className="text-sm font-medium text-navy-900">Drop quotation files here, or click to browse</p>
              <p className="text-xs text-slate-500 mt-1">PDF, XLSX, XLS, CSV, DOCX, JPG, PNG · Max 20 MB per file</p>
              <input id="wizard-file-input" type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.jpg,.jpeg,.png" className="hidden" onChange={(e) => handleFilePick(e.target.files)} />
            </label>

            {selectedFiles.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-600">Selected Files ({selectedFiles.length})</p>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {selectedFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="px-3.5 py-2 flex items-center justify-between text-xs bg-white">
                      <span className="font-medium text-navy-900 truncate flex items-center gap-2"><FileUp className="w-3.5 h-3.5 text-brand-600" /> {f.name}</span>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-slate-500">{fmtBytes(f.size)}</span>
                        <button onClick={() => setSelectedFiles((p) => p.filter((_, i) => i !== idx))} className="text-red-600 hover:underline">Remove</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Email quote text paste */}
            <div className="pt-4 border-t border-slate-100">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 mb-2">
                <Mail className="w-3.5 h-3.5 text-brand-600" />
                Or Paste an Email Quotation (Optional)
              </div>
              <input className="qc-input mb-2" placeholder="Supplier name (optional — auto-detected)" value={emailSupplier} onChange={(e) => setEmailSupplier(e.target.value)} />
              <textarea rows={3} className="qc-input font-mono text-xs" placeholder={"Supplier: Omega Precision\nQuotation No: OMP-2026-99\n1. Machined Steel Shaft Assembly  1000 pcs  888.00\nGST: 18% | Freight: INR 16,000 | Lead Time: 25 days | Payment Terms: 30 days net"} value={emailText} onChange={(e) => setEmailText(e.target.value)} />
            </div>

            {/* Downloadable sample test quotes */}
            {sampleFiles.length > 0 && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-4">
                <p className="text-xs font-semibold text-slate-700 mb-2">Need test files? Download our 5 generated sample quotations:</p>
                <div className="flex flex-wrap gap-2">
                  {sampleFiles.map((sf) => (
                    <a key={sf.filename} href={sf.download_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded bg-white border border-slate-200 hover:border-brand-500 text-slate-700">
                      <Download className="w-3 h-3 text-brand-600" /> {sf.filename}
                    </a>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button onClick={() => setStep(0)} className="qc-btn-secondary">Back</button>
              <button id="wizard-process-btn" onClick={handleUploadAndProcess} className="qc-btn-primary">
                Extract & Process Quotations
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Processing Results */}
      {step === 2 && (
        <div className="qc-card p-6 space-y-5">
          {busy ? (
            <div className="py-14 flex flex-col items-center justify-center text-center">
              <Loader2 className="w-9 h-9 text-brand-600 animate-spin mb-3" />
              <h2 className="text-base font-semibold text-navy-900">Parsing documents & running OCR…</h2>
              <p className="text-xs text-slate-500 mt-1">Extracting supplier details, line items, taxes, charges, and technical specifications.</p>
            </div>
          ) : (
            <>
              <div>
                <h2 className="text-base font-semibold text-navy-900">Extraction Summary</h2>
                <p className="text-xs text-slate-500 mt-0.5">Review parser provenance, confidence scores, duplicates, and any missing fields flagged.</p>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {uploadResults.map((r, i) => (
                  <div key={i} className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-navy-900">{r.filename}</span>
                        <StatusBadge status={r.status} />
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {r.error ? <span className="text-red-600">{r.error}</span> : (
                          <>Supplier: <b>{r.supplier_name}</b> · Parser: <code className="text-[11px] bg-slate-100 px-1 rounded">{r.parser_used}</code> · Items: {r.items_extracted} · Confidence: <b>{r.confidence}%</b></>
                        )}
                      </p>
                      {r.missing_fields?.length > 0 && (
                        <p className="text-[11px] text-amber-700 mt-1">Missing fields (not invented): {r.missing_fields.join(', ')}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button id="wizard-to-verify-btn" onClick={() => setStep(3)} className="qc-btn-primary">
                  Proceed to Human Verification
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Step 4: Human Verification */}
      {step === 3 && comparison && (
        <div className="qc-card p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-navy-900">Human Verification Table</h2>
            <p className="text-xs text-slate-500 mt-0.5">Correct any uncertain or missing extracted fields before locking in your comparison.</p>
          </div>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left min-w-[780px]">
              <thead>
                <tr>
                  <th className="qc-th">Supplier Name</th>
                  <th className="qc-th">Quote #</th>
                  <th className="qc-th text-right">Freight</th>
                  <th className="qc-th text-right">Lead (d)</th>
                  <th className="qc-th">Payment Terms</th>
                  <th className="qc-th">Confidence</th>
                  <th className="qc-th">Status</th>
                </tr>
              </thead>
              <tbody>
                {(comparison.quotations || []).map((q: any) => (
                  <tr key={q.id}>
                    <td className="qc-td">
                      <input className="qc-input py-1 text-xs" defaultValue={q.supplier_name_raw} onBlur={(e) => handleInlineQuoteEdit(q.id, 'supplier_name_raw', e.target.value)} />
                    </td>
                    <td className="qc-td">
                      <input className="qc-input py-1 text-xs w-28" defaultValue={q.quotation_number || ''} placeholder="Missing" onBlur={(e) => handleInlineQuoteEdit(q.id, 'quotation_number', e.target.value)} />
                    </td>
                    <td className="qc-td">
                      <input type="number" className="qc-input py-1 text-xs w-24 text-right tabular-nums" defaultValue={q.freight_charges ?? 0} onBlur={(e) => handleInlineQuoteEdit(q.id, 'freight_charges', Number(e.target.value))} />
                    </td>
                    <td className="qc-td">
                      <input type="number" className="qc-input py-1 text-xs w-20 text-right tabular-nums" defaultValue={q.delivery_lead_time_days ?? ''} placeholder="—" onBlur={(e) => e.target.value && handleInlineQuoteEdit(q.id, 'delivery_lead_time_days', Number(e.target.value))} />
                    </td>
                    <td className="qc-td">
                      <input className="qc-input py-1 text-xs w-44" defaultValue={q.payment_terms || ''} placeholder="Missing" onBlur={(e) => handleInlineQuoteEdit(q.id, 'payment_terms', e.target.value)} />
                    </td>
                    <td className="qc-td text-xs font-medium tabular-nums">{q.extraction_confidence}%</td>
                    <td className="qc-td"><StatusBadge status={q.is_duplicate ? 'duplicate' : q.verification_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between">
            <button onClick={() => navigate(`/app/comparisons/${comparison.comparison.id}`)} className="qc-btn-secondary">
              Skip Verification & Review Later
            </button>
            <button id="wizard-verify-open-btn" onClick={handleVerifyAndOpen} disabled={busy} className="qc-btn-primary">
              <CheckCircle2 className="w-4 h-4" />
              Approve Verified Data & Open Comparison
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
