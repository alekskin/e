import { assert } from './misc';

interface SchedulerState {
    buffer: Array<{ key: string; symbol: Symbol }> | undefined;
    isCapturing: boolean;
}

export const EVENTS_STATE: SchedulerState = {
    buffer: undefined,
    isCapturing: false,
};

export function startCapture(): SchedulerState['buffer'] {
    const buffer = [];
    EVENTS_STATE.buffer = buffer;
    EVENTS_STATE.isCapturing = true;
    return buffer;
}
export function stopCapture(): void {
    delete EVENTS_STATE.buffer;
    EVENTS_STATE.isCapturing = false;
}

// INFO: This is more about rapid updates handling rather than performance thing
// User may want to update several state values at once, which would trigger updates on each of values
// It could be the case, when partial update is not what user wants
// Also, it deduplicates equal updates without user noticing any difference
const CURRENT_CYCLE = { key: Symbol(), planned: false };
const UPDATES_MAP: WeakMap<Symbol, Map<string, () => void>> = new WeakMap();
UPDATES_MAP.set(CURRENT_CYCLE.key, new Map());

/** Runs every N milliseconds (depends on monitor refresh rate) */
function runUpdatesCycle() {
    const updates = [...UPDATES_MAP.get(CURRENT_CYCLE.key).values()];

    if (updates.length > 0) {
        UPDATES_MAP.delete(CURRENT_CYCLE.key);
        delete CURRENT_CYCLE.key;
        CURRENT_CYCLE.key = Symbol();

        UPDATES_MAP.set(CURRENT_CYCLE.key, new Map());
        CURRENT_CYCLE.planned = false;

        for (const update of updates) {
            update.call(update);
        }
    }
}

function planNextCycle() {
    if (CURRENT_CYCLE.planned) return;
    CURRENT_CYCLE.planned = true;
    window.requestAnimationFrame(runUpdatesCycle);
}

/** @param {vanilla.Binding} binding */
export function scheduleNextUpdate(binding: vanilla.Binding) {
    assert(UPDATES_MAP.has(CURRENT_CYCLE.key), 'Cannot find updates key for curreny cycle');
    const { id, symbol, key, type } = binding;
    // key to deduplicate update of the same element
    // e.g. conditional component that subscribed to more than one state fields
    let updateKey = `${id}:${symbol.description}:${key}:${type}`;
    if (binding.type === 'attribute') updateKey += `:${binding.attributeName}`;
    UPDATES_MAP.get(CURRENT_CYCLE.key).set(updateKey, binding.updateFunction);

    planNextCycle();
}
