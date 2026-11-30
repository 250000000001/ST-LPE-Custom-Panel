import test from 'node:test';
import assert from 'node:assert/strict';
import {
    nextPhotoSource,
    normalizeAspectRatio,
    normalizePhotoFit,
    photoDisplay,
    resolvePhotoSources,
    sanitizePhotoUrl,
} from '../src/photo.js';

test('accepts safe absolute, relative, and raster data URLs', () => {
    assert.equal(sanitizePhotoUrl('https://example.com/a.png').ok, true);
    assert.equal(sanitizePhotoUrl('http://example.com/a.png').ok, true);
    assert.equal(sanitizePhotoUrl('/portraits/a.png').ok, true);
    assert.equal(sanitizePhotoUrl('./portraits/a.png').ok, true);
    assert.equal(sanitizePhotoUrl('images/a.png').ok, true);
    assert.equal(sanitizePhotoUrl('data:image/png;base64,iVBORw0KGgo=').ok, true);
    assert.equal(sanitizePhotoUrl('data:image/webp;base64,UklGRg==').ok, true);
});

test('rejects unsafe schemes, svg data URLs, credentials, and protocol-relative paths', () => {
    const unsafe = [
        'javascript:alert(1)',
        'data:text/html;base64,PHNjcmlwdD4=',
        'data:image/svg+xml;base64,PHN2Zz4=',
        'file:///etc/passwd',
        'blob:https://example.com/123',
        'https://user:pass@example.com/a.png',
        '//example.com/a.png',
        '\\\\server\\share\\a.png',
    ];
    for (const url of unsafe) assert.equal(sanitizePhotoUrl(url).ok, false, url);
});

test('resolves the fallback chain in order and deduplicates', () => {
    const photo = {
        src: 'https://example.com/a.png',
        fallbackSrc: 'https://example.com/b.png',
    };
    assert.deepEqual(resolvePhotoSources(photo, 'https://example.com/override.png'), [
        'https://example.com/override.png',
        'https://example.com/a.png',
        'https://example.com/b.png',
    ]);
    assert.deepEqual(resolvePhotoSources(photo, 'https://example.com/a.png'), [
        'https://example.com/a.png',
        'https://example.com/b.png',
    ]);
    assert.deepEqual(resolvePhotoSources({ src: 'javascript:alert(1)' }, 'https://example.com/a.png'), [
        'https://example.com/a.png',
    ]);
});

test('normalizes aspect ratio and fit mode', () => {
    assert.equal(normalizeAspectRatio('16:9'), '16 / 9');
    assert.equal(normalizeAspectRatio('3/4'), '3 / 4');
    assert.equal(normalizeAspectRatio(1.5), '1.5 / 1');
    assert.equal(normalizeAspectRatio('garbage'), '3 / 4');
    assert.equal(normalizePhotoFit('contain'), 'contain');
    assert.equal(normalizePhotoFit('fill'), 'fill');
    assert.equal(normalizePhotoFit('stretch'), 'cover');
});

test('photoDisplay keeps placeholder and safe sources for error fallback', () => {
    const display = photoDisplay({
        label: 'Portrait',
        alt: 'A portrait',
        src: 'javascript:alert(1)',
        fallbackSrc: '/fallback.png',
        aspect: '1:1',
        fit: 'contain',
        placeholder: 'No portrait',
    }, 'https://example.com/live.png');
    assert.deepEqual(display.sources, ['https://example.com/live.png', '/fallback.png']);
    assert.equal(display.aspectRatio, '1 / 1');
    assert.equal(display.fit, 'contain');
    assert.equal(display.alt, 'A portrait');
    assert.equal(display.placeholder, 'No portrait');
});

test('image error fallback advances through candidates then reports done', () => {
    const sources = ['https://example.com/a.png', '/fallback.png'];
    const first = nextPhotoSource(sources, 0);
    assert.deepEqual(first, { done: false, src: 'https://example.com/a.png', index: 1 });
    const second = nextPhotoSource(sources, first.index);
    assert.deepEqual(second, { done: false, src: '/fallback.png', index: 2 });
    const exhausted = nextPhotoSource(sources, second.index);
    assert.deepEqual(exhausted, { done: true, src: '', index: 2 });
});
