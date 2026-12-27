import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, getToken, setToken } from '../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  job_title?: string;
  is_demo?: boolean;
  role: string;
}

export interface AuthOrg {
  id: string;
  name: string;
  slug: string;
  industry_default: string;
  country: string;
  default_currency: string;
  default_tax_rate: number;
  tax_recoverable_default: boolean;
  plan_tier: string;
  plan_name: string;
  monthly_comparison_limit: number;
  max_quotes_per_comparison: number;
  comparisons_this_month: number;
  billing_status: string;
  billing_enabled: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  organisation: AuthOrg | null;
  aiStatus: any;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    full_name: string;
    email: string;
    password: string;
    organisation_name: string;
    industry_default?: string;
    currency?: string;
  }) => Promise<void>;
  demoLogin: () => Promise<void>;
  logout: () => void;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organisation, setOrganisation] = useState<AuthOrg | null>(null);
  const [aiStatus, setAiStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const applySession = (data: any) => {
    if (data.access_token) setToken(data.access_token);
    setUser(data.user);
    setOrganisation(data.organisation);
    setAiStatus(data.ai_status);
  };

  const refreshSession = async () => {
    const tok = getToken();
    if (!tok) {
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest('/auth/me');
      applySession(data);
    } catch {
      setToken(null);
      setUser(null);
      setOrganisation(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshSession();
  }, []);

  const login = async (email: string, password: string) => {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    applySession(data);
  };

  const register = async (payload: any) => {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    applySession(data);
  };

  const demoLogin = async () => {
    const data = await apiRequest('/auth/demo', { method: 'POST' });
    applySession(data);
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setOrganisation(null);
  };

  return (
    <AuthContext.Provider value={{ user, organisation, aiStatus, loading, login, register, demoLogin, logout, refreshSession }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
