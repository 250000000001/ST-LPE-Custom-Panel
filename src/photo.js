import { cleanText, toNumber } from './util.js';

export const MAX_PHOTO_URL_LENGTH = 500000;
export const MAX_PHOTO_ALT_LENGTH = 240;
export const PHOTO_FIT_MODES = Object.freeze(['cover', 'contain', 'fill']);
export const DEFAULT_PHOTO_ASPECT = '3 / 4';
export const DEFAULT_PHOTO_FIT = 'cover';

const DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,[A-Za-z0-9+/=\s]+$/i;
const SAFE_RELATIVE_RE = /^(?:\.{0,2}\/)?[A-Za-z0-9._~!$&'()*+,;=:@%/-]+(?:\?[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*)?(?:#[A-Za-z0-9._~!$&'()*+,;=:@%/?-]*)?$/;

function stripControls(value) {
    return String(value).replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

export function sanitizePhotoUrl(input) {
    if (typeof input !== 'string') {
        return { ok: false, url: '', reason: 'photo URL must be a string' };
    }
    const raw = stripControls(input);
    if (!raw) return { ok: true, url: '', reason: '' };
    if (raw.length > MAX_PHOTO_URL_LENGTH) {
        return { ok: false, url: '', reason: 'photo URL is too long' };
    }
    if (/^data:/i.test(raw)) {
        if (!DATA_IMAGE_RE.test(raw)) {
            return { ok: false, url: '', reason: 'only raster image data URLs are allowed' };
        }
        return { ok: true, url: raw, reason: '' };
    }
    if (/^\/\//.test(raw)) {
        return { ok: false, url: '', reason: 'protocol-relative URLs are not allowed' };
    }
    if (raw.includes('\\')) {
        return { ok: false, url: '', reason: 'backslashes are not allowed in photo URLs' };
    }
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)) {
        let parsed;
        try {
            parsed = new URL(raw);
        } catch {
            return { ok: false, url: '', reason: 'invalid absolute photo URL' };
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return { ok: false, url: '', reason: `unsupported photo scheme: ${parsed.protocol}` };
        }
        if (!parsed.hostname) {
            return { ok: false, url: '', reason: 'photo URL is missing a host' };
        }
        if (parsed.username || parsed.password) {
            return { ok: false, url: '', reason: 'credentials in photo URLs are not allowed' };
        }
        return { ok: true, url: parsed.href, reason: '' };
    }
    if (!SAFE_RELATIVE_RE.test(raw) || raw.startsWith('//')) {
        return { ok: false, url: '', reason: 'unsafe relative photo path' };
    }
    return { ok: true, url: raw, reason: '' };
}

export function isSafePhotoUrl(input) {
    return sanitizePhotoUrl(input).ok;
}

export function normalizeAspectRatio(value, fallback = DEFAULT_PHOTO_ASPECT) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return `${value} / 1`;
    }
    if (typeof value !== 'string') return fallback;
    const raw = value.trim().replace(/\s+/g, '');
    if (!raw) return fallback;
    const parts = raw.includes(':') ? raw.split(':') : raw.split('/');
    if (parts.length === 2) {
        const width = toNumber(parts[0], 0);
        const height = toNumber(parts[1], 0);
        if (width > 0 && height > 0) return `${width} / ${height}`;
    }
    const single = toNumber(raw, 0);
    if (single > 0) return `${single} / 1`;
    return fallback;
}

export function normalizePhotoFit(value, fallback = DEFAULT_PHOTO_FIT) {
    const fit = String(value ?? '').trim().toLowerCase();
    return PHOTO_FIT_MODES.includes(fit) ? fit : fallback;
}

export function normalizePhotoAlt(value, fallback = '') {
    return cleanText(value, fallback, MAX_PHOTO_ALT_LENGTH);
}

export function resolvePhotoSources(photo = {}, override = '') {
    const candidates = [];
    const push = (value) => {
        const result = sanitizePhotoUrl(value);
        if (result.ok && result.url && !candidates.includes(result.url)) candidates.push(result.url);
    };
    push(override);
    push(photo?.src);
    push(photo?.fallbackSrc);
    return candidates;
}

export function photoPlaceholderText(photo = {}) {
    return cleanText(photo?.placeholder, 'Image unavailable', 120);
}

export function photoDisplay(photo = {}, override = '') {
    return {
        sources: resolvePhotoSources(photo, override),
        aspectRatio: normalizeAspectRatio(photo?.aspect),
        fit: normalizePhotoFit(photo?.fit),
        alt: normalizePhotoAlt(photo?.alt, cleanText(photo?.label, 'Portrait', 120)),
        label: cleanText(photo?.label, 'Portrait', 120),
        placeholder: photoPlaceholderText(photo),
    };
}

export function nextPhotoSource(sources, index = 0) {
    const list = Array.isArray(sources) ? sources : [];
    const cursor = Number.isInteger(index) ? index : 0;
    if (cursor >= list.length) return { done: true, src: '', index: cursor };
    return { done: false, src: list[cursor], index: cursor + 1 };
}
