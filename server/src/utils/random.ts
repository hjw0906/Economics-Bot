import crypto from 'crypto';

/** Cryptographically secure integer in [min, max] (inclusive). */
export function secureRandomInt(min: number, max: number): number {
  if (max < min) throw new Error('secureRandomInt: max < min');
  return crypto.randomInt(min, max + 1);
}

/** Cryptographically secure float in [0, 1). */
export function secureRandomFloat(): number {
  return crypto.randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
}

/** Returns true when roll (0..1) is below probability (0..100, percent). */
export function rollPercent(probabilityPercent: number, roll?: number): boolean {
  const r = roll ?? secureRandomFloat();
  return r * 100 < probabilityPercent;
}

export function secureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}
