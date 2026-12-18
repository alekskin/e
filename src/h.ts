import type { Component, DefinedComponent, LifecycleHook, Ref } from './types';
import { E_COMPONENT_KEY, ERR_BOUNDARY_KEY } from './constants';

export function e(...args: any[]): DefinedComponent {
    const lifecycleHook: LifecycleHook = { value: undefined };
    const component = {
        lifecycleHook,
    } as DefinedComponent;
    component.with = (h) => {
        lifecycleHook.value = h;
        return component;
    };

    Object.defineProperty(component, E_COMPONENT_KEY, {
        configurable: false,
        enumerable: false,
        value: true,
        writable: false,
    });

    component.type = args[0];

    if (args.length === 1) {
        component.attrs = {};
        component.children = [];
        return component;
    }

    if (args.length === 2) {
        const secondArgumentsIsObject = typeof args[1] === 'object' && !Array.isArray(args[1]);
        const isComponent = typeof args[1] === 'object' && !!args[1][E_COMPONENT_KEY];
        if (isComponent) {
            component.attrs = {};
            component.children = [args[1]];
        } else if (secondArgumentsIsObject) {
            component.attrs = args[1];
            component.children = [];
        } else {
            if (!Array.isArray(args[1]) && typeof args[1] !== 'function') {
                component.children = [args[1]];
            }
            component.children = args[1];
        }
        return component;
    }

    component.attrs = args[1];
    component.children = args[2];

    if (!Array.isArray(component.children) && typeof component.children !== 'function') {
        component.children = [component.children];
    }

    return component;
}

/** Error boundary */
export function errb(component: Component, recoverComponent: Component) {
    if (typeof component !== 'function') return;

    Object.defineProperty(component, ERR_BOUNDARY_KEY, {
        value: recoverComponent,
        enumerable: false,
        writable: false,
        configurable: false,
    });

    return component;
}

/** Holds the reference to a DOM element of a component
 * If element is not rendered, value is undefined */
export function r(): Ref<HTMLElement> {
    return { ref: undefined };
}
