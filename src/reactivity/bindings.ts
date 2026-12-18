import type { Binding, UpdateType } from '../types';

// Order matters: it defines the order in which updates are scheduled for a single state change.
const BINDING_TYPES: readonly UpdateType[] = [
    'component',
    'type',
    'attributes',
    'attribute',
    'children',
    'computed_value',
];

// NOTE: per-symbol maps are plain objects, so state keys like `constructor` collide with
// Object.prototype (kept as is — see refactor report).
type BindingsByKey = Record<string, Binding[]>;

const registry: Record<UpdateType, Map<symbol, BindingsByKey>> = {
    component: new Map(),
    type: new Map(),
    attributes: new Map(),
    attribute: new Map(),
    children: new Map(),
    computed_value: new Map(),
};

export function getBindings(type: UpdateType, symbol: symbol, key: string): Binding[] | undefined {
    const byKey = registry[type].get(symbol);
    return byKey ? byKey[key] : undefined;
}

export function addBinding(binding: Binding) {
    let byKey = registry[binding.type].get(binding.symbol);
    if (!byKey) {
        byKey = {};
        registry[binding.type].set(binding.symbol, byKey);
    }
    if (!(binding.key in byKey)) byKey[binding.key] = [];
    byKey[binding.key]!.push(binding);
}

/** Removes every binding of the same owner (id) for the binding's type/state/key */
export function removeBinding(binding: Binding) {
    const byKey = registry[binding.type].get(binding.symbol);
    if (!byKey) return;
    const list = byKey[binding.key];
    if (!list) return;
    byKey[binding.key] = list.filter((b) => b.id !== binding.id);
}

/** Visits all bindings to a state field, in BINDING_TYPES order */
export function forEachBinding(symbol: symbol, key: string, cb: (binding: Binding) => void) {
    for (const type of BINDING_TYPES) {
        getBindings(type, symbol, key)?.forEach(cb);
    }
}
