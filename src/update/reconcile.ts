import type { Component, ComponentDescriptor, StaticComponent, TextComponent } from '../types';
import { DEFAULT_KEY } from '../constants';
import { unbindAndDelete } from '../render/unmount';

export function childrenToKeys(children: Array<Component>): Array<string | number> {
    const keysTracker = new Map();
    const keys = [];
    for (let i = 0; i < children.length; i++) {
        const key = getKeyFromAttributes(children[i]);
        if (!keysTracker.has(key)) keysTracker.set(key, 1);
        const currentCount = keysTracker.get(key);
        keys.push(`${key}::${currentCount}`);
        keysTracker.set(key, currentCount + 1);
    }
    return keys;
}

function getKeyFromAttributes(comp: Component | TextComponent | StaticComponent | void): string | number {
    const component: any = typeof comp === 'function' ? comp() : comp;

    if (!component) return DEFAULT_KEY;
    if (typeof component === 'string') return component || DEFAULT_KEY;
    if (typeof component === 'object' && component.type === 'textnode') {
        const children = typeof component.children === 'function' ? component.children() : component.children;

        return (children as string) || DEFAULT_KEY;
    }

    let attrs;
    attrs = typeof component === 'object' ? component.attrs : {};
    if (typeof attrs === 'function') attrs = attrs();

    let key = undefined;
    if (attrs && typeof attrs.key !== 'undefined') key = attrs.key;
    if (typeof key === 'function') key = key();
    return key || DEFAULT_KEY;
}

type Ordered = Array<{ key: string | number; descriptor: ComponentDescriptor }>;

export function updateChildrenOrder(parent: ComponentDescriptor, oldOrder: Ordered, newOrder: Ordered) {
    const newKeys = new Set(newOrder.map(({ key }) => key));
    const oldIndexMap = new Map(oldOrder.map(({ key }, i) => [key, i]));

    // Map new keys to old index (or -1 if new element)
    const newIndexToOldIndex = newOrder.map(({ key }) => (oldIndexMap.has(key) ? oldIndexMap.get(key) : -1));

    // Find LIS of the mapped old indices (ignoring -1)
    const filtered = newIndexToOldIndex.map((val, i) => ({ val, i })).filter((x) => x.val !== -1);

    const lis = computeLIS(filtered.map((x) => x.val));
    const keepSet = new Set(lis);

    // Now patch DOM: walk backwards from newKeys (to insert in correct order)
    let lastDescriptor: ComponentDescriptor | null = null; // marks insertion point
    for (let i = newOrder.length - 1; i >= 0; i--) {
        const { key, descriptor } = newOrder[i];
        const oldIndex = oldIndexMap.get(key);

        if (oldIndex === undefined || !keepSet.has(oldIndex)) {
            // sometimes node exist, but not inserted in to node yet
            // ...ugh, I cannot tell why, but continuing here resolves the problem
            if (lastDescriptor && !parent.node.contains(lastDescriptor.node)) continue;

            parent.node.insertBefore(descriptor.node, lastDescriptor ? lastDescriptor.node : undefined);
            if (descriptor.type === 'dynamic') {
                if (!descriptor.markerNode) descriptor.markerNode = new Comment(descriptor.id);
                parent.node.insertBefore(descriptor.markerNode, lastDescriptor ? lastDescriptor.node : undefined);
            }
        }

        lastDescriptor = descriptor;
    }

    // Remove old nodes not in newKeys
    oldOrder.forEach(({ key, descriptor }) => {
        if (!newKeys.has(key)) {
            unbindAndDelete(descriptor, { deleteComponentBinding: true, deleteMarker: true });
        }
    });
}

/**
 * Longest Increasing Sequence algorithm. Binary implementation. O (log n)
 * Basically, tells which nodes could stay at the same position */
function computeLIS(sequence: Array<number>): number[] {
    if (!sequence || sequence.length === 0) return [];
    const piles = [];
    const predecessors = Array(sequence.length).fill(-1);
    const pileTops = [];

    for (let i = 0; i < sequence.length; i++) {
        const num = sequence[i];
        let left = 0,
            right = piles.length;
        while (left < right) {
            const mid = Math.floor((left + right) / 2);
            if (sequence[piles[mid]] < num) left = mid + 1;
            else right = mid;
        }
        if (left >= piles.length) {
            piles.push(i);
        } else {
            piles[left] = i;
        }
        if (left > 0) predecessors[i] = piles[left - 1];
        pileTops[left] = i;
    }

    const lis = [];
    let k = piles[piles.length - 1];
    while (k !== -1) {
        lis.push(sequence[k]);
        k = predecessors[k];
    }
    return lis.reverse();
}
