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

export function createCollegeStudentProfile() {
    const fallbackSrc = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    return {
        id: 'college-student-profile',
        title: 'College Student Profile',
        subtitle: 'Coursework, campus life, and daily routines',
        sections: [
            {
                id: 'student-profile',
                title: 'Profile',
                cards: [{
                    id: 'student-gallery',
                    title: 'Campus gallery',
                    layout: 'grid',
                    photos: [
                        { id: 'student-portrait', label: 'Student portrait', alt: 'Student portrait', src: '/img/default-user.png', fallbackSrc, aspect: '3 / 4', placeholder: 'Portrait unavailable' },
                        { id: 'campus-photo', label: 'Campus', alt: 'Campus grounds', src: 'https://images.unsplash.com/photo-1541339907198-e08756dedf3f?w=640', aspect: '16 / 9', placeholder: 'Campus photo unavailable' },
                        { id: 'student-id', label: 'Student ID', alt: 'Student ID photo', src: '/img/default-user.png', fallbackSrc, aspect: '4 / 3', fit: 'contain', placeholder: 'Student ID photo unavailable' },
                    ],
                }],
            },
            {
                id: 'student-routine',
                title: 'Daily routine',
                cards: [{
                    id: 'student-stats',
                    title: 'Coursework and wellbeing',
                    layout: 'grid',
                    trackers: [
                        { id: 'student-gpa', label: 'GPA', type: 'numeric', min: 0, max: 4, step: 0.01, value: 3.4 },
                        { id: 'student-energy', label: 'Energy', type: 'gauge', min: 0, max: 100, value: 75 },
                        { id: 'student-budget', label: 'Weekly budget', type: 'counter', min: 0, max: 200, step: 5, value: 60 },
                        { id: 'student-mood', label: 'Mood', type: 'status', value: 'Focused', options: ['Focused', 'Relaxed', 'Stressed'] },
                    ],
                    elements: [
                        { id: 'student-study', label: 'Study session (-10 energy)', type: 'button', action: { kind: 'delta', target: 'student-energy', value: -10 } },
                        { id: 'student-nap', label: 'Take a nap (+15 energy)', type: 'button', action: { kind: 'delta', target: 'student-energy', value: 15 } },
                        { id: 'student-available', label: 'Available after class', type: 'toggle', value: true },
                        { id: 'student-sessions', label: 'Study sessions', type: 'counter', min: 0, max: 20, value: 0 },
                        { id: 'student-club', label: 'Attend club meeting', type: 'trigger', action: { kind: 'event', name: 'student-club-meeting' } },
                    ],
                }],
            },
        ],
    };
}
