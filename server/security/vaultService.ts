import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRateLimit, recordRateFailure, resetRateLimit } from './rateLimiter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

const SCRYPT_PARAMS: ScryptParams = { N: 16384, r: 8, p: 1 };
const VAULT_RATE_KEY = 'vault:unlock';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function isCloudSyncedPath(targetPath: string): boolean {
  return /onedrive|dropbox|google\s*drive|icloud/i.test(String(targetPath || ''));
}

export interface VaultKeySlot {
  saltHex: string;
  ivHex: string;
  authTagHex: string;
  encryptedDekHex: string;
}

export interface VaultEnvelope {
  version: 1;
  cipher: 'aes-256-gcm';
  kdf: {
    algorithm: 'scrypt';
    N: number;
    r: number;
    p: number;
    keyLen: number;
  };
  masterSlot: VaultKeySlot;
  recoverySlot: VaultKeySlot;
  createdAt: string;
  updatedAt: string;
}

export function getDataDir(): string {
  const override = (process.env.GASTRO_DATA_DIR || '').trim();
  if (override) return path.resolve(override);
  return path.resolve(__dirname, '../../data');
}

export function getDatabasePath(): string {
  return path.join(getDataDir(), 'erp_database.sqlite');
}

export function getVaultKeyPath(): string {
  return path.join(getDataDir(), 'vault.key.json');
}

export function isPlainSqliteFile(filePath: string): boolean {
  if (!fs.existsSync(filePath)) return false;
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(16);
      const read = fs.readSync(fd, buf, 0, 16, 0);
      if (read < 16) return false;
      return buf.toString('utf8') === 'SQLite format 3\0';
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export function readVaultEnvelope(): VaultEnvelope | null {
  const keyPath = getVaultKeyPath();
  if (!fs.existsSync(keyPath)) return null;
  try {
    const raw = fs.readFileSync(keyPath, 'utf8');
    const parsed = JSON.parse(raw) as VaultEnvelope;
    if (
      parsed &&
      parsed.version === 1 &&
      parsed.masterSlot?.encryptedDekHex &&
      parsed.recoverySlot?.encryptedDekHex
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function isVaultInitialized(): boolean {
  return readVaultEnvelope() !== null;
}

function generateRecoveryCode(): string {
  const bytes = crypto.randomBytes(24);
  let raw = '';
  for (let i = 0; i < 24; i++) {
    raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  }
  return raw.match(/.{1,4}/g)!.join('-');
}

function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function wrapDekWithSecret(dekBuf: Buffer, secret: string, kdfParams: ScryptParams = SCRYPT_PARAMS): VaultKeySlot {
  const salt = crypto.randomBytes(16);
  const kek = crypto.scryptSync(secret, salt, 32, kdfParams);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
  const encrypted = Buffer.concat([cipher.update(dekBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    saltHex: salt.toString('hex'),
    ivHex: iv.toString('hex'),
    authTagHex: authTag.toString('hex'),
    encryptedDekHex: encrypted.toString('hex')
  };
}

function unwrapSlot(slot: VaultKeySlot, secret: string, kdfParams: ScryptParams = SCRYPT_PARAMS): Buffer {
  const salt = Buffer.from(slot.saltHex, 'hex');
  const iv = Buffer.from(slot.ivHex, 'hex');
  const authTag = Buffer.from(slot.authTagHex, 'hex');
  const encrypted = Buffer.from(slot.encryptedDekHex, 'hex');
  const kek = crypto.scryptSync(secret, salt, 32, kdfParams);
  const decipher = crypto.createDecipheriv('aes-256-gcm', kek, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export function saveVaultEnvelope(envelope: VaultEnvelope): void {
  const keyPath = getVaultKeyPath();
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  const tmpPath = `${keyPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, keyPath);
}

export function validateMasterPasswordStrength(password: string): void {
  if (typeof password !== 'string' || password.trim().length < 10) {
    throw new Error('La contraseña maestra debe tener al menos 10 caracteres.');
  }
}

export function buildVaultEnvelope(masterPassword: string): {
  dekHex: string;
  recoveryCode: string;
  envelope: VaultEnvelope;
} {
  validateMasterPasswordStrength(masterPassword);

  const dekBuf = crypto.randomBytes(32);
  const recoveryCode = generateRecoveryCode();
  const normalizedRecovery = normalizeRecoveryCode(recoveryCode);
  const now = new Date().toISOString();

  const envelope: VaultEnvelope = {
    version: 1,
    cipher: 'aes-256-gcm',
    kdf: {
      algorithm: 'scrypt',
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
      keyLen: 32
    },
    masterSlot: wrapDekWithSecret(dekBuf, masterPassword),
    recoverySlot: wrapDekWithSecret(dekBuf, normalizedRecovery),
    createdAt: now,
    updatedAt: now
  };

  return {
    dekHex: dekBuf.toString('hex'),
    recoveryCode,
    envelope
  };
}

export function getVaultLockoutRemainingSeconds(): number {
  const status = checkRateLimit(VAULT_RATE_KEY, 15 * 60_000);
  return status.allowed ? 0 : status.retryAfterSeconds;
}

export function unwrapVaultDek(secret: string, mode: 'master' | 'recovery'): string {
  const limitCheck = checkRateLimit(VAULT_RATE_KEY, 15 * 60_000);
  if (!limitCheck.allowed) {
    throw new Error(`VAULT_LOCKOUT:${limitCheck.retryAfterSeconds}`);
  }

  const envelope = readVaultEnvelope();
  if (!envelope) {
    throw new Error('La bóveda aún no ha sido inicializada.');
  }

  const slot = mode === 'recovery' ? envelope.recoverySlot : envelope.masterSlot;
  const candidate = mode === 'recovery' ? normalizeRecoveryCode(secret || '') : String(secret || '');
  const kdf = envelope.kdf
    ? { N: envelope.kdf.N, r: envelope.kdf.r, p: envelope.kdf.p }
    : SCRYPT_PARAMS;

  try {
    const dekBuf = unwrapSlot(slot, candidate, kdf);
    if (dekBuf.length !== 32) {
      throw new Error('DEK inválida');
    }
    resetRateLimit(VAULT_RATE_KEY);
    return dekBuf.toString('hex');
  } catch {
    const fail = recordRateFailure(VAULT_RATE_KEY, 3, 15 * 60_000, [30, 60, 300]);
    if (fail.locked) {
      throw new Error(`VAULT_LOCKOUT:${fail.retryAfterSeconds}`);
    }
    throw new Error(
      mode === 'recovery'
        ? 'Código de recuperación incorrecto.'
        : 'Contraseña maestra incorrecta.'
    );
  }
}

export function rotateMasterPassword(
  currentSecret: string,
  mode: 'master' | 'recovery',
  newMasterPassword: string
): void {
  validateMasterPasswordStrength(newMasterPassword);
  const envelope = readVaultEnvelope();
  if (!envelope) {
    throw new Error('La bóveda aún no ha sido inicializada.');
  }
  const dekHex = unwrapVaultDek(currentSecret, mode);
  const dekBuf = Buffer.from(dekHex, 'hex');
  const kdf = envelope.kdf
    ? { N: envelope.kdf.N, r: envelope.kdf.r, p: envelope.kdf.p }
    : SCRYPT_PARAMS;

  const updated: VaultEnvelope = {
    ...envelope,
    masterSlot: wrapDekWithSecret(dekBuf, newMasterPassword, kdf),
    updatedAt: new Date().toISOString()
  };
  saveVaultEnvelope(updated);
}

// ============================================================================
// CIFRADO DE SECRETOS EN RAM (API TOKENS SUNAT) DERIVADO DE LA DEK VÍA HKDF
// ============================================================================

const SECRETS_HKDF_SALT = Buffer.from('gastroerp-vault-hkdf-salt-v1', 'utf8');
const SECRETS_HKDF_INFO = Buffer.from('gastroerp-fiscal-secrets-v1', 'utf8');
let runtimeSecretsKey: Buffer | null = null;

export function setRuntimeSecretsKeyFromDek(dekHex: string): void {
  if (!/^[0-9a-fA-F]{64}$/.test(dekHex)) {
    throw new Error('DEK inválida para derivar clave de secretos.');
  }
  clearRuntimeSecretsKey();
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(dekHex, 'hex'),
    SECRETS_HKDF_SALT,
    SECRETS_HKDF_INFO,
    32
  );
  runtimeSecretsKey = Buffer.from(derived);
}

export function clearRuntimeSecretsKey(): void {
  if (runtimeSecretsKey) {
    runtimeSecretsKey.fill(0);
    runtimeSecretsKey = null;
  }
}

export function isSecretsKeyReady(): boolean {
  return runtimeSecretsKey !== null;
}

export function encryptSecret(plainText: string): string {
  if (!runtimeSecretsKey) {
    throw new Error('VAULT_LOCKED: La bóveda debe estar desbloqueada para cifrar secretos.');
  }
  const clean = String(plainText || '');
  if (!clean) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', runtimeSecretsKey, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText: string): string {
  if (!runtimeSecretsKey) {
    throw new Error('VAULT_LOCKED: La bóveda debe estar desbloqueada para descifrar secretos.');
  }
  const raw = String(cipherText || '').trim();
  if (!raw) return '';
  const parts = raw.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Formato de secreto cifrado inválido.');
  }
  const [, ivHex, authTagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    runtimeSecretsKey,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final()
  ]);
  return plain.toString('utf8');
}

export function maskSecret(plainText: string): string {
  const clean = String(plainText || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}
