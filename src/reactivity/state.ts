import type { State } from '../types';
import { assert, generateRandomId } from '../utils';
import { notifyWrite, trackRead } from './tracking';
import { ArrayWithNotify } from './array';

type UpdateCallback = (value: unknown) => void;
/** `onUpdate` subscriptions, shared by an object and the arrays it contains */
type Callbacks = Map<string | symbol, UpdateCallback[]>;

/** Creates reactive state from an object (public API) */
export function createState<T extends object>(obj: T): State<T> {
    return makeState(obj);
}

/**
 * Arrays are not proxies of their own: they notify the object containing them,
 * under the key they are stored at (`parentSymbol`/`parentKey`).
 *
 * NOTE: state keys are handled as strings; symbol keys (e.g. `Symbol.toPrimitive` reads) are tracked as is.
 */
export function makeState<T extends object>(
    obj: T,
    parentSymbol?: symbol,
    parentKey?: string,
    parentCallbacks?: Callbacks,
): State<T> {
    assert(Boolean(obj), 'Cannot create state of nullish value');
    assert(typeof obj === 'object', 'Cannot create state of plain value. Please, use Object or Array');

    const s = parentSymbol || Symbol(generateRandomId());

    const callbacks: Callbacks = parentCallbacks || new Map();
    const notifyUpdate = (key: string | symbol, symbol: symbol, value: unknown) => {
        notifyWrite(symbol, key as string);
        callbacks.get(key)?.forEach((cb) => cb(value));
    };

    if (Array.isArray(obj)) {
        // a top-level array has no parent to notify (parentSymbol/parentKey are undefined)
        const wrappedArr = new ArrayWithNotify(obj, (newValue) =>
            notifyUpdate(parentKey as string, parentSymbol as symbol, newValue),
        );
        return wrappedArr as unknown as State<T>;
    }

    const handler: ProxyHandler<Record<string | symbol, unknown>> = {
        set(target, p, newValue, receiver): boolean {
            // NOTE: loose equality is kept as is (see refactor report)
            if (Reflect.get(target, p, receiver) == newValue) return true;

            const result = Reflect.set(
                target,
                p,
                // bind only new arrays
                Array.isArray(newValue) ? makeState(newValue, s, p as string, callbacks) : newValue,
                receiver,
            );

            notifyUpdate(p, s, newValue);

            return result;
        },

        get(target, p, receiver) {
            if (p !== 'onUpdate') trackRead(s, p as string);
            return Reflect.get(target, p, receiver);
        },
    };

    const state: Record<string | symbol, unknown> = {};
    for (const v in obj) {
        assert(v !== 'onUpdate', '`onUpdate` is a reserved key');
        const value: unknown = obj[v];
        if (Array.isArray(value)) {
            state[v] = makeState(value, s, v, callbacks);
        } else if (typeof value === 'object' && Boolean(value)) {
            state[v] = makeState(value as object);
        } else {
            state[v] = value;
        }
    }

    state.onUpdate = function (field: string, cb: UpdateCallback) {
        if (!callbacks.has(field)) {
            callbacks.set(field, []);
        }
        callbacks.get(field)!.push(cb);
    };

    const stateProxy = new Proxy(state, handler);
    stateProxy.__originalObject = obj;

    return stateProxy as unknown as State<T>;
}
