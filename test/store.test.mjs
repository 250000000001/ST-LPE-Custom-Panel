import test from 'node:test';
import assert from 'node:assert/strict';
import { createPanelStateStore } from '../src/store.js';
import { createDefaultPanel, normalizePanel } from '../src/schema.js';

function makeAdapter({ chat = [], chatKey = 'chat-1' } = {}) {
    const meta = {};
    let metaSaves = 0;
    let chatSaves = 0;
    const adapter = {
        meta,
        chat,
        getMeta: () => meta,
        getChat: () => chat,
        getChatKey: () => chatKey,
        saveMeta: () => { metaSaves += 1; },
        saveChat: () => { chatSaves += 1; },
        saves: () => ({ metaSaves, chatSaves }),
        setChatKey: (value) => { adapter.currentChatKey = value; },
    };
    Object.defineProperty(adapter, 'currentChatKey', { value: chatKey, writable: true });
    adapter.getChatKey = () => adapter.currentChatKey;
    return adapter;
}

function makeStore(adapter, panel = createDefaultPanel()) {
    return createPanelStateStore({ adapter, getPanel: () => panel });
}

test('fallback state works before any assistant message and persists across reloads', () => {
    const adapter = makeAdapter();
    const store = makeStore(adapter);
    const initial = store.getState();
    assert.equal(initial.trackers.hp, 100);
    store.setTracker('hp', 42);
    assert.equal(store.getState().trackers.hp, 42);
    const reloaded = makeStore(adapter);
    assert.equal(reloaded.getState().trackers.hp, 42);
});

test('state is isolated per assistant message and per swipe', () => {
    const adapter = makeAdapter();
    const store = makeStore(adapter);
    adapter.chat.push({ is_user: false, swipe_id: 0, extra: {}, content: 'first' });
    store.onMessageSwiped(0);
    assert.equal(store.getState().trackers.hp, 100);
    store.setTracker('hp', 10);
    assert.equal(store.getState().trackers.hp, 10);

    adapter.chat[0].swipe_id = 1;
    store.onMessageSwiped(0);
    assert.equal(store.getState().trackers.hp, 100);
    store.setTracker('hp', 20);
    assert.equal(store.getState().trackers.hp, 20);

    adapter.chat[0].swipe_id = 0;
    store.onMessageSwiped(0);
    assert.equal(store.getState().trackers.hp, 10);
});

test('new swipe seeds from the previous message snapshot, not a sibling swipe', () => {
    const adapter = makeAdapter();
    const store = makeStore(adapter);
    adapter.chat.push({ is_user: false, swipe_id: 0, extra: {}, content: 'first' });
    store.onMessageSwiped(0);
    store.setTracker('hp', 10);

    adapter.chat.push({ is_user: false, swipe_id: 0, extra: {}, content: 'second' });
    store.onMessageSwiped(1);
    assert.equal(store.getState().trackers.hp, 10);

    const first = adapter.chat[0];
    first.swipe_id = 0;
    adapter.chat[1].swipe_id = 1;
    store.onMessageSwiped(1);
    assert.equal(store.getState().trackers.hp, 10);
});

test('photo overrides persist and reject unsafe URLs', () => {
    const adapter = makeAdapter();
    const store = makeStore(adapter);
    const accepted = store.setPhotoSource('portrait', 'https://example.com/p.png');
    assert.equal(accepted.ok, true);
    assert.equal(store.getState().photos.portrait, 'https://example.com/p.png');
    const rejected = store.setPhotoSource('portrait', 'javascript:alert(1)');
    assert.equal(rejected.ok, false);
    assert.equal(store.getState().photos.portrait, 'https://example.com/p.png');
    const reloaded = makeStore(adapter);
    assert.equal(reloaded.getState().photos.portrait, 'https://example.com/p.png');
    assert.equal(reloaded.clearPhotoSource('portrait').ok, true);
    assert.equal(reloaded.getState().photos.portrait, undefined);
});

test('chat change resets active snapshots and drops foreign chat state', () => {
    const adapter = makeAdapter();
    const store = makeStore(adapter);
    store.setTracker('hp', 33);
    assert.equal(store.getState().trackers.hp, 33);
    adapter.currentChatKey = 'chat-2';
    store.onChatChanged();
    assert.equal(store.getState().trackers.hp, 100);
});

test('deleted messages prune their snapshots', () => {
    const adapter = makeAdapter();
    const store = makeStore(adapter);
    adapter.chat.push({ is_user: false, swipe_id: 0, extra: {}, content: 'first' });
    store.onMessageSwiped(0);
    store.setTracker('hp', 12);
    adapter.chat.pop();
    store.onMessageDeleted(0);
    assert.equal(store.getDebugInfo().messageSnapshots, 0);
    assert.equal(store.getState().trackers.hp, 100);
});

test('rebase merges new tracker defaults without clobbering existing values', () => {
    const adapter = makeAdapter();
    let panel = createDefaultPanel();
    const store = createPanelStateStore({ adapter, getPanel: () => panel });
    store.setTracker('hp', 55);
    panel = normalizePanel({
        sections: [{
            cards: [{
                trackers: [
                    { id: 'hp', type: 'gauge', value: 100, min: 0, max: 100 },
                    { id: 'newTracker', type: 'numeric', value: 7, min: 0, max: 10 },
                ],
            }],
        }],
    }).panel;
    store.rebase();
    const state = store.getState();
    assert.equal(state.trackers.hp, 55);
    assert.equal(state.trackers.newTracker, 7);
});

test('unknown tracker updates fail safely', () => {
    const store = makeStore(makeAdapter());
    assert.equal(store.setTracker('missing', 1).ok, false);
    assert.equal(store.adjustTracker('missing', 1).ok, false);
    assert.equal(store.toggleElement('missing').ok, false);
    assert.equal(store.adjustElement('missing', 1).ok, false);
});
