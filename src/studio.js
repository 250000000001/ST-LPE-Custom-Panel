import { PANEL_LIMITS, parsePanelJson } from './schema.js';
import { PHOTO_FIT_MODES, photoDisplay, sanitizePhotoUrl } from './photo.js';
import { node, renderPhotoFrame } from './ui.js';
import { makeId } from './util.js';

const collections = {
    sections: { name: 'Section', max: PANEL_LIMITS.sections, defaults: () => ({ title: 'New section', cards: [] }) },
    cards: { name: 'Card', max: PANEL_LIMITS.cardsPerSection, defaults: () => ({ title: 'New card', layout: 'list', trackers: [], elements: [], photos: [] }) },
    trackers: { name: 'Tracker', max: PANEL_LIMITS.trackersPerCard, defaults: () => ({ label: 'New tracker', type: 'numeric', min: 0, max: 100, step: 1, value: 0 }) },
    elements: { name: 'Control', max: PANEL_LIMITS.elementsPerCard, defaults: () => ({ label: 'New control', type: 'button', action: { kind: 'none' } }) },
    photos: { name: 'Photo', max: PANEL_LIMITS.photosPerCard, defaults: () => ({ label: 'New photo', src: '', fallbackSrc: '', aspect: '3 / 4', fit: 'cover' }) },
};

export function validateStudioJson(json) {
    const result = parsePanelJson(json);
    const unsafePhotos = result.warnings.filter((warning) => /^photo ".+" (src|fallbackSrc) rejected:/.test(warning));
    return { ...result, ok: result.ok && !unsafePhotos.length, errors: [...result.errors, ...unsafePhotos] };
}

export function applyStudioEdit(parent, key, operation, index, offset) {
    const collection = collections[key];
    const items = parent[key];
    if (!collection || !Array.isArray(items)) return false;
    if (operation === 'add' && items.length < collection.max) {
        items.push({ id: makeId(collection.name.toLowerCase()), ...collection.defaults() });
        return true;
    }
    if (!Number.isInteger(index) || index < 0 || index >= items.length) return false;
    if (operation === 'remove') {
        items.splice(index, 1);
        return true;
    }
    const destination = index + offset;
    if (operation === 'move' && (offset === -1 || offset === 1) && destination >= 0 && destination < items.length) {
        [items[index], items[destination]] = [items[destination], items[index]];
        return true;
    }
    return false;
}

function button(text, click, disabled = false) {
    return node('button', { type: 'button', className: 'menu_button', text, disabled, on: { click } });
}

export function renderStudio(root, panel, onChange) {
    function field(item, key, label, options = {}) {
        const { choices, kind = 'text', refresh, feedback, initial = item[key] } = options;
        const dynamicChoices = choices && initial && !choices.includes(initial) ? [...choices, initial] : choices;
        const update = (event) => {
            const control = event.target;
            let value = control.value;
            if (kind === 'checkbox') value = control.checked;
            if (kind === 'number') value = Number.isFinite(control.valueAsNumber) ? control.valueAsNumber : undefined;
            if (kind === 'lines') value = value.split('\n').map((line) => line.trim()).filter(Boolean);
            item[key] = value;
            if (key === 'type' && value === 'toggle' && typeof item.value !== 'boolean') item.value = false;
            if (key === 'type' && value === 'status' && !item.options?.length) {
                item.options = ['Stable', 'Strained', 'Critical'];
                item.value = item.options[0];
            }
            onChange(panel);
            feedback?.();
            if (refresh) rerender();
        };
        const on = { [choices || kind === 'checkbox' ? 'change' : 'input']: update };
        const input = choices
            ? node('select', { on }, dynamicChoices.map((value) => node('option', { value, text: value || 'Choose a target' })))
            : kind === 'lines'
                ? node('textarea', { rows: 3, on })
                : node('input', { type: kind, step: kind === 'number' ? 'any' : undefined, on });
        if (kind === 'checkbox') input.checked = Boolean(initial);
        else input.value = kind === 'lines' ? (initial ?? []).join('\n') : initial ?? '';
        return node('label', { className: 'lpe-custom-panel__studio-field' }, [node('span', { text: label }), input]);
    }

    const bounds = (item) => [
        field(item, 'min', 'Minimum', { kind: 'number' }),
        field(item, 'max', 'Maximum', { kind: 'number' }),
        field(item, 'step', 'Step', { kind: 'number' }),
        field(item, 'value', 'Initial value', { kind: 'number' }),
    ];

    function actionFields(item) {
        const action = item.action ?? (item.action = { kind: 'none' });
        const kind = action.kind;
        const controls = [field(action, 'kind', 'Action', { choices: ['none', 'event', 'delta', 'set', 'toggle', 'cycleStatus'], refresh: true })];
        if (kind === 'event') controls.push(field(action, 'name', 'Event name'));
        if (!['delta', 'set', 'toggle', 'cycleStatus'].includes(kind)) return controls;
        const cards = panel.sections.flatMap((section) => section.cards);
        const trackers = cards.flatMap((card) => card.trackers).filter((tracker) => !tracker.rpgBinding);
        const elements = cards.flatMap((card) => card.elements).filter((element) => ['counter', 'toggle'].includes(element.type));
        const candidates = {
            delta: trackers.filter((tracker) => tracker.type !== 'status'),
            set: [...trackers, ...elements.filter((element) => !trackers.some((tracker) => tracker.id === element.id))],
            toggle: elements.filter((element) => element.type === 'toggle'),
            cycleStatus: trackers.filter((tracker) => tracker.type === 'status'),
        }[kind];
        const target = candidates.find((candidate) => candidate.id === action.target);
        controls.push(field(action, 'target', 'Target ID', { choices: ['', ...candidates.map(({ id }) => id)], refresh: true }));
        if (kind === 'delta') controls.push(field(action, 'value', 'Amount', { kind: 'number' }));
        if (kind === 'set' && target) controls.push(field(action, 'value', 'Value', {
            kind: target.type === 'toggle' ? 'checkbox' : target.type === 'status' ? 'text' : 'number',
            choices: target.type === 'status' ? target.options : undefined,
        }));
        return controls;
    }

    function photoFields(item) {
        const feedback = node('div', { role: 'status' });
        const preview = node('div', { className: 'lpe-custom-panel__studio-preview' });
        function validate() {
            const problems = ['src', 'fallbackSrc'].flatMap((key) => {
                const result = sanitizePhotoUrl(item[key] ?? '');
                return result.ok ? [] : [`${key}: ${result.reason}`];
            });
            feedback.textContent = problems.join(' / ');
            preview.replaceChildren();
        }
        const options = { feedback: validate };
        const fields = [
            field(item, 'src', 'Image URL', options),
            field(item, 'fallbackSrc', 'Fallback URL', options),
            field(item, 'alt', 'Alt text', options),
            field(item, 'aspect', 'Aspect ratio', options),
            field(item, 'fit', 'Fit', { ...options, choices: PHOTO_FIT_MODES }),
            field(item, 'placeholder', 'Placeholder text', options),
        ];
        validate();
        return [...fields, feedback, button('Preview image', () => preview.replaceChildren(renderPhotoFrame(photoDisplay(item)))),
            button('Preview fallback', () => preview.replaceChildren(renderPhotoFrame(photoDisplay({ ...item, src: '' })))), preview];
    }

    function itemFields(key, item) {
        if (key === 'sections' || key === 'cards') {
            return [
                field(item, 'title', 'Title'), field(item, 'description', 'Description'),
                key === 'cards' && field(item, 'layout', 'Layout', { choices: ['list', 'grid'] }),
            ];
        }
        const fields = [field(item, 'label', 'Label')];
        if (key === 'photos') return [...fields, ...photoFields(item)];
        fields.push(field(item, 'help', 'Help text'));
        if (key === 'trackers') {
            fields.push(field(item, 'type', 'Tracker type', { choices: ['numeric', 'gauge', 'counter', 'status'], refresh: true }),
                field(item, 'unit', 'Unit'));
            if (item.type === 'status') fields.push(field(item, 'options', 'Statuses (one per line)', { kind: 'lines' }), field(item, 'value', 'Initial status'));
            else fields.push(...bounds(item));
        } else {
            fields.push(field(item, 'type', 'Control type', { choices: ['button', 'toggle', 'counter', 'trigger'], refresh: true }));
            if (item.type === 'toggle') fields.push(field(item, 'value', 'Initially on', { kind: 'checkbox' }));
            else if (item.type === 'counter') fields.push(...bounds(item));
            else if (!item.rpgAction) fields.push(...actionFields(item));
        }
        return fields;
    }

    function list(parent, key) {
        const items = parent[key];
        const { name, max } = collections[key];
        function edit(operation, index, offset) {
            if (!applyStudioEdit(parent, key, operation, index, offset)) return;
            onChange(panel);
            rerender();
        }
        return node('div', { className: 'lpe-custom-panel__studio-list' }, [
            ...items.map((item, index) => {
                const nested = key === 'sections' ? ['cards'] : key === 'cards' ? ['trackers', 'elements', 'photos'] : [];
                const label = `${name} ${index + 1}`;
                return node('fieldset', {}, [
                    node('legend', { text: `${label} / ${item.id}` }),
                    node('div', { className: 'lpe-custom-panel-settings__buttons' }, [
                        button(`Move ${label} up`, () => edit('move', index, -1), index === 0),
                        button(`Move ${label} down`, () => edit('move', index, 1), index === items.length - 1),
                        button(`Remove ${label}`, () => edit('remove', index)),
                    ]),
                    node('div', { className: 'lpe-custom-panel__studio-fields' }, itemFields(key, item)),
                    ...nested.map((child) => list(item, child)),
                ]);
            }),
            button(`Add ${name.toLowerCase()}`, () => edit('add'), items.length >= max),
        ]);
    }

    function rerender() {
        root.replaceChildren(
            node('div', { className: 'lpe-custom-panel__studio-fields' }, [
                field(panel, 'title', 'Panel title'), field(panel, 'subtitle', 'Subtitle'), field(panel, 'accent', 'Accent'),
            ]),
            list(panel, 'sections'),
        );
    }

    rerender();
}
