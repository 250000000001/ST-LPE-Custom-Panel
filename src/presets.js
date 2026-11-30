export function createRpgCharacterSheet() {
    return {
        id: 'rpg-character-sheet',
        title: 'RPG Character Sheet & HUD',
        sections: [
            {
                id: 'character',
                title: 'Character',
                cards: [{
                    id: 'profile',
                    title: 'Profile',
                    layout: 'grid',
                    trackers: [
                        { id: 'level', label: 'Level', rpgBinding: 'rpg:progression.level', value: 1 },
                        { id: 'xp', label: 'Experience', type: 'gauge', rpgBinding: 'rpg:progression.xp', value: 0 },
                        { id: 'strength', label: 'Effective strength', rpgBinding: 'rpg:effective.attributes.str', value: 0 },
                    ],
                    photos: [
                        { id: 'portrait', label: 'Portrait', alt: 'Character portrait', src: '', fallbackSrc: '', aspect: '3 / 4', placeholder: 'Link a portrait' },
                        { id: 'gallery', label: 'Gallery', alt: 'Character gallery image', src: '', fallbackSrc: '', aspect: '16 / 9', placeholder: 'Link a gallery image' },
                    ],
                }],
            },
            {
                id: 'field',
                title: 'Field status',
                cards: [{
                    id: 'vitals',
                    title: 'Vitals and conditions',
                    layout: 'grid',
                    trackers: [
                        ...['hp', 'mp', 'sp'].map((id) => ({
                            id, label: id.toUpperCase(), type: 'gauge', rpgBinding: `rpg:effective.resources.${id}`, value: 0,
                        })),
                        { id: 'skills', label: 'Known skills', rpgBinding: 'rpg:counts.skills', value: 0 },
                        { id: 'conditions', label: 'Active conditions', rpgBinding: 'rpg:counts.conditions', value: 0 },
                    ],
                    elements: [
                        { id: 'next-turn', label: 'Tick turn conditions', type: 'trigger', rpgAction: { kind: 'rpg:tickConditions', args: [1, { unit: 'turns' }] } },
                        { id: 'ready', label: 'Mark party ready', type: 'button', rpgAction: { kind: 'rpg:setFlags', args: [{ partyReady: true }] } },
                        {
                            id: 'clear-ready', label: 'Clear party ready', type: 'button',
                            rpgAction: { kind: 'rpg:clearFlag', args: ['partyReady'] },
                            rpgRule: { visibleWhen: { flag: 'partyReady', op: '==', value: true } },
                        },
                    ],
                }],
            },
        ],
    };
}
