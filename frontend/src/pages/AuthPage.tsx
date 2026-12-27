import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export const AuthPage: React.FC<{ mode: 'login' | 'register' | 'reset' }> = ({ mode }) => {
  const navigate = useNavigate();
  const { login, register, demoLogin } = useAuth();
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    organisation_name: '',
    industry_default: 'manufacturing',
    currency: 'INR',
  });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(form.email, form.password);
        navigate('/app/dashboard');
      } else if (mode === 'register') {
        await register(form);
        navigate('/app/dashboard');
      } else {
        const res = await apiRequest('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email: form.email }),
        });
        setInfo(res.message);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setBusy(true);
    try {
      await demoLogin();
      navigate('/app/dashboard');
    } catch (err: any) {
      setError(err.message || 'Demo login failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="mb-8">
        <Link to="/">
          <Logo size={34} />
        </Link>
      </div>

      <div className="qc-card w-full max-w-md p-7 shadow-elevated">
        <h1 className="text-xl font-bold text-navy-900">
          {mode === 'login' ? 'Sign in to QuoteCompare AI' : mode === 'register' ? 'Create your organisation' : 'Reset password'}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          {mode === 'login'
            ? 'Access your supplier comparisons, landed-cost analytics, and reports.'
            : mode === 'register'
            ? 'Start with an isolated organisation workspace on the Free plan.'
            : 'Enter your work email to request a password reset.'}
        </p>

        {mode !== 'reset' && (
          <>
            <button
              id="auth-demo-login-btn"
              type="button"
              onClick={handleDemo}
              disabled={busy}
              className="mt-5 w-full qc-btn-navy py-2.5"
            >
              <Sparkles className="w-4 h-4 text-blue-300" />
              One-Click Try Free Demo
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="relative my-5">
              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200" /></div>
              <div className="relative flex justify-center text-xs"><span className="bg-white px-2.5 text-slate-400">or continue with email</span></div>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="qc-label">Full Name</label>
                <input required className="qc-input" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Ananya Verma" />
              </div>
              <div>
                <label className="qc-label">Organisation Name</label>
                <input required className="qc-input" value={form.organisation_name} onChange={(e) => setForm({ ...form, organisation_name: e.target.value })} placeholder="Acme Precision Pvt. Ltd." />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="qc-label">Primary Industry</label>
                  <select className="qc-input" value={form.industry_default} onChange={(e) => setForm({ ...form, industry_default: e.target.value })}>
                    <option value="manufacturing">Manufacturing</option>
                    <option value="electrical_electronics">Electrical & Electronics</option>
                    <option value="construction">Construction</option>
                    <option value="pharmaceuticals">Pharmaceuticals</option>
                    <option value="logistics">Logistics</option>
                    <option value="it_services">IT Services</option>
                    <option value="retail_distribution">Retail & Distribution</option>
                    <option value="general">General Procurement</option>
                  </select>
                </div>
                <div>
                  <label className="qc-label">Base Currency</label>
                  <select className="qc-input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
              </div>
            </>
          )}

          <div>
            <label className="qc-label">Work Email</label>
            <input required id="auth-email" type="email" className="qc-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="demo@quotecompare.ai" />
          </div>

          {mode !== 'reset' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="qc-label mb-0">Password</label>
                {mode === 'login' && (
                  <Link to="/reset-password" className="text-xs text-brand-600 hover:underline">Forgot?</Link>
                )}
              </div>
              <input required id="auth-password" type="password" minLength={mode === 'register' ? 8 : 1} className="qc-input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" />
            </div>
          )}

          {error && <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{error}</div>}
          {info && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          <button type="submit" id="auth-submit-btn" disabled={busy} className="qc-btn-primary w-full py-2.5">
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign In' : mode === 'register' ? 'Create Account' : 'Request Reset Link'}
          </button>
        </form>

        <div className="mt-5 text-center text-xs text-slate-500">
          {mode === 'login' ? (
            <>New to QuoteCompare AI? <Link to="/register" className="text-brand-600 font-medium hover:underline">Create an account</Link></>
          ) : (
            <>Already have an account? <Link to="/login" className="text-brand-600 font-medium hover:underline">Sign in</Link></>
          )}
        </div>

        {mode === 'login' && (
          <div className="mt-4 pt-4 border-t border-slate-100 text-[11px] text-slate-500">
            Demo credentials: <code className="bg-slate-100 px-1 rounded">demo@quotecompare.ai</code> / <code className="bg-slate-100 px-1 rounded">DemoPass@2026</code>
          </div>
        )}
      </div>
    </div>
  );
};
