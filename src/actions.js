import { buildPanelIndex } from './schema.js';
import { clone, snapToStep, toNumber } from './util.js';

function trackerNumeric(tracker, value) {
    return snapToStep(toNumber(value, tracker.value), tracker.min ?? 0, tracker.max ?? 0, tracker.step ?? 1);
}

function trackerStatus(tracker, value) {
    const options = Array.isArray(tracker.options) && tracker.options.length ? tracker.options : ['Stable'];
    const candidate = typeof value === 'string' ? value : '';
    return options.includes(candidate) ? candidate : options[0];
}

function elementCounter(element, value) {
    return snapToStep(toNumber(value, element.value), element.min ?? 0, element.max ?? 0, element.step ?? 1);
}

export function applyPanelAction(state, panel, action) {
    const next = clone(state);
    const index = buildPanelIndex(panel);
    const kind = action?.kind ?? 'none';
    const target = action?.target;
    let changed = false;
    let event = null;
    if (kind === 'event') {
        event = { kind: 'event', name: action?.name || 'custom-panel-action' };
        return { state: next, changed, event };
    }
    if (kind === 'none' || !target) return { state: next, changed, event };
    const trackerEntry = index.trackers.get(target);
    const elementEntry = index.elements.get(target);
    if (trackerEntry?.tracker.rpgBinding && kind !== 'toggle') return { state: next, changed, event };
    if (kind === 'delta') {
        if (!trackerEntry || trackerEntry.tracker.type === 'status') return { state: next, changed, event };
        const tracker = trackerEntry.tracker;
        const current = toNumber(next.trackers[target], tracker.value);
        const value = trackerNumeric(tracker, current + toNumber(action.value, 0));
        changed = value !== next.trackers[target];
        next.trackers[target] = value;
        return { state: next, changed, event };
    }
    if (kind === 'cycleStatus') {
        if (!trackerEntry || trackerEntry.tracker.type !== 'status') return { state: next, changed, event };
        const options = trackerEntry.tracker.options ?? [];
        const current = next.trackers[target];
        const position = options.indexOf(current);
        const value = options.length ? options[(position + 1) % options.length] : current;
        changed = value !== current;
        next.trackers[target] = value;
        return { state: next, changed, event };
    }
    if (kind === 'toggle') {
        if (elementEntry && elementEntry.element.type === 'toggle') {
            const value = !Boolean(next.elements[target]);
            changed = value !== next.elements[target];
            next.elements[target] = value;
            return { state: next, changed, event };
        }
        return { state: next, changed, event };
    }
    if (kind === 'set') {
        if (trackerEntry) {
            const tracker = trackerEntry.tracker;
            const value = tracker.type === 'status'
                ? trackerStatus(tracker, action.value)
                : trackerNumeric(tracker, action.value);
            changed = value !== next.trackers[target];
            next.trackers[target] = value;
            return { state: next, changed, event };
        }
        if (elementEntry) {
            const element = elementEntry.element;
            if (element.type === 'toggle') {
                const value = Boolean(action.value);
                changed = value !== next.elements[target];
                next.elements[target] = value;
            } else if (element.type === 'counter') {
                const value = elementCounter(element, action.value);
                changed = value !== next.elements[target];
                next.elements[target] = value;
            }
        }
        return { state: next, changed, event };
    }
    return { state: next, changed, event };
}
