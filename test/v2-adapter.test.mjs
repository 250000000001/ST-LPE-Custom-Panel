import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost } from '../../ST-LapisPhilosophorumEngine/src/v2/index.js';
import { RPG_PACKAGE_MANIFEST } from '../../ST-LPE-RPG/src/v2Adapter.js';
import { CUSTOM_PANEL_MANIFEST, createCustomPanelV2Bridge } from '../src/v2Adapter.js';

const owner = CUSTOM_PANEL_MANIFEST.id;
const root = '/ui/custom-panel';
const first = { chatId: 'campaign', messageId: 'turn', swipeId: 'a' };
const second = { ...first, swipeId: 'b' };

function setup(options) {
    const host = createHost();
    const bridge = createCustomPanelV2Bridge({ v2Api: host.api, ...options });
    for (const grant of CUSTOM_PANEL_MANIFEST.capabilities.filter(cap => cap !== 'persist.global')) {
        host.api.grant(owner, grant);
    }
    host.api.registerPackage(RPG_PACKAGE_MANIFEST);
    host.api.open(first);
    host.api.open(second, first);
    return { ...host, bridge };
}

test('widget registration isolates sandbox, CSP, read prefixes and write scope', () => {
    const { api, bridge } = setup();
    const widget = api.widgets.listWidgets(owner)[0];
    assert.deepEqual(widget.readPaths, [root, '/rpg']);
    assert.deepEqual(widget.proposePaths, [root]);
    const source = {};
    const mount = bridge.mountWidget(first, { source });
    assert.equal(mount.sandbox, 'allow-scripts');
    assert.match(mount.csp, /connect-src 'none'/);
    assert.match(mount.csp, /default-src 'none'/);
    assert.doesNotMatch(mount.iframeDescriptor.srcdoc, /localStorage|Math\.random\(|window\.parent\.document/);
    function propose(path, value) {
        return api.widgets.handleRpc({ token: mount.token, channel: 'lpe-widget-bridge-v2', method: 'state.propose',
            payload: { scope: 'chat', expectedScopeRevision: api.scopeRevision(first, 'chat'),
                commands: { op: 'set', path, value } } }, { source });
    }
    assert.equal(propose(root + '/trackers/mood', 'calm').ok, true);
    assert.equal(propose('/rpg/hp', 0).code, 'PATH_DENIED');
    const projection = bridge.readResolvedState(first);
    assert.equal(projection.panel.trackers.mood, 'calm');
    assert.equal(projection.rpg.hp, 100);
    bridge.dispose();
    assert.deepEqual(api.widgets.listMounts(), []);
});

test('draft stays out of checkpoints and simulation time, and preferences are isolated by swipe', () => {
    const { api, bridge } = setup();
    const draft = { selection: 'Mood' };
    const bucket = { scope: 'draft', packageId: owner, chatId: first.chatId, swipeId: first.swipeId };
    assert.equal(bridge.saveDraft(first, draft).ok, true);
    assert.deepEqual(api.read(first, 'ephemeral', root + '/draft'), draft);
    assert.deepEqual(api.widgets.preferences.getBucket(bucket), { draft });
    assert.deepEqual(api.widgets.preferences.getBucket({ ...bucket, swipeId: second.swipeId }), {});
    assert.equal(api.simulationRevision(first), 0);
    assert.doesNotMatch(JSON.stringify(api.checkpoint()), /Mood/);
    api.revoke(owner, 'prefs.write');
    assert.equal(bridge.saveDraft(first, { selection: 'Other' }).code, 'CAPABILITY_DENIED');
    bridge.dispose();
});

test('chat layout carries a bucket stamp and global themes require persistence consent', () => {
    const { api, bridge } = setup();
    const rival = createCustomPanelV2Bridge({ v2Api: { ...api, propose(proposal) {
        assert.equal(proposal.expectedScopeRevision, 0);
        assert.equal(bridge.saveChatLayout(second, { chosen: 'other-swipe' }).ok, true);
        return api.propose(proposal);
    } } });
    assert.equal(rival.saveChatLayout(first, { chosen: 'stale' }).code, 'STALE_SCOPE');
    assert.equal(bridge.saveChatLayout(first, { chosen: 'valid' }).ok, true);
    assert.equal(api.read(second, 'chat', root + '/layout/chosen'), 'valid');
    assert.equal(bridge.saveGlobalTheme(first, 'paper/ink', { color: 'gray' }).code, 'PERSISTENCE_DENIED');
    api.grant(owner, 'persist.global');
    assert.equal(bridge.saveGlobalTheme(first, 'paper/ink', { color: 'gray' }).ok, true);
    assert.equal(api.read(second, 'global', root + '/themes/paper~1ink/color'), 'gray');
    rival.dispose();
    bridge.dispose();
});

test('panel watches the active swipe, delegates RPG actions and detaches on disposal', async () => {
    const notifications = [];
    const { api, bridge, lifecycle } = setup({
        onChange: value => notifications.push(value),
        service: { executeRpgAction: async action => ({ ok: true, action }) },
    });
    const action = { kind: 'rpg', method: 'setFlags', args: [{ ready: true }] };
    assert.deepEqual(await bridge.executeRpgAction(action), { ok: true, action });
    lifecycle('CHAT_LOADED', { identity: first, revision: api.revision(first) });
    lifecycle('MESSAGE_SWIPED', { identity: second, revision: api.revision(second) });
    bridge.saveDraft(first, { count: 1 });
    bridge.saveDraft(second, { count: 2 });
    assert.equal(notifications.filter(Boolean).length, 1);
    lifecycle('MESSAGE_DELETED', { identity: second, revision: api.revision(second) });
    const before = notifications.length;
    bridge.dispose();
    lifecycle('CHAT_LOADED', { identity: first, revision: api.revision(first) });
    assert.equal(notifications.length, before);
    assert.equal(createCustomPanelV2Bridge({ v2Api: null }), null);
});
