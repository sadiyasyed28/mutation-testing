import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  clearRuntimeApiToken,
  getRememberedSessionState,
  hasRuntimeApiToken,
  setRuntimeApiToken,
  subscribeAuthChange,
} from '../services/patrolApi';

export interface AuthContextValue {
  isAuthenticated: boolean;
  authError: string | null;
  rememberForSession: boolean;
  authenticate: (token: string, remember: boolean) => void;
  clearToken: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => hasRuntimeApiToken());
  const [authError, setAuthError] = useState<string | null>(null);
  const [rememberForSession, setRememberForSession] = useState<boolean>(() =>
    getRememberedSessionState()
  );

  useEffect(() => {
    return subscribeAuthChange((next) => {
      setIsAuthenticated(next.hasToken);
      setAuthError(next.error);
    });
  }, []);

  const authenticate = (token: string, remember: boolean) => {
    setRememberForSession(remember);
    setRuntimeApiToken(token, remember);
  };

  const clearToken = () => {
    setRememberForSession(false);
    clearRuntimeApiToken(null);
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        authError,
        rememberForSession,
        authenticate,
        clearToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
