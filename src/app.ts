import type { Component, ComponentDescriptor } from './types';
import { ERR_BOUNDARY_KEY, ROOT_DESCRIPTOR_ID } from './constants';
import { e } from './h';
import { render } from './render/render';
import * as debug from './debug';

const appErrorBoundary = (err: Error) => {
    return e('div', { id: 'e-root-error-boundary', style: { padding: '12px', border: '1px solid black' } }, [
        e('div', 'Error occured during app rendering:'),
        e('code', err.toString()),
    ]);
};

export function renderApp(rootComponent: Component, container: HTMLElement) {
    // TODO: make in a more elegant way
    Object.defineProperty(rootComponent, ERR_BOUNDARY_KEY, {
        value: appErrorBoundary,
        enumerable: false,
        writable: false,
        configurable: false,
    });

    const descriptor = render(rootComponent, {
        id: ROOT_DESCRIPTOR_ID,
        node: container,
    } as ComponentDescriptor);
    (window as any).__DESCRIPTOR = descriptor;
    debug.log('descriptor', descriptor);
}
