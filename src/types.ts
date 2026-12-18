// Internal types. Ported from the former e.d.ts `vanilla` namespace.
// TODO(phase 2/3): replace with a cleaner data model (ElementSpec / Resolved).

export type Styles = CSSStyleDeclaration | string;
export type AttrValue = string | number | boolean | EventListener | Styles | void;
export type Falsy = string | number | boolean | null | void;

export type Ref<T extends Text | HTMLElement> = { ref: T | undefined };
export type Computed<T> = { value: T };

export type State<T extends object> = T & {
    onUpdate?: (k: string, cb: (n: any) => void) => void;
    __originalObject?: T;
};

export interface SpecialAttributes {
    key?: string | number | (() => string | number);
    ref?: Ref<Text | HTMLElement>;
}

export type Attributes = Record<string, any> & SpecialAttributes;

export interface TextComponent {
    type: 'textnode';
    attrs: SpecialAttributes;
    children: string;
    errorBoundaryRendered?: boolean;
}

export type OnUnmountHook = (() => void) | undefined;
export type OnMountHook = (() => void) | (() => OnMountHook) | undefined;
export type LifecycleHook = { value: OnMountHook };

export interface DefinedComponent {
    type: string | (() => string);
    attrs: any;
    children: any;

    lifecycleHook: LifecycleHook;
    with: (cb: OnMountHook) => DefinedComponent;
}

export type Component = string | DefinedComponent | (() => DefinedComponent) | (() => Falsy);

export type ErrorBoundaryComponent = (e: Error) => string | DefinedComponent | StaticComponent | Falsy;

export interface StaticComponent {
    type: string;
    attrs: Attributes;
    children: Array<Component>;
    errorBoundaryRendered?: boolean;
}

export type ParentDescriptor = ComponentDescriptor;

export interface ComponentDescriptor {
    id: string;
    // dynamic - component can appear and disappear and require marker comment
    type: 'dynamic' | 'static';
    parent: ParentDescriptor;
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
        onUnmount?: OnUnmountHook;
    };
}

interface BaseBinding {
    id: string;
    symbol: symbol;
    key: string;
    updateFunction: () => void;
}
export interface ComponentBinding extends BaseBinding {
    type: 'component';
    descriptor: ComponentDescriptor;
}
export interface TypeBinding extends BaseBinding {
    type: 'type';
    descriptor: ComponentDescriptor;
}
export interface AttributesBinding extends BaseBinding {
    type: 'attributes';
    descriptor: ComponentDescriptor;
}
export interface AttributeBinding extends BaseBinding {
    type: 'attribute';
    attributeName: string;
    descriptor: ComponentDescriptor;
}
export interface ChildrenBinding extends BaseBinding {
    type: 'children';
    descriptor: ComponentDescriptor;
}
export interface ComputedValueBinding extends BaseBinding {
    type: 'computed_value';
}

export type Binding =
    | ComponentBinding
    | TypeBinding
    | AttributesBinding
    | AttributeBinding
    | ChildrenBinding
    | ComputedValueBinding;

export type UpdateType = Binding['type'];
export type ObjUpdatesMap = Record<string, Binding[]>;
export type UpdatesMap = Map<symbol, ObjUpdatesMap>;
