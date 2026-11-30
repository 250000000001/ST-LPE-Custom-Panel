import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createDefaultPanel,
    normalizePanel,
    parsePanelJson,
    validatePanelDefinition,
} from '../src/schema.js';

test('default panel validates and normalizes cleanly', () => {
    const result = validatePanelDefinition(createDefaultPanel());
    assert.equal(result.ok, true);
    assert.equal(result.errors.length, 0);
    assert.equal(result.panel.sections.length, 2);
    assert.ok(result.panel.sections[0].cards[0].trackers.some((tracker) => tracker.id === 'hp'));
});

test('rejects non-object panel definitions', () => {
    const result = validatePanelDefinition(null);
    assert.equal(result.ok, false);
    assert.match(result.errors[0], /must be an object/);
});

test('clamps tracker values and normalizes unknown tracker types', () => {
    const { panel, warnings } = normalizePanel({
        title: 'Test',
        sections: [{
            id: 's',
            cards: [{
                id: 'c',
                trackers: [
                    { id: 'hp', type: 'gauge', value: 999, min: 0, max: 100, step: 1 },
                    { id: 'odd', type: 'mystery', value: 4, min: 0, max: 10, step: 1 },
                ],
            }],
        }],
    });
    assert.equal(panel.sections[0].cards[0].trackers[0].value, 100);
    assert.equal(panel.sections[0].cards[0].trackers[1].type, 'numeric');
    assert.ok(warnings.some((warning) => warning.includes('mystery')));
});

test('deduplicates ids and drops actions with missing targets', () => {
    const { panel, warnings } = normalizePanel({
        title: 'Test',
        sections: [{
            id: 's',
            cards: [{
                id: 'c',
                trackers: [
                    { id: 'hp', type: 'numeric', value: 1, min: 0, max: 10 },
                    { id: 'hp', type: 'numeric', value: 2, min: 0, max: 10 },
                ],
                elements: [
                    { id: 'go', type: 'button', action: { kind: 'delta', target: 'missing', value: 1 } },
                ],
            }],
        }],
    });
    const trackers = panel.sections[0].cards[0].trackers;
    assert.equal(trackers[0].id, 'hp');
    assert.equal(trackers[1].id, 'hp-2');
    assert.equal(panel.sections[0].cards[0].elements[0].action.kind, 'none');
    assert.ok(warnings.some((warning) => warning.includes('missing')));
});

test('normalizes status trackers against allowed options', () => {
    const { panel } = normalizePanel({
        sections: [{
            cards: [{
                trackers: [{
                    id: 'condition',
                    type: 'status',
                    value: 'Unknown',
                    options: ['Stable', 'Critical'],
                }],
            }],
        }],
    });
    const tracker = panel.sections[0].cards[0].trackers[0];
    assert.equal(tracker.value, 'Stable');
    assert.deepEqual(tracker.options, ['Stable', 'Critical']);
});

test('rejects unsafe photo sources and keeps a warning', () => {
    const { panel, warnings } = normalizePanel({
        sections: [{
            cards: [{
                photos: [{
                    id: 'portrait',
                    src: 'javascript:alert(1)',
                    fallbackSrc: '/safe/fallback.png',
                }],
            }],
        }],
    });
    const photo = panel.sections[0].cards[0].photos[0];
    assert.equal(photo.src, '');
    assert.equal(photo.fallbackSrc, '/safe/fallback.png');
    assert.ok(warnings.some((warning) => warning.includes('src rejected')));
});

test('parses valid and invalid panel JSON', () => {
    const good = parsePanelJson(JSON.stringify({ sections: [{ cards: [{ trackers: [{ id: 'x', type: 'numeric' }] }] }] }));
    assert.equal(good.ok, true);
    const bad = parsePanelJson('{not json');
    assert.equal(bad.ok, false);
    assert.match(bad.errors[0], /invalid panel JSON/);
});

test('supports shorthand section-level trackers by wrapping them in a card', () => {
    const { panel } = normalizePanel({
        sections: [{
            id: 's',
            title: 'Shorthand',
            trackers: [{ id: 'focus', type: 'numeric', value: 2, min: 0, max: 5 }],
        }],
    });
    assert.equal(panel.sections[0].cards.length, 1);
    assert.equal(panel.sections[0].cards[0].trackers[0].id, 'focus');
});
