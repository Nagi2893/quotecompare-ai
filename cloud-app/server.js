import express from 'express';
import cors from 'cors';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  SYSTEM_TEMPLATES,
  recalculateAll,
  parseQuotationBuffer,
  buildExcelBuffer,
  buildPdfBuffer,
  buildSampleSeed,
} from './serverEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const firebaseConfig = JSON.parse(fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8'));

if (!getApps().length) {
  initializeApp({ projectId: firebaseConfig.projectId });
}
const adminAuth = getAuth();
const db = getFirestore(getApps()[0], firebaseConfig.firestoreDatabaseId);

const app = express();
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use(cors());
app.use(express.json({ limit: '5mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 15 },
});

async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token) return res.status(401).json({ detail: 'Please sign in with Google to continue.' });
    const decoded = await adminAuth.verifyIdToken(token);
    req.uid = decoded.uid;
    req.userEmail = decoded.email || '';
    req.userName = decoded.name || decoded.email || 'User';
    return next();
  } catch (err) {
    return res.status(401).json({ detail: 'Invalid or expired sign-in session.' });
  }
}

async function logAudit(ownerId, actorEmail, action, entityType, entityId, details = {}) {
  try {
    await db.collection('auditLogs').add({
      ownerId,
      actorEmail,
      action,
      entityType,
      entityId: String(entityId || ''),
      details,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // Non-blocking audit write
  }
}

async function getSupplierRatingsMap(ownerId) {
  const snap = await db.collection('suppliers').where('ownerId', '==', ownerId).get();
  const map = {};
  snap.forEach((doc) => {
    const d = doc.data();
    map[d.name] = d.qualityRating ?? 82;
  });
  return map;
}

async function recalcAndPersist(compRef, ownerId) {
  const compSnap = await compRef.get();
  if (!compSnap.exists) return null;
  const comp = { id: compSnap.id, ...compSnap.data() };
  if (comp.ownerId !== ownerId) return null;

  const qSnap = await db.collection('quotations').where('ownerId', '==', ownerId).where('comparisonId', '==', comp.id).get();
  const quotes = qSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const ratings = await getSupplierRatingsMap(ownerId);
  const out = recalculateAll(comp, quotes, ratings);

  const batch = db.batch();
  for (const q of out.quotes) {
    const { id, ...body } = q;
    batch.update(db.collection('quotations').doc(id), { ...body, updatedAt: new Date().toISOString() });
  }
  batch.update(compRef, {
    summary: out.summary,
    weights: out.weights,
    lowestLandedCost: out.lowestLandedCost,
    highestLandedCost: out.highestLandedCost,
    potentialSavings: out.potentialSavings,
    hasUnverifiedCriticalFields: out.hasUnverifiedCriticalFields,
    selectedQuotationId: comp.selectedQuotationId || out.recommendedQuotationId,
    updatedAt: new Date().toISOString(),
  });
  await batch.commit();

  return {
    comparison: {
      ...comp,
      summary: out.summary,
      weights: out.weights,
      lowestLandedCost: out.lowestLandedCost,
      highestLandedCost: out.highestLandedCost,
      potentialSavings: out.potentialSavings,
      hasUnverifiedCriticalFields: out.hasUnverifiedCriticalFields,
      recommendedQuotationId: out.recommendedQuotationId,
    },
    quotations: out.quotes,
    differences: out.differences,
  };
}

// Public endpoints
app.get('/api/v1/health', (_req, res) => {
  res.json({ status: 'ok', app: 'QuoteCompare AI', version: '1.0.0' });
});

app.get('/api/v1/templates', (_req, res) => {
  res.json(SYSTEM_TEMPLATES);
});

app.get('/api/v1/public/demo-data', (_req, res) => {
  const seed = buildSampleSeed('demo_preview');
  const quotes = seed.sampleQuotes.map((q, idx) => ({ id: `demo-q-${idx + 1}`, ...q }));
  const out = recalculateAll(seed.comp1, quotes, {
    'Apex Precision Engineering Pvt. Ltd.': 92,
    'Bharat Machining Works Pvt. Ltd.': 89,
    'Crescent Engineering Solutions': 86,
    'Deccan Turned Components': 72,
    'Everest Industrial Components LLP': 90,
  });
  res.json({
    comparison: { id: 'demo', ...seed.comp1, summary: out.summary, lowestLandedCost: out.lowestLandedCost, highestLandedCost: out.highestLandedCost, potentialSavings: out.potentialSavings },
    quotations: out.quotes,
    differences: out.differences,
  });
});

app.post('/api/v1/public/contact', async (req, res) => {
  const { full_name, email, company, industry, message } = req.body || {};
  if (!full_name || !email) return res.status(400).json({ detail: 'Name and email are required.' });
  const ref = await db.collection('contactEnquiries').add({
    fullName: String(full_name).slice(0, 150),
    email: String(email).slice(0, 200),
    company: String(company || '').slice(0, 160),
    industry: String(industry || '').slice(0, 100),
    message: String(message || '').slice(0, 2000),
    createdAt: new Date().toISOString(),
  });
  res.status(201).json({ id: ref.id, status: 'received', message: 'Thank you! Your enquiry has been saved.' });
});

// Seed authenticated user's workspace with realistic sample data (idempotent)
app.post('/api/v1/workspace/seed', requireAuth, async (req, res) => {
  const existing = await db.collection('comparisons').where('ownerId', '==', req.uid).limit(1).get();
  if (!existing.empty) return res.json({ seeded: false, message: 'Workspace already initialized.' });

  const seed = buildSampleSeed(req.uid);
  const compRef = db.collection('comparisons').doc();
  await compRef.set(seed.comp1);

  for (const q of seed.sampleQuotes) {
    await db.collection('quotations').add({ ...q, ownerId: req.uid, comparisonId: compRef.id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  }
  for (const s of seed.suppliers) await db.collection('suppliers').add(s);
  for (const h of seed.history) await db.collection('priceHistory').add(h);

  await recalcAndPersist(compRef, req.uid);
  await logAudit(req.uid, req.userEmail, 'workspace.seeded', 'comparison', compRef.id, { quotes: seed.sampleQuotes.length });
  res.json({ seeded: true, comparisonId: compRef.id });
});

app.get('/api/v1/dashboard/summary', requireAuth, async (req, res) => {
  const [compSnap, supSnap, histSnap, logSnap] = await Promise.all([
    db.collection('comparisons').where('ownerId', '==', req.uid).get(),
    db.collection('suppliers').where('ownerId', '==', req.uid).get(),
    db.collection('priceHistory').where('ownerId', '==', req.uid).get(),
    db.collection('auditLogs').where('ownerId', '==', req.uid).limit(20).get(),
  ]);
  const comparisons = compSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const suppliers = supSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const history = histSnap.docs.map((d) => d.data());
  const logs = logSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 8);

  const qSnap = await db.collection('quotations').where('ownerId', '==', req.uid).get();
  const quotes = qSnap.docs.map((d) => d.data());
  const totalQuotedValue = quotes.filter((q) => !q.isDuplicate).reduce((acc, q) => acc + Number(q.result?.totalLandedCostBase || 0), 0);
  const potentialSavings = comparisons.reduce((acc, c) => acc + Number(c.potentialSavings || 0), 0);

  const trendMap = {};
  for (const h of history) {
    const mk = (h.recordedDate || '').slice(0, 7);
    if (!mk) continue;
    if (!trendMap[mk]) trendMap[mk] = { month: mk, quoted: 0, poSpend: 0 };
    const val = Number(h.unitPrice || 0) * Number(h.quantity || 1);
    if (h.recordType === 'purchase_order') trendMap[mk].poSpend += val;
    else trendMap[mk].quoted += val;
  }

  res.json({
    kpis: {
      totalComparisons: comparisons.length,
      activeRfqs: comparisons.filter((c) => !['approved', 'rejected'].includes(c.status)).length,
      suppliersEvaluated: new Set(quotes.map((q) => q.supplierName)).size,
      totalQuotedValue: Math.round(totalQuotedValue),
      potentialSavings: Math.round(potentialSavings),
      pendingApprovals: comparisons.filter((c) => c.status === 'pending_approval').length,
      currency: 'INR',
    },
    comparisons,
    supplierPerformance: suppliers.slice(0, 6).map((s) => ({ name: s.name.split(' ')[0], quality: s.qualityRating || 80, delivery: s.deliveryRating || 80 })),
    monthlyTrends: Object.values(trendMap).sort((a, b) => a.month.localeCompare(b.month)),
    recentActivity: logs,
  });
});

app.get('/api/v1/comparisons', requireAuth, async (req, res) => {
  const snap = await db.collection('comparisons').where('ownerId', '==', req.uid).get();
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  res.json(list);
});

app.post('/api/v1/comparisons', requireAuth, async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.rfqNumber) return res.status(400).json({ detail: 'Comparison name and RFQ number are required.' });
  const now = new Date().toISOString();
  const doc = {
    ownerId: req.uid,
    name: String(b.name).slice(0, 220),
    projectName: String(b.projectName || '').slice(0, 160),
    rfqNumber: String(b.rfqNumber).slice(0, 100),
    industryCode: String(b.industryCode || 'manufacturing').slice(0, 80),
    category: String(b.category || 'General').slice(0, 120),
    requiredQuantity: Math.max(1, Number(b.requiredQuantity || 1000)),
    unitOfMeasure: String(b.unitOfMeasure || 'pcs').slice(0, 30),
    baseCurrency: String(b.baseCurrency || 'INR').toUpperCase().slice(0, 10),
    defaultTaxRate: Math.min(100, Math.max(0, Number(b.defaultTaxRate ?? 18))),
    taxRecoverable: b.taxRecoverable !== false,
    status: 'draft',
    approvalStatus: 'not_submitted',
    weights: { landed_cost: 40, technical_compliance: 25, delivery: 15, payment_terms: 10, quality: 10 },
    requiredSpecs: b.requiredSpecs || {},
    summary: '',
    hasUnverifiedCriticalFields: false,
    createdAt: now,
    updatedAt: now,
  };
  const ref = await db.collection('comparisons').add(doc);
  await logAudit(req.uid, req.userEmail, 'comparison.created', 'comparison', ref.id, { name: doc.name });
  res.status(201).json({ comparison: { id: ref.id, ...doc }, quotations: [], differences: [] });
});

app.get('/api/v1/comparisons/:id', requireAuth, async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const detail = await recalcAndPersist(ref, req.uid);
  if (!detail) return res.status(404).json({ detail: 'Comparison not found.' });
  res.json(detail);
});

app.patch('/api/v1/comparisons/:id', requireAuth, async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== req.uid) return res.status(404).json({ detail: 'Comparison not found.' });
  const allowed = {};
  if (req.body.taxRecoverable !== undefined) allowed.taxRecoverable = Boolean(req.body.taxRecoverable);
  if (req.body.weights && typeof req.body.weights === 'object') allowed.weights = req.body.weights;
  if (req.body.defaultTaxRate !== undefined) allowed.defaultTaxRate = Number(req.body.defaultTaxRate);
  if (Object.keys(allowed).length) await ref.update({ ...allowed, updatedAt: new Date().toISOString() });
  const detail = await recalcAndPersist(ref, req.uid);
  await logAudit(req.uid, req.userEmail, 'comparison.updated', 'comparison', req.params.id, allowed);
  res.json(detail);
});

app.delete('/api/v1/comparisons/:id', requireAuth, async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== req.uid) return res.status(404).json({ detail: 'Comparison not found.' });
  const qSnap = await db.collection('quotations').where('ownerId', '==', req.uid).where('comparisonId', '==', req.params.id).get();
  const batch = db.batch();
  qSnap.forEach((d) => batch.delete(d.ref));
  batch.delete(ref);
  await batch.commit();
  await logAudit(req.uid, req.userEmail, 'comparison.deleted', 'comparison', req.params.id);
  res.json({ deleted: true });
});

app.post('/api/v1/comparisons/:id/upload', requireAuth, upload.array('files', 15), async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== req.uid) return res.status(404).json({ detail: 'Comparison not found.' });

  const existingSnap = await db.collection('quotations').where('ownerId', '==', req.uid).where('comparisonId', '==', req.params.id).get();
  const existingHashes = new Set(existingSnap.docs.map((d) => d.data().sha256).filter(Boolean));
  const results = [];

  for (const f of req.files || []) {
    try {
      const parsed = await parseQuotationBuffer(f.originalname, f.buffer, f.mimetype);
      if (parsed.error) {
        results.push({ filename: f.originalname, status: 'failed', error: parsed.error });
        continue;
      }
      const isDup = existingHashes.has(parsed.sha256);
      existingHashes.add(parsed.sha256);
      const qRef = await db.collection('quotations').add({
        ownerId: req.uid,
        comparisonId: req.params.id,
        ...parsed.extracted,
        sha256: parsed.sha256,
        isDuplicate: isDup,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      results.push({ filename: f.originalname, status: isDup ? 'duplicate' : 'processed', quotationId: qRef.id, supplierName: parsed.extracted.supplierName, confidence: parsed.extracted.extractionConfidence });
    } catch (e) {
      results.push({ filename: f.originalname, status: 'failed', error: e.message || 'Parse error' });
    }
  }
  await ref.update({ status: 'verification_required', updatedAt: new Date().toISOString() });
  const detail = await recalcAndPersist(ref, req.uid);
  await logAudit(req.uid, req.userEmail, 'quotations.uploaded', 'comparison', req.params.id, { count: results.length });
  res.json({ uploadResults: results, detail });
});

app.post('/api/v1/comparisons/:id/paste-email', requireAuth, async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== req.uid) return res.status(404).json({ detail: 'Comparison not found.' });
  const text = String(req.body.emailText || '');
  if (text.length < 10) return res.status(400).json({ detail: 'Paste email quotation text (at least 10 characters).' });
  const parsed = await parseQuotationBuffer('email_quotation.txt', Buffer.from(text, 'utf8'));
  if (req.body.supplierName) parsed.extracted.supplierName = String(req.body.supplierName).slice(0, 200);
  await db.collection('quotations').add({ ownerId: req.uid, comparisonId: req.params.id, ...parsed.extracted, sha256: parsed.sha256, isDuplicate: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  const detail = await recalcAndPersist(ref, req.uid);
  await logAudit(req.uid, req.userEmail, 'quotation.email_parsed', 'comparison', req.params.id);
  res.json(detail);
});

app.patch('/api/v1/comparisons/:id/quotations/:qid', requireAuth, async (req, res) => {
  const qRef = db.collection('quotations').doc(req.params.qid);
  const qSnap = await qRef.get();
  if (!qSnap.exists || qSnap.data().ownerId !== req.uid || qSnap.data().comparisonId !== req.params.id) {
    return res.status(404).json({ detail: 'Quotation not found.' });
  }
  const fields = ['supplierName', 'quotationNumber', 'freightCharges', 'packagingCharges', 'otherCharges', 'deliveryLeadTimeDays', 'paymentTerms', 'creditPeriodDays', 'warrantyMonths', 'verificationStatus', 'items'];
  const patch = {};
  for (const k of fields) {
    if (req.body[k] !== undefined) patch[k] = req.body[k];
  }
  patch.updatedAt = new Date().toISOString();
  await qRef.update(patch);
  const detail = await recalcAndPersist(db.collection('comparisons').doc(req.params.id), req.uid);
  await logAudit(req.uid, req.userEmail, 'quotation.corrected', 'quotation', req.params.qid, Object.keys(patch));
  res.json(detail);
});

app.post('/api/v1/comparisons/:id/verify-all', requireAuth, async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const compSnap = await ref.get();
  if (!compSnap.exists || compSnap.data().ownerId !== req.uid) {
    return res.status(404).json({ detail: 'Comparison not found.' });
  }
  const qSnap = await db.collection('quotations').where('ownerId', '==', req.uid).where('comparisonId', '==', req.params.id).get();
  const batch = db.batch();
  qSnap.forEach((d) => {
    if (!d.data().isDuplicate) batch.update(d.ref, { verificationStatus: 'verified', updatedAt: new Date().toISOString() });
  });
  batch.update(ref, { status: 'ready', hasUnverifiedCriticalFields: false, updatedAt: new Date().toISOString() });
  await batch.commit();
  const detail = await recalcAndPersist(ref, req.uid);
  await logAudit(req.uid, req.userEmail, 'comparison.verified_all', 'comparison', req.params.id);
  res.json(detail);
});

app.post('/api/v1/comparisons/:id/approval', requireAuth, async (req, res) => {
  const ref = db.collection('comparisons').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== req.uid) return res.status(404).json({ detail: 'Comparison not found.' });
  const { action, selectedQuotationId, comment } = req.body || {};
  const map = { submit: 'pending_approval', approve: 'approved', reject: 'rejected', return: 'ready' };
  const nextStatus = map[action] || 'pending_approval';
  await ref.update({
    status: nextStatus,
    approvalStatus: action === 'submit' ? 'pending' : nextStatus,
    selectedQuotationId: selectedQuotationId || snap.data().selectedQuotationId || '',
    decisionComment: String(comment || '').slice(0, 1000),
    updatedAt: new Date().toISOString(),
  });
  await logAudit(req.uid, req.userEmail, `approval.${action}`, 'comparison', req.params.id, { comment });
  res.json(await recalcAndPersist(ref, req.uid));
});

app.post('/api/v1/comparisons/:id/reports/:type', requireAuth, async (req, res) => {
  const detail = await recalcAndPersist(db.collection('comparisons').doc(req.params.id), req.uid);
  if (!detail) return res.status(404).json({ detail: 'Comparison not found.' });
  const slug = detail.comparison.name.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32);
  await logAudit(req.uid, req.userEmail, 'report.generated', 'comparison', req.params.id, { type: req.params.type });

  if (req.params.type === 'comparison_excel') {
    const buf = await buildExcelBuffer(detail.comparison, detail.quotations, detail.differences, req.userName);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="QuoteCompare_${slug}.xlsx"`);
    return res.send(buf);
  }
  const buf = await buildPdfBuffer(detail.comparison, detail.quotations, detail.differences, req.userName);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="QuoteCompare_${slug}.pdf"`);
  return res.send(buf);
});

app.get('/api/v1/suppliers', requireAuth, async (req, res) => {
  const snap = await db.collection('suppliers').where('ownerId', '==', req.uid).get();
  res.json(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name)));
});

app.post('/api/v1/suppliers', requireAuth, async (req, res) => {
  const b = req.body || {};
  if (!b.name || String(b.name).trim().length < 2) return res.status(400).json({ detail: 'Supplier name (at least 2 characters) required.' });
  const doc = {
    ownerId: req.uid,
    name: String(b.name).slice(0, 220),
    vendorCode: String(b.vendorCode || '').slice(0, 80),
    industry: String(b.industry || 'manufacturing').slice(0, 80),
    location: String(b.location || '').slice(0, 180),
    qualityRating: Math.min(100, Math.max(0, Number(b.qualityRating ?? 85))),
    deliveryRating: Math.min(100, Math.max(0, Number(b.deliveryRating ?? 85))),
    contactName: String(b.contactName || '').slice(0, 120),
    contactEmail: String(b.contactEmail || '').slice(0, 200),
    createdAt: new Date().toISOString(),
  };
  const ref = await db.collection('suppliers').add(doc);
  res.status(201).json({ id: ref.id, ...doc });
});

app.delete('/api/v1/suppliers/:id', requireAuth, async (req, res) => {
  const ref = db.collection('suppliers').doc(req.params.id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerId !== req.uid) return res.status(404).json({ detail: 'Supplier not found.' });
  await ref.delete();
  res.json({ deleted: true });
});

app.get('/api/v1/intelligence/trends', requireAuth, async (req, res) => {
  const snap = await db.collection('priceHistory').where('ownerId', '==', req.uid).get();
  const records = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.recordedDate || '').localeCompare(b.recordedDate || ''));
  const groups = {};
  for (const r of records) {
    const k = `${r.supplierName}||${r.itemKey}`;
    (groups[k] ||= []).push(r);
  }
  const insights = [];
  for (const pts of Object.values(groups)) {
    if (pts.length >= 2 && pts[0].unitPrice > 0) {
      const f = pts[0], l = pts[pts.length - 1];
      const pct = ((l.unitPrice - f.unitPrice) / f.unitPrice) * 100;
      insights.push({
        supplierName: l.supplierName,
        itemDescription: l.itemDescription,
        currency: l.currency || 'INR',
        earliestDate: f.recordedDate,
        earliestPrice: f.unitPrice,
        latestDate: l.recordedDate,
        latestPrice: l.unitPrice,
        variancePct: Math.round(pct * 100) / 100,
        narrative: `${l.supplierName} quoted '${l.itemDescription}' at ${f.currency} ${f.unitPrice} (${f.recordedDate}) and ${l.currency} ${l.unitPrice} (${l.recordedDate}) — ${pct >= 0 ? 'increased' : 'decreased'} by ${Math.abs(pct).toFixed(2)}%.`,
      });
    }
  }
  res.json({ records, insights, distinctSuppliers: [...new Set(records.map((r) => r.supplierName))] });
});

app.post('/api/v1/intelligence/history', requireAuth, async (req, res) => {
  const b = req.body || {};
  if (!b.supplierName || !b.unitPrice || !b.recordedDate) return res.status(400).json({ detail: 'Missing required history fields.' });
  const doc = {
    ownerId: req.uid,
    supplierName: String(b.supplierName).slice(0, 220),
    itemKey: String(b.itemKey || 'general').slice(0, 160),
    itemDescription: String(b.itemDescription || b.itemKey || 'Item').slice(0, 260),
    recordType: b.recordType === 'purchase_order' ? 'purchase_order' : 'quotation',
    unitPrice: Number(b.unitPrice),
    quantity: Math.max(1, Number(b.quantity || 1)),
    currency: String(b.currency || 'INR').toUpperCase().slice(0, 10),
    recordedDate: String(b.recordedDate).slice(0, 40),
    sourceRef: String(b.sourceRef || '').slice(0, 120),
  };
  const ref = await db.collection('priceHistory').add(doc);
  res.status(201).json({ id: ref.id, ...doc });
});

app.get('/api/v1/audit-logs', requireAuth, async (req, res) => {
  const snap = await db.collection('auditLogs').where('ownerId', '==', req.uid).limit(50).get();
  res.json(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
});

// Serve built React SPA with crawler-friendly per-guide meta injection & caching
const GUIDE_SEO = {
  'landed-cost-with-gst-india': {
    title: 'How to Calculate Landed Cost with GST & ITC in India | QuoteCompare AI',
    desc: 'Step-by-step landed cost formula for Indian manufacturing procurement: ex-tax material price, freight, packaging, tooling, and recoverable GST (ITC) without double-counting.',
  },
  'supplier-quotation-comparison-template': {
    title: 'Supplier Quotation Comparison Excel Template Guide | QuoteCompare AI',
    desc: 'What columns, live formulas, and risk flags every manufacturing supplier quotation comparison sheet needs before issuing a purchase order.',
  },
  'manufacturing-rfq-checklist': {
    title: 'Manufacturing RFQ Evaluation Checklist for Indian SMEs | QuoteCompare AI',
    desc: 'A practical 10-point RFQ evaluation checklist for automotive, CNC machining, and industrial equipment buyers comparing 3 to 10 suppliers.',
  },
};

const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '30d', immutable: true }));
  app.use(express.static(distDir, { maxAge: '1h', index: false }));

  app.get('/guides/:slug', (req, res) => {
    const slug = req.params.slug;
    const meta = GUIDE_SEO[slug];
    if (!meta) return res.send(indexHtml);
    const origin = 'https://quotecompare-ai-1059412327540.asia-southeast1.run.app';
    const url = `${origin}/guides/${slug}`;
    const html = indexHtml
      .replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`)
      .replace(/<meta name="description" content="[^"]*"\s*\/>/, `<meta name="description" content="${meta.desc}" />`)
      .replace(/<link rel="canonical" href="[^"]*"\s*\/>/, `<link rel="canonical" href="${url}" />`)
      .replace(/<meta property="og:url" content="[^"]*"\s*\/>/, `<meta property="og:url" content="${url}" />`)
      .replace(/<meta property="og:title" content="[^"]*"\s*\/>/, `<meta property="og:title" content="${meta.title}" />`)
      .replace(/<meta property="og:description" content="[^"]*"\s*\/>/, `<meta property="og:description" content="${meta.desc}" />`)
      .replace(/<meta name="twitter:title" content="[^"]*"\s*\/>/, `<meta name="twitter:title" content="${meta.title}" />`)
      .replace(/<meta name="twitter:description" content="[^"]*"\s*\/>/, `<meta name="twitter:description" content="${meta.desc}" />`);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(html);
  });

  app.get('*', (_req, res) => res.send(indexHtml));
}

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`QuoteCompare AI running at http://localhost:${PORT}`);
});
