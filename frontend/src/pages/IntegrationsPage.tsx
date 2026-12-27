import React, { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Webhook, XCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';

export const IntegrationsPage: React.FC = () => {
  const [status, setStatus] = useState<any>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    apiRequest('/integrations/status').then(setStatus);
  }, []);

  const n8nSnippet = JSON.stringify(
    {
      name: 'QuoteCompare AI — Email Quote Ingestion',
      nodes: [
        { type: 'n8n-nodes-base.emailReadImap', name: 'Watch Procurement Inbox' },
        { type: 'n8n-nodes-base.if', name: 'Has PDF/XLSX/DOCX Attachment' },
        {
          type: 'n8n-nodes-base.httpRequest',
          name: 'Upload to QuoteCompare AI',
          parameters: {
            method: 'POST',
            url: 'https://your-host/api/v1/comparisons/{{comparison_id}}/upload',
            headers: { Authorization: 'Bearer {{JWT_TOKEN}}' },
          },
        },
      ],
    },
    null,
    2
  );

  const badge = (ok: boolean, yes = 'Configured', no = 'Not Configured') => (
    <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-md border ${ok ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
      {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
      {ok ? yes : no}
    </span>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-navy-900">Integrations & Automation</h1>
        <p className="text-sm text-slate-500 mt-0.5">Live connection status for AI providers, Supabase, payments, and n8n automation. Unconfigured services are honestly reported.</p>
      </div>

      {status && (
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="qc-card p-4 space-y-2">
            <h3 className="text-xs font-semibold text-navy-900">Deterministic Parser & OCR</h3>
            {badge(true, 'Active (Local)', '')}
            <p className="text-[11px] text-slate-500">pdfplumber, pypdf, openpyxl, python-docx, Tesseract OCR.</p>
          </div>
          <div className="qc-card p-4 space-y-2">
            <h3 className="text-xs font-semibold text-navy-900">Live LLM Provider</h3>
            {badge(status.ai?.is_live_llm, 'Live LLM', 'Demo Mode')}
            <p className="text-[11px] text-slate-500">OpenAI: {status.ai?.providers?.openai?.configured ? 'Ready' : 'Key missing'} · Gemini: {status.ai?.providers?.gemini?.configured ? 'Ready' : 'Key missing'}</p>
          </div>
          <div className="qc-card p-4 space-y-2">
            <h3 className="text-xs font-semibold text-navy-900">Supabase (Postgres & RLS)</h3>
            {badge(status.supabase_configured)}
            <p className="text-[11px] text-slate-500">Schema ready in <code className="font-mono">supabase/schema.sql</code>.</p>
          </div>
          <div className="qc-card p-4 space-y-2">
            <h3 className="text-xs font-semibold text-navy-900">Payments (Razorpay / Stripe)</h3>
            {badge(status.billing?.enabled, 'Live Billing', 'Disabled')}
            <p className="text-[11px] text-slate-500">Architecture ready; activates once live keys are added.</p>
          </div>
        </div>
      )}

      <div className="qc-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-brand-600" />
            <h2 className="text-sm font-semibold text-navy-900">n8n Workflow Blueprint (Email → Auto-Upload)</h2>
          </div>
          <button
            onClick={() => {
              navigator.clipboard?.writeText(n8nSnippet);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="qc-btn-secondary text-xs py-1.5"
          >
            <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy JSON'}
          </button>
        </div>
        <pre className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs font-mono text-slate-700 overflow-x-auto">{n8nSnippet}</pre>
      </div>
    </div>
  );
};
