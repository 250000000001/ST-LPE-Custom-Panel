import assert from 'node:assert/strict';
import test from 'node:test';
import { createRpgBridge } from '../src/rpgBridge.js';
import { createRpgCharacterSheet } from '../src/presets.js';
import { parsePanelJson, validatePanelDefinition } from '../src/schema.js';
import { normalizeRuntimeState } from '../src/state.js';
import { applyPanelAction } from '../src/actions.js';

test('reads current RPG snapshot and detects late initialization and disablement', () => {
    let api;
    let xp = 3;
    const bridge = createRpgBridge(() => api);
    assert.equal(bridge.read('rpg:progression.xp').available, false);
    api = {
        getState: () => ({
            progression: { xp, xpToNext: 20, stage: 'mortal' },
            resources: { hp: { cur: 7, max: 10 } },
            inventory: [{ kind: 'skill' }, { kind: 'equipment' }],
            conditions: [{ id: 'poison' }],
        }),
        getEffectiveStats: () => ({ attributes: { str: 12 }, resources: { hp: { cur: 9, max: 14 } } }),
    };
    assert.deepEqual(bridge.read('rpg:progression.xp'), { value: 3, max: 20, label: 'XP', available: true });
    xp = 8;
    assert.equal(bridge.read('rpg:progression.xp').value, 8);
    assert.equal(bridge.read('rpg:progression.stage').value, 'mortal');
    assert.equal(bridge.read('rpg:resources.hp').value, 7);
    assert.equal(bridge.read('rpg:effective.resources.hp').max, 14);
    assert.equal(bridge.read('rpg:effective.attributes.str').value, 12);
    assert.equal(bridge.read('rpg:counts.inventory').value, 2);
    assert.equal(bridge.read('rpg:counts.skills').value, 1);
    assert.equal(bridge.read('rpg:counts.conditions').value, 1);
    assert.equal(bridge.read('rpg:constructor.prototype').available, false);
    api.enabled = false;
    assert.equal(bridge.read('rpg:progression.xp').available, false);
});

test('dispatches validated arguments only through exported RPG methods', async () => {
    const calls = [];
    const api = {
        getState: () => ({}),
        addXp(n) { assert.equal(this, api); calls.push(n); },
        useItem: async () => ({ ok: false }),
        addCondition: () => { throw new Error('failed'); },
        setFlags: (patch) => patch,
    };
    const bridge = createRpgBridge(() => api);
    const run = (kind, ...args) => bridge.execute({ kind: 'rpg:' + kind, args });
    assert.equal((await run('addXp', 10)).ok, true);
    assert.equal((await run('addXp', -1)).ok, false);
    assert.equal((await run('setState', {})).ok, false);
    assert.equal((await run('equipItem', 'sword')).ok, false);
    assert.equal((await run('useItem', 'potion')).ok, false);
    assert.equal((await run('addCondition', { name: 'Poison', kind: 'debuff', unit: 'turns', remaining: 3 })).ok, false);
    assert.equal((await run('setFlags', { ok: false })).ok, true);
    assert.equal((await run('setFlags', { 'quest.__proto__': true })).ok, false);
    assert.deepEqual(calls, [10]);
});

test('RPG gates fail closed for missing APIs, invalid predicates and evaluator failures', () => {
    const rule = { all: [{ level: 2, op: '>=' }, { item: 'Potion' }] };
    let api;
    const bridge = createRpgBridge(() => api);
    assert.equal(bridge.passes(undefined), true);
    assert.equal(bridge.passes(rule), false);
    api = { getState: () => ({}), evaluateCondition: (candidate) => candidate === rule };
    assert.equal(bridge.passes(rule), true);
    assert.equal(bridge.passes({ level: 6 }), false);
    assert.equal(bridge.passes({ resource: 'constructor' }), false);
    api.evaluateCondition = () => { throw new Error('invalid'); };
    assert.equal(bridge.passes(rule), false);
});

test('RPG preset round-trips and bound values are excluded from local state', () => {
    const preset = createRpgCharacterSheet();
    const result = validatePanelDefinition(preset);
    assert.equal(result.ok, true, result.errors.join(', '));
    assert.deepEqual(parsePanelJson(JSON.stringify(result.panel)).panel, result.panel);
    const state = normalizeRuntimeState({ trackers: { level: 99 } }, result.panel);
    assert.deepEqual(state.trackers, {});
    assert.deepEqual(applyPanelAction(state, result.panel, { kind: 'set', target: 'level', value: 7 }).state.trackers, {});
    preset.sections[0].cards[0].rpgRule = { enabledWhen: { flag: 'constructor' } };
    assert.equal(validatePanelDefinition(preset).ok, false);
});
