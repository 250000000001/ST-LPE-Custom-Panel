import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPanelAction } from '../src/actions.js';
import { createDefaultPanel } from '../src/schema.js';
import { createRuntimeState } from '../src/state.js';

const panel = createDefaultPanel();

test('delta clamps numeric trackers to bounds and step', () => {
    const state = createRuntimeState(panel);
    state.trackers.hp = 95;
    const result = applyPanelAction(state, panel, { kind: 'delta', target: 'hp', value: 20 });
    assert.equal(result.state.trackers.hp, 100);
    assert.equal(result.changed, true);
});

test('set clamps and snaps tracker values', () => {
    const state = createRuntimeState(panel);
    const high = applyPanelAction(state, panel, { kind: 'set', target: 'hp', value: 150 });
    assert.equal(high.state.trackers.hp, 100);
    const low = applyPanelAction(state, panel, { kind: 'set', target: 'focus', value: -3 });
    assert.equal(low.state.trackers.focus, 0);
});

test('cycleStatus advances a status tracker', () => {
    const state = createRuntimeState(panel);
    assert.equal(state.trackers.condition, 'Stable');
    const result = applyPanelAction(state, panel, { kind: 'cycleStatus', target: 'condition' });
    assert.equal(result.state.trackers.condition, 'Strained');
});

test('toggle flips interactive toggle state', () => {
    const state = createRuntimeState(panel);
    assert.equal(state.elements.steady, false);
    const result = applyPanelAction(state, panel, { kind: 'toggle', target: 'steady' });
    assert.equal(result.state.elements.steady, true);
});

test('set and delta work on inline counter elements', () => {
    const state = createRuntimeState(panel);
    const high = applyPanelAction(state, panel, { kind: 'set', target: 'supply-counter', value: 99 });
    assert.equal(high.state.elements['supply-counter'], 20);
    const low = applyPanelAction(high.state, panel, { kind: 'set', target: 'supply-counter', value: -4 });
    assert.equal(low.state.elements['supply-counter'], 0);
});

test('status trackers reject delta and preserve value', () => {
    const state = createRuntimeState(panel);
    const result = applyPanelAction(state, panel, { kind: 'delta', target: 'condition', value: 1 });
    assert.equal(result.state.trackers.condition, 'Stable');
    assert.equal(result.changed, false);
});

test('event actions return an event without mutating state', () => {
    const state = createRuntimeState(panel);
    const result = applyPanelAction(state, panel, { kind: 'event', name: 'advance-scene' });
    assert.equal(result.changed, false);
    assert.deepEqual(result.event, { kind: 'event', name: 'advance-scene' });
    assert.deepEqual(result.state, state);
});
