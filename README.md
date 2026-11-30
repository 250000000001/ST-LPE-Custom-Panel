# ST-LPE-Custom-Panel

Standalone companion sub-extension for **Lapis Philosophorum Engine (LPE)**. Pass 1 provides the core schema, renderer, tracker/interactive engine, safe photo handling, and chat/swipe-scoped persistence.

The extension does **not** modify LPE, LPE Clerk, `<lpe_tail>`, the Atlas, health, inventory, or any other canonical LPE state. It reads `window.__lpeApi` when present and falls back to a standalone mode otherwise.

## Features

- Creator-defined panel sections, cards, trackers, controls, and portrait slots.
- Tracker types: `numeric`, `gauge`, `counter`, `status`.
- Interactive types: `button`, `toggle`, `counter`, `trigger`.
- Safe photo links:
  - `https://` and `http://` image URLs
  - safe relative paths such as `/portraits/a.png` or `images/a.png`
  - raster image `data:` URLs (`png`, `jpeg`, `gif`, `webp`, `avif`)
  - rejects `javascript:`, `file:`, `blob:`, `data:text/html`, SVG data URLs, credentials in URLs, and protocol-relative URLs
- Image fallback chain: runtime override → configured `src` → configured `fallbackSrc` → placeholder.
- Chat and swipe isolated state in `chat_metadata.lpe_custom_panel`.
- Panel configurations persisted in `extensionSettings.lpe_custom_panel.panel`.
- Frosted-glass `.lpe-custom-panel` styling with celadon and gilded-peach accents.
- `prefers-reduced-motion` support and responsive mobile layout.
- No external script or stylesheet CDNs.

## Install

Place this folder under SillyTavern's `extensions/` directory, or install it as a third-party extension. LPE is optional but recommended.

## Usage

Open **Extensions → LPE Custom Panel**:

- **Open Custom Panel** opens the rendered panel.
- **Save JSON** validates and saves a new panel definition.
- **Validate JSON** checks the editor without saving.
- **Load Example Panel** restores the built-in example.

The public API is available as `window.__lpeCustomPanelApi`:

```js
__lpeCustomPanelApi.getPanel();
__lpeCustomPanelApi.setTracker('hp', 42);
__lpeCustomPanelApi.adjustTracker('hp', -5);
__lpeCustomPanelApi.toggleElement('steady');
__lpeCustomPanelApi.adjustElement('supply-counter', 1);
__lpeCustomPanelApi.applyAction({ kind: 'delta', target: 'hp', value: 10 });
__lpeCustomPanelApi.setPhotoSource('portrait', 'https://example.com/portrait.png');
__lpeCustomPanelApi.getState();
```

## Panel schema

```json
{
  "version": 1,
  "id": "example-panel",
  "title": "Example Panel",
  "subtitle": "Creator HUD",
  "accent": "#9AD6CF",
  "sections": [
    {
      "id": "vitals",
      "title": "Vitals",
      "cards": [
        {
          "id": "core",
          "title": "Core",
          "layout": "grid",
          "trackers": [
            {
              "id": "hp",
              "type": "gauge",
              "label": "HP",
              "value": 100,
              "min": 0,
              "max": 100,
              "step": 1
            }
          ],
          "elements": [
            {
              "id": "rest",
              "type": "button",
              "label": "Rest",
              "action": { "kind": "delta", "target": "hp", "value": 10 }
            }
          ],
          "photos": [
            {
              "id": "portrait",
              "label": "Portrait",
              "src": "https://example.com/portrait.png",
              "fallbackSrc": "/portraits/fallback.png",
              "alt": "Character portrait",
              "aspect": "3 / 4",
              "fit": "cover",
              "placeholder": "No portrait linked"
            }
          ]
        }
      ]
    }
  ]
}
```

## Persistence model

Panel definitions are stored once in `extensionSettings.lpe_custom_panel.panel`.

Runtime values are stored in `chat_metadata.lpe_custom_panel`:

```js
{
  version: 1,
  chatKey: "...",
  fallback: { trackers, elements, photos },
  byUid: {
    [messageUid]: {
      [swipeId]: { trackers, elements, photos }
    }
  },
  active: { uid, swipe, index } | null
}
```

Each assistant message gets an `extra.lpe_custom_panel_uid`. New swipes seed from the latest earlier assistant message or the fallback state, never from a sibling swipe. A chat-key guard prevents stale snapshots from leaking between chats.

## Safety boundaries

- Does not write LPE state.
- Does not mutate prompts or `<lpe_tail>`.
- Does not use `window.parent` or host DOM.
- Does not load external scripts or stylesheets.
- Photo URLs are validated before use; invalid URLs are rejected and fall back to the configured placeholder.
- Image elements use `referrerpolicy="no-referrer"`, `loading="lazy"`, and `decoding="async"`.

## Tests

```bash
node --test test/*.test.mjs
```

The test suite covers schema normalization, photo URL validation and fallback order, tracker/action updates, and reload/swipe persistence.

## Optional ST-LPE-RPG bridge

In extension settings, choose **Load RPG Character Sheet & HUD** to replace the
current panel definition with a starter sheet. Its portrait and gallery slots
use the same URL validation and image fallback chain as other panel photos.
Edit the template in the JSON editor.

On a tracker, set `"rpgBinding": "rpg:effective.resources.hp"` to read the
active RPG snapshot. Bound trackers are read-only and excluded from Custom Panel
runtime storage. Unbound trackers, controls, and photo overrides continue to
use Custom Panel storage. If RPG is absent or the value is unavailable, bound
trackers display their configured default with an availability label.

| Binding suffix after `rpg:` | Fields |
| --- | --- |
| `progression.` | `level`, `xp` (max is `xpToNext`), `xpToNext`, `tier`, `stage`, `statPoints` |
| `resources.`, `effective.resources.` | `hp`, `mp`, `sp` (current and max) |
| `attributes.`, `effective.attributes.` | `str`, `dex`, `con`, `int`, `spi` |
| `counts.` | `inventory`, `equipment`, `skills`, `conditions` (record counts) |

On a button or trigger, `rpgAction` takes a whitelisted `kind` and positional
`args`. An RPG action takes precedence over the local `action`. This example
is visible while Poisoned and enabled from level 2 onward.

```json
{
  "id": "clear-poison",
  "type": "button",
  "label": "Clear poison",
  "rpgAction": { "kind": "rpg:removeCondition", "args": ["Poisoned"] },
  "rpgRule": {
    "visibleWhen": { "condition": "Poisoned" },
    "enabledWhen": { "level": 2, "op": ">=" }
  }
}
```

Cards, trackers, and elements accept `rpgRule`. Predicates use the RPG DSL,
including `all`, `any`, `not`, progression, stats, resources, items, equipment,
skills, conditions, and flags. Supplied gates fail closed if RPG is absent,
disabled, or unable to evaluate the predicate. Omitted gates allow normal use.

RPG API v2 exports `getState()`, `getEffectiveStats()`, `getConditions()`,
`addCondition(input, opts)`, `removeCondition(ref)`, `tickConditions(amount, opts)`,
`setFlags(patch)`, `clearFlag(key)`, `evaluateCondition(rule)`, and
`evaluateRules(rules)`. The bridge reads snapshots with the first two getters
and evaluates individual gates with `evaluateCondition`.

| Action suffix after `rpg:` | Accepted args |
| --- | --- |
| `addCondition` | `[{ name, kind, unit, remaining }]`. Omit remaining for permanent conditions. |
| `removeCondition`, `clearFlag` | `[ref]` or `[key]` |
| `tickConditions` | `[positiveInteger]` or `[positiveInteger, { unit }]` for turns or rounds |
| `setFlags` | `[patch]` with string, number, or boolean values |
| `addXp`, `setLevel`, `spendStatPoints` | `[positiveInteger]` when exported |
| `advanceStage`, `useItem`, `unequipItem` | `[ref]` when exported |
| `equipItem` | `[ref]` or `[ref, slot]` when exported |
| `addItem` | `[{ name, kind, qty }]` when exported |

The checked-out RPG v2 API does not export progression or inventory mutations.
Those controls remain disabled until the installed API exposes the corresponding
method. The bridge never uses whole-state replacement or internal RPG modules
for mutations. It resolves the current API on each call, and the HUD refreshes
after RPG clicks and SillyTavern lifecycle events.
