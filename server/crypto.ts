import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let cachedKey: Buffer | null = null;

function getVaultKey(dataDir: string): Buffer {
  if (cachedKey) return cachedKey;

  const envKey = process.env.VAULT_KEY?.trim();
  if (envKey) {
    cachedKey = crypto.createHash('sha256').update(envKey).digest();
    return cachedKey;
  }

  const keyFile = path.join(dataDir, '.vault.key');
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, 'utf8').trim();
    const buf = Buffer.from(raw, 'hex');
    if (buf.length === 32) {
      cachedKey = buf;
      return cachedKey;
    }
  }

  const fresh = crypto.randomBytes(32);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(keyFile, fresh.toString('hex') + '\n', { mode: 0o600 });
  cachedKey = fresh;
  return cachedKey;
}

export function ensureVaultKey(dataDir: string): void {
  getVaultKey(dataDir);
}

export function encryptSecret(plaintext: string, dataDir: string): string {
  if (!plaintext) return '';
  const key = getVaultKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(stored: string, dataDir: string): string {
  if (!stored) return '';
  const parts = stored.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const [, ivHex, tagHex, cipherHex] = parts;
    const key = getVaultKey(dataDir);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}
