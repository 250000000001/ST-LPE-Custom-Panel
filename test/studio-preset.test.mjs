import assert from 'node:assert/strict';
import test from 'node:test';
import { createCollegeStudentProfile, createRpgCharacterSheet } from '../src/presets.js';
import { createPanelService } from '../src/panelService.js';
import { createPanelStateStore } from '../src/store.js';
import { sanitizePhotoUrl } from '../src/photo.js';
import { applyStudioEdit, renderStudio, validateStudioJson } from '../src/studio.js';

function validate(panel) {
    return validateStudioJson(JSON.stringify(panel));
}

test('student preset has safe gallery links and all tracker and control types', () => {
    const result = validate(createCollegeStudentProfile());
    assert.equal(result.ok, true);
    assert.deepEqual(result.warnings, []);
    const [gallery, daily] = result.panel.sections.map(({ cards }) => cards[0]);
    assert.equal(gallery.photos.length, 3);
    assert(gallery.photos.every((photo) => !!photo.src && sanitizePhotoUrl(photo.src).ok));
    assert.deepEqual(daily.trackers.map(({ type }) => type), ['numeric', 'gauge', 'counter', 'status']);
    assert.deepEqual(new Set(daily.elements.map(({ type }) => type)), new Set(['button', 'toggle', 'counter', 'trigger']));
    assert.equal(validate(createRpgCharacterSheet()).ok, true);
});

test('builder edits normalize and save through the panel service', () => {
    let saved = validate(createCollegeStudentProfile()).panel;
    const meta = {};
    const getPanel = () => saved;
    const store = createPanelStateStore({ adapter: { getMeta: () => meta, getChat: () => [] }, getPanel });
    const service = createPanelService({ store, getPanel, setPanel: (panel) => { saved = panel; } });
    const draft = structuredClone(saved);
    assert(applyStudioEdit(draft, 'sections', 'add'));
    assert(applyStudioEdit(draft, 'sections', 'move', 2, -1));
    const section = draft.sections[1];
    assert(applyStudioEdit(section, 'cards', 'add'));
    const card = section.cards[0];
    assert(applyStudioEdit(card, 'trackers', 'add'));
    assert(applyStudioEdit(card, 'elements', 'add'));
    assert(applyStudioEdit(card, 'photos', 'add'));
    assert(applyStudioEdit(card, 'photos', 'remove', 0));
    Object.assign(card.trackers[0], { label: '  Credits  ', min: 0, max: 5, value: 9 });
    Object.assign(card.elements[0], {
        type: 'button',
        action: { kind: 'cycleStatus', target: 'student-mood' },
    });

    const result = validate(draft);
    assert.equal(result.ok, true);
    assert.deepEqual(result.warnings, []);
    assert(service.setPanel(result.panel).ok);
    const tracker = saved.sections[1].cards[0].trackers[0];
    assert.equal(tracker.label, 'Credits');
    assert.equal(service.getState().trackers[tracker.id], 5);
    assert.equal(service.applyAction(saved.sections[1].cards[0].elements[0].action).state.trackers['student-mood'], 'Relaxed');
    assert.deepEqual(validate(saved).panel, saved);
});

class TestNode {
    children = [];
    events = {};
    style = { setProperty() {} };
    append(child) { this.children.push(child); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    addEventListener(name, handler) { this.events[name] = handler; }
    *walk() {
        yield this;
        for (const child of this.children) if (child instanceof TestNode) yield* child.walk();
    }
}

test('builder URL input reports unsafe sources and the shared preview falls through on errors', (t) => {
    const original = globalThis.document;
    globalThis.document = { createElement: () => new TestNode(), createTextNode: (text) => text };
    t.after(() => { if (original === undefined) delete globalThis.document; else globalThis.document = original; });
    const panel = validate(createCollegeStudentProfile()).panel;
    const root = new TestNode();
    let currentJson = JSON.stringify(panel);
    renderStudio(root, panel, (draft) => { currentJson = JSON.stringify(draft); });
    const all = () => [...root.walk()];
    const url = all().find((item) => item.children[0]?.textContent === 'Image URL').children[1];
    url.value = 'javascript:alert(1)';
    url.events.input({ target: url });
    assert(all().some((item) => item.textContent?.includes('unsupported photo scheme')));
    assert.equal(validateStudioJson(currentJson).ok, false);
    url.value = '/broken.png';
    url.events.input({ target: url });
    assert.equal(validateStudioJson(currentJson).ok, true);

    all().find((item) => item.textContent === 'Preview image').events.click();
    const img = all().find((item) => item.className === 'lpe-custom-panel__photo-img');
    assert.equal(img.src, '/broken.png');
    img.events.error();
    assert.match(img.src, /^data:image\/gif/);
    img.events.error();
    assert.equal(img.hidden, true);
});
