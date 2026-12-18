import type { Component, DefinedComponent, LifecycleHook, Ref } from './types';
import { E_COMPONENT_KEY, ERR_BOUNDARY_KEY } from './constants';

const isEComponent = (value: any): boolean => typeof value === 'object' && !!value[E_COMPONENT_KEY];

/** Supported forms: e(type), e(type, attrs), e(type, children), e(type, attrs, children) */
function parseArgs(rest: any[]): { attrs: any; children: any } {
    if (rest.length === 0) return { attrs: {}, children: [] };

    if (rest.length === 1) {
        const [arg] = rest;
        if (isEComponent(arg)) return { attrs: {}, children: [arg] };
        if (typeof arg === 'object' && !Array.isArray(arg)) return { attrs: arg, children: [] };
        return { attrs: undefined, children: arg };
    }

    const [attrs, children] = rest;
    const isList = Array.isArray(children) || typeof children === 'function';
    return { attrs, children: isList ? children : [children] };
}

/** Creates an element definition */
export function e(type: DefinedComponent['type'], ...rest: any[]): DefinedComponent {
    const lifecycleHook: LifecycleHook = { value: undefined };
    const { attrs, children } = parseArgs(rest);

    const component: DefinedComponent = {
        lifecycleHook,
        type,
        attrs,
        children,
        with: (hook) => {
            lifecycleHook.value = hook;
            return component;
        },
    };
    Object.defineProperty(component, E_COMPONENT_KEY, { value: true });

    return component;
}

/** Error boundary */
export function errb(component: Component, recoverComponent: Component) {
    if (typeof component !== 'function') return;

    Object.defineProperty(component, ERR_BOUNDARY_KEY, { value: recoverComponent });

    return component;
}

/** Holds the reference to a DOM element of a component
 * If element is not rendered, value is undefined */
export function r(): Ref<HTMLElement> {
    return { ref: undefined };
}
