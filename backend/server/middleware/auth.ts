import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';
import { findUserById } from '../db/store.ts';
import type { UserRecord } from '../types.ts';

const rawSupabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const rawSupabaseAnonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();

function isPlaceholder(value: string): boolean {
  return !value || /YOUR_|your-|your_|placeholder/i.test(value);
}

/** Accept a full https://<ref>.supabase.co URL or a bare project ref; reject placeholders. */
function normalizeSupabaseUrl(value: string): string | undefined {
  if (isPlaceholder(value)) return undefined;
  let v = value.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
  if (!v) return undefined;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}.supabase.co`;
  try {
    const parsed = new URL(v);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? v : undefined;
  } catch {
    return undefined;
  }
}

const supabaseUrl = normalizeSupabaseUrl(rawSupabaseUrl);
const supabaseAnonKey = isPlaceholder(rawSupabaseAnonKey)
  ? ''
  : rawSupabaseAnonKey.replace(/^["']|["']$/g, '');

const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

function resolveLocalSecret(): string {
  const envSecret = process.env.AUTH_TOKEN_SECRET?.trim();
  if (envSecret && envSecret.length >= 32) return envSecret;
  const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
  const secretPath = path.join(dataDir, '.auth-secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const LOCAL_TOKEN_SECRET = resolveLocalSecret();
const LOCAL_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function signLocalAuthToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, exp: Date.now() + LOCAL_TOKEN_TTL_MS }),
    'utf-8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', LOCAL_TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `dv.${payload}.${sig}`;
}

async function verifyLocalAuthToken(token: string): Promise<UserRecord | null> {
  if (!token.startsWith('dv.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', LOCAL_TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return await findUserById(parsed.sub);
  } catch {
    return null;
  }
}

const ROLES = ['lead_inspector', 'qa_engineer', 'admin'] as const;
type Role = (typeof ROLES)[number];

function toUserRecord(user: SupabaseUser): UserRecord {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const name =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    (user.email ? user.email.split('@')[0] : '') ||
    'Inspector';
  const role = ROLES.includes(meta.role as Role) ? (meta.role as Role) : 'qa_engineer';
  return {
    id: user.id, // verified Supabase user id
    name,
    email: user.email ?? '',
    role,
    department: typeof meta.department === 'string' ? meta.department : '',
    avatarUrl: typeof meta.avatar_url === 'string' ? meta.avatar_url : '',
    createdAt: user.created_at ?? new Date(0).toISOString(),
  };
}

export interface AuthenticatedRequest extends Request {
  user?: UserRecord;
}

function bearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) return authHeader.slice(7).trim() || null;
  return null;
}

/** Optional auth: attach verified user IF a valid token is present; NO fake fallback user. */
export async function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (token) {
    if (token.startsWith('dv.')) {
      const localUser = await verifyLocalAuthToken(token);
      if (localUser) req.user = localUser;
    } else if (supabase) {
      try {
        const { data, error } = await supabase.auth.getUser(token);
        if (!error && data.user) req.user = toUserRecord(data.user);
      } catch {
        // ignore; request proceeds without a verified user
      }
    }
  }
  next();
}

/** Require a valid Supabase or signed local session; otherwise 401. NO hardcoded fallback. */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token.' });
    return;
  }
  if (token.startsWith('dv.')) {
    const localUser = await verifyLocalAuthToken(token);
    if (!localUser) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
    req.user = localUser;
    next();
    return;
  }
  if (!supabase) {
    res.status(401).json({ error: 'Invalid or expired token.' });
    return;
  }
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
    req.user = toUserRecord(data.user);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
}
