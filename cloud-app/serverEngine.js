import crypto from 'crypto';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
// Import pdf-parse inner lib directly to avoid its index.js test-file quirk on cold boot
let pdfParse;
try {
  pdfParse = require('pdf-parse/lib/pdf-parse.js');
} catch {
  pdfParse = require('pdf-parse');
}

export const DEFAULT_FX_TO_INR = {
  INR: 1.0,
  USD: 84.5,
  EUR: 91.8,
  GBP: 107.2,
  JPY: 0.56,
  CNY: 11.75,
  AED: 23.01,
  SGD: 63.4,
};

export const SYSTEM_TEMPLATES = [
  {
    code: 'manufacturing',
    name: 'Automotive & Mechanical Manufacturing',
    description: 'Machined, forged, cast, stamped, and fabricated components.',
    technicalAttributes: ['Material Grade', 'Dimensions', 'Tolerance', 'Surface Treatment', 'Heat Treatment', 'Drawing Revision', 'PPAP Level', 'Certifications'],
    defaultWeights: { landed_cost: 40, technical_compliance: 25, delivery: 15, payment_terms: 10, quality: 10 },
  },
  {
    code: 'electrical_electronics',
    name: 'Electrical & Electronics',
    description: 'PCBs, switchgear, wire harnesses, motors, and control panels.',
    technicalAttributes: ['Voltage Rating', 'Current Rating', 'IP Rating', 'RoHS Compliance', 'UL / CE / BIS Certs'],
    defaultWeights: { landed_cost: 35, technical_compliance: 30, delivery: 15, payment_terms: 10, quality: 10 },
  },
  {
    code: 'construction',
    name: 'Construction & Infrastructure',
    description: 'Civil materials, TMT steel, cement, HVAC, and MEP packages.',
    technicalAttributes: ['Material Grade', 'IS / ASTM Standard', 'Size / Section', 'Site Delivery Scope'],
    defaultWeights: { landed_cost: 45, technical_compliance: 20, delivery: 15, payment_terms: 10, quality: 10 },
  },
  {
    code: 'pharmaceuticals',
    name: 'Pharmaceuticals & Life Sciences',
    description: 'APIs, excipients, cleanroom consumables, and GMP packaging.',
    technicalAttributes: ['IP / BP / USP Grade', 'Purity %', 'WHO-GMP Cert', 'Shelf Life', 'Cold Chain'],
    defaultWeights: { landed_cost: 25, technical_compliance: 35, delivery: 15, payment_terms: 5, quality: 20 },
  },
  {
    code: 'logistics',
    name: 'Logistics & Freight',
    description: 'Domestic trucking, ocean/air freight forwarders, and 3PL bids.',
    technicalAttributes: ['Transit Mode', 'Route Coverage', 'Transit Insurance', 'Tracking SLA'],
    defaultWeights: { landed_cost: 40, technical_compliance: 15, delivery: 25, payment_terms: 10, quality: 10 },
  },
  {
    code: 'it_services',
    name: 'IT Services & Software',
    description: 'SaaS licensing, cloud infrastructure, and AMC contracts.',
    technicalAttributes: ['SLA Uptime', 'SOC2 / ISO 27001', 'Support SLA', 'Deployment Model'],
    defaultWeights: { landed_cost: 30, technical_compliance: 30, delivery: 15, payment_terms: 10, quality: 15 },
  },
  {
    code: 'retail_distribution',
    name: 'Retail & Wholesale Distribution',
    description: 'Private-label goods, FMCG sourcing, and bulk wholesale.',
    technicalAttributes: ['SKU Grade', 'Case Pack', 'Shelf Life', 'FSSAI / Safety Cert'],
    defaultWeights: { landed_cost: 45, technical_compliance: 15, delivery: 15, payment_terms: 15, quality: 10 },
  },
  {
    code: 'general',
    name: 'General Procurement',
    description: 'Flexible cross-industry template for indirect spend and MRO.',
    technicalAttributes: ['Specification', 'Compliance / Standard', 'Certifications'],
    defaultWeights: { landed_cost: 40, technical_compliance: 20, delivery: 15, payment_terms: 15, quality: 10 },
  },
];

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const round4 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;

export function getFxRate(from, to, manualRate) {
  const fc = (from || 'INR').toUpperCase();
  const tc = (to || 'INR').toUpperCase();
  if (fc === tc) return { rate: 1.0, source: 'identity' };
  if (manualRate && Number(manualRate) > 0) return { rate: Number(manualRate), source: 'manual_or_stored_rate' };
  if (DEFAULT_FX_TO_INR[fc] && DEFAULT_FX_TO_INR[tc]) {
    return { rate: Math.round((DEFAULT_FX_TO_INR[fc] / DEFAULT_FX_TO_INR[tc]) * 1e6) / 1e6, source: 'reference_fx_table_offline' };
  }
  return { rate: 1.0, source: 'fallback_unverified_1_to_1' };
}

export function normalizeWeights(w) {
  const def = { landed_cost: 40, technical_compliance: 25, delivery: 15, payment_terms: 10, quality: 10 };
  const merged = {};
  let sum = 0;
  for (const k of Object.keys(def)) {
    const val = Math.max(0, Number(w?.[k] ?? def[k]));
    merged[k] = val;
    sum += val;
  }
  if (sum <= 0) return def;
  const out = {};
  for (const k of Object.keys(def)) out[k] = round2((merged[k] / sum) * 100);
  return out;
}

const normGrade = (s) => String(s || '').toUpperCase().replace(/[\s\-_/]/g, '');

export function checkSpecConflicts(reqSpecs = {}, itemSpecs = {}) {
  const conflicts = [];
  const rg = normGrade(reqSpecs.material_grade);
  const ig = normGrade(itemSpecs.material_grade);
  if (rg && ig && rg !== ig) {
    conflicts.push({
      field: 'material_grade',
      severity: 'critical',
      expected: String(reqSpecs.material_grade),
      actual: String(itemSpecs.material_grade),
      message: `Material grade differs: required ${reqSpecs.material_grade}, quoted ${itemSpecs.material_grade}.`,
    });
  }
  const rt = String(reqSpecs.tolerance || '').replace(/\s+/g, '');
  const it = String(itemSpecs.tolerance || '').replace(/\s+/g, '');
  if (rt && it && rt !== it) {
    const mr = rt.match(/([0-9]+\.?[0-9]*)/);
    const mi = it.match(/([0-9]+\.?[0-9]*)/);
    if (!mr || !mi || parseFloat(mi[1]) > parseFloat(mr[1])) {
      conflicts.push({
        field: 'tolerance',
        severity: 'major',
        expected: String(reqSpecs.tolerance),
        actual: String(itemSpecs.tolerance),
        message: `Quoted tolerance (${itemSpecs.tolerance}) is looser than required (${reqSpecs.tolerance}).`,
      });
    }
  }
  const rs = String(reqSpecs.surface_treatment || '').toLowerCase();
  const is = String(itemSpecs.surface_treatment || '').toLowerCase();
  if (rs && is && !is.includes(rs) && !rs.includes(is)) {
    conflicts.push({
      field: 'surface_treatment',
      severity: 'moderate',
      expected: String(reqSpecs.surface_treatment),
      actual: String(itemSpecs.surface_treatment),
      message: `Surface treatment differs: required '${reqSpecs.surface_treatment}', quoted '${itemSpecs.surface_treatment}'.`,
    });
  }
  return conflicts;
}

export function recalculateAll(comp, quotes, supplierRatings = {}) {
  const baseCurrency = (comp.baseCurrency || 'INR').toUpperCase();
  const taxRecoverable = Boolean(comp.taxRecoverable);
  const defaultTaxRate = Number(comp.defaultTaxRate ?? 18);
  const reqQty = Number(comp.requiredQuantity || 1);
  const reqSpecs = comp.requiredSpecs || {};
  const weights = normalizeWeights(comp.weights);

  const allDiffs = [];
  const active = [];
  let hasUnverified = false;

  const updatedQuotes = quotes.map((q) => {
    const items = Array.isArray(q.items) ? q.items : [];
    const { rate: fx, source: fxSrc } = getFxRate(q.currency || baseCurrency, baseCurrency, q.exchangeRateToBase);
    const qTax = q.taxPercentage !== null && q.taxPercentage !== undefined ? Number(q.taxPercentage) : defaultTaxRate;
    const taxInc = Boolean(q.taxIncludedInPrice);

    let exTaxMat = 0;
    let itemTax = 0;
    let totalQty = 0;
    let missingPrice = false;

    for (const it of items) {
      const qty = Number(it.quantity || 0);
      totalQty += qty;
      if (it.unitPrice === null || it.unitPrice === undefined || it.unitPrice === '') {
        missingPrice = true;
        continue;
      }
      const up = Number(it.unitPrice);
      const gross = round2(qty * up);
      if (taxInc && qTax > 0) {
        const ex = round2(gross / (1 + qTax / 100));
        exTaxMat += ex;
        itemTax += round2(gross - ex);
      } else {
        exTaxMat += gross;
        itemTax += round2(gross * (qTax / 100));
      }
    }

    const freight = round2(q.freightCharges || 0);
    const packaging = round2(q.packagingCharges || 0);
    const insurance = round2(q.insuranceCharges || 0);
    const customs = round2(q.customsDuties || 0);
    const other = round2(q.otherCharges || 0);
    const discount = round2(q.discountAmount || 0);

    const ancTaxable = Math.max(0, freight + packaging + insurance + other - discount);
    const ancTax = taxInc ? 0 : round2(ancTaxable * (qTax / 100));
    const totalTax = round2(itemTax + ancTax);
    const recTax = taxRecoverable ? totalTax : 0;
    const nonRecTax = taxRecoverable ? 0 : totalTax;

    const matBase = round2(exTaxMat * fx);
    const frtBase = round2(freight * fx);
    const pkgBase = round2(packaging * fx);
    const insBase = round2(insurance * fx);
    const cusBase = round2(customs * fx);
    const othBase = round2(other * fx);
    const dscBase = round2(discount * fx);
    const recBase = round2(recTax * fx);
    const nonRecBase = round2(nonRecTax * fx);
    const landedBase = round2(matBase + frtBase + pkgBase + insBase + cusBase + othBase - dscBase + nonRecBase);
    const denom = totalQty > 0 ? totalQty : reqQty;
    const unitLanded = round4(landedBase / denom);
    const unitMatExTax = round4(matBase / denom);

    const qDiffs = [];
    const addDiff = (cat, field, sev, expected, actual, message, ref) => {
      const rec = { quotationId: q.id, supplierName: q.supplierName, category: cat, field, severity: sev, expected, actual, message, sourceRef: ref || q.filename || 'Quotation' };
      qDiffs.push(rec);
      allDiffs.push(rec);
    };

    if (q.verificationStatus !== 'verified' && !q.isDuplicate) hasUnverified = true;
    if (q.isDuplicate) addDiff('integrity', 'duplicate_upload', 'major', 'Unique', 'Duplicate', 'Duplicate SHA-256 file detected.');
    if (!q.quotationNumber) addDiff('missing_data', 'quotationNumber', 'major', 'Specified', 'Missing', 'Quotation number missing.');
    if (q.deliveryLeadTimeDays === null || q.deliveryLeadTimeDays === undefined) addDiff('missing_data', 'deliveryLeadTimeDays', 'major', 'Specified', 'Missing', 'Delivery lead time not stated.');
    if (!q.paymentTerms) addDiff('missing_data', 'paymentTerms', 'major', 'Specified', 'Missing', 'Payment terms not stated.');
    if (q.warrantyMonths === null || q.warrantyMonths === undefined) addDiff('missing_data', 'warrantyMonths', 'moderate', 'Specified', 'Missing', 'Warranty period omitted.');
    if (q.validityDays === null || q.validityDays === undefined) addDiff('missing_data', 'validityDays', 'moderate', 'Specified', 'Missing', 'Quote validity omitted.');
    if (q.exclusions) addDiff('commercial', 'exclusions', 'moderate', 'All-inclusive', String(q.exclusions).slice(0, 90), `Exclusions: ${q.exclusions}`);
    if (other > 0) addDiff('commercial', 'otherCharges', 'moderate', '0', `${q.currency} ${other}`, `Additional / tooling charge of ${q.currency} ${other.toLocaleString('en-IN')}.`);
    if (taxInc) addDiff('commercial', 'taxIncludedInPrice', 'info', 'Exclusive', 'Inclusive', 'Quoted unit prices include tax; normalized to ex-tax without double-counting.');

    const itemSpecs = items[0]?.specifications || {};
    const specConflicts = checkSpecConflicts(reqSpecs, itemSpecs);
    for (const c of specConflicts) addDiff('technical', c.field, c.severity, c.expected, c.actual, c.message, items[0]?.sourceRef || q.filename);

    const hasCrit = specConflicts.some((c) => c.severity === 'critical' || c.severity === 'major');
    const updatedItems = items.map((it) => ({
      ...it,
      matchStatus: it.matchStatus === 'manual_matched' ? 'manual_matched' : hasCrit ? 'spec_mismatch' : 'auto_matched',
    }));

    const result = {
      currency: q.currency || baseCurrency,
      baseCurrency,
      exchangeRateToBase: fx,
      exchangeRateSource: q.exchangeRateSource || fxSrc,
      taxPercentage: qTax,
      taxIncludedInPrice: taxInc,
      taxRecoverable,
      hasMissingPrice: missingPrice,
      materialCostBase: matBase,
      freightBase: frtBase,
      packagingBase: pkgBase,
      insuranceBase: insBase,
      customsBase: cusBase,
      otherChargesBase: othBase,
      discountsBase: dscBase,
      recoverableTaxBase: recBase,
      nonRecoverableTaxBase: nonRecBase,
      totalTaxBase: round2(totalTax * fx),
      totalLandedCostBase: landedBase,
      totalPayableWithTaxBase: round2(landedBase + recBase),
      effectiveUnitLandedCost: unitLanded,
      effectiveUnitMaterialExTax: unitMatExTax,
      highlights: [],
      discrepancies: qDiffs,
    };

    const nextQ = {
      ...q,
      items: updatedItems,
      result,
      deviations: specConflicts,
      complianceStatus: specConflicts.some((c) => c.severity === 'critical')
        ? 'major_deviation'
        : specConflicts.length > 0
        ? 'minor_deviation'
        : 'compliant',
    };
    if (!q.isDuplicate) active.push(nextQ);
    return nextQ;
  });

  // Ranking across active non-duplicate bids
  const landedList = active.filter((q) => q.result.totalLandedCostBase > 0 && !q.result.hasMissingPrice).map((q) => q.result.totalLandedCostBase);
  const minLanded = landedList.length ? Math.min(...landedList) : 0;
  const maxLanded = landedList.length ? Math.max(...landedList) : 0;
  const unitList = active.filter((q) => q.result.effectiveUnitMaterialExTax > 0).map((q) => q.result.effectiveUnitMaterialExTax);
  const minUnit = unitList.length ? Math.min(...unitList) : 0;
  const leadList = active.filter((q) => q.deliveryLeadTimeDays !== null && q.deliveryLeadTimeDays !== undefined).map((q) => Number(q.deliveryLeadTimeDays));
  const minLead = leadList.length ? Math.min(...leadList) : 0;

  for (const q of active) {
    const r = q.result;
    const costScore = r.totalLandedCostBase > 0 && minLanded > 0 && !r.hasMissingPrice ? Math.min(100, round2((minLanded / r.totalLandedCostBase) * 100)) : 0;
    let techScore = 100;
    for (const d of q.deviations) {
      if (d.severity === 'critical') techScore -= 35;
      else if (d.severity === 'major') techScore -= 20;
      else if (d.severity === 'moderate') techScore -= 10;
    }
    techScore = Math.max(10, round2(techScore));
    const lt = q.deliveryLeadTimeDays;
    const deliveryScore = lt !== null && lt !== undefined && minLead > 0 && lt > 0 ? Math.min(100, round2((minLead / lt) * 100)) : lt === 0 ? 100 : 40;
    const cr = q.creditPeriodDays;
    const paymentScore = cr >= 60 ? 100 : cr >= 45 ? 88 : cr >= 30 ? 75 : cr >= 15 ? 55 : cr === 0 ? 30 : 50;
    const qualityScore = Number(supplierRatings[q.supplierName] ?? q.qualityRating ?? 82);

    const totalScore = round2(
      (costScore * weights.landed_cost +
        techScore * weights.technical_compliance +
        deliveryScore * weights.delivery +
        paymentScore * weights.payment_terms +
        qualityScore * weights.quality) / 100
    );

    const pros = [];
    const cons = [];
    const risks = [];
    if (minLanded > 0 && Math.abs(r.totalLandedCostBase - minLanded) < 0.01) { r.highlights.push('lowest_landed_cost'); pros.push('Lowest total landed cost among evaluated bids.'); }
    if (minUnit > 0 && Math.abs(r.effectiveUnitMaterialExTax - minUnit) < 0.01) r.highlights.push('lowest_unit_price');
    if (lt !== null && lt !== undefined && lt === minLead) { r.highlights.push('fastest_delivery'); pros.push(`Fastest delivery (${lt} days).`); }
    if (paymentScore >= 85) { r.highlights.push('best_payment_terms'); pros.push(`Favourable credit terms (${q.paymentTerms}).`); }
    if (q.complianceStatus === 'compliant') pros.push('Fully compliant with specified technical requirements.');
    if (q.deviations.length) r.highlights.push('technical_deviation');
    if (minLanded > 0 && r.totalLandedCostBase > minLanded * 1.04) cons.push(`Landed cost is ${(((r.totalLandedCostBase - minLanded) / minLanded) * 100).toFixed(1)}% above lowest bidder.`);
    if (q.otherCharges > 0) cons.push(`Includes additional charges/tooling fees (${q.currency} ${q.otherCharges}).`);
    for (const d of r.discrepancies) {
      if (d.severity === 'critical' || d.severity === 'major' || d.field === 'exclusions') risks.push(d.message);
    }

    q.score = {
      totalScore,
      costScore,
      technicalScore: techScore,
      deliveryScore,
      paymentScore,
      qualityScore,
      advantages: pros,
      disadvantages: cons,
      risks,
      explanation: `Weighted score ${totalScore.toFixed(1)}/100 (Cost ${costScore.toFixed(0)}, Tech ${techScore.toFixed(0)}, Delivery ${deliveryScore.toFixed(0)}, Payment ${paymentScore.toFixed(0)}, Quality ${qualityScore.toFixed(0)}). ${q.complianceStatus === 'major_deviation' ? 'Major technical deviation — do not award without engineering approval.' : ''}`.trim(),
    };
  }

  active.sort((a, b) => b.score.totalScore - a.score.totalScore);
  active.forEach((q, idx) => { q.score.rankPosition = idx + 1; });

  const top = active[0];
  const lowQ = active.find((q) => q.result.highlights.includes('lowest_landed_cost'));
  const fastQ = active.find((q) => q.result.highlights.includes('fastest_delivery'));
  const deviated = active.filter((q) => q.complianceStatus === 'major_deviation').map((q) => q.supplierName);
  const summaryParts = [];
  if (top) summaryParts.push(`Top-ranked option under current weights is ${top.supplierName} (score ${top.score.totalScore.toFixed(1)}/100).`);
  if (lowQ) summaryParts.push(`${lowQ.supplierName} offers the lowest total landed cost (${baseCurrency} ${lowQ.result.totalLandedCostBase.toLocaleString('en-IN')}).`);
  if (fastQ) summaryParts.push(`${fastQ.supplierName} provides the fastest delivery (${fastQ.deliveryLeadTimeDays} days).`);
  if (deviated.length) summaryParts.push(`Unresolved major technical deviation(s) flagged for: ${deviated.join(', ')}.`);
  if (hasUnverified) summaryParts.push('One or more quotations have unverified fields — verify before awarding a PO.');
  summaryParts.push('Final award remains with the authorised human approver.');

  return {
    quotes: updatedQuotes,
    differences: allDiffs,
    weights,
    lowestLandedCost: minLanded || null,
    highestLandedCost: maxLanded || null,
    potentialSavings: maxLanded && minLanded ? round2(maxLanded - minLanded) : 0,
    hasUnverifiedCriticalFields: hasUnverified,
    recommendedQuotationId: top?.id || null,
    summary: summaryParts.join(' '),
  };
}

export async function parseQuotationBuffer(filename, buffer, mimeType = '') {
  const ext = (filename.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  if (!['.pdf', '.xlsx', '.xls', '.csv', '.docx', '.txt'].includes(ext)) {
    return { error: `Unsupported file type '${ext}'. Supported in cloud mode: PDF, XLSX, XLS, CSV, DOCX, TXT (or paste email text).`, sha256 };
  }
  if (ext === '.pdf' && !buffer.subarray(0, 4).toString().startsWith('%PDF')) {
    return { error: 'Malformed PDF file: missing %PDF header signature.', sha256 };
  }

  let text = '';
  let parser = 'text';
  if (ext === '.pdf') {
    const parsed = await pdfParse(buffer);
    text = parsed.text || '';
    parser = 'pdf-parse';
  } else if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const lines = [];
    for (const s of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, defval: '' });
      for (const r of rows) {
        const clean = r.map((c) => String(c ?? '').trim()).filter(Boolean);
        if (clean.length) lines.push(clean.join(' | '));
      }
    }
    text = lines.join('\n');
    parser = 'xlsx';
  } else if (ext === '.docx') {
    const res = await mammoth.extractRawText({ buffer });
    text = res.value || '';
    parser = 'mammoth';
  } else {
    text = buffer.toString('utf8');
    parser = 'email_text';
  }

  const pick = (patterns) => {
    for (const re of patterns) {
      const m = text.match(re);
      if (m?.[1]) return m[1].trim().replace(/[|;,]+$/, '').trim();
    }
    return null;
  };
  const num = (s) => {
    if (!s) return null;
    const c = String(s).replace(/[₹$€£,\s]/g, '').match(/-?\d+(?:\.\d+)?/);
    return c ? Number(c[0]) : null;
  };

  const sep = '\\s*[:=\\-|][\\s:=\\-|]*';
  const supplierName = pick([new RegExp(`(?:Supplier|Vendor|Company|From)${sep}([^\\n|]{3,70})`, 'i')]) || filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  const quotationNumber = pick([new RegExp(`(?:Quotation\\s*(?:No|Number|#)|Quote\\s*(?:No|Number|#)|Ref\\s*No)${sep}([A-Z0-9][A-Z0-9/\\-_]{3,32})`, 'i')]);
  const quotationDate = pick([new RegExp(`(?:Quotation\\s*Date|Quote\\s*Date|Date)${sep}(\\d{4}-\\d{2}-\\d{2}|\\d{2}[/-]\\d{2}[/-]\\d{4})`, 'i')]);
  const taxPct = num(pick([/(?:GST|IGST|VAT|Tax)\s*(?:@|Rate)?[\s:=\-|]*(\d{1,2}(?:\.\d+)?)\s*%/i, /(\d{1,2}(?:\.\d+)?)\s*%\s*(?:GST|IGST|VAT|Tax)/i]));
  const taxInc = /inclusive\s*of\s*(?:\d+%?\s*)?(?:all\s*)?(?:gst|tax)|incl\.?\s*(?:gst|tax)/i.test(text);
  const freight = num(pick([/(?:freight|shipping|transport)[\s:=\-|]*(?:INR|Rs\.?|₹|USD|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i])) || 0;
  const packaging = num(pick([/(?:pack(?:ag)?ing)[\s:=\-|]*(?:INR|Rs\.?|₹|USD|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i])) || 0;
  const other = num(pick([/(?:tooling|setup|other\s*charges?)[\s:=\-|]*(?:INR|Rs\.?|₹|USD|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i])) || 0;
  const lead = num(pick([new RegExp(`(?:Delivery(?:\\s*Lead\\s*Time)?|Lead\\s*Time)${sep}(?:within\\s*)?(\\d{1,3})\\s*days?`, 'i')]));
  const paymentTerms = pick([new RegExp(`(?:Payment\\s*Terms?)${sep}([^\\n|]{4,80})`, 'i')]);
  const creditDays = paymentTerms ? (/advance/i.test(paymentTerms) ? 0 : num(paymentTerms.match(/(\d{1,3})\s*days?/i)?.[1])) : null;
  const warrantyMonths = num(pick([new RegExp(`(?:Warranty)${sep}(\\d{1,3})\\s*months?`, 'i')]));
  const validityDays = num(pick([new RegExp(`(?:Validity)${sep}(\\d{1,3})\\s*days?`, 'i')]));
  const exclusions = pick([new RegExp(`(?:Exclusions?)${sep}([^\\n]{4,160})`, 'i')]);
  const currency = /\bUSD\b|\$\s*\d/.test(text) && !/\bINR\b|₹/.test(text) ? 'USD' : 'INR';

  const specs = {};
  const grade = pick([/\b(EN[\-\s]?8|EN[\-\s]?9|EN[\-\s]?24|SS[\-\s]?304|SS[\-\s]?316|Fe\s*550D?)\b/i]);
  if (grade) specs.material_grade = grade.replace(/\s+/g, '');
  const tol = pick([/(±\s*\d+\.\d+\s*mm|\+\/-\s*\d+\.\d+\s*mm)/i]);
  if (tol) specs.tolerance = tol.replace('+/-', '±');
  const dims = pick([/([Øø]\s*\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?\s*mm)/i]);
  if (dims) specs.dimensions = dims;
  const surf = pick([new RegExp(`(?:Surface\\s*Treatment|Coating|Finish)${sep}([^\\n|;]{3,45})`, 'i')]);
  if (surf) specs.surface_treatment = surf;

  // Attempt line-item price extraction from text
  let unitPrice = null;
  let qty = 1000;
  const mLine = text.match(/(\d{1,6}(?:,\d{3})*)\s*(?:pcs|nos|units?|kg|set)\s*\|?\s*(?:INR|Rs\.?|₹|USD|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (mLine) {
    qty = num(mLine[1]) || 1000;
    unitPrice = num(mLine[2]);
  }
  const missingCount = [quotationNumber, quotationDate, taxPct, lead, paymentTerms, warrantyMonths, validityDays].filter((v) => v === null || v === undefined).length;

  return {
    sha256,
    extracted: {
      supplierName,
      quotationNumber,
      quotationDate,
      validityDays,
      currency,
      taxPercentage: taxPct,
      taxIncludedInPrice: taxInc,
      freightCharges: freight,
      packagingCharges: packaging,
      insuranceCharges: 0,
      customsDuties: 0,
      otherCharges: other,
      discountAmount: 0,
      deliveryLeadTimeDays: lead,
      paymentTerms,
      creditPeriodDays: creditDays,
      warrantyMonths,
      exclusions,
      extractionConfidence: Math.max(30, 95 - missingCount * 6 - (unitPrice ? 0 : 18)),
      extractionMethod: `${parser}:deterministic_demo`,
      verificationStatus: missingCount > 0 || !unitPrice ? 'flagged' : 'pending',
      filename,
      extractedText: text.slice(0, 18000),
      items: [
        {
          description: supplierName ? `Quoted Line Item — ${filename.replace(/\.[^.]+$/, '')}` : 'Line Item',
          quantity: qty,
          unitOfMeasure: 'pcs',
          unitPrice,
          specifications: specs,
          sourceRef: `${parser} · p.1`,
          matchStatus: 'auto_matched',
        },
      ],
    },
  };
}

export async function buildExcelBuffer(comp, quotes, diffs, preparedBy) {
  const wb = new ExcelJS.Workbook();
  const active = quotes.filter((q) => !q.isDuplicate);
  const ccy = comp.baseCurrency || 'INR';

  const wsSum = wb.addWorksheet('Summary');
  wsSum.columns = [{ width: 28 }, { width: 58 }];
  wsSum.addRow(['QuoteCompare AI — Comparison Summary']).font = { bold: true, size: 14, color: { argb: 'FF0F172A' } };
  wsSum.addRow([]);
  [
    ['Comparison Name', comp.name],
    ['RFQ Number', comp.rfqNumber],
    ['Project', comp.projectName || '—'],
    ['Industry', comp.industryCode || 'manufacturing'],
    ['Required Quantity', `${comp.requiredQuantity || 1} ${comp.unitOfMeasure || 'pcs'}`],
    ['Base Currency', ccy],
    ['Tax Treatment', comp.taxRecoverable ? 'Recoverable (ITC)' : 'Non-Recoverable'],
    ['Prepared By', preparedBy],
    ['Summary', comp.summary || '—'],
  ].forEach(([k, v]) => {
    const r = wsSum.addRow([k, v]);
    r.getCell(1).font = { bold: true };
  });
  const lastRow = 2 + active.length;
  wsSum.addRow([]);
  wsSum.addRow(['Lowest Landed Cost (Formula)', { formula: active.length ? `MIN('Landed Cost Calc'!H3:H${lastRow})` : '0' }]).getCell(2).numFmt = '#,##0.00';
  wsSum.addRow(['Highest Landed Cost (Formula)', { formula: active.length ? `MAX('Landed Cost Calc'!H3:H${lastRow})` : '0' }]).getCell(2).numFmt = '#,##0.00';

  const wsLc = wb.addWorksheet('Landed Cost Calc');
  wsLc.addRow(['Supplier', 'Currency', 'Material Ex-Tax', 'Freight', 'Pkg/Other', 'Discount', 'Non-Rec Tax', 'Total Landed Cost', 'Rec Tax (ITC)', 'Lead Time (d)', 'Score']);
  wsLc.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsLc.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  wsLc.addRow([]);
  active.forEach((q, idx) => {
    const r = idx + 3;
    const res = q.result || {};
    wsLc.addRow([
      q.supplierName,
      q.currency || ccy,
      res.materialCostBase || 0,
      res.freightBase || 0,
      (res.packagingBase || 0) + (res.otherChargesBase || 0) + (res.customsBase || 0) + (res.insuranceBase || 0),
      res.discountsBase || 0,
      res.nonRecoverableTaxBase || 0,
      { formula: `C${r}+D${r}+E${r}-F${r}+G${r}` },
      res.recoverableTaxBase || 0,
      q.deliveryLeadTimeDays ?? 'Missing',
      q.score?.totalScore ?? 0,
    ]);
    for (let c = 3; c <= 9; c++) wsLc.getRow(r).getCell(c).numFmt = '#,##0.00';
  });
  wsLc.columns.forEach((c) => { c.width = 18; });
  wsLc.getColumn(1).width = 34;

  const wsD = wb.addWorksheet('Discrepancies');
  wsD.addRow(['Severity', 'Supplier', 'Category', 'Field', 'Expected', 'Actual', 'Details']);
  wsD.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  wsD.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  diffs.forEach((d) => wsD.addRow([d.severity.toUpperCase(), d.supplierName, d.category, d.field, d.expected, d.actual, d.message]));
  wsD.columns.forEach((c) => { c.width = 22; });
  wsD.getColumn(7).width = 52;

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function buildPdfBuffer(comp, quotes, diffs, preparedBy, reportTitle = 'Supplier Quotation Comparison Report') {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ layout: 'landscape', size: 'A4', margin: 36 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.rect(36, 36, 22, 22).fill('#0F172A');
    doc.rect(41, 41, 5, 12).fill('#FFFFFF');
    doc.rect(48, 44, 6, 9).fill('#2563EB');
    doc.fillColor('#0F172A').fontSize(16).font('Helvetica-Bold').text('QuoteCompare AI', 66, 36);
    doc.fillColor('#475569').fontSize(9).font('Helvetica').text(`${reportTitle}  |  RFQ: ${comp.rfqNumber}  |  Currency: ${comp.baseCurrency}`, 66, 54);
    doc.moveDown(1.5);
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text(comp.name, 36);
    doc.fillColor('#334155').fontSize(9).font('Helvetica').text(comp.summary || '', { width: 760 });
    doc.moveDown(1);

    // Table header
    let y = doc.y;
    const cols = [
      { label: 'Supplier', x: 36, w: 170 },
      { label: 'Quote #', x: 210, w: 85 },
      { label: 'Material Ex-Tax', x: 298, w: 82 },
      { label: 'Freight/Other', x: 382, w: 78 },
      { label: 'Non-Rec Tax', x: 462, w: 70 },
      { label: 'Landed Cost', x: 534, w: 86 },
      { label: 'Lead', x: 622, w: 46 },
      { label: 'Compliance', x: 670, w: 86 },
      { label: 'Rank', x: 758, w: 48 },
    ];
    doc.rect(36, y, 770, 20).fill('#0F172A');
    doc.fillColor('#FFFFFF').fontSize(8).font('Helvetica-Bold');
    cols.forEach((c) => doc.text(c.label, c.x + 4, y + 6, { width: c.w }));
    y += 22;

    doc.font('Helvetica').fontSize(7.8);
    quotes.filter((q) => !q.isDuplicate).forEach((q, idx) => {
      if (idx % 2 === 1) doc.rect(36, y - 2, 770, 18).fill('#F8FAFC');
      doc.fillColor('#0F172A');
      const r = q.result || {};
      const otherSum = (r.freightBase || 0) + (r.packagingBase || 0) + (r.otherChargesBase || 0) + (r.customsBase || 0);
      const vals = [
        q.supplierName,
        q.quotationNumber || '—',
        Number(r.materialCostBase || 0).toLocaleString('en-IN'),
        Number(otherSum).toLocaleString('en-IN'),
        Number(r.nonRecoverableTaxBase || 0).toLocaleString('en-IN'),
        Number(r.totalLandedCostBase || 0).toLocaleString('en-IN'),
        q.deliveryLeadTimeDays != null ? `${q.deliveryLeadTimeDays}d` : '—',
        q.complianceStatus || 'pending',
        q.score ? `#${q.score.rankPosition} (${q.score.totalScore})` : '—',
      ];
      cols.forEach((c, i) => doc.text(vals[i], c.x + 4, y + 2, { width: c.w }));
      y += 18;
    });

    y += 14;
    doc.fillColor('#0F172A').fontSize(10).font('Helvetica-Bold').text('Key Deviations & Missing Information', 36, y);
    y += 16;
    doc.font('Helvetica').fontSize(7.5).fillColor('#334155');
    diffs.slice(0, 10).forEach((d) => {
      if (y > 510) return;
      doc.text(`• [${d.severity.toUpperCase()}] ${d.supplierName}: ${d.message}`, 40, y, { width: 760 });
      y += 12;
    });

    doc.fillColor('#64748B').fontSize(8).text(`Prepared By: ${preparedBy}   |   Approval Status: ${(comp.approvalStatus || 'NOT SUBMITTED').toUpperCase()}   |   Date: ${new Date().toISOString().slice(0, 10)}`, 36, 540);
    doc.end();
  });
}

export function buildSampleSeed(ownerId) {
  const now = new Date().toISOString();
  const comp1 = {
    ownerId,
    name: 'Machined Steel Shaft Assembly — 5-Supplier Evaluation',
    projectName: 'EV Gearbox Drive Train Q1',
    rfqNumber: 'RFQ-2026-0042',
    industryCode: 'manufacturing',
    category: 'Machined Shafts & Turned Parts',
    requiredQuantity: 1000,
    unitOfMeasure: 'pcs',
    baseCurrency: 'INR',
    defaultTaxRate: 18,
    taxRecoverable: true,
    status: 'verification_required',
    approvalStatus: 'not_submitted',
    weights: { landed_cost: 40, technical_compliance: 25, delivery: 15, payment_terms: 10, quality: 10 },
    requiredSpecs: { material_grade: 'EN8', dimensions: 'Ø45×320mm', tolerance: '±0.05 mm', surface_treatment: 'Zinc Plating' },
    isTestData: true,
    createdAt: now,
    updatedAt: now,
  };

  const sampleQuotes = [
    {
      supplierName: 'Apex Precision Engineering Pvt. Ltd.',
      quotationNumber: 'APQ-2026-104',
      quotationDate: '2026-12-17',
      validityDays: 30,
      currency: 'INR',
      taxPercentage: 18,
      taxIncludedInPrice: false,
      freightCharges: 18000,
      packagingCharges: 4500,
      otherCharges: 0,
      discountAmount: 0,
      deliveryLeadTimeDays: 28,
      paymentTerms: '30 days net from delivery',
      creditPeriodDays: 30,
      warrantyMonths: 12,
      moq: 500,
      exclusions: null,
      extractionConfidence: 95,
      extractionMethod: 'pdf-parse:deterministic_demo',
      verificationStatus: 'verified',
      filename: 'SupplierA_Apex_Precision_APQ2026_104.pdf',
      items: [{ description: 'Machined Steel Shaft Assembly — EN8, Ø45×320mm', quantity: 1000, unitOfMeasure: 'pcs', unitPrice: 895, sourceRef: 'p.1 Table · Row 2', specifications: { material_grade: 'EN8', dimensions: 'Ø45×320mm', tolerance: '±0.05 mm', surface_treatment: 'Zinc Plating (8-12 micron)', drawing_revision: 'Rev C' } }],
    },
    {
      supplierName: 'Bharat Machining Works Pvt. Ltd.',
      quotationNumber: 'BMW-2026-219',
      quotationDate: '2026-12-18',
      validityDays: 45,
      currency: 'INR',
      taxPercentage: 18,
      taxIncludedInPrice: false,
      freightCharges: 24000,
      packagingCharges: 6000,
      otherCharges: 0,
      discountAmount: 0,
      deliveryLeadTimeDays: 35,
      paymentTerms: '45 days credit from receipt',
      creditPeriodDays: 45,
      warrantyMonths: 12,
      moq: 500,
      exclusions: null,
      extractionConfidence: 96,
      extractionMethod: 'xlsx:deterministic_demo',
      verificationStatus: 'verified',
      filename: 'SupplierB_Bharat_Machining_BMW2026_219.xlsx',
      items: [{ description: 'Machined Steel Shaft Assembly EN8 Dia 45x320mm', quantity: 1000, unitOfMeasure: 'pcs', unitPrice: 865, sourceRef: 'Sheet Quotation · R9', specifications: { material_grade: 'EN8', dimensions: 'Ø45×320mm', tolerance: '±0.05 mm', surface_treatment: 'Zinc Plating (8-12 micron)', drawing_revision: 'Rev C' } }],
    },
    {
      supplierName: 'Crescent Engineering Solutions',
      quotationNumber: 'CEQ-2026-088',
      quotationDate: '2026-12-19',
      validityDays: 30,
      currency: 'INR',
      taxPercentage: 18,
      taxIncludedInPrice: false,
      freightCharges: 10000,
      packagingCharges: 3500,
      otherCharges: 0,
      discountAmount: 0,
      deliveryLeadTimeDays: 14,
      paymentTerms: '15 days net from invoice',
      creditPeriodDays: 15,
      warrantyMonths: 24,
      moq: 250,
      exclusions: null,
      extractionConfidence: 94,
      extractionMethod: 'mammoth:deterministic_demo',
      verificationStatus: 'verified',
      filename: 'SupplierC_Crescent_Engg_CEQ2026_088.docx',
      items: [{ description: 'Machined Steel Shaft Assembly (EN8, Ø45×320mm)', quantity: 1000, unitOfMeasure: 'pcs', unitPrice: 915, sourceRef: 'DOCX Table 1 · R2', specifications: { material_grade: 'EN8', dimensions: 'Ø45×320mm', tolerance: '±0.03 mm', surface_treatment: 'Black Oxide Finish', drawing_revision: 'Rev C' } }],
    },
    {
      supplierName: 'Deccan Turned Components',
      quotationNumber: 'DTC-2026-305',
      quotationDate: '2026-12-20',
      validityDays: null,
      currency: 'INR',
      taxPercentage: 18,
      taxIncludedInPrice: false,
      freightCharges: 28000,
      packagingCharges: 0,
      otherCharges: 0,
      discountAmount: 0,
      deliveryLeadTimeDays: 30,
      paymentTerms: '50% advance, balance before dispatch',
      creditPeriodDays: 0,
      warrantyMonths: null,
      moq: 1000,
      exclusions: null,
      extractionConfidence: 76,
      extractionMethod: 'ocr_sample:deterministic_demo',
      verificationStatus: 'flagged',
      filename: 'SupplierD_Deccan_Turned_DTC2026_305_scan.pdf',
      items: [{ description: 'Machined Steel Shaft Assembly', quantity: 1000, unitOfMeasure: 'pcs', unitPrice: 840, sourceRef: 'p.1 (OCR)', specifications: { material_grade: 'EN9', dimensions: 'Ø45×320mm', tolerance: '±0.10 mm', surface_treatment: 'Zinc Plating' } }],
    },
    {
      supplierName: 'Everest Industrial Components LLP',
      quotationNumber: 'EIC-2026-412',
      quotationDate: '2026-12-21',
      validityDays: 60,
      currency: 'INR',
      taxPercentage: 18,
      taxIncludedInPrice: true,
      freightCharges: 15000,
      packagingCharges: 5000,
      otherCharges: 35000,
      discountAmount: 0,
      deliveryLeadTimeDays: 42,
      paymentTerms: '60 days credit',
      creditPeriodDays: 60,
      warrantyMonths: 18,
      moq: 500,
      exclusions: 'Third-party NDT testing and custom go/no-go gauges excluded.',
      extractionConfidence: 91,
      extractionMethod: 'pdf-parse:deterministic_demo',
      verificationStatus: 'pending',
      filename: 'SupplierE_Everest_Industrial_EIC2026_412.pdf',
      items: [{ description: 'Shaft Sub-Assembly, CNC Turned, Ø45×320mm', quantity: 1000, unitOfMeasure: 'pcs', unitPrice: 1014.8, sourceRef: 'p.1 Table · R2', specifications: { material_grade: 'EN8', dimensions: 'Ø45×320mm', tolerance: '±0.05 mm', surface_treatment: 'Zinc Plating (8-12 micron)', drawing_revision: 'Rev C' } }],
    },
  ];

  const suppliers = [
    { ownerId, name: 'Apex Precision Engineering Pvt. Ltd.', vendorCode: 'VEND-101', industry: 'manufacturing', location: 'Pune, MH', qualityRating: 92, deliveryRating: 88, contactName: 'Rajesh Kulkarni', contactEmail: 'sales@apex-precision.example', isTestData: true, createdAt: now },
    { ownerId, name: 'Bharat Machining Works Pvt. Ltd.', vendorCode: 'VEND-102', industry: 'manufacturing', location: 'Coimbatore, TN', qualityRating: 89, deliveryRating: 82, contactName: 'Suresh Iyer', contactEmail: 'quotes@bharat-machining.example', isTestData: true, createdAt: now },
    { ownerId, name: 'Crescent Engineering Solutions', vendorCode: 'VEND-103', industry: 'manufacturing', location: 'Ahmedabad, GJ', qualityRating: 86, deliveryRating: 96, contactName: 'Farhan Siddiqui', contactEmail: 'rfq@crescent-engg.example', isTestData: true, createdAt: now },
    { ownerId, name: 'Deccan Turned Components', vendorCode: 'VEND-104', industry: 'manufacturing', location: 'Hyderabad, TS', qualityRating: 72, deliveryRating: 78, contactName: 'Kiran Reddy', contactEmail: 'info@deccan-turned.example', isTestData: true, createdAt: now },
    { ownerId, name: 'Everest Industrial Components LLP', vendorCode: 'VEND-105', industry: 'manufacturing', location: 'Bengaluru, KA', qualityRating: 90, deliveryRating: 74, contactName: 'Meera Joshi', contactEmail: 'bids@everest-ind.example', isTestData: true, createdAt: now },
  ];

  const history = [
    { ownerId, supplierName: 'Apex Precision Engineering Pvt. Ltd.', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'purchase_order', unitPrice: 830, quantity: 500, currency: 'INR', recordedDate: '2026-04-15', sourceRef: 'PO-2026-0118', isTestData: true },
    { ownerId, supplierName: 'Apex Precision Engineering Pvt. Ltd.', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'quotation', unitPrice: 850, quantity: 1000, currency: 'INR', recordedDate: '2026-06-20', sourceRef: 'APQ-2026-052', isTestData: true },
    { ownerId, supplierName: 'Apex Precision Engineering Pvt. Ltd.', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'quotation', unitPrice: 895, quantity: 1000, currency: 'INR', recordedDate: '2026-12-17', sourceRef: 'APQ-2026-104', isTestData: true },
    { ownerId, supplierName: 'Bharat Machining Works Pvt. Ltd.', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'purchase_order', unitPrice: 810, quantity: 600, currency: 'INR', recordedDate: '2026-05-08', sourceRef: 'PO-2026-0155', isTestData: true },
    { ownerId, supplierName: 'Bharat Machining Works Pvt. Ltd.', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'quotation', unitPrice: 865, quantity: 1000, currency: 'INR', recordedDate: '2026-12-18', sourceRef: 'BMW-2026-219', isTestData: true },
    { ownerId, supplierName: 'Crescent Engineering Solutions', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'quotation', unitPrice: 880, quantity: 500, currency: 'INR', recordedDate: '2026-07-04', sourceRef: 'CEQ-2026-041', isTestData: true },
    { ownerId, supplierName: 'Crescent Engineering Solutions', itemKey: 'shaft_en8_45x320', itemDescription: 'Machined Steel Shaft Assembly EN8', recordType: 'quotation', unitPrice: 915, quantity: 1000, currency: 'INR', recordedDate: '2026-12-19', sourceRef: 'CEQ-2026-088', isTestData: true },
  ];

  return { comp1, sampleQuotes, suppliers, history };
}
