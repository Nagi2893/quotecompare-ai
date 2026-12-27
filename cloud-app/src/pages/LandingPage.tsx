import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Check, CheckCircle2, FileSpreadsheet, FileText, Layers, Mail, Scale, Sparkles, Upload } from 'lucide-react';
import { Logo, StatusBadge } from '../components/LogoAndBadges';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { fmtMoney } from '../lib/format';

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, signInWithGoogle, authError, showBrowserLink } = useAuth();
  const [preview, setPreview] = useState<any>(null);
  const [taxRec, setTaxRec] = useState(true);
  const [contact, setContact] = useState({ full_name: '', email: '', company: '', industry: 'Manufacturing', message: '' });
  const [sent, setSent] = useState(false);

  useEffect(() => {
    fetch('/api/v1/public/demo-data').then((r) => r.json()).then(setPreview).catch(() => {});
  }, []);

  const handleOpenWorkspace = async () => {
    if (user) return navigate('/app/dashboard');
    const u = await signInWithGoogle();
    if (u) navigate('/app/dashboard');
  };

  const submitContact = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/public/contact', { method: 'POST', body: JSON.stringify(contact) });
    setSent(true);
  };

  const quotes: any[] = (preview?.quotations || []).filter((q: any) => !q.isDuplicate);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Logo size={30} />
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#preview" className="hover:text-slate-900">Live Preview</a>
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#pricing" className="hover:text-slate-900">Pricing</a>
            <a href="#contact" className="hover:text-slate-900">Book Demo</a>
          </nav>
          <button id="header-cta-btn" onClick={handleOpenWorkspace} className="qc-btn-primary">
            {user ? 'Open Dashboard' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      <section className="pt-16 pb-20 lg:pt-24 px-4 sm:px-6 lg:px-8 bg-slate-50 border-b border-slate-200 text-center">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-navy-900 leading-[1.08]">
            Stop Comparing Supplier Quotations Manually.
          </h1>
          <p className="mt-6 text-lg text-slate-600 max-w-2xl mx-auto">
            Upload multiple supplier quotations in PDF, Excel, Word, or email text. Automatically compare landed costs, detect technical deviations, rank suppliers, and export formula-driven Excel & PDF reports.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <button id="hero-start-btn" onClick={handleOpenWorkspace} className="qc-btn-primary px-6 py-3 text-base">
              {user ? 'Go to Workspace' : 'Start Free with Google'}
              <ArrowRight className="w-4 h-4" />
            </button>
            <a href="#preview" className="qc-btn-secondary px-6 py-3 text-base">Explore Sample Comparison</a>
          </div>
          {authError && <p className="mt-3 text-xs text-red-600">{authError}</p>}
          {showBrowserLink && (
            <div className="mt-3">
              <a href={window.location.href} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-brand-600 underline">
                Open in Browser to Sign In
              </a>
            </div>
          )}
        </div>
      </section>

      {/* Interactive Live Comparison Preview (loads immediately, no login wall) */}
      <section id="preview" className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Interactive Sample Comparison</p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-navy-900">Machined Steel Shaft Assembly (EN8 · 1,000 pcs)</h2>
          </div>
          <label className="inline-flex items-center gap-2 text-sm bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2 cursor-pointer">
            <input type="checkbox" checked={taxRec} onChange={(e) => setTaxRec(e.target.checked)} className="rounded text-brand-600" />
            <span className="font-medium text-slate-700">GST Recoverable (ITC)</span>
          </label>
        </div>

        <div className="qc-card overflow-x-auto">
          <table className="w-full text-left min-w-[820px]">
            <thead>
              <tr>
                <th className="qc-th">Supplier</th>
                <th className="qc-th text-right">Unit Ex-Tax</th>
                <th className="qc-th text-right">Freight / Other</th>
                <th className="qc-th text-right">{taxRec ? 'Landed (Ex-ITC)' : 'Landed (Incl. GST)'}</th>
                <th className="qc-th">Lead Time</th>
                <th className="qc-th">Material / Tol.</th>
                <th className="qc-th">Compliance</th>
                <th className="qc-th text-right">Score</th>
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => {
                const baseLc = Number(q.result?.totalLandedCostBase || 0);
                const shown = taxRec ? baseLc : Math.round(baseLc * 1.18);
                const spec = q.items?.[0]?.specifications || {};
                const extra = (q.result?.freightBase || 0) + (q.result?.packagingBase || 0) + (q.result?.otherChargesBase || 0);
                return (
                  <tr key={q.id} className="hover:bg-slate-50">
                    <td className="qc-td">
                      <p className="font-semibold text-navy-900 text-xs">{q.supplierName}</p>
                      <p className="text-[11px] text-slate-500">{q.filename}</p>
                    </td>
                    <td className="qc-td text-right tabular-nums text-xs">{fmtMoney(q.result?.effectiveUnitMaterialExTax, 'INR', 2)}</td>
                    <td className="qc-td text-right tabular-nums text-xs">{fmtMoney(extra, 'INR', 0)}</td>
                    <td className="qc-td text-right tabular-nums font-bold text-navy-900 text-xs">{fmtMoney(shown, 'INR', 0)}</td>
                    <td className="qc-td text-xs tabular-nums">{q.deliveryLeadTimeDays} days</td>
                    <td className="qc-td text-xs">{spec.material_grade} · {spec.tolerance}</td>
                    <td className="qc-td"><StatusBadge status={q.complianceStatus} /></td>
                    <td className="qc-td text-right font-semibold tabular-nums text-xs">#{q.score?.rankPosition} ({q.score?.totalScore})</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {preview?.comparison?.summary && (
          <p className="mt-3 text-xs text-slate-600">{preview.comparison.summary}</p>
        )}
      </section>

      <section id="features" className="py-16 bg-slate-50 border-y border-slate-200 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { icon: Upload, t: 'Multi-Format Parsing', d: 'Upload PDF, XLSX, XLS, CSV, DOCX, or paste email quotes directly.' },
            { icon: Scale, t: 'Deterministic Landed Cost', d: 'Separates recoverable ITC vs non-recoverable GST and normalizes tax-inclusive rates.' },
            { icon: AlertTriangle, t: 'Spec Deviation Detector', d: 'Flags grade, tolerance, finish, missing warranty, and tooling fee differences.' },
            { icon: FileSpreadsheet, t: 'Live-Formula Exports', d: 'Download 3-sheet Excel workbooks with live =MIN/=MAX/=SUM formulas and branded PDFs.' },
          ].map((f) => (
            <div key={f.t} className="qc-card p-5">
              <f.icon className="w-5 h-5 text-brand-600 mb-3" />
              <h3 className="text-sm font-semibold text-navy-900">{f.t}</h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pricing" className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <h2 className="text-3xl font-bold text-navy-900 text-center">Simple, Transparent Plans</h2>
        <div className="mt-10 grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            { n: 'Free', p: '₹0', s: '/mo', list: ['3 comparisons/month', 'Up to 5 quotes/RFQ', 'PDF summary export'] },
            { n: 'Professional', p: '₹999', s: '/mo', hi: true, list: ['30 comparisons/month', 'Excel formulas + PDF', 'Full landed-cost engine', 'Historical trends'] },
            { n: 'Business', p: '₹2,999', s: '/mo', list: ['100 comparisons/month', 'Team approvals', 'Audit trail', 'Multi-industry templates'] },
            { n: 'Enterprise', p: 'Custom', s: '', list: ['Custom workflows', 'ERP & n8n hooks', 'Dedicated onboarding'] },
          ].map((pl) => (
            <div key={pl.n} className={`qc-card p-6 flex flex-col ${pl.hi ? 'border-brand-600 ring-1 ring-brand-600' : ''}`}>
              <h3 className="text-sm font-semibold text-navy-900">{pl.n}</h3>
              <p className="mt-3 text-3xl font-bold tabular-nums text-navy-900">{pl.p}<span className="text-xs font-normal text-slate-500">{pl.s}</span></p>
              <ul className="mt-5 space-y-2 flex-1">
                {pl.list.map((it) => (
                  <li key={it} className="text-xs text-slate-600 flex items-center gap-2"><Check className="w-3.5 h-3.5 text-brand-600" /> {it}</li>
                ))}
              </ul>
              <button onClick={handleOpenWorkspace} className={`mt-6 w-full ${pl.hi ? 'qc-btn-primary' : 'qc-btn-secondary'}`}>Get Started</button>
            </div>
          ))}
        </div>
      </section>

      <section id="contact" className="py-20 bg-navy-900 text-white px-4 sm:px-6 lg:px-8">
        <div className="max-w-4xl mx-auto grid md:grid-cols-2 gap-10 items-center">
          <div>
            <h2 className="text-3xl font-bold">Book a Product Demo</h2>
            <p className="mt-3 text-sm text-slate-300">Share your procurement requirements and monthly RFQ volume — or sign in with Google to test QuoteCompare AI right now.</p>
          </div>
          <div className="bg-white text-slate-900 rounded-xl p-6">
            {sent ? (
              <div className="py-6 text-center">
                <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto mb-2" />
                <p className="font-semibold text-navy-900">Enquiry Saved</p>
                <p className="text-xs text-slate-600 mt-1">We will reach out shortly.</p>
              </div>
            ) : (
              <form onSubmit={submitContact} className="space-y-3">
                <input required className="qc-input" placeholder="Full Name *" value={contact.full_name} onChange={(e) => setContact({ ...contact, full_name: e.target.value })} />
                <input required type="email" className="qc-input" placeholder="Work Email *" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
                <input className="qc-input" placeholder="Company" value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} />
                <textarea rows={3} className="qc-input" placeholder="Tell us about your quotations..." value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} />
                <button type="submit" className="qc-btn-navy w-full">Submit Enquiry</button>
              </form>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Procurement Guides" className="py-14 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto border-t border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">Procurement Guides</p>
            <h2 className="mt-1 text-2xl font-bold text-navy-900">Practical resources for Indian manufacturing buyers</h2>
          </div>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {[
            { href: '/guides/landed-cost-with-gst-india', t: 'Landed Cost with GST & ITC Formula', d: 'Avoid double-counting GST and normalize tax-inclusive quotes accurately.' },
            { href: '/guides/supplier-quotation-comparison-template', t: 'Supplier Comparison Excel Template Guide', d: 'The exact commercial columns, tech specs, and live formulas every bid needs.' },
            { href: '/guides/manufacturing-rfq-checklist', t: 'Manufacturing RFQ Evaluation Checklist', d: 'Catch EN8/EN9 deviations, hidden tooling fees, and warranty gaps before PO award.' },
          ].map((g) => (
            <a key={g.href} href={g.href} className="qc-card p-5 hover:border-brand-500 transition-colors block">
              <h3 className="text-sm font-semibold text-navy-900">{g.t}</h3>
              <p className="text-xs text-slate-600 mt-1.5">{g.d}</p>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 mt-3">Read guide <ArrowRight className="w-3 h-3" /></span>
            </a>
          ))}
        </div>
      </section>

      <footer className="py-8 px-6 border-t border-slate-200 bg-white text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <Logo size={24} />
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(window.location.origin)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium"
            >
              Share on LinkedIn
            </a>
            <a
              href={`https://wa.me/?text=${encodeURIComponent('Check out QuoteCompare AI — compare supplier quotations & landed costs with GST ITC: ' + window.location.origin)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-medium"
            >
              Share on WhatsApp
            </a>
          </div>
          <span>© {new Date().getFullYear()} QuoteCompare AI</span>
        </div>
      </footer>
    </div>
  );
};
