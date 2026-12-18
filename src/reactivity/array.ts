import { createState } from './state';

export class ArrayWithNotify<T = any> {
    arr: T[];
    notify: (newValue: T[]) => void;
    __originalObject: T[];
    [key: string | symbol]: any;

    constructor(items: T[] = [], notify: (newValue: T[]) => void) {
        this.arr = Array.isArray(items) ? this._wrapItems(items) : [];
        this.notify = notify;
        this.__originalObject = this.arr;

        // Automatically proxy all Array methods that aren't explicitly defined
        return new Proxy(this, {
            get: (target, prop) => {
                // If we have our own implementation, use it
                if (prop in target) {
                    return target[prop];
                }

                // If it's an array method, return a wrapped version that delegates to the internal array
                if (typeof Array.prototype[prop as any] === 'function') {
                    return function (this: any) {
                        const result = this.arr[prop].apply(this.arr, arguments);

                        // If the result is the array itself, return this wrapper instead
                        if (result === this.arr) {
                            return this;
                        }

                        return result;
                    };
                }

                // For array properties (like length)
                return this.arr[prop as any];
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
                    this.arr[prop as any] = this._wrapItem(value);
                    this.notify(this.arr);
                    return true;
                }

                target[prop] = value;
                return true;
            },
        });
    }

    push(...items: T[]) {
        const result = this.arr.push.apply(this.arr, this._wrapItems(items));
        this.notify(this.arr);
        return result;
    }

    pop() {
        const result = this.arr.pop.call(this.arr);
        if (result) this.notify(this.arr);
        return this._unwrapItem(result);
    }

    splice(start: number, deleteCount?: number, ...rest: T[]) {
        const items = this._wrapItems(rest);
        const result = this.arr.splice.call(this.arr, start, deleteCount, ...items);
        this.notify(this.arr);
        return this._unwrapItems(result);
    }

    sort(compareFn?: (a: T, b: T) => number) {
        const result = this.arr.sort.call(this.arr, compareFn);
        this.notify(this.arr);
        return result;
    }

    shift() {
        const result = this.arr.shift.call(this.arr);
        if (result) this.notify(this.arr);
        return this._unwrapItem(result);
    }

    unshift(...rest: T[]) {
        const items = this._wrapItems(rest);
        const result = this.arr.unshift.apply(this.arr, items);
        this.notify(this.arr);
        return result;
    }

    reverse() {
        this.arr.reverse.call(this.arr);
        this.notify(this.arr);
        return this;
    }

    fill(value: T, start?: number, end?: number) {
        this.arr.fill.call(this.arr, this._wrapItem(value), start, end);
        this.notify(this.arr);
        return this;
    }

    onUpdate() {}

    _wrapItem(item: T): T {
        if (item && typeof item === 'object') {
            return createState(item as object) as T;
        }
        return item;
    }

    _unwrapItem(item: T): T {
        if (!item) return item;
        const originalObject = (item as any).__originalObject;
        return originalObject || item;
    }

    _wrapItems(items: Iterable<T>): T[] {
        const result: T[] = [];
        for (const item of items) {
            result.push(this._wrapItem(item));
        }
        return result;
    }

    _unwrapItems(items: Iterable<T>): T[] {
        const result: T[] = [];
        for (const item of items) {
            result.push(this._unwrapItem(item));
        }
        return result;
    }
}
