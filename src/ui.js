import { photoDisplay, nextPhotoSource } from './photo.js';
import { toNumber } from './util.js';

const ROOT_CLASS = 'lpe-custom-panel';
const HEX_COLOR_RE = /^#[0-9a-f]{3,8}$/i;

export function node(tag, attrs = {}, children = []) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === null || value === false) continue;
        if (key === 'text') {
            element.textContent = String(value);
        } else if (key === 'className') {
            element.className = String(value);
        } else if (key === 'dataset') {
            for (const [dataKey, dataValue] of Object.entries(value)) {
                if (dataValue !== undefined && dataValue !== null) element.dataset[dataKey] = String(dataValue);
            }
        } else if (key === 'style') {
            for (const [styleKey, styleValue] of Object.entries(value)) {
                if (styleValue !== undefined && styleValue !== null) element.style.setProperty(styleKey, String(styleValue));
            }
        } else if (key === 'on') {
            for (const [eventName, handler] of Object.entries(value)) {
                if (typeof handler === 'function') element.addEventListener(eventName, handler);
            }
        } else if (key === 'aria') {
            for (const [ariaKey, ariaValue] of Object.entries(value)) {
                if (ariaValue !== undefined && ariaValue !== null) element.setAttribute(`aria-${ariaKey}`, String(ariaValue));
            }
        } else {
            element.setAttribute(key, String(value));
        }
    }
    for (const child of Array.isArray(children) ? children : [children]) {
        if (child === undefined || child === null || child === false) continue;
        element.append(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
    }
    return element;
}

export function renderPhotoFrame(display) {
    const candidates = display.sources;
    let cursor = 0;
    const image = node('img', {
        className: 'lpe-custom-panel__photo-img',
        alt: display.alt,
        loading: 'lazy',
        decoding: 'async',
        referrerpolicy: 'no-referrer',
    });
    const crest = node('span', {
        className: 'lpe-custom-panel__photo-crest',
        'aria-hidden': 'true',
    });
    crest.innerHTML = `<svg viewBox="0 0 64 76" width="52" height="62" aria-hidden="true" focusable="false">
        <defs>
            <linearGradient id="lpeCpCrestGold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#f1d796"/>
                <stop offset="50%" stop-color="#d4af5f"/>
                <stop offset="100%" stop-color="#8b6b28"/>
            </linearGradient>
            <linearGradient id="lpeCpCrestViolet" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#9f86e8" stop-opacity="0.34"/>
                <stop offset="100%" stop-color="#151220" stop-opacity="0.94"/>
            </linearGradient>
        </defs>
        <path d="M32 3 L57 12 V34 C57 52 46 65 32 72 C18 65 7 52 7 34 V12 Z" fill="url(#lpeCpCrestViolet)" stroke="url(#lpeCpCrestGold)" stroke-width="2.2"/>
        <path d="M32 10 L50 17 V34 C50 48 42 58 32 64 C22 58 14 48 14 34 V17 Z" fill="none" stroke="url(#lpeCpCrestGold)" stroke-width="1" opacity="0.55"/>
        <path d="M32 20 L35.8 30.2 L46 34 L35.8 37.8 L32 48 L28.2 37.8 L18 34 L28.2 30.2 Z" fill="url(#lpeCpCrestGold)"/>
    </svg>`;
    const placeholderText = node('span', {
        className: 'lpe-custom-panel__photo-placeholder-text',
        text: display.placeholder,
    });
    const placeholder = node('div', {
        className: 'lpe-custom-panel__photo-placeholder',
        hidden: true,
    }, [crest, placeholderText]);
    const frame = node('div', {
        className: 'lpe-custom-panel__photo-frame',
        style: {
            'aspect-ratio': display.aspectRatio,
            '--lpe-custom-photo-fit': display.fit,
        },
    }, [image, placeholder]);

    function fail() {
        const next = nextPhotoSource(candidates, cursor);
        cursor = next.index;
        if (!next.done) {
            image.src = next.src;
            return;
        }
        image.hidden = true;
        image.remove?.();
        placeholder.hidden = false;
    }

    image.addEventListener('error', fail);
    if (candidates.length) {
        const first = nextPhotoSource(candidates, cursor);
        cursor = first.index;
        image.src = first.src;
    } else {
        fail();
    }

    return frame;
}

function percent(value, min, max) {
    if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 0;
    return Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
}

function dispatchPanelEvent(detail) {
    try {
        globalThis.dispatchEvent(new CustomEvent('lpe:custom-panel-action', { detail }));
    } catch {
        // ignore
    }
}

export function createPanelUi({ service, onAction, onNotify, onOpenChange, getStudio } = {}) {
    if (!service) throw new TypeError('createPanelUi requires a service');
    let root = null;
    let body = null;
    let escapeHandler = null;
    let globalPanelOpenHandler = null;
    let dragPos = null;
    let dragState = null;
    let deferredRender = false;

    function notify(message, level = 'info') {
        if (typeof onNotify === 'function') onNotify(message, level);
    }

    function applySheetPosition(sheet) {
        if (!sheet) return;
        sheet.classList?.toggle?.('is-dragged', Boolean(dragPos));
        if (!dragPos) return;
        sheet.style.position = 'fixed';
        sheet.style.left = `${dragPos.left}px`;
        sheet.style.top = `${dragPos.top}px`;
        sheet.style.right = 'auto';
        sheet.style.bottom = 'auto';
        sheet.style.margin = '0';
    }

    function resetSheetPosition(sheet) {
        dragPos = null;
        dragState = null;
        if (!sheet) return;
        sheet.classList?.remove?.('is-dragging', 'is-dragged');
        sheet.style.position = '';
        sheet.style.left = '';
        sheet.style.top = '';
        sheet.style.right = '';
        sheet.style.bottom = '';
        sheet.style.margin = '';
    }

    function bindHeaderDrag(header, sheet) {
        if (!header || !sheet) return;
        header.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || event.isPrimary === false) return;
            if (event.target?.closest?.('button, input, select, textarea, a, label')) return;
            const rect = sheet.getBoundingClientRect?.();
            if (!rect) return;
            const vh = globalThis.window?.innerHeight || 720;
            const measuredHeight = rect.height || sheet.offsetHeight || 520;
            dragState = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                origLeft: rect.left,
                origTop: rect.top,
                width: rect.width || sheet.offsetWidth || 640,
                height: Math.min(measuredHeight, Math.max(240, vh - 16)),
                moved: false,
            };
            header.setPointerCapture?.(event.pointerId);
        });
        header.addEventListener('pointermove', (event) => {
            if (!dragState || event.pointerId !== dragState.pointerId) return;
            const dx = event.clientX - dragState.startX;
            const dy = event.clientY - dragState.startY;
            if (!dragState.moved && Math.hypot(dx, dy) < 5) return;
            dragState.moved = true;
            sheet.classList?.add?.('is-dragging', 'is-dragged');
            sheet.style.margin = '0';
            sheet.style.right = 'auto';
            sheet.style.bottom = 'auto';
            const vw = globalThis.window?.innerWidth || 1280;
            const vh = globalThis.window?.innerHeight || 720;
            const curRect = sheet.getBoundingClientRect?.();
            const curW = Math.max(sheet.offsetWidth || 0, curRect?.width || 0) || dragState.width;
            const curH = Math.max(sheet.offsetHeight || 0, curRect?.height || 0) || dragState.height;
            const maxLeft = Math.floor(Math.max(8, vw - curW - 8));
            const maxTop = Math.floor(Math.max(8, vh - curH - 8));
            dragPos = {
                left: Math.floor(Math.max(8, Math.min(maxLeft, dragState.origLeft + dx))),
                top: Math.floor(Math.max(8, Math.min(maxTop, dragState.origTop + dy))),
            };
            applySheetPosition(sheet);
        });
        const finishDrag = (event) => {
            if (!dragState || (event?.pointerId !== undefined && event.pointerId !== dragState.pointerId)) return;
            sheet.classList?.remove?.('is-dragging');
            dragState = null;
            if (deferredRender) {
                deferredRender = false;
                render();
            }
        };
        header.addEventListener('pointerup', finishDrag);
        header.addEventListener('pointercancel', finishDrag);
        header.addEventListener('lostpointercapture', finishDrag);
        header.addEventListener('dblclick', (event) => {
            if (event.target?.closest?.('button, input, select, textarea, a, label')) return;
            resetSheetPosition(sheet);
        });
    }

    function lpeBadge() {
        const snapshot = service.getLpeSnapshot();
        const text = snapshot?.present ? `LPE linked${snapshot.version ? ` v${snapshot.version}` : ''}` : 'Standalone';
        return node('span', {
            className: `lpe-custom-panel__badge ${snapshot?.present ? 'is-linked' : 'is-standalone'}`,
            text,
            title: snapshot?.present ? 'Read-only LPE state detected' : 'LPE API not detected; panel state is still chat/swipe scoped.',
        });
    }

    function editPhoto(photoId, input, error) {
        const result = service.setPhotoSource(photoId, input.value);
        if (!result.ok) {
            error.textContent = result.reason || 'Photo URL rejected.';
            error.hidden = false;
            notify(error.textContent, 'warning');
            return;
        }
        error.hidden = true;
        render();
    }

    function renderPhoto(photo, state, disabled) {
        const display = photoDisplay(photo, state.photos[photo.id] ?? '');
        const frame = renderPhotoFrame(display);
        const currentOverride = state.photos[photo.id] ?? '';
        const urlInput = node('input', {
            type: 'url',
            className: 'lpe-custom-panel__photo-input',
            placeholder: 'https://example.com/portrait.png or /relative/path.png',
            value: currentOverride || photo.src || '',
            'aria-label': `Photo URL for ${display.label}`,
        });
        const error = node('p', { className: 'lpe-custom-panel__error', text: '', hidden: true });
        const apply = node('button', {
            type: 'button',
            className: 'lpe-custom-panel__button is-small',
            text: 'Apply',
            on: { click: () => editPhoto(photo.id, urlInput, error) },
        });
        const clear = node('button', {
            type: 'button',
            className: 'lpe-custom-panel__button is-small is-ghost',
            text: 'Clear',
            on: {
                click: () => {
                    service.clearPhotoSource(photo.id);
                    render();
                },
            },
        });
        const editor = node('details', { className: 'lpe-custom-panel__photo-editor' }, [
            node('summary', { text: 'Link photo' }),
            node('div', { className: 'lpe-custom-panel__photo-edit-row' }, [urlInput, apply, clear]),
            error,
        ]);

        return node('figure', { className: 'lpe-custom-panel__photo', dataset: { photoId: photo.id } }, [
            frame,
            node('figcaption', { className: 'lpe-custom-panel__photo-caption' }, [
                node('span', { className: 'lpe-custom-panel__photo-label', text: display.label }),
                photo.src ? node('span', { className: 'lpe-custom-panel__photo-source', text: 'web-linked' }) : null,
            ]),
            disabled ? null : editor,
        ]);
    }

    function renderTracker(tracker, state, disabled) {
        const live = tracker.rpgBinding ? service.readRpgTracker(tracker.rpgBinding) : null;
        const value = live ? (live.available ? live.value : tracker.value) : state.trackers[tracker.id];
        const controls = [];
        if (live) {
            const max = live.max ?? tracker.max;
            if (tracker.type === 'gauge' && Number.isFinite(value)) {
                controls.push(node('div', { className: 'lpe-custom-panel__gauge' }, [
                    node('span', {
                        className: 'lpe-custom-panel__gauge-fill',
                        style: { width: `${percent(value, live.available ? 0 : tracker.min, max)}%` },
                    }),
                ]));
            }
            controls.push(node('span', {
                className: 'lpe-custom-panel__tracker-value',
                text: `${value}${live.available && live.max !== null ? ` / ${live.max}` : ''}${tracker.unit || ''}`,
            }));
            if (!live.available) controls.push(node('small', { text: 'RPG unavailable - configured default' }));
        } else if (tracker.type === 'status') {
            const select = node('select', {
                className: 'lpe-custom-panel__select',
                disabled,
                'aria-label': tracker.label,
                on: {
                    change: (event) => {
                        service.setTracker(tracker.id, event.target.value);
                        render();
                    },
                },
            }, (tracker.options ?? []).map((option) => node('option', {
                value: option,
                text: option,
                selected: option === value,
            })));
            controls.push(select);
        } else {
            const gauge = tracker.type === 'gauge';
            if (gauge) {
                const bar = node('div', { className: 'lpe-custom-panel__gauge' }, [
                    node('span', {
                        className: 'lpe-custom-panel__gauge-fill',
                        style: { width: `${percent(toNumber(value, tracker.min), tracker.min, tracker.max)}%` },
                    }),
                ]);
                controls.push(bar);
            }
            controls.push(node('div', { className: 'lpe-custom-panel__stepper' }, [
                node('button', {
                    type: 'button',
                    className: 'lpe-custom-panel__step',
                    text: '−',
                    disabled,
                    'aria-label': `Decrease ${tracker.label}`,
                    on: {
                        click: () => {
                            service.adjustTracker(tracker.id, -tracker.step);
                            render();
                        },
                    },
                }),
                node('span', {
                    className: 'lpe-custom-panel__tracker-value',
                    text: `${value}${tracker.unit || ''}`,
                }),
                node('button', {
                    type: 'button',
                    className: 'lpe-custom-panel__step',
                    text: '+',
                    disabled,
                    'aria-label': `Increase ${tracker.label}`,
                    on: {
                        click: () => {
                            service.adjustTracker(tracker.id, tracker.step);
                            render();
                        },
                    },
                }),
            ]));
        }
        return node('div', { className: 'lpe-custom-panel__tracker', dataset: { trackerId: tracker.id } }, [
            node('div', { className: 'lpe-custom-panel__tracker-head' }, [
                node('span', { className: 'lpe-custom-panel__tracker-label', text: tracker.label }),
                node('span', {
                    className: `lpe-custom-panel__tracker-type is-${tracker.type}`,
                    text: tracker.type,
                }),
            ]),
            tracker.help ? node('p', { className: 'lpe-custom-panel__help', text: tracker.help }) : null,
            ...controls,
        ]);
    }

    function fireAction(element, action) {
        const result = service.applyAction(action);
        const detail = {
            panelId: service.getPanel().id,
            elementId: element.id,
            action,
            event: result.event ?? null,
        };
        dispatchPanelEvent(detail);
        if (typeof onAction === 'function') onAction(detail);
        if (result.event) notify(`Action: ${result.event.name}`, 'info');
        render();
    }

    function renderElement(element, state, card) {
        const allowed = () => service.rpgVisible(card) && service.rpgVisible(element)
            && service.rpgEnabled(card) && service.rpgEnabled(element);
        const disabled = !allowed();
        if (element.type === 'toggle') {
            const pressed = Boolean(state.elements[element.id]);
            return node('button', {
                type: 'button',
                className: `lpe-custom-panel__toggle ${pressed ? 'is-on' : ''}`,
                disabled,
                'aria-pressed': pressed ? 'true' : 'false',
                dataset: { elementId: element.id },
                on: {
                    click: () => {
                        service.toggleElement(element.id);
                        render();
                    },
                },
            }, [
                node('span', { className: 'lpe-custom-panel__toggle-dot' }),
                node('span', { text: element.label }),
                node('span', { className: 'lpe-custom-panel__toggle-state', text: pressed ? 'On' : 'Off' }),
            ]);
        }
        if (element.type === 'counter') {
            const value = state.elements[element.id];
            return node('div', { className: 'lpe-custom-panel__inline-counter', dataset: { elementId: element.id } }, [
                node('span', { className: 'lpe-custom-panel__element-label', text: element.label }),
                node('button', {
                    type: 'button',
                    className: 'lpe-custom-panel__step',
                    text: '−',
                    disabled,
                    'aria-label': `Decrease ${element.label}`,
                    on: {
                        click: () => {
                            service.adjustElement(element.id, -element.step);
                            render();
                        },
                    },
                }),
                node('span', { className: 'lpe-custom-panel__tracker-value', text: value }),
                node('button', {
                    type: 'button',
                    className: 'lpe-custom-panel__step',
                    text: '+',
                    disabled,
                    'aria-label': `Increase ${element.label}`,
                    on: {
                        click: () => {
                            service.adjustElement(element.id, element.step);
                            render();
                        },
                    },
                }),
            ]);
        }
        const isTrigger = element.type === 'trigger';
        const actionUnavailable = element.rpgAction && !service.canExecuteRpgAction(element.rpgAction);
        return node('button', {
            type: 'button',
            className: `lpe-custom-panel__button ${isTrigger ? 'is-trigger' : ''}`,
            dataset: { elementId: element.id },
            disabled: disabled || actionUnavailable,
            title: actionUnavailable ? 'RPG action unavailable' : element.help || '',
            on: {
                click: async (event) => {
                    if (!allowed()) return render();
                    if (element.rpgAction) {
                        event.currentTarget.disabled = true;
                        const result = await service.executeRpgAction(element.rpgAction);
                        if (!result.ok) notify(result.reason, 'warning');
                        render();
                        return;
                    }
                    const action = element.action && element.action.kind !== 'none'
                        ? element.action
                        : { kind: 'event', name: element.id };
                    fireAction(element, action);
                },
            },
        }, [
            node('span', { className: 'lpe-custom-panel__button-mark', text: isTrigger ? '▶' : '◆' }),
            node('span', { text: element.label }),
        ]);
    }

    function renderCard(card, state) {
        const content = [];
        if (card.trackers.length) {
            content.push(node('div', { className: 'lpe-custom-panel__trackers' }, card.trackers.filter(service.rpgVisible).map((tracker) => renderTracker(tracker, state, !service.rpgEnabled(card) || !service.rpgEnabled(tracker)))));
        }
        if (card.elements.length) {
            content.push(node('div', { className: 'lpe-custom-panel__elements' }, card.elements.filter(service.rpgVisible).map((element) => renderElement(element, state, card))));
        }
        if (card.photos.length) {
            content.push(node('div', { className: 'lpe-custom-panel__photos' }, card.photos.map((photo) => renderPhoto(photo, state, !service.rpgEnabled(card)))));
        }
        return node('section', {
            className: `lpe-custom-panel__card is-${card.layout}`,
            dataset: { cardId: card.id },
        }, [
            node('header', { className: 'lpe-custom-panel__card-head' }, [
                node('h3', { className: 'lpe-custom-panel__card-title', text: card.title }),
            ]),
            card.description ? node('p', { className: 'lpe-custom-panel__card-desc', text: card.description }) : null,
            ...content,
        ]);
    }

    function renderSection(section, state) {
        return node('section', { className: 'lpe-custom-panel__section', dataset: { sectionId: section.id } }, [
            node('header', { className: 'lpe-custom-panel__section-head' }, [
                node('h2', { className: 'lpe-custom-panel__section-title', text: section.title }),
            ]),
            section.description ? node('p', { className: 'lpe-custom-panel__section-desc', text: section.description }) : null,
            node('div', { className: 'lpe-custom-panel__cards' }, section.cards.filter(service.rpgVisible).map((card) => renderCard(card, state))),
        ]);
    }

    function render() {
        if (!root) return;
        if (dragState) {
            deferredRender = true;
            return;
        }
        const panel = service.getPanel();
        const state = service.getState();
        const debug = service.getDebugInfo();
        const studio = getStudio?.();
        const previousScroll = body?.scrollTop ?? 0;
        if (studio) root.dataset.lpeRail = 'true';
        if (HEX_COLOR_RE.test(panel.accent || '')) root.style.setProperty('--lpe-custom-accent', panel.accent);
        else root.style.removeProperty('--lpe-custom-accent');
        root.replaceChildren();
        const sheet = node('div', { className: 'lpe-custom-panel__sheet', role: 'dialog', 'aria-label': panel.title }, [
            node('header', { className: 'lpe-custom-panel__header' }, [
                node('div', { className: 'lpe-custom-panel__heading' }, [
                    node('h1', { className: 'lpe-custom-panel__title', text: panel.title }),
                    panel.subtitle ? node('p', { className: 'lpe-custom-panel__subtitle', text: panel.subtitle }) : null,
                ]),
                node('div', { className: 'lpe-custom-panel__header-actions' }, [
                    lpeBadge(),
                    node('button', {
                        type: 'button',
                        className: 'lpe-custom-panel__icon-button',
                        text: '⟳',
                        title: 'Refresh panel',
                        'aria-label': 'Refresh panel',
                        on: { click: () => render() },
                    }),
                    node('button', {
                        type: 'button',
                        className: 'lpe-custom-panel__icon-button',
                        text: '×',
                        title: 'Close panel',
                        'aria-label': 'Close panel',
                        on: { click: close },
                    }),
                ]),
            ]),
            node('div', { className: 'lpe-custom-panel__body' }, [
                studio,
                panel.sections.length
                    ? node('div', { className: 'lpe-custom-panel__sections' }, panel.sections.map((section) => renderSection(section, state)))
                    : node('p', { className: 'lpe-custom-panel__empty', text: 'No panel sections are configured.' }),
            ]),
            node('footer', { className: 'lpe-custom-panel__footer' }, [
                node('span', {
                    text: `Chat ${String(debug.chatKey || 'default').slice(0, 24)} · ${debug.active ? `msg ${debug.active.index + 1}` : 'fallback state'}`,
                }),
                node('span', { text: `${debug.trackerCount} trackers · ${debug.elementCount} controls · ${debug.photoOverrideCount} photo links` }),
            ]),
        ]);
        body = sheet.querySelector('.lpe-custom-panel__body');
        const header = sheet.querySelector('.lpe-custom-panel__header');
        bindHeaderDrag(header, sheet);
        applySheetPosition(sheet);
        sheet.addEventListener('pointerdown', () => {
            try { globalThis.__lpeApi?.bringPanelToFront?.('custom-panel'); } catch { /* ignore */ }
        });
        root.append(node('div', { className: 'lpe-custom-panel__backdrop', on: { click: close } }), sheet);
        if (body) body.scrollTop = previousScroll;
    }

    function open() {
        const wasOpen = isOpen();
        if (!root) mount();
        root.hidden = false;
        try {
            globalThis.__lpeApi?.notifyPanelOpened?.('custom-panel');
            globalThis.__lpeApi?.bringPanelToFront?.('custom-panel');
        } catch { /* ignore */ }
        render();
        if (!wasOpen) onOpenChange?.(true);
    }

    function close() {
        if (!isOpen()) return;
        dragState = null;
        root.hidden = true;
        onOpenChange?.(false);
    }

    function isOpen() {
        return Boolean(root && !root.hidden);
    }

    function mount() {
        if (root) return;
        root = node('div', { className: ROOT_CLASS, hidden: true });
        escapeHandler = (event) => {
            if (event.key === 'Escape' && isOpen()) close();
        };
        globalPanelOpenHandler = (event) => {
            const openedId = String(event?.detail?.id || '').trim();
            if (openedId && openedId !== 'custom-panel' && isOpen()) close();
        };
        document.body.append(root);
        document.addEventListener('keydown', escapeHandler);
        globalThis.addEventListener?.('lpe:panel-open', globalPanelOpenHandler);
        render();
    }

    function destroy() {
        if (escapeHandler) document.removeEventListener('keydown', escapeHandler);
        if (globalPanelOpenHandler) globalThis.removeEventListener?.('lpe:panel-open', globalPanelOpenHandler);
        escapeHandler = null;
        globalPanelOpenHandler = null;
        dragPos = null;
        dragState = null;
        root?.remove();
        root = null;
        body = null;
    }

    return { mount, open, close, render, destroy, isOpen, getElement: () => root };
}
