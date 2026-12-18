import type { Computed, ComputedValueBinding } from '../types';
import { generateRandomId } from '../utils';
import { startCapture, stopCapture, UPDATES_STATE } from './tracking';
import { createState } from './state';

/** Computed values */
export function c<T>(fn: () => T): Computed<T> {
    const buffer = startCapture();
    const value = fn();
    stopCapture();

    const container = createState({ value });
    buffer.forEach(({ key, symbol }) => {
        if (!UPDATES_STATE.computed_value.has(symbol)) {
            UPDATES_STATE.computed_value.set(symbol, {});
        }
        const state = UPDATES_STATE.computed_value.get(symbol);
        if (!(key in state)) {
            state[key] = [];
        }

        const valueBinding: ComputedValueBinding = {
            id: generateRandomId(),
            type: 'computed_value',
            key,
            symbol,
            updateFunction: () => {
                console.log('update computed');
                container.value = fn();
            },
        };

        state[key].push(valueBinding);
    });

    return container;
}
