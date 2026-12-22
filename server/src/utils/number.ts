import { validationError } from './errors';

export function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function requireInt(value: unknown, name: string, min: number, max: number): number {
  const n = asFiniteNumber(value);
  if (n === null || !Number.isInteger(n)) {
    throw validationError(`${name} 값은 정수여야 합니다.`);
  }
  if (n < min || n > max) {
    throw validationError(`${name} 값은 ${min} 이상 ${max} 이하여야 합니다.`);
  }
  return n;
}

export function requireNumber(value: unknown, name: string, min: number, max: number): number {
  const n = asFiniteNumber(value);
  if (n === null) {
    throw validationError(`${name} 값은 숫자여야 합니다.`);
  }
  if (n < min || n > max) {
    throw validationError(`${name} 값은 ${min} 이상 ${max} 이하여야 합니다.`);
  }
  return n;
}

export function requireBoolean(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') {
    throw validationError(`${name} 값은 true 또는 false 여야 합니다.`);
  }
  return value;
}

export function requireString(
  value: unknown,
  name: string,
  options: { min?: number; max?: number; optional?: boolean; pattern?: RegExp } = {},
): string {
  const { min = 1, max = 2000, optional = false, pattern } = options;
  if (value === undefined || value === null) {
    if (optional) return '';
    throw validationError(`${name} 값은 필수입니다.`);
  }
  if (typeof value !== 'string') {
    throw validationError(`${name} 값은 문자열이어야 합니다.`);
  }
  const trimmed = value.trim();
  if (trimmed.length < min) {
    if (optional && trimmed.length === 0) return '';
    throw validationError(`${name} 값은 최소 ${min}자 이상이어야 합니다.`);
  }
  if (trimmed.length > max) {
    throw validationError(`${name} 값은 최대 ${max}자 이하여야 합니다.`);
  }
  if (pattern && !pattern.test(trimmed)) {
    throw validationError(`${name} 값의 형식이 올바르지 않습니다.`);
  }
  return trimmed;
}

export function requireStringArray(value: unknown, name: string, maxItems = 200): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw validationError(`${name} 값은 배열이어야 합니다.`);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') throw validationError(`${name} 값의 항목은 문자열이어야 합니다.`);
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > 128) throw validationError(`${name} 값의 항목이 너무 깁니다.`);
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  if (out.length > maxItems) throw validationError(`${name} 값은 최대 ${maxItems}개까지 가능합니다.`);
  return out;
}

export function roundTo(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('ko-KR');
}

export function todayStartKst(now = new Date()): Date {
  // Daily limits use KST (UTC+9).
  const kstOffset = 9 * 60 * 60 * 1000;
  const kst = new Date(now.getTime() + kstOffset);
  const startUtc = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  return new Date(startUtc - kstOffset);
}
