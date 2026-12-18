import type {
    Attributes,
    Children,
    Component,
    DefinedComponent,
    DynamicComponent,
    ErrorBoundaryComponent,
    Falsy,
    LifecycleHook,
    Reactive,
    Ref,
} from './types';
import { E_COMPONENT_KEY, ERR_BOUNDARY_KEY } from './constants';

/** NOTE: like before, `null` throws here */
const isEComponent = (value: unknown): value is DefinedComponent =>
    typeof value === 'object' && !!(value as Record<string, unknown>)[E_COMPONENT_KEY];

type ElementType = Reactive<string>;
type ChildrenArg = Reactive<Children | Falsy> | DefinedComponent;

function parseArgs(rest: unknown[]): Pick<DefinedComponent, 'attrs' | 'children'> {
    if (rest.length === 0) return { attrs: {}, children: [] };

    if (rest.length === 1) {
        const [arg] = rest;
        if (isEComponent(arg)) return { attrs: {}, children: [arg] };
        if (typeof arg === 'object' && !Array.isArray(arg)) return { attrs: arg as Attributes, children: [] };
        return { attrs: undefined, children: arg as DefinedComponent['children'] };
    }

    const [attrs, children] = rest;
    const isList = Array.isArray(children) || typeof children === 'function';
    return {
        attrs: attrs as DefinedComponent['attrs'],
        children: (isList ? children : [children]) as DefinedComponent['children'],
    };
}

/** Creates an element definition */
export function e(type: ElementType): DefinedComponent;
export function e(type: ElementType, attrsOrChildren: Attributes | ChildrenArg): DefinedComponent;
export function e(
    type: ElementType,
    attrs: Reactive<Attributes | Falsy> | undefined,
    children: ChildrenArg | Component,
): DefinedComponent;
export function e(type: ElementType, ...rest: unknown[]): DefinedComponent {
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

/** Error boundary: renders `recoverComponent(error)` when rendering or updating `component` throws */
export function errb<C extends DynamicComponent>(component: C, recoverComponent: ErrorBoundaryComponent): C;
export function errb(component: Component, recoverComponent: ErrorBoundaryComponent): Component | undefined {
    if (typeof component !== 'function') return;

    Object.defineProperty(component, ERR_BOUNDARY_KEY, { value: recoverComponent });

    return component;
}

/** Holds the reference to a DOM element of a component
 * If element is not rendered, value is undefined */
export function r<T extends HTMLElement | Text = HTMLElement>(): Ref<T> {
    return { ref: undefined };
}
