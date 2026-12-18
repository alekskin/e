import type { State } from '../types';
import { assert, generateRandomId } from '../utils';
import { notifyWrite, trackRead } from './tracking';
import { ArrayWithNotify } from './array';

export function createState<T extends object>(
    obj: T,
    parentSymbol?: symbol,
    parentKey?: string,
    parentCallbacks?: Map<string | symbol, Array<Function>>,
): State<T> {
    assert(Boolean(obj), 'Cannot create state of nullish value');
    assert(typeof obj === 'object', 'Cannot create state of plain value. Please, use Object or Array');

    const s = parentSymbol || Symbol(generateRandomId());

    const callbacks: Map<string | symbol, Array<Function>> = parentCallbacks || new Map();
    const notifyUpdate = (key: string | symbol, symbol: symbol, value: unknown) => {
        notifyWrite(symbol, key as string);
        if (callbacks.has(key)) {
            callbacks.get(key).forEach((cb) => cb(value));
        }
    };

    if (Array.isArray(obj)) {
        const wrappedArr = new ArrayWithNotify(obj, (newValue) => notifyUpdate(parentKey, parentSymbol, newValue));
        return wrappedArr as unknown as State<T>;
    }

    const handler: ProxyHandler<object> = {
        set(target, p, newValue, receiver): boolean {
            if (Reflect.get(target, p, receiver) == newValue) return true;

            const result = Reflect.set(
                target,
                p,
                // bind only new arrays
                Array.isArray(newValue) ? createState(newValue, s, p as string, callbacks) : newValue,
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

    const state: any = {};
    for (const v in obj) {
        assert(v !== 'onUpdate', '`onUpdate` is a reserved key');
        if (Array.isArray(obj[v])) {
            state[v] = createState(obj[v] as any, s, v, callbacks);
        } else if (typeof obj[v] === 'object' && Boolean(obj[v])) {
            state[v] = createState(obj[v] as any);
        } else {
            state[v] = obj[v];
        }
    }

    state.onUpdate = function (field: string, cb: Function) {
        if (!callbacks.has(field)) {
            callbacks.set(field, []);
        }
        callbacks.get(field).push(cb);
    };

    const stateProxy = new Proxy(state, handler);
    stateProxy.__originalObject = obj;

    return stateProxy as State<T>;
}
