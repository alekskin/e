import * as debug from '../debug';
import { scheduleNextUpdate } from '../scheduler';
import { forEachBinding } from './bindings';

export type CapturedRead = { key: string; symbol: symbol };

/** Reads of state fields are recorded here while a reactive function is evaluated */
let captureBuffer: CapturedRead[] | undefined;

export function startCapture(): CapturedRead[] {
    captureBuffer = [];
    return captureBuffer;
}

export function stopCapture() {
    captureBuffer = undefined;
}

export function trackRead(symbol: symbol, key: string) {
    debug.group('[EMIT]', 'get', symbol, key);
    if (captureBuffer) captureBuffer.push({ key, symbol });
    debug.groupEnd();
}

export function notifyWrite(symbol: symbol, key: string) {
    debug.group('[EMIT]', 'set', symbol, key);
    forEachBinding(symbol, key, (binding) => scheduleNextUpdate(binding));
    debug.groupEnd();
}
