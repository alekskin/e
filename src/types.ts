// Internal data model.
//
//   Component (what users write) --resolve--> Spec (what was rendered) --> DOM node
//
// Types are intentionally loose (`any` in places) until strict mode is turned on.

/** A value, or a function computing it from state (reactive) */
export type Reactive<T> = T | (() => T);

export type Falsy = false | null | undefined | 0 | '';
export type AttrValue = string | number | boolean | EventListener | CSSStyleDeclaration | void;

export type Ref<T extends Text | HTMLElement> = { ref: T | undefined };
export type Computed<T> = { value: T };

export type State<T extends object> = T & {
    onUpdate?: (k: string, cb: (n: any) => void) => void;
    __originalObject?: T;
};

export type OnMountHook = (() => void) | (() => () => void) | undefined;
export type LifecycleHook = { value: OnMountHook };

/** Result of `e(...)` */
export interface DefinedComponent {
    type: Reactive<string>;
    attrs: any;
    children: any;
    lifecycleHook: LifecycleHook;
    with: (cb: OnMountHook) => DefinedComponent;
}

/** Anything that can be rendered as a child */
export type Component = string | DefinedComponent | (() => DefinedComponent | string | Falsy);

export type ErrorBoundaryComponent = (e: Error) => Component | Falsy;

/** A component with its reactive parts evaluated (or, before resolving, not yet) */
export interface Spec {
    type: any;
    attrs: any;
    children: any;
    /** set when the error boundary is rendered in place of the component */
    errorBoundaryRendered?: boolean;
}

export interface TextComponent extends Spec {
    type: 'textnode';
    children: string;
}

export interface ComponentDescriptor {
    id: string;
    // dynamic - component can appear and disappear and require marker comment
    type: 'dynamic' | 'static';
    parent: ComponentDescriptor;
    node: any;
    markerNode?: Comment;
    component: any;
    errorBoundaryComponent?: ErrorBoundaryComponent;
    renderErrorBoundary?: (e: Error) => void;
    rendered: any;
    children: ComponentDescriptor[];
    bindings: Binding[];
    lifecycleHook: {
        onMount?: OnMountHook;
        onUnmount?: () => void;
    };
}

interface BaseBinding<T extends string> {
    /** owner: descriptor id, or a unique id for computed values */
    id: string;
    type: T;
    symbol: symbol;
    key: string;
    updateFunction: () => void;
}

export type Binding =
    | (BaseBinding<'component' | 'type' | 'attributes' | 'children'> & { descriptor: ComponentDescriptor })
    | (BaseBinding<'attribute'> & { descriptor: ComponentDescriptor; attributeName: string })
    | BaseBinding<'computed_value'>;

export type UpdateType = Binding['type'];
export type ComputedValueBinding = Extract<Binding, { type: 'computed_value' }>;
