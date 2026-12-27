import React from 'react';

export const Logo: React.FC<{ size?: number }> = ({ size = 30 }) => (
  <div className="inline-flex items-center gap-2.5 select-none">
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" className="shrink-0">
      <rect width="36" height="36" rx="8" fill="#0F172A" />
      <rect x="8" y="9" width="8.5" height="18" rx="2" fill="#FFFFFF" />
      <path d="M19.5 14L28 9V27H19.5V14Z" fill="#2563EB" />
      <rect x="10.2" y="13" width="4" height="2" rx="1" fill="#0F172A" />
      <rect x="10.2" y="17.5" width="4" height="2" rx="1" fill="#0F172A" />
      <circle cx="23.8" cy="21.5" r="1.8" fill="#DBEAFE" />
    </svg>
    <span className="font-semibold tracking-tight text-[15px] text-slate-900">
      QuoteCompare <span className="text-brand-600 font-bold">AI</span>
    </span>
  </div>
);

export const StatusBadge: React.FC<{ status?: string | null }> = ({ status }) => {
  const s = (status || 'draft').toLowerCase();
  const map: Record<string, string> = {
    approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    compliant: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    processed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    ready: 'bg-blue-50 text-blue-700 border-blue-200',
    auto_matched: 'bg-blue-50 text-blue-700 border-blue-200',
    pending_approval: 'bg-amber-50 text-amber-800 border-amber-200',
    verification_required: 'bg-amber-50 text-amber-800 border-amber-200',
    pending: 'bg-amber-50 text-amber-800 border-amber-200',
    minor_deviation: 'bg-amber-50 text-amber-800 border-amber-200',
    major: 'bg-amber-50 text-amber-800 border-amber-200',
    flagged: 'bg-orange-50 text-orange-800 border-orange-200',
    major_deviation: 'bg-red-50 text-red-700 border-red-200',
    spec_mismatch: 'bg-red-50 text-red-700 border-red-200',
    critical: 'bg-red-50 text-red-700 border-red-200',
    rejected: 'bg-red-50 text-red-700 border-red-200',
    failed: 'bg-red-50 text-red-700 border-red-200',
    duplicate: 'bg-purple-50 text-purple-700 border-purple-200',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${map[s] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
      {s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
    </span>
  );
};
