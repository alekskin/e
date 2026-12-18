import { makeState } from './state';

type AnyFunction = (...args: unknown[]) => unknown;

/**
 * Reactive array: calls `notify` on every mutation.
 * Object items are wrapped into state; methods not defined here are delegated to the wrapped array.
 */
export class ArrayWithNotify<T = unknown> {
    arr: T[];
    notify: (newValue: T[]) => void;
    __originalObject: T[];

    constructor(items: T[] = [], notify: (newValue: T[]) => void) {
        this.arr = Array.isArray(items) ? this._wrapItems(items) : [];
        this.notify = notify;
        this.__originalObject = this.arr;

        // Automatically proxy all Array methods that aren't explicitly defined
        return new Proxy(this, {
            get: (target, prop) => {
                // If we have our own implementation, use it
                if (prop in target) {
                    return Reflect.get(target, prop);
                }

                // If it's an array method, return a wrapped version that delegates to the internal array
                if (typeof Reflect.get(Array.prototype, prop) === 'function') {
                    return function (this: ArrayWithNotify<T>, ...args: unknown[]) {
                        const result = (Reflect.get(this.arr, prop) as AnyFunction).apply(this.arr, args);

                        // If the result is the array itself, return this wrapper instead
                        return result === this.arr ? this : result;
                    };
                }

                // For array properties (like length)
                return Reflect.get(this.arr, prop);
            },

            set: (target, prop, value) => {
                if (prop === 'length') {
                    const oldLength = this.arr.length;
                    this.arr.length = value;
                    if (oldLength !== value) {
                        this.notify(this.arr);
                    }
                    return true;
                }

                // Handle numeric indices
                if (!isNaN(Number(prop))) {
                    Reflect.set(this.arr, prop, this._wrapItem(value));
                    this.notify(this.arr);
                    return true;
                }

                Reflect.set(target, prop, value);
                return true;
            },
        });
    }

    push(...items: T[]) {
        const result = this.arr.push(...this._wrapItems(items));
        this.notify(this.arr);
        return result;
    }

    pop() {
        const result = this.arr.pop();
        // NOTE: falsy items don't notify (kept as is, see refactor report)
        if (result) this.notify(this.arr);
        return this._unwrapItem(result);
    }

    splice(start: number, deleteCount?: number, ...rest: T[]) {
        // NOTE: `deleteCount` is always passed, so `splice(start)` removes nothing (kept as is, see refactor report)
        const result = this.arr.splice(start, deleteCount as number, ...this._wrapItems(rest));
        this.notify(this.arr);
        return this._unwrapItems(result);
    }

    sort(compareFn?: (a: T, b: T) => number) {
        const result = this.arr.sort(compareFn);
        this.notify(this.arr);
        return result;
    }

    shift() {
        const result = this.arr.shift();
        if (result) this.notify(this.arr);
        return this._unwrapItem(result);
    }

    unshift(...rest: T[]) {
        const result = this.arr.unshift(...this._wrapItems(rest));
        this.notify(this.arr);
        return result;
    }

    reverse() {
        this.arr.reverse();
        this.notify(this.arr);
        return this;
    }

    fill(value: T, start?: number, end?: number) {
        this.arr.fill(this._wrapItem(value), start, end);
        this.notify(this.arr);
        return this;
    }

    onUpdate() {}

    _wrapItem(item: T): T {
        if (item && typeof item === 'object') {
            return makeState(item) as T;
        }
        return item;
    }

    _unwrapItem<I extends T | undefined>(item: I): I {
        if (!item) return item;
        const originalObject = (item as { __originalObject?: I }).__originalObject;
        return originalObject || item;
    }

    _wrapItems(items: Iterable<T>): T[] {
        return Array.from(items, (item) => this._wrapItem(item));
    }

    _unwrapItems(items: Iterable<T>): T[] {
        return Array.from(items, (item) => this._unwrapItem(item));
    }
}
