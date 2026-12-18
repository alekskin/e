import type { Binding } from './types';

// INFO: This is more about rapid updates handling rather than performance thing
// User may want to update several state values at once, which would trigger updates on each of values
// It could be the case, when partial update is not what user wants
// Also, it deduplicates equal updates without user noticing any difference

/** Updates for the next frame, deduplicated by key */
let pending = new Map<string, () => void>();
let planned = false;

/** Runs once per animation frame, when updates are pending */
function runUpdatesCycle() {
    const updates = [...pending.values()];
    if (updates.length === 0) return;

    // updates triggered while running go to the next cycle
    pending = new Map();
    planned = false;

    for (const update of updates) update();
}

function planNextCycle() {
    if (planned) return;
    planned = true;
    window.requestAnimationFrame(runUpdatesCycle);
}

export function scheduleNextUpdate(binding: Binding) {
    // key to deduplicate update of the same element
    // e.g. conditional component that subscribed to more than one state fields
    let updateKey = `${binding.id}:${binding.symbol.description}:${binding.key}:${binding.type}`;
    if (binding.type === 'attribute') updateKey += `:${binding.attributeName}`;
    pending.set(updateKey, binding.updateFunction);

    planNextCycle();
}
