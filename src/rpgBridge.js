import { FORBIDDEN_KEYS, isPlainObject } from './util.js';

const bindingPattern = /^rpg:(?:progression\.(?:level|xp|xpToNext|tier|stage|statPoints)|(?:effective\.)?(?:resources\.(?:hp|mp|sp)|attributes\.(?:str|dex|con|int|spi))|counts\.(?:inventory|equipment|skills|conditions))$/;
const labels = { hp: 'HP', mp: 'MP', sp: 'SP', xp: 'XP', xpToNext: 'XP to next level', statPoints: 'Stat points' };
const id = (v) => typeof v === 'string' && v.length <= 120 && v.trim() === v && !!v && !/[\x00-\x1f\x7f]/.test(v);
const positive = (v) => Number.isSafeInteger(v) && v > 0;
const scalar = (v) => typeof v === 'boolean' || Number.isFinite(v) || (typeof v === 'string' && v.length <= 240);
const flags = (v) => isPlainObject(v) && Object.keys(v).length > 0 && Object.keys(v).length <= 32
    && Object.entries(v).every(([key, value]) => /^[\w.-]{1,80}$/.test(key)
        && key.split('.').every((part) => !FORBIDDEN_KEYS.has(part)) && scalar(value));

const validators = {
    addXp: ([n], length) => length === 1 && positive(n),
    setLevel: ([n], length) => length === 1 && positive(n),
    spendStatPoints: ([n], length) => length === 1 && positive(n),
    advanceStage: ([ref], length) => length === 1 && id(ref),
    addItem: ([item], length) => length === 1 && isPlainObject(item) && id(item.name)
        && Object.keys(item).every((key) => ['name', 'kind', 'qty'].includes(key))
        && ['item', 'equipment', 'consumable', 'skill'].includes(item.kind) && positive(item.qty),
    useItem: ([ref], length) => length === 1 && id(ref),
    equipItem: ([ref, slot], length) => id(ref) && (length === 1
        || (length === 2 && ['weapon', 'offhand', 'armor', 'head', 'accessory', 'trinket'].includes(slot))),
    unequipItem: ([ref], length) => length === 1 && id(ref),
    addCondition: ([input], length) => length === 1 && isPlainObject(input) && id(input.name)
        && Object.keys(input).every((key) => ['name', 'kind', 'unit', 'remaining'].includes(key))
        && ['buff', 'debuff', 'status', 'flag'].includes(input.kind)
        && (input.unit === 'permanent' ? input.remaining === undefined
            : ['turns', 'rounds'].includes(input.unit) && positive(input.remaining)),
    removeCondition: ([ref], length) => length === 1 && id(ref),
    tickConditions: ([n, opts], length) => positive(n) && (length === 1
        || (length === 2 && isPlainObject(opts) && Object.keys(opts).length === 1 && ['turns', 'rounds'].includes(opts.unit))),
    setFlags: ([patch], length) => length === 1 && flags(patch),
    clearFlag: ([key], length) => length === 1 && typeof key === 'string' && flags({ [key]: true }),
};

export function validRpgBinding(path) {
    return typeof path === 'string' && bindingPattern.test(path);
}

export function rpgActionMethod(action) {
    if (!isPlainObject(action) || typeof action.kind !== 'string' || !action.kind.startsWith('rpg:')) return null;
    const method = action.kind.slice(4);
    const args = action.args;
    if (!Object.hasOwn(validators, method) || !Array.isArray(args) || [...args].some((arg) => arg === undefined)) return null;
    return validators[method](args, args.length) ? method : null;
}

const leafKeys = new Set(['level', 'tier', 'stat', 'resource', 'stage', 'item', 'skill', 'condition', 'flag']);
const fields = new Set(['op', 'source', 'mode', 'value', 'equipped', 'minQty', 'minStacks']);

export function validRpgPredicate(rule, depth = 0, budget = { remaining: 64 }) {
    if (!isPlainObject(rule) || depth > 8 || --budget.remaining < 0) return false;
    const keys = Object.keys(rule);
    if (keys.length === 1) {
        if (keys[0] === 'not') return validRpgPredicate(rule.not, depth + 1, budget);
        if (keys[0] === 'all' || keys[0] === 'any') {
            const children = rule[keys[0]];
            return Array.isArray(children) && children.length > 0 && children.length <= 24
                && [...children].every((child) => validRpgPredicate(child, depth + 1, budget));
        }
    }
    if (keys.filter((key) => leafKeys.has(key)).length !== 1) return false;
    if ('stat' in rule && !['str', 'dex', 'con', 'int', 'spi'].includes(rule.stat)) return false;
    if ('resource' in rule && !['hp', 'mp', 'sp'].includes(rule.resource)) return false;
    if ('flag' in rule && (typeof rule.flag !== 'string' || !flags({ [rule.flag]: true }))) return false;
    if ('op' in rule && !['==', '!=', '>', '>=', '<', '<=', 'has', 'not-has', 'in', 'contains', 'exists', 'not-exists'].includes(rule.op)) return false;
    return keys.every((key) =>
        (leafKeys.has(key) || fields.has(key)) && (scalar(rule[key])
            || (key === 'value' && Array.isArray(rule.value) && rule.value.length <= 24 && [...rule.value].every(scalar))));
}

export function createRpgBridge(getApi = () => globalThis.__lpeRpgApi) {
    function api() {
        const candidate = getApi();
        return candidate?.enabled !== false && typeof candidate?.getState === 'function' ? candidate : null;
    }

    function read(path) {
        const unavailable = { value: null, max: null, label: '', available: false };
        if (!validRpgBinding(path)) return unavailable;
        const [group, first, second] = path.slice(4).split('.');
        const label = labels[second ?? first] ?? (second ?? first);
        try {
            const current = api();
            if (!current) return unavailable;
            const state = group === 'effective' ? current.getEffectiveStats?.() : current.getState();
            let value = group === 'effective' ? state?.[first]?.[second] : state?.[group]?.[first];
            let max = group === 'progression' && first === 'xp' ? state?.progression?.xpToNext : null;
            if (group === 'counts') {
                const records = first === 'conditions' ? state?.conditions : state?.inventory;
                if (Array.isArray(records)) {
                    value = first === 'equipment' || first === 'skills'
                        ? records.filter((record) => record.kind === (first === 'skills' ? 'skill' : 'equipment')).length
                        : records.length;
                }
            }
            if (isPlainObject(value)) {
                max = value.max;
                value = value.cur;
            }
            if (!Number.isFinite(value) && typeof value !== 'string') return unavailable;
            return { value, max: Number.isFinite(max) ? max : null, label, available: true };
        } catch {
            return unavailable;
        }
    }

    function canExecute(action) {
        const method = rpgActionMethod(action);
        try {
            return Boolean(method && typeof api()?.[method] === 'function');
        } catch {
            return false;
        }
    }

    async function execute(action) {
        const method = rpgActionMethod(action);
        if (!method) return { ok: false, reason: 'Invalid RPG action.' };
        try {
            const current = api();
            if (typeof current?.[method] !== 'function') return { ok: false, reason: 'RPG action unavailable.' };
            const result = await current[method](...action.args);
            // Flag methods return the flag map, where "ok" may be a user flag.
            const returnsFlags = method === 'setFlags' || method === 'clearFlag';
            if (result === false || (!returnsFlags && result?.ok === false)) {
                return { ok: false, reason: 'RPG action rejected.' };
            }
            return { ok: true };
        } catch {
            return { ok: false, reason: 'RPG action failed.' };
        }
    }

    function passes(rule) {
        if (rule === undefined) return true;
        try {
            return validRpgPredicate(rule) && api()?.evaluateCondition?.(rule) === true;
        } catch {
            return false;
        }
    }

    return { read, canExecute, execute, passes };
}
