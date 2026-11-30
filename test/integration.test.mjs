import test from 'node:test';
import assert from 'node:assert/strict';
import { createPanelService } from '../src/panelService.js';
import { createPanelStateStore } from '../src/store.js';
import { createDefaultPanel } from '../src/schema.js';

function makeAdapter() {
    const meta = {};
    const chat = [];
    return {
        getMeta: () => meta,
        getChat: () => chat,
        getChatKey: () => 'integration-chat',
        saveMeta: () => {},
        saveChat: () => {},
    };
}

function makeService() {
    const adapter = makeAdapter();
    let panel = createDefaultPanel();
    const store = createPanelStateStore({ adapter, getPanel: () => panel });
    const service = createPanelService({
        store,
        getPanel: () => panel,
        setPanel: (next) => { panel = next; },
        getLpeSnapshot: () => ({ present: true, version: 1 }),
    });
    return { service, store, getPanel: () => panel };
}

test('panel service updates trackers, elements, photos, and actions together', () => {
    const { service } = makeService();
    assert.equal(service.getState().trackers.hp, 100);
    assert.equal(service.setTracker('hp', 40).ok, true);
    assert.equal(service.adjustTracker('hp', -5).state.trackers.hp, 35);
    assert.equal(service.toggleElement('steady').state.elements.steady, true);
    assert.equal(service.adjustElement('supply-counter', -1).state.elements['supply-counter'], 4);
    assert.equal(service.setPhotoSource('portrait', 'https://example.com/p.png').ok, true);
    const photo = service.getPhoto('portrait');
    assert.deepEqual(photo.sources, ['https://example.com/p.png']);
    const action = service.applyAction({ kind: 'event', name: 'advance-scene' });
    assert.equal(action.event.name, 'advance-scene');
});

test('invalid panel updates are rejected without replacing the active panel', () => {
    const { service, getPanel } = makeService();
    const before = getPanel();
    const result = service.setPanel({ title: 'broken', sections: [] });
    assert.equal(result.ok, false);
    assert.equal(getPanel(), before);
});

test('JSON panel updates validate and replace the panel', () => {
    const { service, getPanel } = makeService();
    const json = JSON.stringify({
        title: 'New Panel',
        sections: [{ id: 's', cards: [{ id: 'c', trackers: [{ id: 'mana', type: 'gauge', value: 5, min: 0, max: 10 }] }] }],
    });
    const result = service.setPanelJson(json);
    assert.equal(result.ok, true);
    assert.equal(getPanel().title, 'New Panel');
    assert.equal(service.getState().trackers.mana, 5);
    assert.equal(service.getState().trackers.hp, undefined);
});
