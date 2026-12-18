import type { Binding, ComponentDescriptor, UpdateType } from '../types';
import { ROOT_DESCRIPTOR_ID } from '../constants';
import { addBinding, getBindings } from '../reactivity/bindings';
import { startCapture, stopCapture } from '../reactivity/tracking';
import {
    attributesUpdateFunction,
    attributeUpdateFunction,
    childrenUpdateFunction,
    componentUpdateFunction,
    typeUpdateFunction,
} from '../update/updates';
import * as debug from '../debug';

export type DescriptorBindingType = Exclude<UpdateType, 'computed_value'>;

/** What to run when a state field read by a descriptor changes */
const UPDATERS: Record<DescriptorBindingType, (descriptor: ComponentDescriptor, attributeName: string) => void> = {
    component: (d) => componentUpdateFunction(d),
    type: (d) => typeUpdateFunction(d),
    attributes: (d) => attributesUpdateFunction(d),
    attribute: (d, attributeName) => attributeUpdateFunction(d, attributeName),
    children: (d) => childrenUpdateFunction(d),
};

function createBinding(
    descriptor: ComponentDescriptor,
    type: DescriptorBindingType,
    symbol: symbol,
    key: string,
    attributeName: string,
): Binding {
    const update = UPDATERS[type];
    if (!update) throw new Error(`Unknown binding type: ${type}`);

    const binding = {
        id: descriptor.id,
        type,
        key,
        symbol,
        descriptor,
        updateFunction: () => update(descriptor, attributeName),
    } as Binding;
    if (binding.type === 'attribute') binding.attributeName = attributeName;
    return binding;
}

/** Whether `descriptor` or one of its ancestors is already in `bindings` */
function isBoundThroughAncestor(descriptor: ComponentDescriptor, bindings: Binding[]): boolean {
    for (let d = descriptor; d && d.id !== ROOT_DESCRIPTOR_ID; d = d.parent) {
        if (bindings.some((b) => b.id === d.id)) return true;
    }
    return false;
}

/** Evaluates `update`, subscribing `descriptor` to every state field read during evaluation */
export function evalAndBindUpdate<T>(
    descriptor: ComponentDescriptor,
    update: () => T,
    type: DescriptorBindingType,
    attributeName?: string,
): T {
    debug.log('[EVAL]', descriptor, type);
    if (!descriptor) debug.warn('absent descriptor', update, type, attributeName);

    // exception could be thrown during eval,
    // but we want to register any bindings anyway
    // and throw afterwards
    const reads = startCapture();
    let err: unknown;
    let result: T | undefined;
    try {
        result = update.call(update);
    } catch (e) {
        err = e;
    }
    stopCapture();

    /// FIXME: This approach creates a lot of unnecessary bindings, when 'children' is statically rendered
    // which means on every 'EVAL' call, every child property call is also bond to 'children' update

    for (const { key, symbol } of reads) {
        // TODO: optimize deduplication
        const existing = getBindings(type, symbol, key);
        if (existing) {
            const alreadyBound = existing.some(
                (b) => b.id === descriptor.id && (b.type !== 'attribute' || b.attributeName === attributeName),
            );
            if (alreadyBound) {
                debug.log('[EVAL]', 'Binding exist', type, key);
                continue;
            }

            // a parent bound to the same component update makes a child binding useless,
            // and harmful (memory leaks occur)
            if (type === 'component' && isBoundThroughAncestor(descriptor, existing)) {
                debug.log('[EARLY EXIT]');
                break;
            }
        }

        const binding = createBinding(descriptor, type, symbol, key, attributeName || '');
        debug.log('[EVAL]', 'Binding created', binding);
        descriptor.bindings.push(binding);
        addBinding(binding);
    }

    if (err) throw err;
    return result as T;
}
