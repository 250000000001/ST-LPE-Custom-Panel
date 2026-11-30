export const FORBIDDEN_KEYS = Object.freeze(new Set(['__proto__', 'constructor', 'prototype']));

export function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function clone(value) {
    if (typeof structuredClone === 'function') {
        try {
            return structuredClone(value);
        } catch {
            // fall through
        }
    }
    return JSON.parse(JSON.stringify(value));
}

export function toNumber(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

export function snapToStep(value, min, max, step) {
    const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
    const clamped = clamp(Number.isFinite(value) ? value : min, min, max);
    const steps = Math.round((clamped - min) / safeStep);
    return clamp(min + steps * safeStep, min, max);
}

export function makeId(prefix = 'id') {
    try {
        const uuid = globalThis.crypto?.randomUUID?.();
        if (uuid) return `${prefix}_${uuid.replace(/-/g, '').slice(0, 12)}`;
    } catch {
        // ignore
    }
    return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function cleanText(value, fallback = '', maxLength = 240) {
    if (typeof value !== 'string' && typeof value !== 'number') return fallback;
    const text = String(value).replace(/[\u0000-\u001F\u007F]/g, ' ').trim();
    if (!text) return fallback;
    return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

export function cleanKey(value, fallback = '') {
    if (typeof value !== 'string') return fallback;
    const key = value.replace(/[^A-Za-z0-9._:-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (!key || FORBIDDEN_KEYS.has(key)) return fallback;
    return key.slice(0, 64);
}

export function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
    return value;
}
