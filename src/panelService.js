import { parsePanelJson, validatePanelDefinition } from './schema.js';
import { createRpgBridge } from './rpgBridge.js';
import { photoDisplay } from './photo.js';

export function createPanelService({ store, getPanel, setPanel, getLpeSnapshot, rpg = createRpgBridge() } = {}) {
    if (!store || typeof store.getState !== 'function') throw new TypeError('createPanelService requires a store');
    if (typeof getPanel !== 'function') throw new TypeError('createPanelService requires getPanel()');
    if (typeof setPanel !== 'function') throw new TypeError('createPanelService requires setPanel(panel)');

    function applyPanel(raw) {
        const result = validatePanelDefinition(raw);
        if (!result.ok) return result;
        setPanel(result.panel);
        store.rebase();
        return result;
    }

    function applyPanelJson(text) {
        const result = parsePanelJson(text);
        if (!result.ok) return result;
        setPanel(result.panel);
        store.rebase();
        return result;
    }

    function getPhoto(photoId) {
        const panel = getPanel();
        const state = store.getState();
        for (const section of panel.sections ?? []) {
            for (const card of section.cards ?? []) {
                const photo = (card.photos ?? []).find((entry) => entry.id === photoId);
                if (photo) return { photo, ...photoDisplay(photo, state.photos[photoId] ?? '') };
            }
        }
        return null;
    }

    return {
        getPanel,
        readRpgTracker: (path) => rpg.read(path),
        canExecuteRpgAction: (action) => rpg.canExecute(action),
        executeRpgAction: (action) => rpg.execute(action),
        rpgVisible: (item) => !item.rpgRule?.invalid && rpg.passes(item.rpgRule?.visibleWhen),
        rpgEnabled: (item) => !item.rpgRule?.invalid && rpg.passes(item.rpgRule?.enabledWhen),
        setPanel: applyPanel,
        setPanelJson: applyPanelJson,
        validatePanel: validatePanelDefinition,
        getState: () => store.getState(),
        getDebugInfo: () => store.getDebugInfo?.() ?? {},
        getLpeSnapshot: () => (typeof getLpeSnapshot === 'function' ? getLpeSnapshot() : { present: false }),
        setTracker: (id, value) => store.setTracker(id, value),
        adjustTracker: (id, delta) => store.adjustTracker(id, delta),
        toggleElement: (id) => store.toggleElement(id),
        adjustElement: (id, delta) => store.adjustElement(id, delta),
        applyAction: (action) => store.applyAction(action),
        setPhotoSource: (id, url) => store.setPhotoSource(id, url),
        clearPhotoSource: (id) => store.clearPhotoSource(id),
        getPhoto,
        reset: () => store.reset(),
    };
}
