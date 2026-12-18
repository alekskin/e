// Internal data model.
//
//   Component (what users write: e(...), strings, functions)
//     --specOf--> RawSpec (type/attrs/children may still be reactive functions)
//     --resolveSpec--> ResolvedSpec (what was rendered) --createElement--> DOM node

/// <reference path="../e.d.ts" />

// Public types are declared in e.d.ts (namespace `vanilla`), internal ones below.
export type Reactive<T> = vanilla.Reactive<T>;
export type Falsy = vanilla.Falsy;
export type Ref<T extends Text | HTMLElement = HTMLElement | Text> = vanilla.Ref<T>;
export type Computed<T> = vanilla.Computed<T>;
export type State<T extends object> = vanilla.State<T>;
export type AttrValue = vanilla.AttrValue;
export type Attributes = vanilla.Attributes;
export type MountHook = vanilla.MountHook;
export type LifecycleHook = vanilla.LifecycleHook;
export type DynamicComponent = vanilla.DynamicComponent;
export type Component = vanilla.Component;
export type Children = vanilla.Children;
export type DefinedComponent = vanilla.DefinedComponent;
export type ErrorBoundaryComponent = vanilla.ErrorBoundaryComponent;

/** Attributes with reactive values evaluated */
export type ResolvedAttributes = Record<string, AttrValue>;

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
