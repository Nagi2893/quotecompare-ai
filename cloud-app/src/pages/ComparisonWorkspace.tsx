import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileSpreadsheet, FileText, ShieldAlert, Sparkles, Upload } from 'lucide-react';
import { apiRequest, downloadWithAuth } from '../lib/api';
import { fmtMoney, humanize } from '../lib/format';
import { StatusBadge } from '../components/LogoAndBadges';

export const ComparisonWorkspace: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'overview' | 'matrix' | 'diffs' | 'ranking' | 'verify'>('overview');
  const [weights, setWeights] = useState({ landed_cost: 40, technical_compliance: 25, delivery: 15, payment_terms: 10, quality: 10 });
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');

  const notify = (m: string) => { setToast(m); setTimeout(() => setToast(''), 3500); };

  const load = async () => {
    const d = await apiRequest(`/comparisons/${id}`);
    setData(d);
    if (d.comparison?.weights) setWeights(d.comparison.weights);
  };

  useEffect(() => { load(); }, [id]);

  if (!data) return <div className="py-16 text-center text-sm text-slate-500">Loading comparison…</div>;
  const comp = data.comparison;
  const ccy = comp.baseCurrency || 'INR';
  const quotes: any[] = data.quotations || [];
  const active = quotes.filter((q) => !q.isDuplicate);
  const diffs: any[] = data.differences || [];

  const sortedRank = [...active].sort((a, b) => (a.score?.rankPosition ?? 99) - (b.score?.rankPosition ?? 99));
  const lowestLanded = active.find((q) => q.result?.highlights?.includes('lowest_landed_cost'));
  const lowestUnit = active.find((q) => q.result?.highlights?.includes('lowest_unit_price'));
  const fastest = active.find((q) => q.result?.highlights?.includes('fastest_delivery'));
  const bestPay = active.find((q) => q.result?.highlights?.includes('best_payment_terms'));

  const patchComp = async (body: any, msg: string) => {
    setBusy(true);
    try { setData(await apiRequest(`/comparisons/${id}`, { method: 'PATCH', body: JSON.stringify(body) })); notify(msg); }
    finally { setBusy(false); }
  };

  const handleUploadMore = async (fl: FileList | null) => {
    if (!fl?.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      Array.from(fl).forEach((f) => fd.append('files', f));
      const res = await apiRequest(`/comparisons/${id}/upload`, { method: 'POST', body: fd });
      setData(res.detail);
      notify(`Processed ${res.uploadResults.length} file(s).`);
    } finally { setBusy(false); }
  };

  const handleReport = async (type: 'comparison_excel' | 'comparison_pdf') => {
    setBusy(true);
    try {
      await downloadWithAuth(`/comparisons/${id}/reports/${type}`, `QuoteCompare_${comp.rfqNumber}.${type === 'comparison_excel' ? 'xlsx' : 'pdf'}`);
      notify(`Downloaded ${type === 'comparison_excel' ? 'Excel workbook' : 'PDF report'}.`);
    } finally { setBusy(false); }
  };

  const handleApproval = async (action: 'submit' | 'approve' | 'reject') => {
    setBusy(true);
    try {
      setData(await apiRequest(`/comparisons/${id}/approval`, { method: 'POST', body: JSON.stringify({ action, comment, selectedQuotationId: sortedRank[0]?.id }) }));
      setComment('');
      notify(`Approval status updated: ${action}.`);
    } finally { setBusy(false); }
  };

  const chartData = sortedRank.map((q) => ({
    name: q.supplierName.split(' ')[0],
    Total: q.score?.totalScore ?? 0,
    Cost: q.score?.costScore ?? 0,
    Tech: q.score?.technicalScore ?? 0,
    Delivery: q.score?.deliveryScore ?? 0,
  }));

  return (
    <div className="space-y-5">
      {toast && <div className="fixed bottom-5 right-5 z-50 rounded-lg bg-navy-900 text-white px-4 py-2.5 text-sm shadow-elevated flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400" /> {toast}</div>}

      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div>
          <button onClick={() => navigate('/app/comparisons')} className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 mb-1"><ArrowLeft className="w-3.5 h-3.5" /> Back to comparisons</button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-navy-900">{comp.name}</h1>
            <StatusBadge status={comp.status} />
          </div>
          <p className="text-xs text-slate-500 mt-1">RFQ <b>{comp.rfqNumber}</b> · Qty <b>{comp.requiredQuantity} {comp.unitOfMeasure}</b> · {active.length} supplier quotes</p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          <label className="qc-btn-secondary text-xs cursor-pointer whitespace-nowrap"><Upload className="w-3.5 h-3.5" /> Add Quotes<input type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.txt" className="hidden" onChange={(e) => handleUploadMore(e.target.files)} /></label>
          <button onClick={() => handleReport('comparison_excel')} disabled={busy} className="qc-btn-secondary text-xs whitespace-nowrap"><FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" /> Export Excel</button>
          <button onClick={() => handleReport('comparison_pdf')} disabled={busy} className="qc-btn-primary text-xs whitespace-nowrap"><FileText className="w-3.5 h-3.5" /> Export PDF</button>
        </div>
      </div>

      {comp.hasUnverifiedCriticalFields && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" /> One or more quotations contain unverified extracted fields. Verify before awarding a PO.</span>
          <button onClick={async () => { setData(await apiRequest(`/comparisons/${id}/verify-all`, { method: 'POST' })); notify('All quotes verified.'); }} className="qc-btn-secondary py-1 text-xs shrink-0">Verify All</button>
        </div>
      )}

      <div className="border-b border-slate-200 flex gap-1 overflow-x-auto">
        {[
          { k: 'overview', l: 'Overview & Insights' },
          { k: 'matrix', l: 'Side-by-Side Matrix' },
          { k: 'diffs', l: `Discrepancies (${diffs.length})` },
          { k: 'ranking', l: 'Ranking & Approval' },
          { k: 'verify', l: 'Verify & Edit' },
        ].map((t) => (
          <button key={t.k} onClick={() => setTab(t.k as any)} className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 ${tab === t.k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{t.l}</button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { l: 'Top Ranked', v: sortedRank[0]?.score ? `${sortedRank[0].score.totalScore}/100` : '—', s: sortedRank[0]?.supplierName, b: 'border-l-brand-600' },
              { l: 'Lowest Landed', v: lowestLanded ? fmtMoney(lowestLanded.result?.totalLandedCostBase, ccy, 0) : '—', s: lowestLanded?.supplierName, b: 'border-l-emerald-600' },
              { l: 'Lowest Unit Ex-Tax', v: lowestUnit ? fmtMoney(lowestUnit.result?.effectiveUnitMaterialExTax, ccy, 2) : '—', s: lowestUnit?.supplierName, b: 'border-l-sky-600' },
              { l: 'Fastest Delivery', v: fastest?.deliveryLeadTimeDays != null ? `${fastest.deliveryLeadTimeDays} days` : '—', s: fastest?.supplierName, b: 'border-l-indigo-600' },
              { l: 'Best Payment Terms', v: bestPay ? `${bestPay.creditPeriodDays}d credit` : '—', s: bestPay?.supplierName, b: 'border-l-slate-700' },
            ].map((c) => (
              <div key={c.l} className={`qc-card p-4 border-l-4 ${c.b}`}>
                <p className="text-[11px] font-medium text-slate-500">{c.l}</p>
                <p className="mt-1.5 text-lg font-bold text-navy-900 tabular-nums">{c.v}</p>
                <p className="text-xs text-slate-600 truncate mt-0.5">{c.s || '—'}</p>
              </div>
            ))}
          </div>
          <div className="qc-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-navy-900"><Sparkles className="w-4 h-4 text-brand-600" /> Comparison Summary</div>
              <p className="text-sm text-slate-700">{comp.summary}</p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 cursor-pointer shrink-0">
              <input type="checkbox" checked={comp.taxRecoverable} onChange={(e) => patchComp({ taxRecoverable: e.target.checked }, 'Tax rule updated.')} className="rounded text-brand-600" />
              GST Recoverable (ITC)
            </label>
          </div>
        </div>
      )}

      {tab === 'matrix' && (
        <div className="qc-card overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[840px]">
            <thead>
              <tr>
                <th className="qc-th sticky left-0 bg-slate-50 w-48">Parameter</th>
                {quotes.map((q) => <th key={q.id} className="qc-th min-w-[170px] normal-case"><div className="text-xs font-semibold text-navy-900">{q.supplierName}</div><div className="text-[10.5px] text-slate-500 font-normal">{q.quotationNumber || 'No Quote #'}</div></th>)}
              </tr>
            </thead>
            <tbody>
              {[
                { l: 'Unit Material Ex-Tax', f: (q: any) => fmtMoney(q.result?.effectiveUnitMaterialExTax, ccy, 2) },
                { l: 'Total Material Ex-Tax', f: (q: any) => fmtMoney(q.result?.materialCostBase, ccy, 0) },
                { l: 'Freight Charges', f: (q: any) => fmtMoney(q.result?.freightBase, ccy, 0) },
                { l: 'Pkg / Tooling / Other', f: (q: any) => fmtMoney((q.result?.packagingBase || 0) + (q.result?.otherChargesBase || 0), ccy, 0) },
                { l: 'Non-Recoverable Tax', f: (q: any) => fmtMoney(q.result?.nonRecoverableTaxBase, ccy, 0) },
                { l: 'Total Landed Cost', f: (q: any) => <strong>{fmtMoney(q.result?.totalLandedCostBase, ccy, 2)}</strong> },
                { l: 'Delivery Lead Time', f: (q: any) => q.deliveryLeadTimeDays != null ? `${q.deliveryLeadTimeDays} days` : 'Missing' },
                { l: 'Payment Terms', f: (q: any) => q.paymentTerms || 'Missing' },
                { l: 'Warranty', f: (q: any) => q.warrantyMonths != null ? `${q.warrantyMonths} months` : 'Missing' },
                { l: 'Material Grade', f: (q: any) => q.items?.[0]?.specifications?.material_grade || 'Not stated' },
                { l: 'Tolerance', f: (q: any) => q.items?.[0]?.specifications?.tolerance || 'Not stated' },
                { l: 'Compliance', f: (q: any) => <StatusBadge status={q.complianceStatus} /> },
                { l: 'Weighted Rank', f: (q: any) => q.score ? `#${q.score.rankPosition} (${q.score.totalScore})` : 'Duplicate' },
              ].map((row) => (
                <tr key={row.l}>
                  <td className="qc-td font-medium text-slate-600 sticky left-0 bg-white border-r border-slate-100">{row.l}</td>
                  {quotes.map((q) => <td key={q.id} className="qc-td text-xs tabular-nums">{row.f(q)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'diffs' && (
        <div className="qc-card overflow-x-auto">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-amber-600" /><h2 className="text-sm font-semibold text-navy-900">Detected Differences & Missing Information</h2></div>
          <table className="w-full text-left min-w-[720px]">
            <thead><tr><th className="qc-th">Severity</th><th className="qc-th">Supplier</th><th className="qc-th">Field</th><th className="qc-th">Expected</th><th className="qc-th">Actual</th><th className="qc-th">Details</th></tr></thead>
            <tbody>
              {diffs.map((d, i) => (
                <tr key={i}><td className="qc-td"><StatusBadge status={d.severity} /></td><td className="qc-td text-xs font-medium text-navy-900">{d.supplierName}</td><td className="qc-td text-xs">{d.field}</td><td className="qc-td text-xs">{d.expected}</td><td className="qc-td text-xs font-medium">{d.actual}</td><td className="qc-td text-xs text-slate-600">{d.message}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ranking' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="qc-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-navy-900">Scoring Weights</h2>
              {[['landed_cost', 'Landed Cost'], ['technical_compliance', 'Technical'], ['delivery', 'Delivery'], ['payment_terms', 'Payment'], ['quality', 'Quality']].map(([k, lbl]) => (
                <div key={k}><div className="flex justify-between text-xs mb-1"><span>{lbl}</span><span className="font-semibold">{(weights as any)[k]}%</span></div><input type="range" min="0" max="80" value={(weights as any)[k]} onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })} className="w-full accent-brand-600" /></div>
              ))}
              <button onClick={() => patchComp({ weights }, 'Rankings updated.')} disabled={busy} className="qc-btn-primary w-full">Apply Weights</button>
            </div>
            <div className="qc-card p-5 lg:col-span-2 h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} /><Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar isAnimationActive={false} dataKey="Total" fill="#0F172A" radius={[4, 4, 0, 0]} />
                  <Bar isAnimationActive={false} dataKey="Cost" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar isAnimationActive={false} dataKey="Tech" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="qc-card p-5 space-y-3">
            <h2 className="text-sm font-semibold text-navy-900">Human Approval Workflow</h2>
            <p className="text-xs text-slate-500">Current status: <b>{humanize(comp.approvalStatus || comp.status)}</b> {comp.decisionComment ? `— "${comp.decisionComment}"` : ''}</p>
            <input className="qc-input" placeholder="Add approval rationale or comment..." value={comment} onChange={(e) => setComment(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <button onClick={() => handleApproval('submit')} disabled={busy} className="qc-btn-secondary text-xs">Submit for Approval</button>
              <button onClick={() => handleApproval('approve')} disabled={busy} className="qc-btn-primary text-xs bg-emerald-600 hover:bg-emerald-700">Approve Selection</button>
              <button onClick={() => handleApproval('reject')} disabled={busy} className="qc-btn-secondary text-xs text-red-700 border-red-200">Reject</button>
            </div>
          </div>
        </div>
      )}

      {tab === 'verify' && (
        <div className="space-y-4">
          {quotes.map((q) => (
            <div key={q.id} className="qc-card p-5 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div className="lg:col-span-5 flex items-center justify-between">
                <span className="font-semibold text-navy-900 text-sm">{q.supplierName}</span>
                <StatusBadge status={q.isDuplicate ? 'duplicate' : q.verificationStatus} />
              </div>
              <div><label className="qc-label">Freight</label><input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.freightCharges || 0} onBlur={async (e) => { setData(await apiRequest(`/comparisons/${id}/quotations/${q.id}`, { method: 'PATCH', body: JSON.stringify({ freightCharges: Number(e.target.value) }) })); notify('Freight updated & recalculated.'); }} /></div>
              <div><label className="qc-label">Other / Tooling</label><input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.otherCharges || 0} onBlur={async (e) => { setData(await apiRequest(`/comparisons/${id}/quotations/${q.id}`, { method: 'PATCH', body: JSON.stringify({ otherCharges: Number(e.target.value) }) })); notify('Charges updated.'); }} /></div>
              <div><label className="qc-label">Lead Time (Days)</label><input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.deliveryLeadTimeDays ?? ''} onBlur={async (e) => { if (e.target.value !== '') { setData(await apiRequest(`/comparisons/${id}/quotations/${q.id}`, { method: 'PATCH', body: JSON.stringify({ deliveryLeadTimeDays: Number(e.target.value) }) })); notify('Lead time updated.'); } }} /></div>
              <div><label className="qc-label">Warranty (Mo)</label><input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.warrantyMonths ?? ''} onBlur={async (e) => { if (e.target.value !== '') { setData(await apiRequest(`/comparisons/${id}/quotations/${q.id}`, { method: 'PATCH', body: JSON.stringify({ warrantyMonths: Number(e.target.value) }) })); notify('Warranty updated.'); } }} /></div>
              <button onClick={async () => { setData(await apiRequest(`/comparisons/${id}/quotations/${q.id}`, { method: 'PATCH', body: JSON.stringify({ verificationStatus: 'verified' }) })); notify('Quote marked verified.'); }} className="qc-btn-secondary text-xs py-1.5">Mark Verified</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
