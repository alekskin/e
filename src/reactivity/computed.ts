import type { Computed, ComputedValueBinding } from '../types';
import { generateRandomId } from '../utils';
import { startCapture, stopCapture } from './tracking';
import { addBinding } from './bindings';
import { makeState } from './state';
import * as debug from '../debug';

/** Computed values */
export function c<T>(fn: () => T): Computed<T> {
    const buffer = startCapture();
    const value = fn();
    stopCapture();

    // a nested object value is reactive state too
    const container = makeState({ value }) as unknown as Computed<T>;
    buffer.forEach(({ key, symbol }) => {
        const valueBinding: ComputedValueBinding = {
            id: generateRandomId(),
            type: 'computed_value',
            key,
            symbol,
            updateFunction: () => {
                debug.log('update computed');
                container.value = fn();
            },
        };

        addBinding(valueBinding);
    });

    return container;
}
