import { buildPanelIndex } from './schema.js';
import { sanitizePhotoUrl } from './photo.js';
import { clone, isPlainObject, snapToStep, toNumber } from './util.js';

export const RUNTIME_STATE_VERSION = 1;

export function defaultTrackerValue(tracker) {
    if (tracker.type === 'status') {
        const options = Array.isArray(tracker.options) && tracker.options.length ? tracker.options : ['Stable'];
        return options.includes(tracker.value) ? tracker.value : options[0];
    }
    return snapToStep(toNumber(tracker.value, tracker.min ?? 0), tracker.min ?? 0, tracker.max ?? 0, tracker.step ?? 1);
}

export function defaultElementValue(element) {
    if (element.type === 'toggle') return Boolean(element.value);
    if (element.type === 'counter') {
        return snapToStep(toNumber(element.value, element.min ?? 0), element.min ?? 0, element.max ?? 0, element.step ?? 1);
    }
    return null;
}

export function createRuntimeState(panel) {
    const index = buildPanelIndex(panel);
    const trackers = {};
    const elements = {};
    for (const [id, { tracker }] of index.trackers) {
        if (!tracker.rpgBinding) trackers[id] = defaultTrackerValue(tracker);
    }
    for (const [id, entry] of index.elements) {
        const value = defaultElementValue(entry.element);
        if (value !== null) elements[id] = value;
    }
    return {
        version: RUNTIME_STATE_VERSION,
        trackers,
        elements,
        photos: {},
    };
}

function normalizeTrackerValue(tracker, value) {
    if (tracker.type === 'status') {
        const options = Array.isArray(tracker.options) && tracker.options.length ? tracker.options : ['Stable'];
        const candidate = typeof value === 'string' ? value : '';
        return options.includes(candidate) ? candidate : options[0];
    }
    return snapToStep(toNumber(value, defaultTrackerValue(tracker)), tracker.min ?? 0, tracker.max ?? 0, tracker.step ?? 1);
}

function normalizeElementValue(element, value) {
    if (element.type === 'toggle') return Boolean(value);
    if (element.type === 'counter') {
        return snapToStep(toNumber(value, defaultElementValue(element)), element.min ?? 0, element.max ?? 0, element.step ?? 1);
    }
    return undefined;
}

export function normalizeRuntimeState(raw, panel) {
    const state = createRuntimeState(panel);
    const source = isPlainObject(raw) ? raw : {};
    const index = buildPanelIndex(panel);
    if (isPlainObject(source.trackers)) {
        for (const [id, entry] of index.trackers) {
            if (!entry.tracker.rpgBinding && Object.prototype.hasOwnProperty.call(source.trackers, id)) {
                state.trackers[id] = normalizeTrackerValue(entry.tracker, source.trackers[id]);
            }
        }
    }
    if (isPlainObject(source.elements)) {
        for (const [id, entry] of index.elements) {
            if (!Object.prototype.hasOwnProperty.call(source.elements, id)) continue;
            const value = normalizeElementValue(entry.element, source.elements[id]);
            if (value !== undefined) state.elements[id] = value;
        }
    }
    if (isPlainObject(source.photos)) {
        for (const [id] of index.photos) {
            if (!Object.prototype.hasOwnProperty.call(source.photos, id)) continue;
            const result = sanitizePhotoUrl(source.photos[id]);
            if (result.ok && result.url) state.photos[id] = result.url;
        }
    }
    return state;
}

export function cloneRuntimeState(state) {
    return clone(state);
}
