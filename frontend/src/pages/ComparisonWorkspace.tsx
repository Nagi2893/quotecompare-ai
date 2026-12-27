import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { fmtBytes, fmtDate, fmtMoney, humanize } from '../lib/format';
import { ModeBanner, StatusBadge } from '../components/Badges';
import { useAuth } from '../context/AuthContext';

type TabKey = 'overview' | 'matrix' | 'landed' | 'diffs' | 'ranking' | 'verify' | 'documents' | 'reports';

const REPORT_TYPES = [
  { key: 'comparison_pdf', title: 'Supplier Comparison Report', format: 'PDF', desc: 'Logo, full landed-cost table, deviations, AI notes, and sign-off block.' },
  { key: 'comparison_excel', title: 'Detailed Comparison Workbook', format: 'Excel (.xlsx)', desc: '7 styled sheets with LIVE formulas (=SUM, =MIN, =IF, weighted scoring).' },
  { key: 'technical_compliance_pdf', title: 'Technical Compliance Report', format: 'PDF', desc: 'Material grades, tolerances, coatings, and engineering deviations.' },
  { key: 'commercial_evaluation_pdf', title: 'Commercial Evaluation Report', format: 'PDF', desc: 'Unit rates, freight, packaging, tax rules, payment terms, and validity.' },
  { key: 'management_summary_pdf', title: 'Management Approval Summary', format: 'PDF', desc: 'Executive decision brief with ranking and authorised approval signatures.' },
  { key: 'cost_saving_pdf', title: 'Cost-Saving Opportunity Report', format: 'PDF', desc: 'Landed-cost spread vs highest bid and commercial negotiation levers.' },
];

export const ComparisonWorkspace: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [tab, setTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string>('');
  const [weights, setWeights] = useState({ landed_cost: 40, technical_compliance: 25, delivery: 15, payment_terms: 10, quality: 10 });
  const [approvalComment, setApprovalComment] = useState('');
  const [selectedAwardId, setSelectedAwardId] = useState('');
  const [rawDocPreview, setRawDocPreview] = useState<any>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3800);
  };

  const loadAll = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [det, rep] = await Promise.all([
        apiRequest(`/comparisons/${id}`),
        apiRequest(`/comparisons/${id}/reports`),
      ]);
      setData(det);
      setReports(rep);
      if (det.comparison?.weights_json) setWeights(det.comparison.weights_json);
      if (det.comparison?.recommended_quotation_id) setSelectedAwardId(det.comparison.recommended_quotation_id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [id]);

  if (loading) return <div className="py-20 text-center text-slate-500 text-sm">Loading comparison workspace…</div>;
  if (!data) return <div className="py-20 text-center text-red-600 text-sm">Comparison not found.</div>;

  const comp = data.comparison;
  const rfq = data.rfq;
  const ccy = comp.base_currency || 'INR';
  const quotes: any[] = data.quotations || [];
  const activeQuotes = quotes.filter((q) => !q.is_duplicate);
  const diffs: any[] = data.differences || [];
  const approval = data.approval;

  const minLanded = Math.min(...activeQuotes.map((q) => q.result?.total_landed_cost_base || Infinity).filter((v) => v > 0));
  const minUnitMat = Math.min(...activeQuotes.map((q) => q.result?.effective_unit_material_ex_tax || Infinity).filter((v) => v > 0));
  const minLead = Math.min(...activeQuotes.map((q) => q.delivery_lead_time_days ?? Infinity));
  const maxCredit = Math.max(...activeQuotes.map((q) => q.credit_period_days ?? -1));

  const lowestLandedQ = activeQuotes.find((q) => Math.abs((q.result?.total_landed_cost_base || 0) - minLanded) < 0.01);
  const lowestUnitQ = activeQuotes.find((q) => Math.abs((q.result?.effective_unit_material_ex_tax || 0) - minUnitMat) < 0.01);
  const fastestQ = activeQuotes.find((q) => q.delivery_lead_time_days === minLead);
  const bestPayQ = activeQuotes.find((q) => q.credit_period_days === maxCredit && maxCredit >= 0);
  const topRankedQ = [...activeQuotes].sort((a, b) => (a.score?.rank_position ?? 99) - (b.score?.rank_position ?? 99))[0];

  const handleToggleTax = async (recoverable: boolean) => {
    setBusy(true);
    try {
      const det = await apiRequest(`/comparisons/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tax_recoverable: recoverable }),
      });
      setData(det);
      notify(`Recalculated with tax marked ${recoverable ? 'Recoverable (ITC)' : 'Non-Recoverable'}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyWeights = async () => {
    setBusy(true);
    try {
      const det = await apiRequest(`/comparisons/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ weights_json: weights }),
      });
      setData(det);
      if (det.comparison?.weights_json) setWeights(det.comparison.weights_json);
      notify('Supplier rankings recalculated using updated weights.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateQuotation = async (qid: string, patch: any) => {
    setBusy(true);
    try {
      const det = await apiRequest(`/comparisons/${id}/quotations/${qid}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setData(det);
      notify('Quotation updated & comparison recalculated.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateItem = async (itemId: string, item: any, patch: any) => {
    setBusy(true);
    try {
      const det = await apiRequest(`/comparisons/${id}/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ description: item.description, ...patch }),
      });
      setData(det);
      notify('Line item updated & recalculated.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAll = async () => {
    setBusy(true);
    try {
      const det = await apiRequest(`/comparisons/${id}/verify-all`, { method: 'POST' });
      setData(det);
      notify('All extracted quotations marked as verified.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproval = async (action: 'submit' | 'approve' | 'reject' | 'return') => {
    setBusy(true);
    try {
      const det = await apiRequest(`/comparisons/${id}/approval`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          selected_quotation_id: selectedAwardId || topRankedQ?.id,
          justification: action === 'submit' ? approvalComment : undefined,
          decision_comment: action !== 'submit' ? approvalComment : undefined,
        }),
      });
      setData(det);
      setApprovalComment('');
      notify(`Workflow action '${action}' recorded in audit log.`);
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateReport = async (reportType: string) => {
    setBusy(true);
    try {
      const rec = await apiRequest(`/comparisons/${id}/reports/${reportType}`, { method: 'POST' });
      setReports((prev) => [rec, ...prev]);
      notify(`Generated ${rec.filename}`);
      window.open(rec.download_url, '_blank');
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDocDownload = async (docId: string) => {
    const res = await apiRequest(`/comparisons/${id}/documents/${docId}/signed-url`);
    window.open(res.download_url, '_blank');
  };

  const handleAddFiles = async (files: FileList | null) => {
    if (!files || !files.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append('files', f));
      const res = await apiRequest(`/comparisons/${id}/upload`, { method: 'POST', body: fd });
      setData(res.detail);
      notify(`Processed ${res.upload_results?.length || 0} file(s).`);
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  };

  const weightSum = Object.values(weights).reduce((a, b) => a + Number(b), 0);

  const costChartData = activeQuotes.map((q) => ({
    name: q.supplier_name_raw.split(' ')[0],
    Material: Math.round(q.result?.material_cost_base || 0),
    Freight: Math.round(q.result?.freight_base || 0),
    Other: Math.round((q.result?.packaging_base || 0) + (q.result?.other_charges_base || 0) + (q.result?.customs_base || 0) + (q.result?.insurance_base || 0)),
    NonRecTax: Math.round(q.result?.non_recoverable_tax_base || 0),
  }));

  const rankChartData = [...activeQuotes]
    .sort((a, b) => (a.score?.rank_position ?? 99) - (b.score?.rank_position ?? 99))
    .map((q) => ({
      name: q.supplier_name_raw.split(' ')[0],
      Total: q.score?.total_score ?? 0,
      Cost: q.score?.cost_score ?? 0,
      Technical: q.score?.technical_score ?? 0,
      Delivery: q.score?.delivery_score ?? 0,
    }));

  const canApprove = ['admin', 'procurement_manager', 'approver'].includes(user?.role || '');

  return (
    <div className="space-y-5">
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg bg-navy-900 text-white px-4 py-2.5 text-sm shadow-elevated flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div>
          <button onClick={() => navigate('/app/comparisons')} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 mb-1.5">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to comparisons
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-navy-900">{comp.name}</h1>
            <StatusBadge status={comp.status} />
            {rfq.is_test_data && <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">TEST DATA</span>}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            RFQ <b>{rfq.rfq_number}</b> · {rfq.project_name || 'No project'} · Qty <b>{rfq.required_quantity} {rfq.unit_of_measure}</b> · {humanize(rfq.industry_code)} · {activeQuotes.length} supplier quotes
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          {comp.has_unverified_critical_fields && (
            <button onClick={handleVerifyAll} disabled={busy} className="qc-btn-secondary text-xs whitespace-nowrap">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Verify All
            </button>
          )}
          <button onClick={() => handleGenerateReport('comparison_excel')} disabled={busy} className="qc-btn-secondary text-xs whitespace-nowrap">
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" /> Export Excel
          </button>
          <button onClick={() => handleGenerateReport('comparison_pdf')} disabled={busy} className="qc-btn-primary text-xs whitespace-nowrap">
            <FileText className="w-3.5 h-3.5" /> Export PDF
          </button>
        </div>
      </div>

      {comp.has_unverified_critical_fields && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span><strong>Verification Required:</strong> One or more quotations contain unverified extracted fields. Review the <em>Verify & Edit</em> tab before issuing a Purchase Order.</span>
        </div>
      )}

      <ModeBanner mode={comp.ai_provider_mode} compact />

      {/* Tabs */}
      <div className="border-b border-slate-200 flex gap-1 overflow-x-auto pb-px">
        {[
          { k: 'overview', label: 'Overview & Insights' },
          { k: 'matrix', label: 'Side-by-Side Matrix' },
          { k: 'landed', label: 'Landed Cost Calc' },
          { k: 'diffs', label: `Discrepancies (${diffs.length})` },
          { k: 'ranking', label: 'Ranking & Approval' },
          { k: 'verify', label: 'Verify & Edit' },
          { k: 'documents', label: 'Documents' },
          { k: 'reports', label: 'Reports & Exports' },
        ].map((t) => (
          <button
            key={t.k}
            id={`tab-${t.k}`}
            onClick={() => setTab(t.k as TabKey)}
            className={`px-3.5 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === t.k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Top Weighted Score', title: topRankedQ?.supplier_name_raw, val: topRankedQ?.score ? `${topRankedQ.score.total_score.toFixed(1)} / 100` : '—', tone: 'border-l-4 border-l-brand-600' },
              { label: 'Lowest Landed Cost', title: lowestLandedQ?.supplier_name_raw, val: lowestLandedQ ? fmtMoney(lowestLandedQ.result?.total_landed_cost_base, ccy, 0) : '—', tone: 'border-l-4 border-l-emerald-600' },
              { label: 'Lowest Unit Price (Ex-Tax)', title: lowestUnitQ?.supplier_name_raw, val: lowestUnitQ ? fmtMoney(lowestUnitQ.result?.effective_unit_material_ex_tax, ccy, 2) : '—', tone: 'border-l-4 border-l-sky-600' },
              { label: 'Fastest Delivery', title: fastestQ?.supplier_name_raw, val: fastestQ?.delivery_lead_time_days != null ? `${fastestQ.delivery_lead_time_days} days` : '—', tone: 'border-l-4 border-l-indigo-600' },
              { label: 'Best Payment Terms', title: bestPayQ?.supplier_name_raw, val: bestPayQ ? `${bestPayQ.credit_period_days}d credit` : '—', tone: 'border-l-4 border-l-slate-700' },
            ].map((c) => (
              <div key={c.label} className={`qc-card p-4 ${c.tone}`}>
                <p className="text-[11px] font-medium text-slate-500">{c.label}</p>
                <p className="mt-1.5 text-lg font-bold text-navy-900 tabular-nums">{c.val}</p>
                <p className="text-xs text-slate-600 truncate mt-0.5">{c.title || '—'}</p>
              </div>
            ))}
          </div>

          <div className="qc-card p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-navy-900 mb-2">
              <Sparkles className="w-4 h-4 text-brand-600" />
              Comparison Intelligence Summary
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{comp.ai_summary || 'Upload quotations to generate insights.'}</p>
            <p className="text-[11px] text-slate-400 mt-3">{data.provider_disclosure}</p>
          </div>

          <div className="qc-card p-5">
            <h3 className="text-sm font-semibold text-navy-900 mb-4">Total Landed-Cost Breakdown ({ccy})</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={costChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${(v / 100000).toFixed(1)}L`} />
                  <Tooltip formatter={(val: any) => fmtMoney(Number(val), ccy, 0)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Material" stackId="a" fill="#0F172A" />
                  <Bar dataKey="Freight" stackId="a" fill="#2563EB" />
                  <Bar dataKey="Other" stackId="a" fill="#64748B" />
                  <Bar dataKey="NonRecTax" name="Non-Rec. Tax" stackId="a" fill="#F59E0B" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SIDE-BY-SIDE MATRIX */}
      {tab === 'matrix' && (
        <div className="qc-card overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[860px]">
            <thead>
              <tr>
                <th className="qc-th sticky left-0 z-10 bg-slate-50 w-52">Parameter</th>
                {quotes.map((q) => (
                  <th key={q.id} className="qc-th min-w-[175px]">
                    <div className="text-navy-900 font-semibold normal-case text-xs">{q.supplier_name_raw}</div>
                    <div className="text-[10.5px] font-normal text-slate-500 normal-case mt-0.5">{q.quotation_number || 'No Quote #'} · {q.currency}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                { section: 'Commercial Comparison' },
                { label: 'Unit Material (Ex-Tax)', render: (q: any) => fmtMoney(q.result?.effective_unit_material_ex_tax, ccy, 2), hl: (q: any) => q.result?.highlights?.includes('lowest_unit_price') ? 'bg-sky-50 font-semibold text-sky-900' : '' },
                { label: 'Total Material (Ex-Tax)', render: (q: any) => fmtMoney(q.result?.material_cost_base, ccy, 0) },
                { label: 'Freight Charges', render: (q: any) => fmtMoney(q.result?.freight_base, ccy, 0) },
                { label: 'Packaging / Tooling / Other', render: (q: any) => fmtMoney((q.result?.packaging_base || 0) + (q.result?.other_charges_base || 0) + (q.result?.insurance_base || 0) + (q.result?.customs_base || 0), ccy, 0) },
                { label: 'Discounts', render: (q: any) => fmtMoney(q.result?.discounts_base, ccy, 0) },
                { label: 'Non-Recoverable Tax', render: (q: any) => fmtMoney(q.result?.non_recoverable_tax_base, ccy, 0) },
                { label: 'Recoverable Tax (ITC)', render: (q: any) => fmtMoney(q.result?.recoverable_tax_base, ccy, 0) },
                { label: 'Total Landed Cost', render: (q: any) => fmtMoney(q.result?.total_landed_cost_base, ccy, 2), hl: (q: any) => q.result?.highlights?.includes('lowest_landed_cost') ? 'bg-emerald-50 font-bold text-emerald-900' : 'font-semibold text-navy-900' },
                { label: 'Effective Unit Landed', render: (q: any) => fmtMoney(q.result?.effective_unit_landed_cost, ccy, 2) },
                { label: 'Delivery Lead Time', render: (q: any) => q.delivery_lead_time_days != null ? `${q.delivery_lead_time_days} days` : 'Missing', hl: (q: any) => q.result?.highlights?.includes('fastest_delivery') ? 'bg-emerald-50 text-emerald-800 font-semibold' : '' },
                { label: 'Payment Terms', render: (q: any) => q.payment_terms || 'Missing', hl: (q: any) => q.result?.highlights?.includes('best_payment_terms') ? 'bg-blue-50 text-brand-700 font-medium' : '' },
                { label: 'Warranty', render: (q: any) => q.warranty_months != null ? `${q.warranty_months} months` : 'Missing', hl: (q: any) => q.warranty_months == null ? 'bg-amber-50 text-amber-800' : '' },
                { label: 'MOQ', render: (q: any) => q.moq ?? '—' },
                { label: 'Exclusions', render: (q: any) => q.exclusions || 'None stated', hl: (q: any) => q.exclusions ? 'bg-amber-50 text-amber-900 text-xs' : 'text-xs text-slate-400' },
                { section: 'Technical Specifications' },
                { label: 'Compliance Status', render: (q: any) => <StatusBadge status={q.technical_evaluation?.compliance_status} /> },
                { label: 'Material Grade', render: (q: any) => q.items?.[0]?.specifications_json?.material_grade || 'Not stated', hl: (q: any) => (q.technical_evaluation?.deviations || []).some((d: any) => d.field === 'material_grade') ? 'bg-red-50 text-red-800 font-semibold' : '' },
                { label: 'Dimensions', render: (q: any) => q.items?.[0]?.specifications_json?.dimensions || 'Not stated' },
                { label: 'Tolerance', render: (q: any) => q.items?.[0]?.specifications_json?.tolerance || 'Not stated', hl: (q: any) => (q.technical_evaluation?.deviations || []).some((d: any) => d.field === 'tolerance') ? 'bg-amber-50 text-amber-900 font-semibold' : '' },
                { label: 'Surface Treatment', render: (q: any) => q.items?.[0]?.specifications_json?.surface_treatment || 'Not stated', hl: (q: any) => (q.technical_evaluation?.deviations || []).some((d: any) => d.field === 'surface_treatment') ? 'bg-amber-50 text-amber-900' : '' },
                { label: 'Drawing Revision', render: (q: any) => q.items?.[0]?.specifications_json?.drawing_revision || 'Not stated' },
                { section: 'Supplier & Extraction Metadata' },
                { label: 'Match Status', render: (q: any) => <StatusBadge status={q.items?.[0]?.match_status || 'unmatched'} /> },
                { label: 'Weighted Rank / Score', render: (q: any) => q.score ? `#${q.score.rank_position} (${q.score.total_score.toFixed(1)})` : 'Duplicate' },
                { label: 'Verification', render: (q: any) => <StatusBadge status={q.is_duplicate ? 'duplicate' : q.verification_status} /> },
                { label: 'Confidence', render: (q: any) => `${q.extraction_confidence}%` },
              ].map((row: any, i) =>
                row.section ? (
                  <tr key={row.section} className="bg-slate-100/80">
                    <td colSpan={quotes.length + 1} className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-600">{row.section}</td>
                  </tr>
                ) : (
                  <tr key={i}>
                    <td className="qc-td font-medium text-slate-600 sticky left-0 bg-white z-10 border-r border-slate-100">{row.label}</td>
                    {quotes.map((q) => (
                      <td key={q.id} className={`qc-td tabular-nums ${row.hl ? row.hl(q) : ''}`}>{row.render(q)}</td>
                    ))}
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: LANDED COST CALCULATOR */}
      {tab === 'landed' && (
        <div className="space-y-5">
          <div className="qc-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-navy-900">Deterministic Landed-Cost Engine</h2>
              <p className="text-xs text-slate-500 mt-0.5">Formula: Material (Ex-Tax) + Freight + Packaging + Insurance + Customs + Other − Discounts + Non-Recoverable Tax</p>
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 cursor-pointer">
                <input type="checkbox" checked={comp.tax_recoverable} onChange={(e) => handleToggleTax(e.target.checked)} className="rounded text-brand-600" />
                GST / Tax Recoverable (ITC)
              </label>
              <button onClick={() => loadAll()} className="qc-btn-secondary text-xs py-1.5"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
            </div>
          </div>

          <div className="qc-card overflow-x-auto">
            <table className="w-full text-left min-w-[920px]">
              <thead>
                <tr>
                  <th className="qc-th">Supplier</th>
                  <th className="qc-th">FX Rate / Date</th>
                  <th className="qc-th">Tax Mode</th>
                  <th className="qc-th text-right">Material Ex-Tax</th>
                  <th className="qc-th text-right">Freight + Pkg</th>
                  <th className="qc-th text-right">Other / Customs</th>
                  <th className="qc-th text-right">Non-Rec. Tax</th>
                  <th className="qc-th text-right">Rec. Tax (ITC)</th>
                  <th className="qc-th text-right">Total Landed</th>
                  <th className="qc-th text-right">Cash Outlay</th>
                </tr>
              </thead>
              <tbody>
                {activeQuotes.map((q) => {
                  const r = q.result || {};
                  const bd = r.breakdown || {};
                  return (
                    <tr key={q.id}>
                      <td className="qc-td font-medium text-navy-900">{q.supplier_name_raw}</td>
                      <td className="qc-td text-xs">
                        <span className="tabular-nums font-medium">{q.currency} → {ccy} ({q.exchange_rate_to_base})</span>
                        <p className="text-[10.5px] text-slate-400">{q.exchange_rate_date || '—'} · {q.exchange_rate_source}</p>
                      </td>
                      <td className="qc-td text-xs">{q.tax_included_in_price ? <span className="text-blue-700 font-medium">Incl. {q.tax_percentage}% (backed out)</span> : `${q.tax_percentage ?? comp.default_tax_rate}% Excl.`}</td>
                      <td className="qc-td text-right tabular-nums">{fmtMoney(r.material_cost_base, ccy, 2)}</td>
                      <td className="qc-td text-right tabular-nums">{fmtMoney((r.freight_base || 0) + (r.packaging_base || 0), ccy, 2)}</td>
                      <td className="qc-td text-right tabular-nums">{fmtMoney((r.other_charges_base || 0) + (r.customs_base || 0) + (r.insurance_base || 0), ccy, 2)}</td>
                      <td className="qc-td text-right tabular-nums text-amber-800">{fmtMoney(r.non_recoverable_tax_base, ccy, 2)}</td>
                      <td className="qc-td text-right tabular-nums text-slate-500">{fmtMoney(r.recoverable_tax_base, ccy, 2)}</td>
                      <td className="qc-td text-right tabular-nums font-bold text-navy-900">{fmtMoney(r.total_landed_cost_base, ccy, 2)}</td>
                      <td className="qc-td text-right tabular-nums text-slate-600">{fmtMoney(bd.total_payable_with_tax_base, ccy, 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: DISCREPANCIES */}
      {tab === 'diffs' && (
        <div className="qc-card overflow-x-auto">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <h2 className="text-sm font-semibold text-navy-900">Detected Differences, Deviations & Missing Information</h2>
          </div>
          <table className="w-full text-left min-w-[820px]">
            <thead>
              <tr>
                <th className="qc-th">Severity</th>
                <th className="qc-th">Supplier</th>
                <th className="qc-th">Category / Field</th>
                <th className="qc-th">Expected / RFQ</th>
                <th className="qc-th">Quoted / Actual</th>
                <th className="qc-th">Details</th>
                <th className="qc-th">Source Ref</th>
              </tr>
            </thead>
            <tbody>
              {diffs.map((d, idx) => (
                <tr key={idx}>
                  <td className="qc-td"><StatusBadge status={d.severity} /></td>
                  <td className="qc-td font-medium text-navy-900 text-xs">{d.supplier_name}</td>
                  <td className="qc-td text-xs"><span className="font-medium">{humanize(d.category)}</span><p className="text-slate-400">{d.field}</p></td>
                  <td className="qc-td text-xs text-slate-600">{d.expected}</td>
                  <td className="qc-td text-xs font-medium text-navy-900">{d.actual}</td>
                  <td className="qc-td text-xs text-slate-600 max-w-xs">{d.message}</td>
                  <td className="qc-td text-[11px] font-mono text-slate-500">{d.source_ref}</td>
                </tr>
              ))}
              {!diffs.length && <tr><td colSpan={7} className="qc-td text-center py-8 text-slate-400">No discrepancies flagged.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: RANKING & APPROVAL */}
      {tab === 'ranking' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="qc-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-navy-900">Evaluation Weights</h2>
                <span className={`text-xs font-semibold tabular-nums ${Math.abs(weightSum - 100) < 0.1 ? 'text-emerald-700' : 'text-amber-700'}`}>Total: {weightSum.toFixed(0)}%</span>
              </div>
              {[
                { k: 'landed_cost', label: 'Landed Cost' },
                { k: 'technical_compliance', label: 'Technical Compliance' },
                { k: 'delivery', label: 'Delivery Performance' },
                { k: 'payment_terms', label: 'Payment Terms' },
                { k: 'quality', label: 'Supplier Quality' },
              ].map((w) => (
                <div key={w.k}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600">{w.label}</span>
                    <span className="font-semibold tabular-nums text-navy-900">{(weights as any)[w.k]}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="80"
                    value={(weights as any)[w.k]}
                    onChange={(e) => setWeights({ ...weights, [w.k]: Number(e.target.value) })}
                    className="w-full accent-brand-600"
                  />
                </div>
              ))}
              <button onClick={handleApplyWeights} disabled={busy} className="qc-btn-primary w-full">Apply Weights & Re-Rank</button>
              <p className="text-[11px] text-slate-400">Weights are automatically normalized to 100% upon calculation.</p>
            </div>

            <div className="qc-card p-5 lg:col-span-2">
              <h2 className="text-sm font-semibold text-navy-900 mb-3">Weighted Supplier Score Breakdown</h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rankChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Total" fill="#0F172A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Cost" fill="#2563EB" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Technical" fill="#10B981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Delivery" fill="#6366F1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Ranked Supplier Cards */}
          <div className="grid md:grid-cols-2 gap-4">
            {[...activeQuotes]
              .sort((a, b) => (a.score?.rank_position ?? 99) - (b.score?.rank_position ?? 99))
              .map((q) => (
                <div key={q.id} className="qc-card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold text-brand-600 uppercase">Rank #{q.score?.rank_position ?? '—'}</span>
                      <h3 className="font-semibold text-navy-900">{q.supplier_name_raw}</h3>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-bold tabular-nums text-navy-900">{q.score?.total_score?.toFixed(1) ?? '—'}</span>
                      <p className="text-[10.5px] text-slate-400">/ 100</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <StatusBadge status={q.technical_evaluation?.compliance_status} />
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
                      Landed: {fmtMoney(q.result?.total_landed_cost_base, ccy, 0)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{q.score?.explanation}</p>
                  <div className="grid sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-100">
                    <div>
                      <p className="font-semibold text-emerald-700 mb-1">Advantages</p>
                      <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                        {(q.commercial_evaluation?.advantages || []).map((a: string, i: number) => <li key={i}>{a}</li>)}
                      </ul>
                    </div>
                    <div>
                      <p className="font-semibold text-amber-700 mb-1">Risks & Cons</p>
                      <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                        {[...(q.commercial_evaluation?.disadvantages || []), ...(q.commercial_evaluation?.risks || [])].slice(0, 3).map((a: string, i: number) => <li key={i}>{a}</li>)}
                      </ul>
                    </div>
                  </div>
                </div>
              ))}
          </div>

          {/* Human Approval Workflow */}
          <div className="qc-card p-6">
            <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-navy-900">Human Approval Workflow</h2>
                <p className="text-xs text-slate-500">QuoteCompare AI never awards business automatically. Final selection requires authorised human approval.</p>
              </div>
              {approval && <StatusBadge status={approval.status} />}
            </div>

            {approval && (
              <div className="mb-4 rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <p><b>Status:</b> {humanize(approval.status)} · <b>Requested by:</b> {approval.requested_by_name || '—'} · <b>Decided by:</b> {approval.decided_by_name || 'Pending'}</p>
                {approval.justification && <p><b>Justification:</b> {approval.justification}</p>}
                {approval.decision_comment && <p><b>Decision Comment:</b> {approval.decision_comment}</p>}
              </div>
            )}

            <div className="grid md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="qc-label">Selected Supplier for Award</label>
                <select className="qc-input" value={selectedAwardId} onChange={(e) => setSelectedAwardId(e.target.value)}>
                  {activeQuotes.map((q) => (
                    <option key={q.id} value={q.id}>#{q.score?.rank_position} {q.supplier_name_raw} ({fmtMoney(q.result?.total_landed_cost_base, ccy, 0)})</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="qc-label">Justification / Approval Comment</label>
                <input className="qc-input" value={approvalComment} onChange={(e) => setApprovalComment(e.target.value)} placeholder="State commercial/technical rationale for award or rejection..." />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2.5">
              <button onClick={() => handleApproval('submit')} disabled={busy} className="qc-btn-secondary">Submit for Approval</button>
              {canApprove && (
                <>
                  <button onClick={() => handleApproval('approve')} disabled={busy} className="qc-btn-primary bg-emerald-600 hover:bg-emerald-700">Approve Selection</button>
                  <button onClick={() => handleApproval('return')} disabled={busy} className="qc-btn-secondary">Return for Review</button>
                  <button onClick={() => handleApproval('reject')} disabled={busy} className="qc-btn-secondary text-red-700 border-red-200 hover:bg-red-50">Reject</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: VERIFY & EDIT */}
      {tab === 'verify' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-slate-600">Edit extracted values directly. Every correction triggers deterministic recalculation and writes an audit trail entry.</p>
            <button onClick={handleVerifyAll} disabled={busy} className="qc-btn-primary text-xs">Mark All Verified</button>
          </div>
          {quotes.map((q) => (
            <div key={q.id} className="qc-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h3 className="font-semibold text-navy-900">{q.supplier_name_raw}</h3>
                  <StatusBadge status={q.is_duplicate ? 'duplicate' : q.verification_status} />
                  <span className="text-[11px] text-slate-400">Confidence: {q.extraction_confidence}% · {q.extraction_method}</span>
                </div>
                {q.verification_status !== 'verified' && !q.is_duplicate && (
                  <button onClick={() => handleUpdateQuotation(q.id, { verification_status: 'verified' })} className="qc-btn-secondary text-xs py-1">Mark Quote Verified</button>
                )}
              </div>

              <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                <div>
                  <label className="qc-label">Quote #</label>
                  <input className="qc-input py-1.5 text-xs" defaultValue={q.quotation_number || ''} onBlur={(e) => e.target.value !== (q.quotation_number || '') && handleUpdateQuotation(q.id, { quotation_number: e.target.value })} />
                </div>
                <div>
                  <label className="qc-label">Freight ({q.currency})</label>
                  <input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.freight_charges ?? 0} onBlur={(e) => Number(e.target.value) !== (q.freight_charges ?? 0) && handleUpdateQuotation(q.id, { freight_charges: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="qc-label">Packaging ({q.currency})</label>
                  <input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.packaging_charges ?? 0} onBlur={(e) => Number(e.target.value) !== (q.packaging_charges ?? 0) && handleUpdateQuotation(q.id, { packaging_charges: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="qc-label">Other / Tooling</label>
                  <input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.other_charges ?? 0} onBlur={(e) => Number(e.target.value) !== (q.other_charges ?? 0) && handleUpdateQuotation(q.id, { other_charges: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="qc-label">Lead Time (Days)</label>
                  <input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.delivery_lead_time_days ?? ''} placeholder="Missing" onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== q.delivery_lead_time_days && handleUpdateQuotation(q.id, { delivery_lead_time_days: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="qc-label">Warranty (Months)</label>
                  <input type="number" className="qc-input py-1.5 text-xs tabular-nums" defaultValue={q.warranty_months ?? ''} placeholder="Missing" onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== q.warranty_months && handleUpdateQuotation(q.id, { warranty_months: Number(e.target.value) })} />
                </div>
              </div>

              {/* Line items editable table */}
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left min-w-[680px]">
                  <thead>
                    <tr>
                      <th className="qc-th">Description</th>
                      <th className="qc-th">Match</th>
                      <th className="qc-th text-right">Qty</th>
                      <th className="qc-th text-right">Unit Price ({q.currency})</th>
                      <th className="qc-th">Material / Tol.</th>
                      <th className="qc-th">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(q.items || []).map((it: any) => (
                      <tr key={it.id}>
                        <td className="qc-td text-xs font-medium text-navy-900">{it.description}</td>
                        <td className="qc-td"><StatusBadge status={it.match_status} /></td>
                        <td className="qc-td text-right">
                          <input type="number" className="qc-input py-1 text-xs w-20 text-right tabular-nums" defaultValue={it.quantity ?? ''} onBlur={(e) => Number(e.target.value) !== it.quantity && handleUpdateItem(it.id, it, { quantity: Number(e.target.value) })} />
                        </td>
                        <td className="qc-td text-right">
                          <input type="number" step="0.01" className="qc-input py-1 text-xs w-24 text-right tabular-nums" defaultValue={it.unit_price ?? ''} onBlur={(e) => Number(e.target.value) !== it.unit_price && handleUpdateItem(it.id, it, { unit_price: Number(e.target.value) })} />
                        </td>
                        <td className="qc-td text-xs text-slate-600">{it.specifications_json?.material_grade || '—'} · {it.specifications_json?.tolerance || '—'}</td>
                        <td className="qc-td text-[11px] font-mono text-slate-500">{it.source_ref || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 7: DOCUMENTS */}
      {tab === 'documents' && (
        <div className="space-y-5">
          <div className="qc-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-navy-900">Source Quotation Documents</h2>
              <p className="text-xs text-slate-500">Original files are stored securely and served via short-lived HMAC-signed URLs.</p>
            </div>
            <label className="qc-btn-primary text-xs cursor-pointer">
              <Upload className="w-3.5 h-3.5" /> Add More Quotes
              <input type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.jpg,.jpeg,.png" className="hidden" onChange={(e) => handleAddFiles(e.target.files)} />
            </label>
          </div>

          <div className="qc-card overflow-x-auto">
            <table className="w-full text-left min-w-[700px]">
              <thead>
                <tr>
                  <th className="qc-th">Supplier</th>
                  <th className="qc-th">Filename</th>
                  <th className="qc-th">Size</th>
                  <th className="qc-th">Status</th>
                  <th className="qc-th">SHA-256 (Prefix)</th>
                  <th className="qc-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {quotes.flatMap((q) => (q.documents || []).map((doc: any) => (
                  <tr key={doc.id}>
                    <td className="qc-td text-xs font-medium text-navy-900">{q.supplier_name_raw}</td>
                    <td className="qc-td text-xs">{doc.original_filename}</td>
                    <td className="qc-td text-xs tabular-nums">{fmtBytes(doc.file_size_bytes)}</td>
                    <td className="qc-td"><StatusBadge status={doc.processing_status} /></td>
                    <td className="qc-td text-[11px] font-mono text-slate-500">{doc.sha256_hash?.slice(0, 12)}…</td>
                    <td className="qc-td text-right space-x-2 whitespace-nowrap">
                      <button onClick={() => setRawDocPreview(doc)} className="text-xs font-medium text-slate-600 hover:underline">View Text</button>
                      <button onClick={() => handleDocDownload(doc.id)} className="text-xs font-medium text-brand-600 hover:underline inline-flex items-center gap-1"><Download className="w-3 h-3" /> Download</button>
                    </td>
                  </tr>
                )))}
                {(data.failed_documents || []).map((fd: any) => (
                  <tr key={fd.id} className="bg-red-50/40">
                    <td className="qc-td text-xs text-red-700">Failed Upload</td>
                    <td className="qc-td text-xs font-medium">{fd.original_filename}</td>
                    <td className="qc-td text-xs">—</td>
                    <td className="qc-td"><StatusBadge status="failed" /></td>
                    <td className="qc-td text-xs text-red-700" colSpan={2}>{fd.error_message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {rawDocPreview && (
            <div className="qc-card p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-navy-900">Extracted Text Preview: {rawDocPreview.original_filename}</h3>
                <button onClick={() => setRawDocPreview(null)} className="text-xs text-slate-500 hover:text-slate-800">Close</button>
              </div>
              <pre className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-[11.5px] font-mono text-slate-700 max-h-64 overflow-auto whitespace-pre-wrap">{rawDocPreview.extracted_text || 'No extracted text available.'}</pre>
            </div>
          )}
        </div>
      )}

      {/* TAB 8: REPORTS & EXPORTS */}
      {tab === 'reports' && (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {REPORT_TYPES.map((rt) => (
              <div key={rt.key} className="qc-card p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">{rt.format}</span>
                    {rt.key === 'comparison_excel' ? <FileSpreadsheet className="w-4 h-4 text-emerald-600" /> : <FileText className="w-4 h-4 text-brand-600" />}
                  </div>
                  <h3 className="text-sm font-semibold text-navy-900">{rt.title}</h3>
                  <p className="text-xs text-slate-500 mt-1">{rt.desc}</p>
                </div>
                <button onClick={() => handleGenerateReport(rt.key)} disabled={busy} className="mt-4 qc-btn-secondary w-full text-xs">
                  <Download className="w-3.5 h-3.5" /> Generate & Download
                </button>
              </div>
            ))}
          </div>

          <div className="qc-card overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-100"><h3 className="text-sm font-semibold text-navy-900">Generated Report History</h3></div>
            <table className="w-full text-left">
              <thead>
                <tr>
                  <th className="qc-th">Report</th>
                  <th className="qc-th">Filename</th>
                  <th className="qc-th">Size</th>
                  <th className="qc-th">Generated</th>
                  <th className="qc-th text-right">Download</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id}>
                    <td className="qc-td text-xs font-medium text-navy-900">{r.label}</td>
                    <td className="qc-td text-xs font-mono text-slate-600">{r.filename}</td>
                    <td className="qc-td text-xs tabular-nums">{fmtBytes(r.file_size_bytes)}</td>
                    <td className="qc-td text-xs text-slate-500">{fmtDate(r.created_at)}</td>
                    <td className="qc-td text-right"><a href={r.download_url} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-600 hover:underline inline-flex items-center gap-1"><Download className="w-3 h-3" /> Download</a></td>
                  </tr>
                ))}
                {!reports.length && <tr><td colSpan={5} className="qc-td text-center py-6 text-slate-400">No reports generated yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
