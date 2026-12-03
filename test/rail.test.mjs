import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultPanel } from '../src/schema.js';
import { createPanelUi } from '../src/ui.js';

class TestElement extends EventTarget {
    children = [];
    dataset = {};
    style = { setProperty() {}, removeProperty() {} };
    className = '';
    hidden = false;
    open = false;

    constructor(tagName) {
        super();
        this.tagName = tagName;
    }

    setAttribute(name) {
        if (name === 'hidden') this.hidden = true;
    }

    append(...children) {
        for (const child of children) {
            child.remove();
            child.parentNode = this;
            this.children.push(child);
        }
    }

    prepend(child) {
        child.remove();
        child.parentNode = this;
        this.children.unshift(child);
    }

    remove() {
        if (!this.parentNode) return;
        const siblings = this.parentNode.children;
        siblings.splice(siblings.indexOf(this), 1);
        this.parentNode = null;
    }

    replaceChildren(...children) {
        for (const child of [...this.children]) child.remove();
        this.append(...children);
    }

    querySelector(selector) {
        for (const child of this.children) {
            if (selector.startsWith('#') && child.id === selector.slice(1)) return child;
            if (selector.startsWith('.') && child.className.split(' ').includes(selector.slice(1))) return child;
            if (child.tagName === selector) return child;
            const match = child.querySelector(selector);
            if (match) return match;
        }
        return null;
    }
}

function installBrowser(t, api) {
    const body = new TestElement('body');
    const settings = new TestElement('div');
    settings.id = 'extensions_settings';
    body.append(settings);
    const document = Object.assign(new EventTarget(), {
        body,
        querySelector: (selector) => body.querySelector(selector),
        createElement: (tag) => new TestElement(tag),
        createTextNode: (text) => Object.assign(new TestElement('#text'), { textContent: text }),
    });
    const events = new EventTarget();
    const context = {
        extensionSettings: { lpe_custom_panel: { panel: createDefaultPanel() } },
        chat: [],
        chatMetadata: {},
    };
    const globals = {
        document,
        jQuery: (ready) => ready(),
        SillyTavern: { getContext: () => context },
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
        dispatchEvent: events.dispatchEvent.bind(events),
        __lpeApi: api,
    };
    const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    Object.assign(globalThis, globals);
    t.after(() => {
        globalThis.__lpeCustomPanelDispose?.();
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else delete globalThis[name];
        }
    });
    return { document, settings };
}

function createRail(t) {
    const actions = new Map();
    const activeStates = [];
    return {
        actions,
        activeStates,
        api: {
            registerRailAction: t.mock.fn((action) => actions.set(action.id, action)),
            unregisterRailAction: t.mock.fn((id) => actions.delete(id)),
            syncRailExtensions: () => activeStates.push(actions.get('custom-panel')?.isActive()),
        },
    };
}

test('registers the Custom Panel rail action and syncs its active state on open and close', async (t) => {
    const { api, actions, activeStates } = createRail(t);
    const { document, settings } = installBrowser(t, api);
    await import('../index.js?test=rail-present');

    assert.equal(api.registerRailAction.mock.callCount(), 1);
    const { onClick, isActive, ...descriptor } = actions.get('custom-panel');
    assert.deepEqual(descriptor, { id: 'custom-panel', title: 'Custom Panel', icon: 'fa-table-columns', order: 20 });
    assert.equal(settings.querySelector('.lpe-custom-panel-settings'), null);
    const launcher = settings.querySelector('button');
    assert.equal(launcher.textContent, 'Open Custom Panel');
    const panel = document.querySelector('.lpe-custom-panel');
    const drawer = panel.querySelector('.lpe-custom-panel-settings__details');
    assert.equal(drawer.open, false);
    assert.equal(drawer.querySelector('summary').querySelector('strong').textContent, 'Configure Panel');
    assert.ok(drawer.querySelector('.lpe-custom-panel-settings__json'));

    assert.equal(isActive(), false);
    onClick();
    assert.equal(isActive(), true);
    onClick();
    assert.equal(isActive(), false);
    globalThis.__lpeCustomPanelApi.open();
    document.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    assert.equal(isActive(), false);
    launcher.dispatchEvent(new Event('click'));
    globalThis.__lpeCustomPanelApi.close();
    assert.deepEqual(activeStates, [true, false, true, false, true, false]);
});

test('handles a late rail mount, preserves the editor draft, and unregisters on disposal', async (t) => {
    const { api, actions } = createRail(t);
    const { document, settings } = installBrowser(t);
    await import('../index.js?test=rail-late');

    const fallback = settings.querySelector('.lpe-custom-panel-settings');
    const drawer = fallback.querySelector('.lpe-custom-panel-settings__details');
    drawer.open = true;
    const draft = drawer.querySelector('.lpe-custom-panel-settings__json');
    draft.value = '{"title":"Unsaved draft"}';
    const launcher = fallback.querySelector('button');
    assert.equal(launcher.textContent, 'Open Custom Panel');
    launcher.dispatchEvent(new Event('click'));

    globalThis.__lpeApi = api;
    globalThis.dispatchEvent(new Event('lpe:rail-ready'));
    assert.equal(api.registerRailAction.mock.callCount(), 1);
    assert.equal(actions.get('custom-panel').isActive(), true);
    assert.equal(settings.querySelector('.lpe-custom-panel-settings'), null);
    assert.equal(settings.querySelector('button'), launcher);
    assert.equal(drawer.open, false);
    const editor = document.querySelector('.lpe-custom-panel').querySelector('.lpe-custom-panel-settings__json');
    assert.equal(editor.value, '{"title":"Unsaved draft"}');

    globalThis.__lpeCustomPanelDispose();
    assert.deepEqual(api.unregisterRailAction.mock.calls.map(({ arguments: args }) => args), [['custom-panel']]);
    assert.equal(actions.has('custom-panel'), false);
    assert.equal(settings.querySelector('button'), null);
    globalThis.dispatchEvent(new Event('lpe:rail-ready'));
    assert.equal(api.registerRailAction.mock.callCount(), 1);
});

test('onOpenChange receives the current open state after the panel visibility changes', (t) => {
    installBrowser(t);
    const changes = [];
    const ui = createPanelUi({
        service: {
            getPanel: () => ({ title: 'Test panel', sections: [] }),
            getState: () => ({}),
            getDebugInfo: () => ({}),
            getLpeSnapshot: () => ({}),
        },
        onOpenChange: (open) => changes.push([open, ui.isOpen()]),
    });
    ui.mount();
    ui.open();
    ui.close();
    ui.destroy();
    assert.deepEqual(changes, [[true, true], [false, false]]);
});

test('renderPhotoFrame removes broken img and displays ornate crest placeholder, and sheet supports mutual exclusion and drag', async (t) => {
    const { renderPhotoFrame } = await import('../src/ui.js');
    const calls = [];
    const registered = new Map();
    const api = {
        registerRailAction: () => true,
        unregisterRailAction: () => true,
        syncRailExtensions: () => {},
        registerPanel: (spec) => { registered.set(spec.id, spec); return true; },
        unregisterPanel: (id) => registered.delete(id),
        notifyPanelOpened: (id) => calls.push(['notify', id]),
        bringPanelToFront: (id) => calls.push(['front', id]),
    };
    const { document, settings } = installBrowser(t, api);

    // Missing photo detaches img cleanly so 0 broken imgs exist
    const frame = renderPhotoFrame({
        sources: [],
        alt: 'Missing portrait',
        aspectRatio: '3 / 4',
        fit: 'cover',
        placeholder: 'No portrait available',
    });
    assert.equal(frame.querySelector('.lpe-custom-panel__photo-img'), null);
    const placeholder = frame.querySelector('.lpe-custom-panel__photo-placeholder');
    assert.equal(placeholder.hidden, false);
    assert.ok(placeholder.querySelector('.lpe-custom-panel__photo-crest'));

    // Full extension integrates registerPanel, compact bar, drag & lpe:panel-open
    await import('../index.js?test=rail-drag-and-excl');
    assert.ok(registered.has('custom-panel'));
    assert.ok(settings.querySelector('#lpe_cp_ext_bar'));
    globalThis.__lpeCustomPanelApi.open();
    assert.ok(calls.some(([k, v]) => k === 'notify' && v === 'custom-panel'));
    const sheet = document.querySelector('.lpe-custom-panel__sheet');
    const header = sheet.querySelector('.lpe-custom-panel__header');
    sheet.getBoundingClientRect = () => ({ left: 260, top: 0, width: 640, height: 600 });
    let draggedLeft = '';
    let draggedTop = '';
    const origSetProp = sheet.style.setProperty;
    sheet.style = new Proxy({}, {
        set(_obj, prop, val) {
            if (prop === 'left') draggedLeft = val;
            if (prop === 'top') draggedTop = val;
            return true;
        },
        get(_obj, prop) {
            if (prop === 'left') return draggedLeft;
            if (prop === 'top') return draggedTop;
            return origSetProp;
        },
    });
    header.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0, pointerId: 1, clientX: 300, clientY: 20 }));
    header.dispatchEvent(Object.assign(new Event('pointermove'), { pointerId: 1, clientX: 360, clientY: 80 }));
    assert.equal(draggedLeft, '320px');
    assert.equal(draggedTop, '60px');
    header.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 1 }));
    header.dispatchEvent(new Event('dblclick'));
    assert.equal(draggedLeft, '');
    assert.equal(draggedTop, '');

    globalThis.dispatchEvent(new CustomEvent('lpe:panel-open', { detail: { id: 'rpg' } }));
    assert.equal(document.querySelector('.lpe-custom-panel').hidden, true);
});
