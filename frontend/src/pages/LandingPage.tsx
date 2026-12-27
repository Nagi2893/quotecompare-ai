import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  Mail,
  Scale,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

const DEMO_PREVIEW_ROWS = [
  { supplier: 'Apex Precision (PDF)', unit: '₹895.00', freight: '₹18,000', landed: '₹9,17,500', lead: '28 d', grade: 'EN8 (±0.05)', terms: '30d Net', status: 'Compliant' },
  { supplier: 'Bharat Machining (XLSX)', unit: '₹865.00', freight: '₹24,000', landed: '₹8,95,000', lead: '35 d', grade: 'EN8 (±0.05)', terms: '45d Credit', status: 'Compliant' },
  { supplier: 'Crescent Engg (DOCX)', unit: '₹915.00', freight: '₹10,000', landed: '₹9,28,500', lead: '14 d', grade: 'EN8 (±0.03)', terms: '15d Net', status: 'Finish Diff' },
  { supplier: 'Deccan Turned (Scan OCR)', unit: '₹840.00', freight: '₹28,000', landed: '₹8,68,000', lead: '30 d', grade: 'EN9 (±0.10)', terms: '50% Adv', status: 'Major Dev.' },
  { supplier: 'Everest Ind. (Alt PDF)', unit: '₹860.00*', freight: '₹15,000 + ₹35k tool', landed: '₹9,15,000', lead: '42 d', grade: 'EN8 (±0.05)', terms: '60d Credit', status: 'Exclusions' },
];

const FAQS = [
  {
    q: 'Does QuoteCompare AI require paid AI API keys to evaluate?',
    a: 'No. Demo and local mode execute real PDF, Excel, Word, CSV, and Tesseract OCR parsing plus deterministic landed-cost math and rule-based matching with zero paid API keys. You can configure OpenAI, Gemini, or Anthropic in environment variables whenever you want live LLM extraction.',
  },
  {
    q: 'How are GST, recoverable taxes, and tax-inclusive quotes handled?',
    a: 'The deterministic Decimal calculation engine separates recoverable tax (e.g., GST with Input Tax Credit) from non-recoverable tax. When a supplier quotes tax-inclusive unit prices, base ex-tax amounts are backed out so GST is never double-counted.',
  },
  {
    q: 'Will the system automatically merge items with different technical specs?',
    a: 'Never. Semantic matching identifies equivalent descriptions, but if material grade, critical dimensions, or tolerances conflict, the item is flagged as a specification mismatch for human engineering review.',
  },
  {
    q: 'Does QuoteCompare AI automatically award purchase orders?',
    a: 'No. Weighted ranking scores and plain-English observations assist buyers, while final supplier selection remains strictly with an authorised human approver inside the approval workflow.',
  },
  {
    q: 'How is our organisation’s quotation data protected?',
    a: 'Every record is scoped to an isolated organisation ID with role-based access control (Admin, Procurement Manager, Purchasing Engineer, Approver, Viewer), HMAC-signed download URLs, SHA-256 duplicate checks, and full audit trails. Uploaded document text is treated strictly as untrusted data.',
  },
];

const INDUSTRIES = [
  { title: 'Automotive & Mechanical', desc: 'Machined shafts, forgings, castings, CNC parts, surface coatings, PPAP & tooling costs.' },
  { title: 'Electrical & Electronics', desc: 'PCBs, switchgear, wire harnesses, IP/RoHS compliance, voltage ratings, and ESD packing.' },
  { title: 'Construction & Infra', desc: 'Civil packages, steel grades, site delivery scope, mobilization times, and defect liability.' },
  { title: 'Pharmaceuticals', desc: 'APIs, pharmacopoeia grades, purity %, WHO-GMP certifications, shelf life, and cold chain.' },
  { title: 'Logistics & Freight', desc: 'Domestic & ocean freight lanes, detention/THC surcharges, transit SLAs, and insurance.' },
  { title: 'IT Services & Software', desc: 'SaaS licensing, onboarding fees, SOC2/ISO 27001 compliance, uptime SLAs, and AMC terms.' },
  { title: 'Retail & Distribution', desc: 'Wholesale SKU unit rates, volume rebates, case packs, MOQs, and replenishment lead times.' },
  { title: 'General Procurement', desc: 'Flexible MRO and indirect corporate spend template configurable per organisation.' },
];

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const { demoLogin } = useAuth();
  const [demoLoading, setDemoLoading] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [taxRecoverablePreview, setTaxRecoverablePreview] = useState(true);

  const [contact, setContact] = useState({ full_name: '', email: '', company: '', industry: 'Automotive & Mechanical', monthly_rfqs: '10–50', message: '' });
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState('');

  const handleTryDemo = async () => {
    setDemoLoading(true);
    try {
      await demoLogin();
      navigate('/app/dashboard');
    } catch {
      navigate('/login');
    } finally {
      setDemoLoading(false);
    }
  };

  const handleContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError('');
    try {
      await apiRequest('/public/contact', { method: 'POST', body: JSON.stringify(contact) });
      setContactSent(true);
    } catch (err: any) {
      setContactError(err.message || 'Could not submit enquiry.');
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <Logo size={30} />
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#how-it-works" className="hover:text-slate-900">How It Works</a>
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#industries" className="hover:text-slate-900">Industries</a>
            <a href="#preview" className="hover:text-slate-900">Interactive Demo</a>
            <a href="#pricing" className="hover:text-slate-900">Pricing</a>
            <a href="#faq" className="hover:text-slate-900">FAQ</a>
          </nav>
          <div className="flex items-center gap-2.5">
            <button onClick={() => navigate('/login')} className="text-sm font-medium text-slate-700 hover:text-slate-900 px-3 py-1.5">
              Sign in
            </button>
            <button id="landing-demo-cta-top" onClick={handleTryDemo} disabled={demoLoading} className="qc-btn-primary">
              {demoLoading ? 'Launching…' : 'Try Free Demo'}
            </button>
          </div>
        </div>
      </header>

      {/* 1. Hero */}
      <section className="pt-16 pb-20 lg:pt-24 lg:pb-24 px-4 sm:px-6 lg:px-8 bg-slate-50 border-b border-slate-200">
        <div className="max-w-5xl mx-auto text-center">
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-navy-900 leading-[1.08]">
            Stop Comparing Supplier Quotations Manually.
          </h1>
          <p className="mt-6 text-lg sm:text-xl text-slate-600 max-w-3xl mx-auto leading-relaxed">
            Upload multiple supplier quotations in PDF, Excel, Word, scanned images, or email text. Automatically extract, compare landed costs, detect technical deviations, and generate approval-ready reports.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
            <button id="landing-try-demo-btn" onClick={handleTryDemo} disabled={demoLoading} className="qc-btn-primary px-6 py-3 text-base shadow-sm">
              {demoLoading ? 'Opening Demo Workspace…' : 'Try Free Demo'}
              <ArrowRight className="w-4 h-4" />
            </button>
            <a href="#contact" className="qc-btn-secondary px-6 py-3 text-base">
              Book a Product Demo
            </a>
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Pre-loaded with 5 realistic fictional supplier quotations for EN8 Machined Steel Shaft Assembly — no credit card or API keys required.
          </p>
        </div>
      </section>

      {/* 2. The Procurement Problem */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="max-w-3xl">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-600">The Procurement Problem</h2>
          <p className="mt-2 text-3xl font-bold tracking-tight text-navy-900">
            Spreadsheet comparisons hide real costs and technical risk.
          </p>
          <p className="mt-3 text-slate-600">
            Suppliers respond in completely different formats, currencies, tax bases, and descriptions. Re-keying figures manually slows down RFQs and introduces costly blind spots.
          </p>
        </div>
        <div className="mt-10 grid md:grid-cols-3 gap-6">
          {[
            { icon: FileText, title: 'Fragmented Formats', desc: 'PDFs, multi-tab Excel workbooks, Word proposals, scanned copies, and email replies all require manual data entry.' },
            { icon: Scale, title: 'Inconsistent Tax & Charges', desc: 'Tax-inclusive prices, separate freight, packaging, tooling charges, and credit periods distort naive unit-price rankings.' },
            { icon: AlertTriangle, title: 'Missed Technical Deviations', desc: 'A lower unit price often masks a different steel grade, looser tolerance, missing warranty, or hidden exclusion clause.' },
          ].map((c) => (
            <div key={c.title} className="qc-card p-6">
              <c.icon className="w-5 h-5 text-brand-600 mb-3" />
              <h3 className="font-semibold text-navy-900">{c.title}</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">{c.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3. How It Works */}
      <section id="how-it-works" className="py-20 bg-slate-50 border-y border-slate-200 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-600">How QuoteCompare AI Works</h2>
            <p className="mt-2 text-3xl font-bold tracking-tight text-navy-900">From raw quotes to approval sign-off in four steps.</p>
          </div>
          <div className="mt-12 grid md:grid-cols-4 gap-6">
            {[
              { step: '01', icon: Upload, title: 'Create RFQ & Upload', desc: 'Define quantity, specs, currency, and upload 10+ quotations or paste email text.' },
              { step: '02', icon: Sparkles, title: 'Extract & OCR', desc: 'Parse PDF, Excel, DOCX, and scanned images via OCR with page-level provenance & confidence.' },
              { step: '03', icon: CheckCircle2, title: 'Verify & Standardise', desc: 'Review missing or uncertain fields in an editable table before finalising evaluations.' },
              { step: '04', icon: BarChart2, title: 'Compare & Export', desc: 'Inspect landed cost, deviations, weighted scores, and export formula-driven Excel & PDF reports.' },
            ].map((s) => (
              <div key={s.step} className="qc-card p-6 relative">
                <span className="text-xs font-mono font-semibold text-brand-600">{s.step}</span>
                <div className="mt-3 mb-2 inline-flex p-2 rounded-lg bg-slate-100 text-navy-900">
                  <s.icon className="w-4 h-4" />
                </div>
                <h3 className="font-semibold text-navy-900">{s.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Features & 5. Supported Formats */}
      <section id="features" className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="grid lg:grid-cols-2 gap-12 items-start">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-600">Built for Procurement Teams</h2>
            <p className="mt-2 text-3xl font-bold tracking-tight text-navy-900">Deterministic accuracy paired with intelligent review.</p>
            <div className="mt-6 grid sm:grid-cols-2 gap-4">
              {[
                'Side-by-side landed-cost matrix',
                'Recoverable vs non-recoverable tax',
                'Tax-inclusive ex-tax normalization',
                'Multi-currency FX with rate date',
                'Spec-safe semantic line matching',
                'Quotation discrepancy detector',
                'Weighted multi-factor scoring',
                'Historical price trend tracking',
                'Role-based approval workflows',
                'Live-formula Excel & PDF reports',
              ].map((feat) => (
                <div key={feat} className="flex items-start gap-2.5 text-sm text-slate-700">
                  <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="qc-card p-6 bg-slate-50/70">
            <h3 className="font-semibold text-navy-900 mb-1">Supported Document Formats</h3>
            <p className="text-sm text-slate-600 mb-5">Ingest quotations in whatever format your suppliers send.</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { icon: FileText, label: 'PDF Quotations', sub: 'pdfplumber + pypdf' },
                { icon: FileSpreadsheet, label: 'Excel (.xlsx / .xls)', sub: 'openpyxl + xlrd' },
                { icon: FileSpreadsheet, label: 'CSV Spreadsheets', sub: 'Structured rows' },
                { icon: FileText, label: 'Word (.docx)', sub: 'python-docx tables' },
                { icon: ImageIcon, label: 'Scanned PDF & Images', sub: 'Tesseract OCR' },
                { icon: Mail, label: 'Email Quote Text', sub: 'Paste or n8n hook' },
              ].map((fmt) => (
                <div key={fmt.label} className="bg-white border border-slate-200 rounded-lg p-3">
                  <fmt.icon className="w-4 h-4 text-brand-600 mb-2" />
                  <p className="text-xs font-semibold text-navy-900">{fmt.label}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{fmt.sub}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 7. Interactive Live Comparison Preview */}
      <section id="preview" className="py-20 bg-slate-50 border-y border-slate-200 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-600">Interactive Preview (Sample Test Data)</h2>
              <p className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-navy-900">
                Machined Steel Shaft Assembly — EN8 · 1,000 pcs
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 text-sm bg-white border border-slate-200 rounded-lg px-3.5 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={taxRecoverablePreview}
                onChange={(e) => setTaxRecoverablePreview(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span className="font-medium text-slate-700">GST Recoverable (ITC)</span>
            </label>
          </div>

          <div className="qc-card overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr>
                  <th className="qc-th">Supplier (Format)</th>
                  <th className="qc-th text-right">Unit Ex-Tax</th>
                  <th className="qc-th">Ancillary Charges</th>
                  <th className="qc-th text-right">{taxRecoverablePreview ? 'Landed (Ex-ITC)' : 'Landed (Incl. 18% GST)'}</th>
                  <th className="qc-th">Lead Time</th>
                  <th className="qc-th">Material / Tol.</th>
                  <th className="qc-th">Payment</th>
                  <th className="qc-th">Compliance</th>
                </tr>
              </thead>
              <tbody>
                {DEMO_PREVIEW_ROWS.map((r) => {
                  const baseVal = Number(r.landed.replace(/[₹,]/g, ''));
                  const shown = taxRecoverablePreview ? baseVal : Math.round(baseVal * 1.18);
                  const isDev = r.status === 'Major Dev.';
                  return (
                    <tr key={r.supplier} className="hover:bg-slate-50/70">
                      <td className="qc-td font-medium text-navy-900">{r.supplier}</td>
                      <td className="qc-td text-right tabular-nums">{r.unit}</td>
                      <td className="qc-td text-xs text-slate-600">{r.freight}</td>
                      <td className="qc-td text-right font-semibold tabular-nums text-navy-900">
                        ₹{shown.toLocaleString('en-IN')}
                      </td>
                      <td className={`qc-td tabular-nums ${r.lead === '14 d' ? 'text-emerald-700 font-medium' : ''}`}>{r.lead}</td>
                      <td className={`qc-td text-xs ${isDev ? 'text-red-700 font-semibold' : ''}`}>{r.grade}</td>
                      <td className="qc-td text-xs">{r.terms}</td>
                      <td className="qc-td">
                        <span className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium border ${
                          r.status === 'Compliant' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : r.status === 'Major Dev.' ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}>
                          {r.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            *Everest Industrial quoted ₹1,014.80/pc inclusive of 18% GST — normalized to ₹860.00 ex-tax without double-counting tax. Deccan Turned offers the lowest price (₹840/pc) but fails EN8 material grade and ±0.05 mm tolerance requirements.
          </p>
        </div>
      </section>

      {/* 6. Industries */}
      <section id="industries" className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="max-w-2xl">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-600">Industry Templates</h2>
          <p className="mt-2 text-3xl font-bold tracking-tight text-navy-900">Extensible configuration across procurement verticals.</p>
        </div>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {INDUSTRIES.map((ind) => (
            <div key={ind.title} className="qc-card p-5">
              <Layers className="w-4 h-4 text-brand-600 mb-2.5" />
              <h3 className="text-sm font-semibold text-navy-900">{ind.title}</h3>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{ind.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 8. Pricing */}
      <section id="pricing" className="py-20 bg-slate-50 border-y border-slate-200 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-brand-600">Pricing (Proposed Launch Plans)</h2>
            <p className="mt-2 text-3xl font-bold tracking-tight text-navy-900">Transparent plans built to scale with your RFQ volume.</p>
            <p className="mt-2 text-xs text-slate-500">All plan limits are configurable. Live billing remains disabled until Razorpay/Stripe credentials are connected.</p>
          </div>
          <div className="mt-12 grid md:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              { name: 'Free', price: '₹0', sub: '/month', items: ['3 comparisons / month', 'Up to 5 quotes per RFQ', 'Basic comparison PDF', 'Deterministic extraction'] },
              { name: 'Professional', price: '₹999', sub: '/month', highlight: true, items: ['30 comparisons / month', 'Excel (live formulas) & PDF', 'Advanced landed-cost engine', 'Historical price tracking'] },
              { name: 'Business', price: '₹2,999', sub: '/month', items: ['100 comparisons / month', 'Multi-user team access & RBAC', 'Full price intelligence', 'Approval workflows & audit logs'] },
              { name: 'Enterprise', price: 'Custom', sub: '', items: ['Organisation-wide access', 'Custom industry templates', 'ERP & n8n integration', 'Dedicated security & SLA'] },
            ].map((plan) => (
              <div key={plan.name} className={`qc-card p-6 flex flex-col ${plan.highlight ? 'border-brand-600 ring-1 ring-brand-600' : ''}`}>
                <h3 className="text-sm font-semibold text-navy-900">{plan.name}</h3>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-bold text-navy-900 tabular-nums">{plan.price}</span>
                  <span className="text-xs text-slate-500">{plan.sub}</span>
                </div>
                <ul className="mt-5 space-y-2.5 flex-1">
                  {plan.items.map((it) => (
                    <li key={it} className="flex items-start gap-2 text-xs text-slate-600">
                      <Check className="w-3.5 h-3.5 text-brand-600 mt-0.5 shrink-0" />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={() => (plan.name === 'Enterprise' ? (window.location.hash = '#contact') : navigate('/register'))}
                  className={`mt-6 w-full ${plan.highlight ? 'qc-btn-primary' : 'qc-btn-secondary'}`}
                >
                  {plan.name === 'Enterprise' ? 'Contact Sales' : 'Get Started'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 9. FAQ */}
      <section id="faq" className="py-20 px-4 sm:px-6 lg:px-8 max-w-3xl mx-auto">
        <h2 className="text-3xl font-bold tracking-tight text-navy-900 text-center mb-10">Frequently Asked Questions</h2>
        <div className="space-y-3">
          {FAQS.map((f, idx) => (
            <div key={f.q} className="qc-card overflow-hidden">
              <button
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full px-5 py-4 flex items-center justify-between text-left font-medium text-sm text-navy-900 hover:bg-slate-50"
              >
                <span>{f.q}</span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === idx && <div className="px-5 pb-4 text-sm text-slate-600 leading-relaxed">{f.a}</div>}
            </div>
          ))}
        </div>
      </section>

      {/* 10. Contact & Enquiry */}
      <section id="contact" className="py-20 bg-navy-900 text-white px-4 sm:px-6 lg:px-8">
        <div className="max-w-5xl mx-auto grid md:grid-cols-2 gap-12 items-start">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Book a Product Demo</h2>
            <p className="mt-3 text-slate-300 text-sm leading-relaxed">
              Evaluating QuoteCompare AI for your purchasing team? Submit your details and we’ll save your enquiry for our product team, or jump straight into the live demo environment.
            </p>
            <div className="mt-6 space-y-3 text-sm text-slate-300">
              <div className="flex items-center gap-2.5"><ShieldCheck className="w-4 h-4 text-blue-400" /> Organisation-isolated data & RBAC</div>
              <div className="flex items-center gap-2.5"><Clock className="w-4 h-4 text-blue-400" /> Works offline in Demo Mode without API keys</div>
            </div>
            <button onClick={handleTryDemo} className="mt-7 qc-btn-primary">
              Launch Interactive Demo
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-white text-slate-900 rounded-xl p-6 shadow-elevated">
            {contactSent ? (
              <div className="py-8 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
                <h3 className="font-semibold text-navy-900">Enquiry Saved</h3>
                <p className="text-sm text-slate-600 mt-1">Thank you for contacting QuoteCompare AI. Your request has been stored in our database.</p>
              </div>
            ) : (
              <form onSubmit={handleContact} className="space-y-3.5">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="qc-label">Full Name *</label>
                    <input required className="qc-input" value={contact.full_name} onChange={(e) => setContact({ ...contact, full_name: e.target.value })} placeholder="Priya Sharma" />
                  </div>
                  <div>
                    <label className="qc-label">Work Email *</label>
                    <input required type="email" className="qc-input" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} placeholder="priya@company.com" />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="qc-label">Company</label>
                    <input className="qc-input" value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} placeholder="Company Pvt. Ltd." />
                  </div>
                  <div>
                    <label className="qc-label">Industry</label>
                    <input className="qc-input" value={contact.industry} onChange={(e) => setContact({ ...contact, industry: e.target.value })} />
                  </div>
                </div>
                <div>
                  <label className="qc-label">Message / Requirements</label>
                  <textarea rows={3} className="qc-input" value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} placeholder="Tell us about your quotation formats and monthly RFQ volume..." />
                </div>
                {contactError && <p className="text-xs text-red-600">{contactError}</p>}
                <button type="submit" className="qc-btn-navy w-full">Submit Enquiry</button>
              </form>
            )}
          </div>
        </div>
      </section>

      <footer className="py-8 px-4 sm:px-6 lg:px-8 border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <Logo size={24} />
          <p>Transform Multiple Supplier Quotations into One Intelligent Comparison.</p>
          <p>© {new Date().getFullYear()} QuoteCompare AI</p>
        </div>
      </footer>
    </div>
  );
};
