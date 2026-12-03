import { createRpgBridge } from './rpgBridge.js';

const owner = 'st-lpe-custom-panel';
const root = '/ui/custom-panel';
const widgetId = owner + '-card';
const widgetCapabilities = ['state.read', 'state.propose', 'prefs.read', 'prefs.write', 'media.resolve', 'ui.surface'];

export const CUSTOM_PANEL_MANIFEST = {
    id: owner, version: '1.0.0', digest: 'sha256:' + '0'.repeat(64), engine: '^2.0.0-beta.1',
    provides: ['ui.custom-panel'], requires: {}, conflicts: [], scopes: ['ephemeral', 'chat', 'global'],
    capabilities: ['state.write', ...widgetCapabilities, 'persist.global'],
    schemas: [{
        version: 1,
        paths: {
            [root]: { scope: 'chat', type: 'object' },
            [root + '/layout']: { scope: 'chat', type: 'object', default: {} },
            [root + '/trackers']: { scope: 'chat', type: 'record', default: {} },
            [root + '/trackers/*']: { scope: 'chat', type: 'json' },
            [root + '/photos']: { scope: 'chat', type: 'record', default: {} },
            [root + '/photos/*']: { scope: 'chat', type: 'string' },
            [root + '/draft']: { scope: 'ephemeral', type: 'object', default: {} },
            [root + '/activeTab']: { scope: 'ephemeral', type: 'string', default: 'main' },
            [root + '/themes']: { scope: 'global', type: 'record', default: {} },
            [root + '/themes/*']: { scope: 'global', type: 'json' },
        },
    }],
    overlays: [], uiMounts: [],
};

const html = `<section aria-label="LPE Custom Panel">
    <h2>Custom Panel</h2>
    <pre id="panel-state"></pre>
    <p id="rpg-status"></p>
</section>
<script>
const card = window.LPECard;
const panel = document.getElementById('panel-state');
const rpg = document.getElementById('rpg-status');
function showPanel(value) {
    panel.textContent = JSON.stringify(value?.trackers ?? {}, null, 2);
}
function showRpg(value) {
    rpg.textContent = value && Number.isFinite(value.hp) ? 'HP ' + value.hp + ' / ' + value.maxHp : '';
}
const state = card.getState();
showPanel(state.ui?.['custom-panel']);
showRpg(state.rpg);
card.subscribe('resolved', '/ui/custom-panel', showPanel);
card.subscribe('resolved', '/rpg', showRpg);
</script>`;

const branch = id => id && JSON.stringify([id.chatId, id.messageId, id.swipeId]);

export function createCustomPanelV2Bridge({ v2Api, service, resolveIdentity, onChange } = {}) {
    if (v2Api?.version !== 2) return null;
    v2Api.registerPackage(CUSTOM_PANEL_MANIFEST);
    const { widgets } = v2Api;
    if (!widgets.listWidgets(owner).some(widget => widget.id === widgetId)) {
        widgets.registerWidget({
            id: widgetId, packageId: owner, html, defaultSurface: 'drawer',
            allowedSurfaces: ['inline', 'drawer', 'modal', 'fullscreen'],
            capabilities: widgetCapabilities, readPaths: [root, '/rpg'], proposePaths: [root],
        });
    }

    const mounts = new Set();
    let disposed = false;
    let identity;
    let unsubscribeProjection;
    let pending = false;

    function readResolvedState(target = identity ?? resolveIdentity?.()) {
        if (disposed || !target) return null;
        const state = v2Api.read(target, 'resolved', '');
        return Object.freeze({ panel: state.ui?.['custom-panel'], rpg: state.rpg });
    }

    function watch(target) {
        if (disposed || branch(identity) === branch(target)) return;
        unsubscribeProjection?.();
        unsubscribeProjection = undefined;
        identity = target;
        if (identity) unsubscribeProjection = v2Api.subscribe(identity, 'resolved', root, onChange ?? (() => {}));
        onChange?.();
    }

    function scheduleWatch(resolve) {
        pending = true;
        queueMicrotask(() => {
            if (disposed || !pending) return;
            pending = false;
            try { watch(resolve()); }
            catch (error) {
                watch(undefined);
                if (!['TOMBSTONED', 'UNKNOWN_BRANCH'].includes(error.code)) {
                    console.warn('[LPE-Custom-Panel] v2 subscription failed:', error.message);
                }
            }
        });
    }

    const listeners = [
        ...['CHAT_LOADED', 'MESSAGE_SWIPED', 'MESSAGE_RECEIVED'].map(type => v2Api.on(type, event => {
            pending = false;
            watch(event.identity);
        })),
        v2Api.on('MESSAGE_DELETED', event => {
            if (branch(event.identity) !== branch(identity)) return;
            watch(undefined);
            if (resolveIdentity) scheduleWatch(resolveIdentity);
        }),
    ];

    if (resolveIdentity) scheduleWatch(resolveIdentity);

    function propose(target, scope, path, value, key) {
        if (disposed) return { ok: false, code: 'DISPOSED' };
        const expectedRevision = v2Api.revision(target);
        const expectedScopeRevision = scope === 'ephemeral' ? undefined : v2Api.scopeRevision(target, scope);
        return v2Api.propose({ identity: target, owner, scope, expectedRevision, expectedScopeRevision,
            key: key ?? owner + ':' + path + ':' + expectedRevision,
            commands: { op: 'set', path: root + path, value } });
    }

    return Object.freeze({
        readResolvedState,
        saveDraft(target, draft, { key } = {}) {
            if (disposed) return { ok: false, code: 'DISPOSED' };
            const grants = v2Api.lockfile().packages.find(pkg => pkg.id === owner)?.grants;
            if (!grants?.includes('prefs.write')) return { ok: false, code: 'CAPABILITY_DENIED', message: 'Grant prefs.write to save panel drafts.' };
            const receipt = propose(target, 'ephemeral', '/draft', draft, key);
            if (!receipt.ok) return receipt;
            const preferences = widgets.preferences.set({
                scope: 'draft', packageId: owner, chatId: target.chatId, swipeId: target.swipeId,
            }, '/draft', draft);
            return preferences.ok ? { ...receipt, preferences } :
                { ok: false, code: preferences.code, stateReceipt: receipt, preferences };
        },
        saveChatLayout(target, panel = service?.getPanel?.(), { key } = {}) {
            return propose(target, 'chat', '/layout', panel, key);
        },
        saveGlobalTheme(target, themeId, theme, { key } = {}) {
            if (typeof themeId !== 'string' || !themeId.trim()) throw new TypeError('Expected a theme ID');
            return propose(target, 'global', '/themes/' + themeId.replace(/~/g, '~0').replace(/\//g, '~1'), theme, key);
        },
        executeRpgAction: service?.executeRpgAction ? action => service.executeRpgAction(action) : createRpgBridge().execute,
        mountWidget(target = identity ?? resolveIdentity?.(), options = {}) {
            if (disposed) throw new Error('Custom Panel v2 bridge is disposed');
            watch(target);
            const mount = widgets.mount({ ...options, widgetId, identity: target });
            const liveIds = new Set(widgets.listMounts({ packageId: owner }).map(item => item.mountId));
            for (const id of mounts) if (!liveIds.has(id)) mounts.delete(id);
            mounts.add(mount.mountId);
            return mount;
        },
        dispose() {
            disposed = true;
            pending = false;
            unsubscribeProjection?.();
            for (const off of listeners.splice(0)) off();
            for (const id of mounts) widgets.unmount(id);
            mounts.clear();
        },
    });
}
