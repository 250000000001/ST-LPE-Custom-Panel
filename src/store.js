import { applyPanelAction } from './actions.js';
import { sanitizePhotoUrl } from './photo.js';
import { buildPanelIndex } from './schema.js';
import {
    cloneRuntimeState,
    createRuntimeState,
    normalizeRuntimeState,
    RUNTIME_STATE_VERSION,
} from './state.js';
import { FORBIDDEN_KEYS, clone, makeId, toNumber } from './util.js';

export const PANEL_STATE_META_KEY = 'lpe_custom_panel';
export const PANEL_STATE_VERSION = 1;
export const PANEL_MESSAGE_UID_KEY = 'lpe_custom_panel_uid';

function isValidRoot(root) {
    return Boolean(
        root
        && typeof root === 'object'
        && root.version === PANEL_STATE_VERSION
        && root.byUid && typeof root.byUid === 'object'
        && root.fallback,
    );
}

export function createPanelStateStore({ adapter, getPanel } = {}) {
    if (!adapter || typeof adapter.getMeta !== 'function' || typeof adapter.getChat !== 'function') {
        throw new TypeError('createPanelStateStore requires an adapter with getMeta() and getChat()');
    }
    if (typeof getPanel !== 'function') throw new TypeError('createPanelStateStore requires getPanel()');

    let metaDirty = false;
    let chatDirty = false;

    const chatKey = () => String(
        (typeof adapter.getChatKey === 'function' ? adapter.getChatKey() : undefined)
        ?? (typeof adapter.getChatId === 'function' ? adapter.getChatId() : undefined)
        ?? 'default',
    );

    function persist() {
        if (metaDirty) {
            metaDirty = false;
            try { adapter.saveMeta?.(); } catch { /* ignore */ }
        }
        if (chatDirty) {
            chatDirty = false;
            try { adapter.saveChat?.(); } catch { /* ignore */ }
        }
    }

    function freshRoot() {
        return {
            version: PANEL_STATE_VERSION,
            chatKey: chatKey(),
            fallback: createRuntimeState(getPanel()),
            byUid: {},
            active: null,
        };
    }

    function root() {
        const meta = adapter.getMeta() || {};
        let current = meta[PANEL_STATE_META_KEY];
        if (!isValidRoot(current) || current.chatKey !== chatKey()) {
            current = freshRoot();
            meta[PANEL_STATE_META_KEY] = current;
            metaDirty = true;
        }
        if (!current.fallback) {
            current.fallback = createRuntimeState(getPanel());
            metaDirty = true;
        }
        return current;
    }

    function messages() {
        const chat = adapter.getChat();
        return Array.isArray(chat) ? chat : [];
    }

    function isAssistant(message) {
        return Boolean(message) && !message.is_user && !message.is_system;
    }

    function swipeOf(message) {
        return Number.isInteger(message?.swipe_id) ? message.swipe_id : 0;
    }

    function ensureUid(message) {
        if (!message) return null;
        if (!message.extra || typeof message.extra !== 'object' || Array.isArray(message.extra)) message.extra = {};
        if (FORBIDDEN_KEYS.has(PANEL_MESSAGE_UID_KEY)) return null;
        if (typeof message.extra[PANEL_MESSAGE_UID_KEY] !== 'string' || !message.extra[PANEL_MESSAGE_UID_KEY]) {
            message.extra[PANEL_MESSAGE_UID_KEY] = makeId('panelmsg');
            chatDirty = true;
        }
        return message.extra[PANEL_MESSAGE_UID_KEY];
    }

    function readSnapshot(store, uid, swipe) {
        const perMessage = store.byUid[uid];
        if (!perMessage || typeof perMessage !== 'object') return null;
        const snapshot = perMessage[swipe] ?? perMessage[String(swipe)];
        return snapshot || null;
    }

    function writeSnapshot(store, uid, swipe, state) {
        if (!store.byUid[uid]) store.byUid[uid] = {};
        store.byUid[uid][swipe] = normalizeRuntimeState(state, getPanel());
        metaDirty = true;
        return store.byUid[uid][swipe];
    }

    function baselineEarlier(store, chat, index) {
        for (let i = index - 1; i >= 0; i -= 1) {
            const message = chat[i];
            if (!isAssistant(message)) continue;
            const uid = ensureUid(message);
            if (!uid) continue;
            const snapshot = readSnapshot(store, uid, swipeOf(message));
            if (snapshot) return normalizeRuntimeState(snapshot, getPanel());
        }
        return normalizeRuntimeState(store.fallback, getPanel());
    }

    function lastAssistantIndex(chat) {
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            if (isAssistant(chat[i])) return i;
        }
        return -1;
    }

    function ensureSnapshot(store, chat, index) {
        const message = chat[index];
        if (!isAssistant(message)) return null;
        const uid = ensureUid(message);
        const swipe = swipeOf(message);
        let snapshot = readSnapshot(store, uid, swipe);
        if (!snapshot) snapshot = writeSnapshot(store, uid, swipe, baselineEarlier(store, chat, index));
        return { uid, swipe, snapshot };
    }

    function reconcile(store) {
        const chat = messages();
        const index = lastAssistantIndex(chat);
        if (index < 0) {
            store.active = null;
            if (!store.fallback) store.fallback = createRuntimeState(getPanel());
            return store;
        }
        const found = ensureSnapshot(store, chat, index);
        if (found) store.active = { uid: found.uid, swipe: found.swipe, index };
        return store;
    }

    function currentState(store) {
        if (store.active) {
            const snapshot = readSnapshot(store, store.active.uid, store.active.swipe);
            if (snapshot) return normalizeRuntimeState(snapshot, getPanel());
        }
        return normalizeRuntimeState(store.fallback, getPanel());
    }

    function getState() {
        const store = root();
        reconcile(store);
        const state = currentState(store);
        persist();
        return cloneRuntimeState(state);
    }

    function mutate(mutator) {
        if (typeof mutator !== 'function') throw new TypeError('mutate(fn) requires a function');
        const store = root();
        reconcile(store);
        const before = currentState(store);
        const draft = clone(before);
        const result = mutator(draft);
        const next = normalizeRuntimeState(result === undefined ? draft : result, getPanel());
        if (store.active) writeSnapshot(store, store.active.uid, store.active.swipe, next);
        else {
            store.fallback = next;
            metaDirty = true;
        }
        persist();
        return cloneRuntimeState(next);
    }

    function setState(next) {
        return mutate(() => next);
    }

    function setTracker(id, value) {
        const index = buildPanelIndex(getPanel());
        if (!index.trackers.has(id) || index.trackers.get(id).tracker.rpgBinding) {
            return { ok: false, reason: 'unknown or read-only tracker', state: getState() };
        }
        const state = mutate((draft) => {
            const tracker = index.trackers.get(id).tracker;
            if (tracker.type === 'status') {
                const options = tracker.options ?? [];
                draft.trackers[id] = options.includes(value) ? value : options[0];
            } else {
                draft.trackers[id] = value;
            }
            return draft;
        });
        return { ok: true, state };
    }

    function adjustTracker(id, delta) {
        const index = buildPanelIndex(getPanel());
        if (!index.trackers.has(id) || index.trackers.get(id).tracker.rpgBinding) {
            return { ok: false, reason: 'unknown or read-only tracker', state: getState() };
        }
        const tracker = index.trackers.get(id).tracker;
        if (tracker.type === 'status') return { ok: false, reason: 'status tracker is not numeric', state: getState() };
        const state = mutate((draft) => {
            draft.trackers[id] = toNumber(draft.trackers[id], tracker.value) + toNumber(delta, 0);
            return draft;
        });
        return { ok: true, state };
    }

    function toggleElement(id) {
        const index = buildPanelIndex(getPanel());
        const entry = index.elements.get(id);
        if (!entry || entry.element.type !== 'toggle') return { ok: false, reason: 'unknown toggle element', state: getState() };
        const state = mutate((draft) => {
            draft.elements[id] = !Boolean(draft.elements[id]);
            return draft;
        });
        return { ok: true, state };
    }

    function adjustElement(id, delta) {
        const index = buildPanelIndex(getPanel());
        const entry = index.elements.get(id);
        if (!entry || entry.element.type !== 'counter') return { ok: false, reason: 'unknown counter element', state: getState() };
        const state = mutate((draft) => {
            draft.elements[id] = toNumber(draft.elements[id], entry.element.value) + toNumber(delta, 0);
            return draft;
        });
        return { ok: true, state };
    }

    function setPhotoSource(id, url) {
        const index = buildPanelIndex(getPanel());
        if (!index.photos.has(id)) return { ok: false, reason: 'unknown photo', state: getState() };
        const result = sanitizePhotoUrl(url);
        if (!result.ok) return { ok: false, reason: result.reason, state: getState() };
        const state = mutate((draft) => {
            if (result.url) draft.photos[id] = result.url;
            else delete draft.photos[id];
            return draft;
        });
        return { ok: true, state };
    }

    function clearPhotoSource(id) {
        return setPhotoSource(id, '');
    }

    function applyAction(action) {
        let event = null;
        const state = mutate((draft) => {
            const result = applyPanelAction(draft, getPanel(), action);
            event = result.event;
            return result.state;
        });
        return { ok: true, state, event };
    }

    function reset() {
        const meta = adapter.getMeta() || {};
        meta[PANEL_STATE_META_KEY] = freshRoot();
        metaDirty = true;
        persist();
        return getState();
    }

    function rebase() {
        return mutate((draft) => draft);
    }

    function pruneOrphans(store) {
        const valid = new Set();
        for (const message of messages()) {
            if (!isAssistant(message)) continue;
            const uid = ensureUid(message);
            if (uid) valid.add(uid);
        }
        let changed = false;
        for (const uid of Object.keys(store.byUid)) {
            if (!valid.has(uid)) {
                delete store.byUid[uid];
                changed = true;
            }
        }
        if (changed) metaDirty = true;
    }

    function onChatChanged() {
        const store = root();
        store.active = null;
        pruneOrphans(store);
        reconcile(store);
        persist();
    }

    function onMessageSwiped(index) {
        const store = root();
        const chat = messages();
        if (Number.isInteger(index) && index >= 0 && index < chat.length) ensureSnapshot(store, chat, index);
        reconcile(store);
        persist();
    }

    function onSwipeDeleted(index, swipeId) {
        const store = root();
        const chat = messages();
        const message = chat[index];
        let uid = message ? ensureUid(message) : null;
        if (!uid && store.active && store.active.index === index) uid = store.active.uid;
        if (uid) {
            const swipe = Number.isInteger(swipeId) ? swipeId : swipeOf(message);
            if (store.byUid[uid]) {
                delete store.byUid[uid][swipe];
                metaDirty = true;
            }
        }
        reconcile(store);
        persist();
    }

    function onMessageDeleted(index) {
        const store = root();
        const chat = messages();
        const message = chat[index];
        let uid = message ? ensureUid(message) : null;
        if (!uid && store.active && store.active.index === index) uid = store.active.uid;
        if (uid && store.byUid[uid]) {
            delete store.byUid[uid];
            metaDirty = true;
        }
        reconcile(store);
        persist();
    }

    function getDebugInfo() {
        const store = root();
        reconcile(store);
        const state = currentState(store);
        return {
            chatKey: store.chatKey,
            active: store.active ? { ...store.active } : null,
            messageSnapshots: Object.keys(store.byUid).length,
            trackerCount: Object.keys(state.trackers).length,
            elementCount: Object.keys(state.elements).length,
            photoOverrideCount: Object.keys(state.photos).length,
            version: RUNTIME_STATE_VERSION,
        };
    }

    return {
        getState,
        setState,
        mutate,
        setTracker,
        adjustTracker,
        toggleElement,
        adjustElement,
        applyAction,
        setPhotoSource,
        clearPhotoSource,
        reset,
        rebase,
        onChatChanged,
        onMessageSwiped,
        onSwipeDeleted,
        onMessageDeleted,
        getDebugInfo,
    };
}
