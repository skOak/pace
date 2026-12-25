import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { JWTPayload } from 'jose';
import prisma from './prisma';
import { redis } from './verificationStore';

export const sessionSeconds = 90 * 24 * 3600;
export function usernameOf(value: unknown) {
  const name = typeof value === 'string' ? value.trim().normalize('NFKC').toLowerCase() : '';
  return /^[a-z0-9_\-\u4e00-\u9fff]{2,32}$/.test(name) ? name : '';
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, hash) =>
      error ? reject(error) : resolve(hash),
    );
  });
}
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString('hex');
  return ['s1', salt, (await derive(password, salt)).toString('hex')].join('.');
}
export async function passwordMatches(password: string, hash?: string) {
  // Run the same work for unknown users.
  const [kind, salt, expected] = (hash ?? '').split('.');
  const actual = await derive(password, salt || '0'.repeat(32));
  const bytes = Buffer.from(expected ?? '', 'hex');
  return kind === 's1' && actual.length === bytes.length && timingSafeEqual(actual, bytes);
}
export function validSetupCode(input: unknown) {
  const code = process.env.PACE_SETUP_CODE;
  if (!code || code.length < 16 || typeof input !== 'string') return false;
  const provided = Buffer.from(input.trim().replace(/[ -]/g, '').toUpperCase());
  const expected = Buffer.from(code.toUpperCase());
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

// Limit password work across the installation as well as per account. Do not
// trust forwarded IP headers from direct LAN clients.
export async function allowAttempt(name: string) {
  const cache = redis;
  if (!cache) return false;
  const hit = async (key: string, limit: number, seconds: number) => {
    const n = await cache.incr('pace:home:rate:' + key);
    if (n === 1) await cache.expire('pace:home:rate:' + key, seconds);
    return n <= limit;
  };
  return (await hit('all', 50, 60)) && (await hit('user:' + name, 10, 300));
}

const key = (token: string) => 'pace:home:session:' + token;
export async function issueSession(userId: string, version: number) {
  if (!redis) throw Error('Redis required');
  const store = await cookies();
  const previous = store.get('auth_token')?.value;
  const token = 'home.' + randomBytes(32).toString('hex');
  await redis.setex(key(token), sessionSeconds, JSON.stringify({ userId, version }));
  if (previous?.startsWith('home.')) await redis.del(key(previous));
  store.set('auth_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: !process.env.PACE_HOME_ORIGIN?.startsWith('http://'),
    maxAge: sessionSeconds,
  });
}
export async function revokeSession(token?: string) {
  if (token?.startsWith('home.')) await redis?.del(key(token));
}
export async function readSession(token: string): Promise<JWTPayload | null> {
  if (!redis || !/^home\.[a-f0-9]{64}$/.test(token)) return null;
  const raw = await redis.get(key(token));
  if (!raw) return null;
  const { userId, version } = JSON.parse(raw);
  const row = await prisma.homeAccount.findUnique({
    where: { userId },
    select: { username: true, version: true, user: { select: { role: true, level: true } } },
  });
  if (!row || row.version !== version || !['HOME_PARENT', 'HOME_CHILD'].includes(row.user.role))
    return null;
  return { uid: userId, username: row.username, version, role: row.user.role, level: row.user.level };
}
