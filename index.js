import { createPanelStateStore } from './src/store.js';
import { createPanelService } from './src/panelService.js';
import { createCustomPanelV2Bridge } from './src/v2Adapter.js';
import { createCollegeStudentProfile, createRpgCharacterSheet } from './src/presets.js';
import { renderStudio, validateStudioJson } from './src/studio.js';
import { createPanelUi } from './src/ui.js';
import { createDefaultPanel, validatePanelDefinition } from './src/schema.js';

const MODULE_NAME = 'lpe_custom_panel';
const LOG_PREFIX = '[LPE-Custom-Panel]';
const DISPLAY_TITLE = 'LPE Custom Panel';
const RAIL_ACTION_ID = 'custom-panel';

function getContextSafe() {
    try {
        return globalThis.SillyTavern?.getContext?.() || null;
    } catch {
        return null;
    }
}

function getLpeSnapshot() {
    const api = globalThis.__lpeApi;
    if (!api || typeof api !== 'object') return { present: false, version: null, hasState: false, userName: '' };
    let hasState = false;
    let userName = '';
    try { hasState = Boolean(api.hasState?.()); } catch { hasState = false; }
    try { userName = String(api.getUserName?.() || ''); } catch { userName = ''; }
    return { present: true, version: api.version ?? null, hasState, userName };
}

function toast(message, level = 'info') {
    try {
        const fn = globalThis.toastr?.[level] || globalThis.toastr?.info;
        fn?.(message, DISPLAY_TITLE);
    } catch {
        // ignore
    }
}

function createAdapter() {
    return {
        getMeta() {
            const ctx = getContextSafe();
            return ctx?.chatMetadata || {};
        },
        saveMeta() {
            const ctx = getContextSafe();
            try { ctx?.saveMetadata?.(); } catch { /* ignore */ }
        },
        getChat() {
            const ctx = getContextSafe();
            return Array.isArray(ctx?.chat) ? ctx.chat : [];
        },
        saveChat() {
            const ctx = getContextSafe();
            try { ctx?.saveChat?.(); } catch { /* ignore */ }
        },
        getChatKey() {
            const ctx = getContextSafe();
            return String(ctx?.chatId ?? ctx?.chatMetadata?.chat_id ?? 'default');
        },
    };
}

function getSettingsStore() {
    const ctx = getContextSafe();
    if (!ctx || !ctx.extensionSettings) return { panel: null };
    if (!ctx.extensionSettings[MODULE_NAME]) ctx.extensionSettings[MODULE_NAME] = { panel: null };
    return ctx.extensionSettings[MODULE_NAME];
}

function createSettingsBlock({ service, openPanel, refresh }) {
    const anchor = document.querySelector('#extensions_settings') || document.querySelector('#extensions_settings2');
    const block = document.createElement('div');
    block.className = 'lpe-custom-panel-settings';
    const details = document.createElement('details');
    details.className = 'lpe-custom-panel-settings__details';
    const summary = document.createElement('summary');
    summary.className = 'lpe-custom-panel-settings__summary';
    const title = document.createElement('strong');
    title.textContent = 'LPE Custom Panel';
    summary.append(title);
    const status = document.createElement('p');
    status.className = 'lpe-custom-panel-settings__status';
    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'menu_button';
    openButton.textContent = 'Open Custom Panel';
    openButton.addEventListener('click', openPanel);
    const extBar = document.createElement('div');
    extBar.id = 'lpe_cp_ext_bar';
    extBar.className = 'lpe-cp-ext-bar';
    const extMeta = document.createElement('div');
    extMeta.className = 'lpe-cp-ext-bar__meta';
    const extCrest = document.createElement('span');
    extCrest.className = 'lpe-cp-ext-bar__crest';
    extCrest.textContent = '✦';
    const extTitle = document.createElement('span');
    extTitle.className = 'lpe-cp-ext-bar__title';
    extTitle.textContent = 'Custom Panel';
    extMeta.append(extCrest, extTitle);
    function button(text, click) {
        const control = document.createElement('button');
        control.type = 'button';
        control.className = 'menu_button';
        control.textContent = text;
        control.addEventListener('click', click);
        return control;
    }

    function loadPreset(factory) {
        const preset = factory();
        if (textarea.value !== savedJson && !globalThis.confirm('Replace the unsaved panel draft?')) return;
        const result = service.setPanel(preset);
        if (!result.ok) return showResult(result);
        setMessage(`${preset.title} loaded.`, 'success');
        refresh();
    }

    const builderMode = button('Visual Builder', () => switchMode(false));
    const jsonMode = button('JSON Editor', () => switchMode(true));
    const modes = document.createElement('div');
    modes.className = 'lpe-custom-panel-settings__buttons';
    modes.setAttribute('role', 'group');
    modes.setAttribute('aria-label', 'Editor mode');
    modes.append(builderMode, jsonMode);

    const buttons = document.createElement('div');
    buttons.className = 'lpe-custom-panel-settings__buttons';
    buttons.append(
        button('Save', save),
        button('Validate', () => showResult(validateStudioJson(textarea.value))),
        button('Load Example Panel', () => loadPreset(createDefaultPanel)),
        button('Load RPG Character Sheet & HUD', () => loadPreset(createRpgCharacterSheet)),
        button('Load College Student Profile', () => loadPreset(createCollegeStudentProfile)),
    );
    const textarea = document.createElement('textarea');
    textarea.className = 'lpe-custom-panel-settings__json';
    textarea.spellcheck = false;
    textarea.setAttribute('aria-label', 'Panel definition JSON');
    const message = document.createElement('p');
    message.className = 'lpe-custom-panel-settings__message';
    message.hidden = true;

    function setMessage(text, level = 'info') {
        message.textContent = text;
        message.dataset.level = level;
        message.hidden = !text;
    }

    message.setAttribute('role', 'status');
    const studio = document.createElement('div');
    studio.className = 'lpe-custom-panel__studio';
    let savedPanel;
    let savedJson;
    let draft;
    let builderJson;

    function showResult(result) {
        const messages = result.ok ? result.warnings : result.errors;
        setMessage(messages.join(' / ') || 'Valid panel.', !result.ok ? 'error' : messages.length ? 'warning' : 'success');
    }

    function drawBuilder() {
        renderStudio(studio, draft, (next) => {
            builderJson = JSON.stringify(next, null, 2);
            textarea.value = builderJson;
            setMessage('');
        });
    }

    function switchMode(useJson) {
        if (!useJson && textarea.value !== builderJson) {
            const result = validateStudioJson(textarea.value);
            showResult(result);
            if (!result.ok) return;
            draft = result.panel;
            builderJson = JSON.stringify(draft, null, 2);
            textarea.value = builderJson;
            drawBuilder();
        }
        textarea.hidden = !useJson;
        studio.hidden = useJson;
        builderMode.setAttribute('aria-pressed', String(!useJson));
        jsonMode.setAttribute('aria-pressed', String(useJson));
    }

    function sync() {
        const panel = service.getPanel();
        if (panel !== savedPanel) {
            savedPanel = panel;
            savedJson = JSON.stringify(panel, null, 2);
            textarea.value = builderJson = savedJson;
            draft = JSON.parse(savedJson);
            drawBuilder();
        }
        const debug = service.getDebugInfo();
        const lpe = service.getLpeSnapshot();
        status.textContent = `${lpe.present ? 'LPE detected' : 'Standalone mode'} / ${debug.trackerCount} trackers / ${debug.elementCount} controls / ${debug.active ? `message ${debug.active.index + 1}` : 'fallback state'}`;
    }

    function save() {
        const result = validateStudioJson(textarea.value);
        if (!result.ok) return showResult(result);
        const saved = service.setPanel(result.panel);
        if (!saved.ok) return showResult(saved);
        setMessage(result.warnings.length ? `Saved. ${result.warnings.join(' / ')}` : 'Panel saved.', result.warnings.length ? 'warning' : 'success');
        refresh();
    }

    details.append(summary, status, buttons, modes, message, studio, textarea);
    block.append(details);
    sync();
    switchMode(false);

    function place(inPanel) {
        title.textContent = inPanel ? 'Configure Panel' : DISPLAY_TITLE;
        details.open = false;
        if (inPanel) {
            openButton.remove();
            block.remove();
            extBar.append(extMeta, openButton);
            anchor?.append(extBar);
        } else {
            extBar.remove();
            buttons.prepend(openButton);
            anchor?.append(block);
        }
    }

    function destroy() {
        openButton.remove();
        extBar.remove();
        block.remove();
    }

    return { block, sync, place, destroy };
}

function init() {
    const ctx = getContextSafe();
    if (!ctx) {
        console.warn(`${LOG_PREFIX} SillyTavern context unavailable; skipping init.`);
        return;
    }

    const settings = getSettingsStore();
    const initial = validatePanelDefinition(settings.panel);
    let panel = initial.ok ? initial.panel : validatePanelDefinition(createDefaultPanel()).panel;
    if (!initial.ok) {
        settings.panel = panel;
        try { ctx.saveSettingsDebounced?.(); } catch { /* ignore */ }
        console.warn(`${LOG_PREFIX} invalid saved panel; loaded example:`, initial.errors);
    }

    const store = createPanelStateStore({ adapter: createAdapter(), getPanel: () => panel });
    const service = createPanelService({
        store,
        getPanel: () => panel,
        setPanel: (next) => {
            panel = next;
            settings.panel = next;
            try { ctx.saveSettingsDebounced?.(); } catch { /* ignore */ }
        },
        getLpeSnapshot,
    });

    let railAvailable = false;
    let panelRegistered = false;
    const settingsBlock = createSettingsBlock({ service, openPanel: () => ui.open(), refresh });
    const ui = createPanelUi({
        service,
        onNotify: (message, level) => toast(message, level),
        onOpenChange: () => globalThis.__lpeApi?.syncRailExtensions?.(),
        getStudio: () => railAvailable ? settingsBlock.block : null,
    });
    settingsBlock.place(false);
    ui.mount();

    function registerPanelBridge() {
        const api = globalThis.__lpeApi;
        if (panelRegistered || typeof api?.registerPanel !== 'function') return;
        if (api.registerPanel({
            id: 'custom-panel',
            close: () => ui.close(),
            getElement: () => ui.getElement?.() ?? null,
        }) !== false) {
            panelRegistered = true;
        }
    }

    function refresh() {
        try { ui.render(); } catch (error) { console.warn(`${LOG_PREFIX} render:`, error); }
        try { settingsBlock.sync(); } catch { /* ignore */ }
    }

    const railAction = {
        id: RAIL_ACTION_ID,
        title: 'Custom Panel',
        icon: 'fa-table-columns',
        order: 20,
        onClick: () => (ui.isOpen() ? ui.close() : ui.open()),
        isActive: () => ui.isOpen(),
    };

    function registerRailAction() {
        const api = globalThis.__lpeApi;
        if (typeof api?.registerRailAction !== 'function') return;
        registerPanelBridge();
        if (api.registerRailAction(railAction) === false) return;
        if (!railAvailable) {
            railAvailable = true;
            settingsBlock.place(true);
            refresh();
        }
    }

    globalThis.addEventListener('lpe:rail-ready', registerRailAction);
    globalThis.addEventListener('lpe:control-center-ready', registerPanelBridge);
    registerPanelBridge();
    registerRailAction();

    // Wait for synchronous RPG lifecycle listeners to reconcile the active swipe.
    let refreshTimer;
    const refreshAfterRpg = () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(refresh, 0);
    };

    const listeners = [];
    const eventSource = ctx.eventSource;
    const eventTypes = ctx.event_types;
    function on(eventName, handler) {
        if (!eventSource || !eventName || typeof eventSource.on !== 'function') return;
        eventSource.on(eventName, handler);
        listeners.push([eventName, handler]);
    }

    if (eventSource && eventTypes) {
        on(eventTypes.CHAT_CHANGED, () => {
            try { store.onChatChanged(); } catch (error) { console.warn(`${LOG_PREFIX} chat change:`, error); }
            refreshAfterRpg();
        });
        on(eventTypes.MESSAGE_SWIPED, (messageId) => {
            try { store.onMessageSwiped(messageId); } catch (error) { console.warn(`${LOG_PREFIX} swipe:`, error); }
            refreshAfterRpg();
        });
        if (eventTypes.MESSAGE_SWIPE_DELETED) {
            on(eventTypes.MESSAGE_SWIPE_DELETED, (messageId, swipeId) => {
                try { store.onSwipeDeleted(messageId, swipeId); } catch { /* ignore */ }
                refreshAfterRpg();
            });
        }
        on(eventTypes.MESSAGE_DELETED, (messageId) => {
            try { store.onMessageDeleted(messageId); } catch { /* ignore */ }
            refreshAfterRpg();
        });
        for (const eventName of [eventTypes.MESSAGE_RECEIVED, eventTypes.MESSAGE_EDITED, eventTypes.GENERATION_ENDED, eventTypes.MESSAGE_UPDATED]) {
            if (eventName) on(eventName, refreshAfterRpg);
        }
    }

    const lpeEvents = ['lpe:reply-accepted', 'lpe:reply-retrying', 'vexa:reply-accepted', 'vexa:reply-retrying'];
    for (const eventName of lpeEvents) globalThis.addEventListener(eventName, refresh);

    let v2Bridge;
    const v2Api = globalThis.__lpeV2Api;
    if (v2Api?.version === 2) {
        try {
            v2Bridge = createCustomPanelV2Bridge({ v2Api, service, onChange: refreshAfterRpg,
                resolveIdentity() {
                    const chat = getContextSafe()?.chat;
                    if (Array.isArray(chat) && chat.length) return v2Api.bindMessage?.(chat.length - 1);
                },
            });
        } catch (error) { console.warn(`${LOG_PREFIX} v2 initialization failed:`, error.message); }
    }

    globalThis.__lpeCustomPanelApi = {
        version: 1,
        ...(v2Bridge ? { v2: v2Bridge } : {}),
        getPanel: () => service.getPanel(),
        setPanel: (next) => service.setPanel(next),
        setPanelJson: (text) => service.setPanelJson(text),
        validatePanel: (next) => service.validatePanel(next),
        getState: () => service.getState(),
        getDebugInfo: () => service.getDebugInfo(),
        getLpeSnapshot: () => service.getLpeSnapshot(),
        setTracker: (id, value) => service.setTracker(id, value),
        adjustTracker: (id, delta) => service.adjustTracker(id, delta),
        toggleElement: (id) => service.toggleElement(id),
        adjustElement: (id, delta) => service.adjustElement(id, delta),
        applyAction: (action) => service.applyAction(action),
        setPhotoSource: (id, url) => service.setPhotoSource(id, url),
        clearPhotoSource: (id) => service.clearPhotoSource(id),
        getPhoto: (id) => service.getPhoto(id),
        reset: () => service.reset(),
        open: () => ui.open(),
        close: () => ui.close(),
        render: refresh,
    };

    globalThis.__lpeCustomPanelDispose = () => {
        v2Bridge?.dispose();
        clearTimeout(refreshTimer);
        for (const [eventName, handler] of listeners.splice(0)) {
            try { eventSource?.removeListener?.(eventName, handler); } catch { /* ignore */ }
        }
        for (const eventName of lpeEvents) globalThis.removeEventListener(eventName, refresh);
        globalThis.removeEventListener('lpe:rail-ready', registerRailAction);
        globalThis.removeEventListener('lpe:control-center-ready', registerPanelBridge);
        try { globalThis.__lpeApi?.unregisterPanel?.('custom-panel'); } catch { /* ignore */ }
        try { globalThis.__lpeApi?.unregisterRailAction?.(RAIL_ACTION_ID); } catch { /* ignore */ }
        try { settingsBlock.destroy(); } catch { /* ignore */ }
        try { ui.destroy(); } catch { /* ignore */ }
        delete globalThis.__lpeCustomPanelApi;
        delete globalThis.__lpeCustomPanelDispose;
    };

    console.log(`${LOG_PREFIX} Pass 1 loaded.`);
}

const $ = globalThis.jQuery;
if (typeof $ === 'function') {
    $(() => {
        try {
            init();
        } catch (error) {
            console.error(`${LOG_PREFIX} init failed:`, error);
        }
    });
} else {
    console.warn(`${LOG_PREFIX} jQuery not available; extension not initialised.`);
}
