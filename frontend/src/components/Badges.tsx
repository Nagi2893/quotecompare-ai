import React from 'react';
import { humanize } from '../lib/format';

export const StatusBadge: React.FC<{ status?: string | null }> = ({ status }) => {
  const s = (status || 'draft').toLowerCase();
  const styles: Record<string, string> = {
    approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    compliant: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    ready: 'bg-blue-50 text-blue-700 border-blue-200',
    auto_matched: 'bg-blue-50 text-blue-700 border-blue-200',
    manual_matched: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    pending_approval: 'bg-amber-50 text-amber-800 border-amber-200',
    verification_required: 'bg-amber-50 text-amber-800 border-amber-200',
    pending: 'bg-amber-50 text-amber-800 border-amber-200',
    minor_deviation: 'bg-amber-50 text-amber-800 border-amber-200',
    missing_data: 'bg-orange-50 text-orange-800 border-orange-200',
    flagged: 'bg-orange-50 text-orange-800 border-orange-200',
    major_deviation: 'bg-red-50 text-red-700 border-red-200',
    spec_mismatch: 'bg-red-50 text-red-700 border-red-200',
    rejected: 'bg-red-50 text-red-700 border-red-200',
    critical: 'bg-red-50 text-red-700 border-red-200',
    major: 'bg-amber-50 text-amber-800 border-amber-200',
    moderate: 'bg-slate-100 text-slate-700 border-slate-200',
    info: 'bg-sky-50 text-sky-700 border-sky-200',
    unmatched: 'bg-slate-100 text-slate-600 border-slate-200',
    draft: 'bg-slate-100 text-slate-600 border-slate-200',
    duplicate: 'bg-purple-50 text-purple-700 border-purple-200',
    processed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    failed: 'bg-red-50 text-red-700 border-red-200',
  };
  const cls = styles[s] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${cls}`}>
      {humanize(s)}
    </span>
  );
};

export const ModeBanner: React.FC<{ mode?: string; compact?: boolean }> = ({ mode, compact }) => {
  if (mode === 'live_llm') return null;
  return (
    <div className={`rounded-lg border border-blue-200 bg-blue-50/70 text-blue-900 ${compact ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-xs'} flex items-center gap-2`}>
      <span className="h-2 w-2 rounded-full bg-brand-600 shrink-0" />
      <span>
        <strong>Deterministic Demo Mode:</strong> Document parsing, Tesseract OCR, semantic line-item matching, landed-cost math, and scoring run locally without paid AI API keys. Configure OpenAI/Gemini/Anthropic keys in <code className="font-mono text-[11px] bg-white/70 px-1 rounded">.env</code> to enable live LLM extraction.
      </span>
    </div>
  );
};
