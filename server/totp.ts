import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(numBytes = 20): string {
  return base32Encode(crypto.randomBytes(numBytes));
}

export function buildOtpAuthUri(params: { issuer: string; email: string; secret: string }): string {
  const label = encodeURIComponent(`${params.issuer}:${params.email}`);
  const issuer = encodeURIComponent(params.issuer);
  return `otpauth://totp/${label}?secret=${params.secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

export function computeTotpCode(secret: string, timeMs = Date.now(), stepSec = 30): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timeMs / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCodeWithStep(
  secret: string,
  rawCode: string,
  window = 1,
  nowMs = Date.now(),
  stepSec = 30
): number | null {
  if (base32Decode(secret).length < 10) return null;
  const code = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return null;
  const codeBuf = Buffer.from(code, 'utf8');
  const baseStep = Math.floor(nowMs / 1000 / stepSec);
  for (let delta = -window; delta <= window; delta++) {
    const step = baseStep + delta;
    const expected = computeTotpCode(secret, step * stepSec * 1000, stepSec);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === codeBuf.length && crypto.timingSafeEqual(expectedBuf, codeBuf)) {
      return step;
    }
  }
  return null;
}

export function verifyTotpCode(secret: string, rawCode: string, window = 1, nowMs = Date.now()): boolean {
  return verifyTotpCodeWithStep(secret, rawCode, window, nowMs) !== null;
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    // 64-bit entropy per single-use recovery code
    const raw = crypto.randomBytes(8).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

const CHALLENGE_TTL_MS = 5 * 60_000;

export function createTotpChallengeToken(userId: string, signingKey: string): string {
  const exp = Date.now() + CHALLENGE_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyTotpChallengeToken(token: string, signingKey: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { uid?: string; exp?: number };
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}
