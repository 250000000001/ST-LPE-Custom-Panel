import { rpgActionMethod, validRpgBinding, validRpgPredicate } from './rpgBridge.js';
import {
    cleanKey,
    cleanText,
    clone,
    deepFreeze,
    isPlainObject,
    snapToStep,
    toNumber,
} from './util.js';
import {
    normalizeAspectRatio,
    normalizePhotoAlt,
    normalizePhotoFit,
    sanitizePhotoUrl,
} from './photo.js';

export const PANEL_SCHEMA_VERSION = 1;

export const PANEL_LIMITS = Object.freeze({
    sections: 24,
    cardsPerSection: 24,
    trackersPerCard: 40,
    elementsPerCard: 40,
    photosPerCard: 20,
    statusOptions: 24,
    titleLength: 120,
    descriptionLength: 1000,
    helpLength: 500,
});

const TRACKER_TYPES = new Set(['numeric', 'gauge', 'counter', 'status']);
const ELEMENT_TYPES = new Set(['button', 'toggle', 'counter', 'trigger']);
const ACTION_KINDS = new Set(['none', 'set', 'delta', 'toggle', 'cycleStatus', 'event']);
const CARD_LAYOUTS = new Set(['list', 'grid']);

function uniqueId(raw, fallback, used) {
    const base = cleanKey(raw, fallback) || fallback;
    if (!used.has(base)) {
        used.add(base);
        return base;
    }
    let index = 2;
    while (used.has(`${base}-${index}`)) index += 1;
    const next = `${base}-${index}`;
    used.add(next);
    return next;
}

function normalizeBounds(raw, defaults) {
    const min = toNumber(raw?.min, defaults.min);
    const max = toNumber(raw?.max, defaults.max);
    const low = Math.min(min, max);
    const high = Math.max(min, max);
    const step = Math.max(Math.abs(toNumber(raw?.step, defaults.step)), 0.0001);
    return { min: low, max: high, step };
}

function normalizeRpgRule(source, warnings) {
    if (source.rpgRule === undefined) return {};
    const rule = source.rpgRule;
    if (!isPlainObject(rule) || !Object.keys(rule).every((key) =>
        ['visibleWhen', 'enabledWhen'].includes(key) && validRpgPredicate(rule[key]))) {
        warnings.push('RPG: invalid visibility or enablement rule');
        // Keep invalid gates closed even when callers only consume the normalized panel.
        return { rpgRule: { invalid: true } };
    }
    return { rpgRule: clone(rule) };
}

function normalizeTracker(raw, fallbackId, usedIds, warnings) {
    const source = isPlainObject(raw) ? raw : {};
    const requestedType = String(source.type ?? 'numeric').toLowerCase();
    const type = TRACKER_TYPES.has(requestedType) ? requestedType : 'numeric';
    if (requestedType !== type) warnings.push(`tracker type "${requestedType}" replaced with numeric`);
    const id = uniqueId(source.id, fallbackId, usedIds);
    const base = {
        id,
        type,
        label: cleanText(source.label, id, PANEL_LIMITS.titleLength),
        help: cleanText(source.help, '', PANEL_LIMITS.helpLength),
        unit: cleanText(source.unit, '', 24),
        ...normalizeRpgRule(source, warnings),
        ...(validRpgBinding(source.rpgBinding) ? { rpgBinding: source.rpgBinding } : {}),
    };
    if (source.rpgBinding !== undefined && !validRpgBinding(source.rpgBinding)) warnings.push('RPG: invalid tracker binding');
    if (type === 'status') {
        const options = Array.isArray(source.options)
            ? [...new Set(source.options.map((item) => cleanText(item, '', 80)).filter(Boolean))].slice(0, PANEL_LIMITS.statusOptions)
            : [];
        const safeOptions = options.length ? options : ['Stable', 'Strained', 'Critical'];
        const value = cleanText(source.value, safeOptions[0], 80);
        return { ...base, value: safeOptions.includes(value) ? value : safeOptions[0], options: safeOptions };
    }
    const defaults = type === 'gauge'
        ? { min: 0, max: 100, step: 1 }
        : type === 'counter'
            ? { min: 0, max: 9999, step: 1 }
            : { min: -999999, max: 999999, step: 1 };
    const bounds = normalizeBounds(source, defaults);
    const value = snapToStep(toNumber(source.value, type === 'gauge' ? bounds.max : bounds.min), bounds.min, bounds.max, bounds.step);
    return { ...base, ...bounds, value };
}

function normalizeAction(raw, usedTrackerIds, usedElementIds, warnings) {
    const source = isPlainObject(raw) ? raw : {};
    const requested = String(source.kind ?? 'none').toLowerCase();
    const requestedKind = requested === 'cyclestatus' ? 'cycleStatus' : requested;
    const kind = ACTION_KINDS.has(requestedKind) ? requestedKind : 'none';
    if (requestedKind !== kind) warnings.push(`action kind "${requestedKind}" replaced with none`);
    if (kind === 'none') return { kind: 'none' };
    if (kind === 'event') {
        const name = cleanText(source.name, '', 120);
        return name ? { kind, name } : { kind: 'event', name: 'custom-panel-action' };
    }
    const target = cleanText(source.target, '', 80);
    if (!target) {
        warnings.push('action target was empty');
        return { kind: 'none' };
    }
    const action = { kind, target };
    if (kind === 'set') action.value = source.value;
    if (kind === 'delta') action.value = toNumber(source.value, 0);
    return action;
}

function normalizeElement(raw, fallbackId, usedIds, usedTrackerIds, usedElementIds, warnings) {
    const source = isPlainObject(raw) ? raw : {};
    const requestedType = String(source.type ?? 'button').toLowerCase();
    const type = ELEMENT_TYPES.has(requestedType) ? requestedType : 'button';
    if (requestedType !== type) warnings.push(`element type "${requestedType}" replaced with button`);
    const id = uniqueId(source.id, fallbackId, usedIds);
    const base = {
        id,
        type,
        label: cleanText(source.label, id, PANEL_LIMITS.titleLength),
        help: cleanText(source.help, '', PANEL_LIMITS.helpLength),
    };
    Object.assign(base, normalizeRpgRule(source, warnings));
    if (source.rpgAction !== undefined) {
        if (!['button', 'trigger'].includes(type) || !rpgActionMethod(source.rpgAction)) {
            warnings.push('RPG: invalid action or action control type');
        } else {
            base.rpgAction = { kind: source.rpgAction.kind, args: clone(source.rpgAction.args) };
        }
    }
    if (type === 'toggle') {
        return { ...base, value: Boolean(source.value) };
    }
    if (type === 'counter') {
        const bounds = normalizeBounds(source, { min: 0, max: 9999, step: 1 });
        return {
            ...base,
            ...bounds,
            value: snapToStep(toNumber(source.value, bounds.min), bounds.min, bounds.max, bounds.step),
        };
    }
    return {
        ...base,
        action: normalizeAction(source.action, usedTrackerIds, usedElementIds, warnings),
    };
}

function normalizePhoto(raw, fallbackId, usedIds, warnings) {
    const source = isPlainObject(raw) ? raw : {};
    const id = uniqueId(source.id, fallbackId, usedIds);
    const srcResult = sanitizePhotoUrl(source.src === undefined ? '' : source.src);
    const fallbackResult = sanitizePhotoUrl(source.fallbackSrc === undefined ? '' : source.fallbackSrc);
    if (!srcResult.ok) warnings.push(`photo "${id}" src rejected: ${srcResult.reason}`);
    if (!fallbackResult.ok) warnings.push(`photo "${id}" fallbackSrc rejected: ${fallbackResult.reason}`);
    return {
        id,
        label: cleanText(source.label, 'Portrait', PANEL_LIMITS.titleLength),
        alt: normalizePhotoAlt(source.alt, cleanText(source.label, 'Portrait', 120)),
        src: srcResult.ok ? srcResult.url : '',
        fallbackSrc: fallbackResult.ok ? fallbackResult.url : '',
        aspect: normalizeAspectRatio(source.aspect),
        fit: normalizePhotoFit(source.fit),
        placeholder: cleanText(source.placeholder, 'Image unavailable', 120),
    };
}

function normalizeCard(raw, fallbackId, usedCardIds, usedTrackerIds, usedElementIds, usedPhotoIds, warnings) {
    const source = isPlainObject(raw) ? raw : {};
    const id = uniqueId(source.id, fallbackId, usedCardIds);
    const layout = CARD_LAYOUTS.has(String(source.layout ?? '').toLowerCase())
        ? String(source.layout).toLowerCase()
        : 'list';
    const trackers = [];
    for (const [index, tracker] of (Array.isArray(source.trackers) ? source.trackers : []).slice(0, PANEL_LIMITS.trackersPerCard).entries()) {
        trackers.push(normalizeTracker(tracker, `tracker-${index + 1}`, usedTrackerIds, warnings));
    }
    const elements = [];
    for (const [index, element] of (Array.isArray(source.elements) ? source.elements : []).slice(0, PANEL_LIMITS.elementsPerCard).entries()) {
        elements.push(normalizeElement(element, `element-${index + 1}`, usedElementIds, usedTrackerIds, usedElementIds, warnings));
    }
    const photos = [];
    for (const [index, photo] of (Array.isArray(source.photos) ? source.photos : []).slice(0, PANEL_LIMITS.photosPerCard).entries()) {
        photos.push(normalizePhoto(photo, `photo-${index + 1}`, usedPhotoIds, warnings));
    }
    return {
        id,
        title: cleanText(source.title, id, PANEL_LIMITS.titleLength),
        description: cleanText(source.description, '', PANEL_LIMITS.descriptionLength),
        layout,
        ...normalizeRpgRule(source, warnings),
        trackers,
        elements,
        photos,
    };
}

function normalizeSection(raw, fallbackId, usedSectionIds, usedCardIds, usedTrackerIds, usedElementIds, usedPhotoIds, warnings) {
    const source = isPlainObject(raw) ? raw : {};
    const id = uniqueId(source.id, fallbackId, usedSectionIds);
    const rawCards = Array.isArray(source.cards)
        ? source.cards
        : (Array.isArray(source.trackers) || Array.isArray(source.elements) || Array.isArray(source.photos)
            ? [{ id: `${id}-card`, title: source.title, trackers: source.trackers, elements: source.elements, photos: source.photos }]
            : []);
    const cards = [];
    for (const [index, card] of rawCards.slice(0, PANEL_LIMITS.cardsPerSection).entries()) {
        cards.push(normalizeCard(card, `${id}-card-${index + 1}`, usedCardIds, usedTrackerIds, usedElementIds, usedPhotoIds, warnings));
    }
    return {
        id,
        title: cleanText(source.title, id, PANEL_LIMITS.titleLength),
        description: cleanText(source.description, '', PANEL_LIMITS.descriptionLength),
        cards,
    };
}

export function buildPanelIndex(panel) {
    const trackers = new Map();
    const elements = new Map();
    const photos = new Map();
    const cards = new Map();
    for (const section of panel?.sections ?? []) {
        for (const card of section.cards ?? []) {
            cards.set(card.id, { section, card });
            for (const tracker of card.trackers ?? []) trackers.set(tracker.id, { section, card, tracker });
            for (const element of card.elements ?? []) elements.set(element.id, { section, card, element });
            for (const photo of card.photos ?? []) photos.set(photo.id, { section, card, photo });
        }
    }
    return { trackers, elements, photos, cards };
}

export function normalizePanel(raw) {
    const source = isPlainObject(raw) ? raw : {};
    const warnings = [];
    const usedSectionIds = new Set();
    const usedCardIds = new Set();
    const usedTrackerIds = new Set();
    const usedElementIds = new Set();
    const usedPhotoIds = new Set();
    const rawSections = Array.isArray(source.sections)
        ? source.sections
        : (Array.isArray(source.cards) || Array.isArray(source.trackers) || Array.isArray(source.elements) || Array.isArray(source.photos)
            ? [{ id: 'main', title: source.title, cards: source.cards, trackers: source.trackers, elements: source.elements, photos: source.photos }]
            : []);
    const sections = [];
    for (const [index, section] of rawSections.slice(0, PANEL_LIMITS.sections).entries()) {
        sections.push(normalizeSection(
            section,
            `section-${index + 1}`,
            usedSectionIds,
            usedCardIds,
            usedTrackerIds,
            usedElementIds,
            usedPhotoIds,
            warnings,
        ));
    }
    const panel = {
        version: PANEL_SCHEMA_VERSION,
        id: uniqueId(source.id, 'custom-panel', new Set()),
        title: cleanText(source.title, 'LPE Custom Panel', PANEL_LIMITS.titleLength),
        subtitle: cleanText(source.subtitle, '', PANEL_LIMITS.descriptionLength),
        accent: cleanText(source.accent, '', 32),
        sections,
    };
    for (const section of panel.sections) {
        for (const card of section.cards) {
            for (const element of card.elements) {
                if (element.action && !['none', 'event'].includes(element.action.kind)) {
                    const target = element.action.target;
                    const targetExists = usedTrackerIds.has(target) || usedElementIds.has(target);
                    if (!targetExists) {
                        warnings.push(`element "${element.id}" action target "${target}" was not found`);
                        element.action = { kind: 'none' };
                    } else if (element.action.kind === 'delta' && !usedTrackerIds.has(target)) {
                        warnings.push(`element "${element.id}" delta target "${target}" is not a tracker`);
                        element.action = { kind: 'none' };
                    } else if (element.action.kind === 'toggle' && !usedElementIds.has(target)) {
                        warnings.push(`element "${element.id}" toggle target "${target}" is not an interactive element`);
                        element.action = { kind: 'none' };
                    }
                }
            }
        }
    }
    return { panel, warnings };
}

export function validatePanelDefinition(raw) {
    const errors = [];
    if (!isPlainObject(raw)) {
        errors.push('panel definition must be an object');
        return { ok: false, panel: createDefaultPanel(), errors, warnings: [] };
    }
    const { panel, warnings } = normalizePanel(raw);
    errors.push(...warnings.filter((warning) => warning.startsWith('RPG:')));
    if (!panel.sections.length) errors.push('panel must contain at least one section');
    if (!panel.sections.some((section) => section.cards.length)) errors.push('panel must contain at least one card');
    return { ok: errors.length === 0, panel, errors, warnings };
}

export function parsePanelJson(text) {
    if (typeof text !== 'string' || !text.trim()) {
        return { ok: false, panel: createDefaultPanel(), errors: ['panel JSON is empty'], warnings: [] };
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        return { ok: false, panel: createDefaultPanel(), errors: [`invalid panel JSON: ${error.message}`], warnings: [] };
    }
    return validatePanelDefinition(parsed);
}

export function createDefaultPanel() {
    return deepFreeze(clone({
        version: PANEL_SCHEMA_VERSION,
        id: 'lpe-custom-panel-example',
        title: 'LPE Custom Panel',
        subtitle: 'Creator-defined HUD, trackers, actions, and portraits',
        accent: '#9AD6CF',
        sections: [
            {
                id: 'vitals',
                title: 'Vitals',
                description: 'Creator-defined trackers and interactive controls.',
                cards: [
                    {
                        id: 'core',
                        title: 'Core',
                        layout: 'grid',
                        trackers: [
                            { id: 'hp', type: 'gauge', label: 'HP', value: 100, min: 0, max: 100, step: 1 },
                            { id: 'focus', type: 'numeric', label: 'Focus', value: 3, min: 0, max: 10, step: 1 },
                            { id: 'condition', type: 'status', label: 'Condition', value: 'Stable', options: ['Stable', 'Strained', 'Critical'] },
                            { id: 'supplies', type: 'counter', label: 'Supplies', value: 5, min: 0, max: 20, step: 1 },
                        ],
                        elements: [
                            { id: 'rest', type: 'button', label: 'Rest (+10 HP)', action: { kind: 'delta', target: 'hp', value: 10 } },
                            { id: 'steady', type: 'toggle', label: 'Steady stance', value: false },
                            { id: 'supply-counter', type: 'counter', label: 'Quick supplies', value: 5, min: 0, max: 20, step: 1 },
                        ],
                        photos: [
                            {
                                id: 'portrait',
                                label: 'Portrait',
                                alt: 'Linked character portrait',
                                src: '',
                                fallbackSrc: '',
                                aspect: '3 / 4',
                                fit: 'cover',
                                placeholder: 'No portrait linked',
                            },
                        ],
                    },
                ],
            },
            {
                id: 'scene',
                title: 'Scene',
                cards: [
                    {
                        id: 'scene-actions',
                        title: 'Scene Actions',
                        layout: 'list',
                        elements: [
                            { id: 'advance', type: 'trigger', label: 'Advance Scene', action: { kind: 'event', name: 'advance-scene' } },
                        ],
                    },
                ],
            },
        ],
    }));
}
