import { PasswordHash } from '../types/kirwa';

const ITERATIONS = 25000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : '0' + hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function fallbackDigest(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export async function hashSecret(secret: string, existingSalt?: string): Promise<PasswordHash> {
  const salt = existingSalt || randomSalt();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveBits'],
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: hexToBytes(salt).buffer as ArrayBuffer,
        iterations: ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      256,
    );
    return {
      algo: 'pbkdf2-sha256',
      salt,
      hash: bytesToHex(new Uint8Array(derived)),
      iterations: ITERATIONS,
    };
  }

  return {
    algo: 'sha256-salted',
    salt,
    hash: fallbackDigest(`${salt}:${secret}`),
  };
}

export async function verifySecret(secret: string, stored?: PasswordHash): Promise<boolean> {
  if (!stored || !stored.salt || !stored.hash) return false;
  if (stored.algo === 'pbkdf2-sha256' && typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(secret),
      { name: 'PBKDF2' },
      false,
      ['deriveBits'],
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: hexToBytes(stored.salt).buffer as ArrayBuffer,
        iterations: stored.iterations || ITERATIONS,
        hash: 'SHA-256',
      },
      keyMaterial,
      256,
    );
    return timingSafeEqual(bytesToHex(new Uint8Array(derived)), stored.hash);
  }
  return timingSafeEqual(fallbackDigest(`${stored.salt}:${secret}`), stored.hash);
}
