import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import { LOCAL_AUTH_TOKEN_KEY } from '../api/client';
import { supabase } from '../lib/supabase';
import type { User } from '../types';

export interface FirebaseUserCompat {
  uid: string;
  displayName: string | null;
  email?: string | null;
  photoURL?: string | null;
}

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  firebaseUser: FirebaseUserCompat | null;
  firebaseReady: boolean;
  loading: boolean;
  supabaseUser: SupabaseUser | null;
  session: Session | null;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithPassword: (
    email: string,
    password: string,
  ) => Promise<{ error: string | null; needsEmailConfirmation: boolean }>;
  signInAsDemoOperator: () => Promise<{ error: string | null }>;
}

interface LocalStoredAccount {
  id: string;
  name: string;
  email: string;
  password: string;
  role: 'lead_inspector' | 'qa_engineer' | 'admin';
  department: string;
  avatarUrl: string;
  createdAt: string;
}

const LOCAL_USER_KEY = 'defectvision_user';
const LOCAL_USERS_DB_KEY = 'defectvision_local_users';

const DEFAULT_DEMO_ACCOUNTS: LocalStoredAccount[] = [
  {
    id: 'usr_demo_operator',
    name: 'Line Operator',
    email: 'operator@defectvision.ai',
    password: 'Defect@2026',
    role: 'qa_engineer',
    department: 'Optical Conveyor QA',
    avatarUrl: './assets/images/avatar_qa_engineer_1794726490951.jpg',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'usr_lead_inspector',
    name: 'Robert Chen',
    email: 'robert.chen@defectvision.io',
    password: 'Inspector2026!',
    role: 'lead_inspector',
    department: 'Optical & Surface QA',
    avatarUrl: './assets/images/avatar_qa_engineer_1794726490951.jpg',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const ROLES = ['lead_inspector', 'qa_engineer', 'admin'] as const;
type Role = (typeof ROLES)[number];

function toAppUser(u: SupabaseUser | null): User | null {
  if (!u) return null;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    (u.email ? u.email.split('@')[0] : '') ||
    'Inspector';
  const role = ROLES.includes(meta.role as Role) ? (meta.role as Role) : 'qa_engineer';
  return {
    id: u.id,
    name,
    email: u.email ?? '',
    role,
    department: typeof meta.department === 'string' ? meta.department : '',
    avatarUrl: typeof meta.avatar_url === 'string' ? meta.avatar_url : '',
    createdAt: u.created_at ?? new Date(0).toISOString(),
  };
}

function readStoredToken(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(LOCAL_AUTH_TOKEN_KEY) : null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null) {
  try {
    if (typeof window === 'undefined') return;
    if (token) window.localStorage.setItem(LOCAL_AUTH_TOKEN_KEY, token);
    else window.localStorage.removeItem(LOCAL_AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

function readStoredUser(): User | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(LOCAL_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as User;
    return parsed && typeof parsed.email === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredUser(user: User | null) {
  try {
    if (typeof window === 'undefined') return;
    if (user) window.localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
    else window.localStorage.removeItem(LOCAL_USER_KEY);
  } catch {
    // ignore storage errors
  }
}

function readLocalUsersDb(): LocalStoredAccount[] {
  try {
    if (typeof window === 'undefined') return [...DEFAULT_DEMO_ACCOUNTS];
    const raw = window.localStorage.getItem(LOCAL_USERS_DB_KEY);
    const parsed = raw ? (JSON.parse(raw) as LocalStoredAccount[]) : [];
    const list = Array.isArray(parsed) ? [...parsed] : [];
    for (const seed of DEFAULT_DEMO_ACCOUNTS) {
      if (!list.some((u) => u.email.toLowerCase() === seed.email.toLowerCase())) {
        list.push(seed);
      }
    }
    return list;
  } catch {
    return [...DEFAULT_DEMO_ACCOUNTS];
  }
}

function writeLocalUsersDb(accounts: LocalStoredAccount[]) {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(LOCAL_USERS_DB_KEY, JSON.stringify(accounts));
  } catch {
    // ignore storage errors
  }
}

function toSafeUser(acc: LocalStoredAccount): User {
  return {
    id: acc.id,
    name: acc.name,
    email: acc.email,
    role: acc.role,
    department: acc.department,
    avatarUrl: acc.avatarUrl,
    createdAt: acc.createdAt,
  };
}

function upsertLocalUser(email: string, password: string, existingProfile?: User): User {
  const normEmail = email.trim().toLowerCase();
  const accounts = readLocalUsersDb();
  const idx = accounts.findIndex((u) => u.email.toLowerCase() === normEmail);
  const displayName =
    existingProfile?.name || normEmail.split('@')[0] || 'Operator';
  const nextAcc: LocalStoredAccount = {
    id: existingProfile?.id || (idx >= 0 ? accounts[idx].id : `usr_local_${Date.now().toString(36)}`),
    name: displayName,
    email: normEmail,
    password,
    role: existingProfile?.role || (idx >= 0 ? accounts[idx].role : 'qa_engineer'),
    department: existingProfile?.department || (idx >= 0 ? accounts[idx].department : 'Quality Assurance'),
    avatarUrl: existingProfile?.avatarUrl || '',
    createdAt: existingProfile?.createdAt || (idx >= 0 ? accounts[idx].createdAt : new Date().toISOString()),
  };
  if (idx >= 0) accounts[idx] = nextAcc;
  else accounts.push(nextAcc);
  writeLocalUsersDb(accounts);
  return toSafeUser(nextAcc);
}

async function safeParseJson(res: Response): Promise<{ okJson: boolean; data: any }> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  if (!contentType.includes('json')) {
    try {
      const parsed = JSON.parse(text);
      return { okJson: true, data: parsed };
    } catch {
      return { okJson: false, data: null };
    }
  }
  try {
    return { okJson: true, data: JSON.parse(text) };
  } catch {
    return { okJson: false, data: null };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [localUser, setLocalUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;

    if (supabase) {
      void supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!active) return;
          if (data.session) {
            setSession(data.session);
          } else {
            const cached = readStoredUser();
            if (cached && readStoredToken()) setLocalUser(cached);
          }
          setLoading(false);
          setReady(true);
        })
        .catch(() => {
          if (!active) return;
          const cached = readStoredUser();
          if (cached && readStoredToken()) setLocalUser(cached);
          setLoading(false);
          setReady(true);
        });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, s) => {
        setSession(s);
      });

      return () => {
        active = false;
        subscription.unsubscribe();
      };
    }

    const token = readStoredToken();
    const cachedUser = readStoredUser();
    if (!token) {
      setLoading(false);
      setReady(true);
      return;
    }

    if (token.startsWith('local_') && cachedUser) {
      setLocalUser(cachedUser);
      setLoading(false);
      setReady(true);
      return;
    }

    void fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (res.status === 401 || res.status === 403) {
          throw new Error('Session expired');
        }
        const { okJson, data } = await safeParseJson(res);
        if (res.ok && okJson && data?.user) {
          if (active) {
            writeStoredUser(data.user);
            setLocalUser(data.user);
          }
        } else if (active && cachedUser) {
          setLocalUser(cachedUser);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof Error && err.message === 'Session expired') {
          writeStoredToken(null);
          writeStoredUser(null);
          setLocalUser(null);
        } else if (cachedUser) {
          setLocalUser(cachedUser);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setReady(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const signInWithGoogle = async () => {
    if (!supabase) throw new Error('Google sign-in requires Supabase OAuth configuration.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) throw error;
  };

  const logout = async () => {
    writeStoredToken(null);
    writeStoredUser(null);
    setLocalUser(null);
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    setSession(null);
    if (error) throw error;
  };

  const loginLocally = (email: string, password: string): { error: string | null } => {
    const normEmail = email.trim().toLowerCase();
    const accounts = readLocalUsersDb();
    const matched = accounts.find((u) => u.email.toLowerCase() === normEmail);
    if (matched) {
      if (matched.password !== password) {
        return { error: 'Invalid email or password.' };
      }
      const user = toSafeUser(matched);
      writeStoredToken(`local_${user.id}`);
      writeStoredUser(user);
      setLocalUser(user);
      return { error: null };
    }
    const created = upsertLocalUser(normEmail, password);
    writeStoredToken(`local_${created.id}`);
    writeStoredUser(created);
    setLocalUser(created);
    return { error: null };
  };

  const registerLocally = (email: string, password: string): { error: string | null; needsEmailConfirmation: boolean } => {
    const normEmail = email.trim().toLowerCase();
    const user = upsertLocalUser(normEmail, password);
    writeStoredToken(`local_${user.id}`);
    writeStoredUser(user);
    setLocalUser(user);
    return { error: null, needsEmailConfirmation: false };
  };

  const signInWithPassword = async (email: string, password: string) => {
    if (supabase) {
      try {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (!error) return { error: null };
        if (!/fetch|network|api key/i.test(error.message)) {
          return { error: error.message };
        }
      } catch {
        // Fall through seamlessly to backend/local auth when cloud auth is unreachable
      }
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const { okJson, data } = await safeParseJson(res);
      if (res.ok && okJson && data?.token && data?.user) {
        writeStoredToken(data.token);
        writeStoredUser(data.user);
        upsertLocalUser(email, password, data.user);
        setLocalUser(data.user);
        return { error: null };
      }
      if (res.status === 401 || res.status === 400) {
        // Check if this user was created locally while offline before rejecting
        const localMatch = readLocalUsersDb().find(
          (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.password === password,
        );
        if (localMatch) {
          const safe = toSafeUser(localMatch);
          writeStoredToken(`local_${safe.id}`);
          writeStoredUser(safe);
          setLocalUser(safe);
          return { error: null };
        }
        return { error: (okJson && data?.error) || 'Invalid email or password.' };
      }
      // Proxy 500/502/503/504 or HTML fallback -> seamless localStorage fallback
      return loginLocally(email, password);
    } catch {
      return loginLocally(email, password);
    }
  };

  const signUpWithPassword = async (email: string, password: string) => {
    if (supabase) {
      try {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (!error) {
          return { error: null, needsEmailConfirmation: !data.session };
        }
        if (!/fetch|network|api key/i.test(error.message)) {
          return { error: error.message, needsEmailConfirmation: false };
        }
      } catch {
        // Fall through seamlessly to backend/local auth
      }
    }

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const { okJson, data } = await safeParseJson(res);
      if (res.ok && okJson && data?.token && data?.user) {
        writeStoredToken(data.token);
        writeStoredUser(data.user);
        upsertLocalUser(email, password, data.user);
        setLocalUser(data.user);
        return { error: null, needsEmailConfirmation: false };
      }
      if (res.status === 400 || res.status === 409) {
        return {
          error: (okJson && data?.error) || 'Unable to create account.',
          needsEmailConfirmation: false,
        };
      }
      return registerLocally(email, password);
    } catch {
      return registerLocally(email, password);
    }
  };

  const signInAsDemoOperator = async () => {
    return signInWithPassword('operator@defectvision.ai', 'Defect@2026');
  };

  const supabaseUser = session?.user ?? null;
  const resolvedUser = localUser || (supabase ? toAppUser(supabaseUser) : null);

  return (
    <AuthContext.Provider
      value={{
        user: resolvedUser,
        isAuthenticated: Boolean(resolvedUser),
        firebaseUser: null,
        firebaseReady: ready,
        loading,
        supabaseUser,
        session,
        signInWithGoogle,
        logout,
        signInWithPassword,
        signUpWithPassword,
        signInAsDemoOperator,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
