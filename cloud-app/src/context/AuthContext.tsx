import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { apiRequest } from '../lib/api';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  authError: string;
  showBrowserLink: boolean;
  signInWithGoogle: () => Promise<User | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthCtx | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [showBrowserLink, setShowBrowserLink] = useState(false);

  useEffect(() => {
    // Normalize 127.0.0.1 -> localhost for Google Sign-In redirect domains
    if (window.location.hostname === '127.0.0.1') {
      const next = new URL(window.location.href);
      next.hostname = 'localhost';
      window.location.replace(next.toString());
      return;
    }
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setLoading(false);
      if (u) {
        // Seed starter workspace on first sign-in (idempotent server check)
        apiRequest('/workspace/seed', { method: 'POST' }).catch(() => {});
      }
    });
    return () => unsub();
  }, []);

  const signInWithGoogle = async (): Promise<User | null> => {
    setAuthError('');
    setShowBrowserLink(false);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      await apiRequest('/workspace/seed', { method: 'POST' }).catch(() => {});
      return res.user;
    } catch (err: any) {
      const code = err?.code || '';
      if (['auth/popup-blocked', 'auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/unauthorized-domain'].includes(code) || window.self !== window.top) {
        setShowBrowserLink(true);
      }
      setAuthError(err?.message || 'Sign-in could not be completed.');
      return null;
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <AuthContext.Provider value={{ user, loading, authError, showBrowserLink, signInWithGoogle, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
