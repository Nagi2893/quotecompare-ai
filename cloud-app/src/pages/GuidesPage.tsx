import React, { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Logo } from '../components/LogoAndBadges';
import { useAuth } from '../context/AuthContext';

export const SEO_GUIDES: Record<string, { title: string; metaDesc: string; kicker: string; heading: string; intro: string; sections: { h: string; p: string; bullets?: string[] }[] }> = {
  'landed-cost-with-gst-india': {
    title: 'How to Calculate Landed Cost with GST & ITC in India | QuoteCompare AI',
    metaDesc: 'Step-by-step landed cost formula for Indian manufacturing procurement: ex-tax material price, freight, packaging, tooling, and recoverable GST (ITC) without double-counting.',
    kicker: 'Procurement Guide · India GST',
    heading: 'How to Calculate True Landed Cost with GST & Input Tax Credit',
    intro: 'Comparing supplier quotes on unit price alone hides freight, packaging, tooling charges, and mismatched GST treatments. Use this deterministic formula to compare every bid on an apples-to-apples basis.',
    sections: [
      {
        h: 'The Standard Landed Cost Formula',
        p: 'Total Landed Cost = Material Cost (Ex-Tax) + Freight + Packaging + Insurance + Customs/Duties + Tooling/Other Charges − Discounts + Non-Recoverable Tax.',
      },
      {
        h: 'Avoiding the Two Biggest GST Mistakes',
        p: 'Indian suppliers routinely mix tax-inclusive and tax-exclusive quotes inside the same RFQ.',
        bullets: [
          'Tax-Inclusive Normalization: If a supplier quotes ₹1,014.80 inclusive of 18% GST, divide by 1.18 to extract the ₹860.00 ex-tax base before comparing against tax-exclusive bids.',
          'Recoverable GST (ITC): When your company claims full Input Tax Credit, keep GST visible as cash outlay but exclude it from true landed cost comparison.',
          'Non-Recoverable Tax: For ineligible ITC items or composition dealers, include tax exactly once on the net taxable value.',
        ],
      },
      {
        h: 'Worked Example: 1,000 EN8 Steel Shafts',
        p: 'Supplier A quotes ₹895/pc + ₹18,000 freight + ₹4,500 packing (excl. GST) → ₹9,17,500 landed (ex-ITC). Supplier E quotes ₹1,014.80/pc (incl. 18% GST) + ₹15,000 freight + ₹5,000 packing + ₹35,000 tooling → ₹8,60,000 material + ₹55,000 extras = ₹9,15,000 landed (ex-ITC).',
      },
    ],
  },
  'supplier-quotation-comparison-template': {
    title: 'Supplier Quotation Comparison Excel Template Guide | QuoteCompare AI',
    metaDesc: 'What columns, formulas, and risk flags every manufacturing supplier quotation comparison sheet needs before issuing a purchase order.',
    kicker: 'Template Guide · Excel & RFQ',
    heading: 'What Every Supplier Quotation Comparison Sheet Needs',
    intro: 'A reliable comparison workbook separates commercial totals from technical compliance and flags missing fields instead of filling blanks with guesses.',
    sections: [
      {
        h: 'Essential Commercial Columns',
        p: 'Standardize every supplier quote side-by-side before ranking bidders.',
        bullets: [
          'Quotation number, date, validity days, and currency (with FX rate and conversion date).',
          'Ex-tax unit price, extended material total, freight, packaging, insurance, tooling/setup fees, and volume discounts.',
          'Payment terms (advance vs 30/45/60-day credit), warranty months, MOQ, and commercial exclusions.',
        ],
      },
      {
        h: 'Technical Compliance Parameters',
        p: 'Never award purely on lowest price without verifying drawing revisions and material grades.',
        bullets: [
          'Material grade (e.g., EN8 vs EN9 steel), dimensions, and critical tolerances.',
          'Surface treatment/coating, heat treatment, and required MTC/PPAP certifications.',
          'Missing fields highlighted clearly for buyer follow-up rather than assumed.',
        ],
      },
      {
        h: 'Live Excel Formulas Over Hardcoded Totals',
        p: 'Always export with live =SUM, =MIN, =MAX, and weighted scoring formulas so finance and leadership approvers can audit every figure in seconds.',
      },
    ],
  },
  'manufacturing-rfq-checklist': {
    title: 'Manufacturing RFQ Evaluation Checklist for Indian SMEs | QuoteCompare AI',
    metaDesc: 'A practical 10-point RFQ evaluation checklist for automotive, CNC machining, and industrial equipment buyers comparing 3 to 10 suppliers.',
    kicker: 'Buyer Checklist · Manufacturing',
    heading: 'Manufacturing RFQ Evaluation Checklist (Before You Issue a PO)',
    intro: 'Use this checklist across CNC machining, turned components, castings, forgings, and electrical panels to prevent costly surprises after award.',
    sections: [
      {
        h: 'Commercial & Hidden-Cost Checks',
        p: 'Verify total cash impact and working capital exposure.',
        bullets: [
          'Are freight, unloading, packaging, and one-time tooling charges included?',
          'Did every supplier quote the exact same quantity and unit of measurement (pcs vs kg vs set)?',
          'Are quote validity dates still active through internal approval sign-off?',
          'Compare working capital impact of 50% advance vs 45–60 day credit terms.',
        ],
      },
      {
        h: 'Technical & Quality Risk Checks',
        p: 'Catch specification deviations before production starts.',
        bullets: [
          'Confirm material grade, drawing revision, and tolerance limits match your RFQ baseline.',
          'Check for excluded third-party NDT tests, inspection gauges, or certification fees.',
          'Review warranty duration and past supplier quality/delivery ratings.',
        ],
      },
      {
        h: 'Documented Human Approval',
        p: 'Always keep an audit trail showing who verified extracted quote figures, which evaluation weights were used, and who approved the final supplier award.',
      },
    ],
  },
};

export const GuidesPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { signInWithGoogle, user } = useAuth();
  const guide = SEO_GUIDES[slug || ''] || SEO_GUIDES['landed-cost-with-gst-india'];

  useEffect(() => {
    document.title = guide.title;
    const setAttr = (sel: string, attr: string, val: string) => {
      const el = document.querySelector(sel);
      if (el) el.setAttribute(attr, val);
    };
    const canonicalUrl = `${window.location.origin}/guides/${slug || 'landed-cost-with-gst-india'}`;
    setAttr('meta[name="description"]', 'content', guide.metaDesc);
    setAttr('link[rel="canonical"]', 'href', canonicalUrl);
    setAttr('meta[property="og:url"]', 'content', canonicalUrl);
    setAttr('meta[property="og:title"]', 'content', guide.title);
    setAttr('meta[property="og:description"]', 'content', guide.metaDesc);

    const ldId = 'guide-breadcrumb-ld';
    document.getElementById(ldId)?.remove();
    const script = document.createElement('script');
    script.id = ldId;
    script.type = 'application/ld+json';
    script.text = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'QuoteCompare AI', item: `${window.location.origin}/` },
        { '@type': 'ListItem', position: 2, name: guide.heading, item: canonicalUrl },
      ],
    });
    document.head.appendChild(script);
    return () => { document.getElementById(ldId)?.remove(); };
  }, [guide, slug]);

  const handleStart = async () => {
    if (user) return navigate('/app/dashboard');
    const u = await signInWithGoogle();
    if (u) navigate('/app/dashboard');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/"><Logo size={28} /></Link>
          <button onClick={handleStart} className="qc-btn-primary text-xs">{user ? 'Open Dashboard' : 'Start Free with Google'}</button>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-navy-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to QuoteCompare AI
        </Link>
        <article className="space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-600">{guide.kicker}</p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">{guide.heading}</h1>
            <p className="mt-3 text-base text-slate-600 leading-relaxed">{guide.intro}</p>
          </div>
          {guide.sections.map((s) => (
            <section key={s.h} className="qc-card p-6 space-y-3">
              <h2 className="text-lg font-semibold text-navy-900">{s.h}</h2>
              <p className="text-sm text-slate-700 leading-relaxed">{s.p}</p>
              {s.bullets && (
                <ul className="space-y-2 pt-1">
                  {s.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2.5 text-sm text-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </article>

        <div className="qc-card p-6 bg-navy-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-semibold text-base">Automate this workflow in minutes</h3>
            <p className="text-xs text-slate-300 mt-1">Upload PDF, Excel, Word, or email supplier quotes and download live-formula comparisons.</p>
          </div>
          <button onClick={handleStart} className="qc-btn-primary shrink-0">Try QuoteCompare AI <ArrowRight className="w-4 h-4" /></button>
        </div>

        <nav className="pt-4 border-t border-slate-200 flex flex-wrap gap-4 text-xs">
          {Object.entries(SEO_GUIDES).map(([k, g]) => (
            <Link key={k} to={`/guides/${k}`} className={`font-medium hover:underline ${k === slug ? 'text-brand-700' : 'text-slate-600'}`}>
              {g.kicker} →
            </Link>
          ))}
        </nav>
      </main>
    </div>
  );
};
