import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../src/types/erp';
import { ensurePgSchema, getPool, hasDatabaseUrl } from './db';

export interface AuthUser {
  id: string;
  full_name: string;
  phone: string;
  role: UserRole;
  object_id: string | null;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser | null;
}

interface StoredAuthUser extends AuthUser {
  password_hash: string;
  is_active: boolean;
}

interface StoredOtp {
  id: string;
  phone: string;
  code_hash: string;
  expires_at: number;
  used: boolean;
}

const JWT_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes

const memoryUsers = new Map<string, StoredAuthUser>();
const memoryOtps: StoredOtp[] = [];
let usersSeeded = false;

function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || 'discover-invest-dev-jwt-secret-change-in-prod';
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function hashOtp(phone: string, code: string): string {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${phone}:${code}`)
    .digest('hex');
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function base64UrlDecode(input: string): string {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf-8');
}

export function signJwt(user: AuthUser): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      full_name: user.full_name,
      phone: user.phone,
      role: user.role,
      object_id: user.object_id,
      iat: now,
      exp: now + JWT_TTL_SECONDS,
    })
  );
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${payload}`).digest()
  );
  return `${header}.${payload}.${signature}`;
}

export function verifyJwt(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', getJwtSecret()).update(`${header}.${payload}`).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(payload)) as AuthUser & {
      sub?: string;
      exp?: number;
    };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      id: parsed.sub || parsed.id,
      full_name: parsed.full_name,
      phone: parsed.phone,
      role: parsed.role,
      object_id: parsed.object_id ?? null,
    };
  } catch {
    return null;
  }
}

export const DEMO_ACCOUNTS: Array<AuthUser & { demo_password: string }> = [
  {
    id: 'usr-cfo1',
    full_name: 'Азизов А. (CFO)',
    phone: '+998901000001',
    role: 'FINANCE_AND_CFO',
    object_id: null,
    demo_password: 'demo123',
  },
  {
    id: 'usr-dep1',
    full_name: 'Каримов Р. (Зам. нач.)',
    phone: '+998901000002',
    role: 'DEPUTY_HEAD_OF_DEPT',
    object_id: null,
    demo_password: 'demo123',
  },
  {
    id: 'usr-hr1',
    full_name: 'Юсупова М. (HR)',
    phone: '+998901000003',
    role: 'HR_OFFICER',
    object_id: null,
    demo_password: 'demo123',
  },
  {
    id: 'usr-wc1',
    full_name: 'Тошматов Б. (Координатор)',
    phone: '+998901000004',
    role: 'WORK_COORDINATOR',
    object_id: null,
    demo_password: 'demo123',
  },
  {
    id: 'usr-pr1',
    full_name: 'Раҳимов С. (Прораб)',
    phone: '+998901000005',
    role: 'SITE_SUPERINTENDENT',
    object_id: 'obj-tc7',
    demo_password: 'demo123',
  },
  {
    id: 'usr-br1',
    full_name: 'Алимов Ш. (Бригадир)',
    phone: '+998901000006',
    role: 'BRIGADIR',
    object_id: 'obj-tc7',
    demo_password: 'demo123',
  },
];

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return raw.trim();
  return digits.startsWith('998') ? `+${digits}` : `+998${digits}`;
}

async function ensureSeedAuthUsers(): Promise<void> {
  if (!hasDatabaseUrl()) {
    if (usersSeeded) return;
    for (const acc of DEMO_ACCOUNTS) {
      memoryUsers.set(acc.phone, {
        id: acc.id,
        full_name: acc.full_name,
        phone: acc.phone,
        role: acc.role,
        object_id: acc.object_id,
        password_hash: hashPassword(acc.demo_password),
        is_active: true,
      });
    }
    usersSeeded = true;
    return;
  }

  if (usersSeeded) return;
  await ensurePgSchema();
  const pool = getPool();
  for (const acc of DEMO_ACCOUNTS) {
    await pool.query(
      `INSERT INTO auth_users (id, phone, full_name, role, object_id, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       ON CONFLICT (phone) DO NOTHING`,
      [acc.id, acc.phone, acc.full_name, acc.role, acc.object_id, hashPassword(acc.demo_password)]
    );
  }
  usersSeeded = true;
}

async function findUserByPhone(phone: string): Promise<StoredAuthUser | null> {
  await ensureSeedAuthUsers();
  const normalized = normalizePhone(phone);
  if (!hasDatabaseUrl()) {
    return memoryUsers.get(normalized) ?? null;
  }
  const res = await getPool().query<StoredAuthUser>(
    `SELECT id, phone, full_name, role, object_id, password_hash, is_active
     FROM auth_users WHERE phone = $1 LIMIT 1`,
    [normalized]
  );
  return res.rows[0] ?? null;
}

export async function loginWithPassword(
  phone: string,
  password: string
): Promise<{ token: string; user: AuthUser } | null> {
  const user = await findUserByPhone(phone);
  if (!user || !user.is_active) return null;
  if (!verifyPassword(password, user.password_hash)) return null;
  const authUser: AuthUser = {
    id: user.id,
    full_name: user.full_name,
    phone: user.phone,
    role: user.role,
    object_id: user.object_id,
  };
  return { token: signJwt(authUser), user: authUser };
}

export async function requestOtp(
  rawPhone: string
): Promise<{ ok: boolean; channel: 'telegram' | 'dev'; dev_otp?: string; error?: string }> {
  const user = await findUserByPhone(rawPhone);
  if (!user || !user.is_active) {
    return { ok: false, channel: 'dev', error: 'User with this phone number was not found.' };
  }

  const code = String(crypto.randomInt(100000, 999999));
  const otpId = `otp-${crypto.randomBytes(4).toString('hex')}`;
  const codeHash = hashOtp(user.phone, code);
  const expiresAt = Date.now() + OTP_TTL_MS;

  if (!hasDatabaseUrl()) {
    memoryOtps.push({ id: otpId, phone: user.phone, code_hash: codeHash, expires_at: expiresAt, used: false });
  } else {
    await ensurePgSchema();
    await getPool().query(
      `INSERT INTO auth_otps (id, phone, code_hash, expires_at, used)
       VALUES ($1, $2, $3, $4, FALSE)`,
      [otpId, user.phone, codeHash, new Date(expiresAt).toISOString()]
    );
  }

  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  const tgApiBase = (process.env.TELEGRAM_API_BASE?.trim() || 'https://api.telegram.org').replace(/\/+$/, '');
  if (tgToken && tgChatId) {
    try {
      const text = `Discover Invest ERP\nTelefon: ${user.phone}\nTasdiqlash kodi (OTP): ${code}`;
      const tgRes = await fetch(`${tgApiBase}/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: tgChatId, text }),
      });
      if (tgRes.ok) {
        return { ok: true, channel: 'telegram' };
      }
    } catch {
      // Fall back to dev OTP response if Telegram fails in test mode
    }
  }

  const exposeDevOtp = process.env.NODE_ENV !== 'production' || process.env.OTP_EXPOSE_DEV !== 'false';
  return {
    ok: true,
    channel: 'dev',
    dev_otp: exposeDevOtp ? code : undefined,
  };
}

export async function verifyOtpLogin(
  rawPhone: string,
  code: string
): Promise<{ token: string; user: AuthUser } | null> {
  const user = await findUserByPhone(rawPhone);
  if (!user || !user.is_active) return null;

  const expectedHash = hashOtp(user.phone, code.trim());
  if (!hasDatabaseUrl()) {
    const match = [...memoryOtps]
      .reverse()
      .find((o) => o.phone === user.phone && !o.used && o.expires_at >= Date.now());
    if (!match || match.code_hash !== expectedHash) return null;
    match.used = true;
  } else {
    await ensurePgSchema();
    const res = await getPool().query<{ id: string; code_hash: string }>(
      `SELECT id, code_hash FROM auth_otps
       WHERE phone = $1 AND used = FALSE AND expires_at >= NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [user.phone]
    );
    const row = res.rows[0];
    if (!row || row.code_hash !== expectedHash) return null;
    await getPool().query('UPDATE auth_otps SET used = TRUE WHERE id = $1', [row.id]);
  }

  const authUser: AuthUser = {
    id: user.id,
    full_name: user.full_name,
    phone: user.phone,
    role: user.role,
    object_id: user.object_id,
  };
  return { token: signJwt(authUser), user: authUser };
}

export function attachAuthUser(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    req.authUser = verifyJwt(token);
  } else {
    req.authUser = null;
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authRequired = process.env.AUTH_REQUIRED === 'true';
    if (!req.authUser) {
      if (authRequired) {
        res.status(401).json({ error: 'Authentication required. Please log in.' });
        return;
      }
      next();
      return;
    }

    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Access denied for role ${req.authUser.role}. Required: ${allowedRoles.join(', ')}`,
      });
      return;
    }
    next();
  };
}
