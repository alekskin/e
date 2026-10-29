import { ERR_BOUNDARY_KEY } from './constants';

class AssertionError extends Error {
    constructor(messages: Array<string>) {
        super(messages.join(' ') || 'Assertion failed');
    }
}

/** @throws {AssertionError} if condition is falsy */
export function assert(condition: unknown, ...messages: Array<string>): asserts condition {
    if (!!condition === false) {
        throw new AssertionError(messages);
    }
}

export function generateRandomId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    const idLength = 16;

    for (let i = 0; i < idLength; i++) {
        const randomIndex = Math.floor(Math.random() * chars.length);
        result += chars.charAt(randomIndex);
    }

    return 'e:' + result;
}

export function isFunction(x: unknown): x is Function {
    return typeof x === 'function';
}
export function isObject(x: unknown): x is Record<string, unknown> {
    return typeof x === 'object';
}
export function isString(x: unknown): x is string {
    return typeof x === 'string';
}

interface WithErrorBoundary {
    [ERR_BOUNDARY_KEY]: ejs.ErrorBoundaryComponent;
}
export function hasErrorBoundary<T extends ejs.Component>(x: T): x is T & WithErrorBoundary {
    return isObject(x) && ERR_BOUNDARY_KEY in x;
}

export function logInfo(...args: unknown[]): void {
    console.info(...args);
}
export function logWarn(...args: unknown[]): void {
    console.warn(...args);
}
export function logError(...args: unknown[]): void {
    console.error(...args);
}
export function logGroup(...args: unknown[]): void {
    console.group(...args);
}
export function logGroupEnd(): void {
    console.groupEnd();
}

/** @param {vanilla.StaticComponent | vanilla.TextComponent} component
 * @returns {component is vanilla.TextComponent} */
export function isTextComponent(component: ejs.StaticComponent | ejs.TextComponent): component is ejs.TextComponent {
    return component.type === 'textnode';
}
