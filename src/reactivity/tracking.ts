import type { Binding, UpdateType, UpdatesMap } from '../types';
import { scheduleNextUpdate } from '../scheduler';

export const UPDATES_STATE: Record<UpdateType, UpdatesMap> = {
    component: new Map(),
    type: new Map(),
    attributes: new Map(),
    attribute: new Map(),
    children: new Map(),

    computed_value: new Map(),
};

type CapturedRead = { key: string; symbol: symbol };

const EVENTS_STATE: { buffer: CapturedRead[] | undefined; isCapturing: boolean } = {
    buffer: undefined,
    isCapturing: false,
};

export const startCapture = (): CapturedRead[] => {
    const buffer: CapturedRead[] = [];
    EVENTS_STATE.buffer = buffer;
    EVENTS_STATE.isCapturing = true;
    return buffer;
};

export const stopCapture = () => {
    delete EVENTS_STATE.buffer;
    EVENTS_STATE.isCapturing = false;
};

export function emit(type: 'get' | 'set', symbol: symbol, key?: string) {
    console.group('[EMIT]', type, symbol, key);

    if (type === 'get') {
        if (EVENTS_STATE.isCapturing) EVENTS_STATE.buffer.push({ key, symbol });
        console.groupEnd();
        return;
    }

    if (type === 'set') {
        const bindingsTypes: UpdateType[] = [
            'component',
            'type',
            'attributes',
            'attribute',
            'children',
            'computed_value',
        ];

        bindingsTypes.forEach((bType) => {
            const objBindings: Record<string, Binding[]> | void = UPDATES_STATE[bType].get(symbol);
            if (objBindings) {
                console.log('obj bindings', objBindings);
                const propertyBindings: Binding[] | void = objBindings[key];
                if (propertyBindings) {
                    console.log('prop bindings', propertyBindings);
                    propertyBindings.forEach((binding) => {
                        scheduleNextUpdate(binding);
                    });
                }
            }
        });
        console.groupEnd();
    }
}
