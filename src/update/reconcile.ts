import type { Component, ComponentDescriptor } from '../types';
import { DEFAULT_KEY } from '../constants';
import { elementOf } from '../render/dom';
import { unbindAndDelete } from '../render/unmount';

/** Keys identifying children between renders: `<key>::<n>`, where n counts repeated keys */
export function childrenToKeys(children: Array<Component | undefined>): string[] {
    const keysCount = new Map<unknown, number>();
    return children.map((child) => {
        const key = keyOf(child);
        const count = keysCount.get(key) ?? 1;
        keysCount.set(key, count + 1);
        return `${key}::${count}`;
    });
}

/** The `key` attribute; texts are keyed by themselves */
function keyOf(child: Component | undefined): unknown {
    const component = typeof child === 'function' ? child() : child;

    if (!component) return DEFAULT_KEY;
    if (typeof component === 'string') return component;
    if (typeof component !== 'object') return DEFAULT_KEY;

    if (component.type === 'textnode') {
        const children = typeof component.children === 'function' ? component.children() : component.children;
        return children || DEFAULT_KEY;
    }

    const attrs = typeof component.attrs === 'function' ? component.attrs() : component.attrs;
    const key = attrs ? attrs.key : undefined;
    return (typeof key === 'function' ? key() : key) || DEFAULT_KEY;
}

type Ordered = Array<{ key: string; descriptor: ComponentDescriptor }>;

/** Moves, inserts and removes children DOM nodes to match the new order, with as few moves as possible */
export function updateChildrenOrder(parent: ComponentDescriptor, oldOrder: Ordered, newOrder: Ordered) {
    const parentNode = elementOf(parent);
    const newKeys = new Set(newOrder.map(({ key }) => key));
    const oldIndexMap = new Map(oldOrder.map(({ key }, i) => [key, i]));

    // old indices of the children that stay, in their new order
    const keptOldIndices = newOrder
        .map(({ key }) => oldIndexMap.get(key))
        .filter((index): index is number => index !== undefined);

    // children in the longest increasing sequence can stay where they are
    const keepSet = new Set(computeLIS(keptOldIndices));

    // Now patch DOM: walk backwards (to insert in correct order)
    let lastDescriptor: ComponentDescriptor | null = null; // marks insertion point
    for (let i = newOrder.length - 1; i >= 0; i--) {
        const { key, descriptor } = newOrder[i]!;
        const oldIndex = oldIndexMap.get(key);

        if (oldIndex === undefined || !keepSet.has(oldIndex)) {
            const before = lastDescriptor?.node ?? null;
            // sometimes node exist, but not inserted in to node yet
            // ...ugh, I cannot tell why, but continuing here resolves the problem
            if (lastDescriptor && !parentNode.contains(before)) continue;

            parentNode.insertBefore(descriptor.node as Node, before);
            if (descriptor.type === 'dynamic') {
                if (!descriptor.markerNode) descriptor.markerNode = new Comment(descriptor.id);
                parentNode.insertBefore(descriptor.markerNode, before);
            }
        }

        lastDescriptor = descriptor;
    }

    // Remove old nodes not in newKeys
    for (const { key, descriptor } of oldOrder) {
        if (!newKeys.has(key)) {
            unbindAndDelete(descriptor, { deleteComponentBinding: true, deleteMarker: true });
        }
    }
}

/**
 * Longest Increasing Subsequence, patience sorting with binary search. O(n log n)
 * Basically, tells which nodes could stay at the same position
 */
export function computeLIS(sequence: number[]): number[] {
    if (sequence.length === 0) return [];

    /** piles[i]: index (in sequence) of the smallest tail of an increasing subsequence of length i + 1 */
    const piles: number[] = [];
    const predecessors: number[] = Array(sequence.length).fill(-1);

    sequence.forEach((num, i) => {
        let left = 0;
        let right = piles.length;
        while (left < right) {
            const mid = Math.floor((left + right) / 2);
            if (sequence[piles[mid]!]! < num) left = mid + 1;
            else right = mid;
        }
        piles[left] = i;
        if (left > 0) predecessors[i] = piles[left - 1]!;
    });

    const lis: number[] = [];
    for (let k = piles[piles.length - 1]!; k !== -1; k = predecessors[k]!) {
        lis.push(sequence[k]!);
    }
    return lis.reverse();
}
