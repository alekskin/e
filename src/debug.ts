// Debug logging. Compiled out of production builds via `--define __DEV__=false`.
// Assertions are NOT here on purpose: they throw, and error boundaries currently rely on that.

declare const __DEV__: boolean | undefined;
const DEV = typeof __DEV__ === 'undefined' ? true : __DEV__;

type LogFn = (...args: unknown[]) => void;
const noop: LogFn = () => {};

// call console lazily, so it can be stubbed at runtime (see memory-performance tests)
export const log: LogFn = DEV ? (...args) => console.log(...args) : noop;
export const info: LogFn = DEV ? (...args) => console.info(...args) : noop;
export const warn: LogFn = DEV ? (...args) => console.warn(...args) : noop;
export const error: LogFn = DEV ? (...args) => console.error(...args) : noop;
export const group: LogFn = DEV ? (...args) => console.group(...args) : noop;
export const groupEnd: LogFn = DEV ? () => console.groupEnd() : noop;
