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
    const placeholder = node('div', {
        className: 'lpe-custom-panel__photo-placeholder',
        text: display.placeholder,
        hidden: true,
    });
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

    function notify(message, level = 'info') {
        if (typeof onNotify === 'function') onNotify(message, level);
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
        root.append(node('div', { className: 'lpe-custom-panel__backdrop', on: { click: close } }), sheet);
        if (body) body.scrollTop = previousScroll;
    }

    function open() {
        const wasOpen = isOpen();
        if (!root) mount();
        root.hidden = false;
        render();
        if (!wasOpen) onOpenChange?.(true);
    }

    function close() {
        if (!isOpen()) return;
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
        document.body.append(root);
        document.addEventListener('keydown', escapeHandler);
        render();
    }

    function destroy() {
        if (escapeHandler) document.removeEventListener('keydown', escapeHandler);
        escapeHandler = null;
        root?.remove();
        root = null;
        body = null;
    }

    return { mount, open, close, render, destroy, isOpen };
}
