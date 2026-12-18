// Internal data model.
//
//   Component (what users write: e(...), strings, functions)
//     --specOf--> RawSpec (type/attrs/children may still be reactive functions)
//     --resolveSpec--> ResolvedSpec (what was rendered) --createElement--> DOM node

/** A value, or a function computing it from state (reactive) */
export type Reactive<T> = T | (() => T);

export type Falsy = false | null | undefined | 0 | '';

export type Ref<T extends Text | HTMLElement = HTMLElement | Text> = { ref: T | undefined };
export type Computed<T> = { value: T };

export type State<T extends object> = T & {
    onUpdate: <K extends keyof T & string>(field: K, cb: (value: T[K]) => void) => void;
};

/** Value of a rendered attribute */
export type AttrValue =
    | string
    | number
    | boolean
    | null
    | undefined
    | EventListener
    | Partial<CSSStyleDeclaration>
    | Ref;

/** Attributes as written by users: values may be reactive (except event listeners and refs) */
export interface Attributes {
    key?: Reactive<string | number>;
    ref?: Ref;
    [name: string]: Reactive<AttrValue>;
}

/** Attributes with reactive values evaluated */
export type ResolvedAttributes = Record<string, AttrValue>;

export type MountHook = () => void | (() => void);
export type LifecycleHook = { value: MountHook | undefined };

/** A child of an element: text, an element, or a function returning one of them (dynamic component) */
export type Component = string | DefinedComponent | DynamicComponent;
export type DynamicComponent = () => DefinedComponent | string | Falsy;

/** Children as stored in a component: a list, or a single text (`e('p', 'text')`) */
export type Children = Component[] | string;

/** Result of `e(...)` */
export interface DefinedComponent {
    type: Reactive<string>;
    attrs: Reactive<Attributes | Falsy> | undefined;
    children: Reactive<Children | Falsy>;
    lifecycleHook: LifecycleHook;
    with: (hook: MountHook) => DefinedComponent;
}

export type ErrorBoundaryComponent = (e: unknown) => Component;

export interface RawSpec {
    type: Reactive<string>;
    attrs: Reactive<Attributes | Falsy> | undefined;
    children: Reactive<Children | Falsy>;
}

export interface ResolvedSpec {
    type: string;
    /** undefined only for components re-rendered with falsy attrs (see QUIRK in resolveSpec) */
    attrs: ResolvedAttributes | undefined;
    /** a text for text nodes, a list of children otherwise */
    children: Children;
    /** set when the error boundary is rendered in place of the component */
    errorBoundaryRendered?: boolean;
}

export interface TextSpec extends ResolvedSpec {
    type: 'textnode';
    children: string;
}

export interface ComponentDescriptor {
    id: string;
    // dynamic - component can appear and disappear and require marker comment
    type: 'dynamic' | 'static';
    /** the root descriptor has no parent; every other descriptor has one */
    parent: ComponentDescriptor;
    node: HTMLElement | Text | undefined;
    markerNode?: Comment;
    component: Component;
    errorBoundaryComponent?: ErrorBoundaryComponent;
    renderErrorBoundary?: (e: unknown) => void;
    rendered: ResolvedSpec | undefined;
    children: ComponentDescriptor[];
    bindings: Binding[];
    lifecycleHook: {
        onMount?: MountHook;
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
