// Public types of E.
//
// E is a zero-build library: put e.js on the page, and reference this file for type hints in your scripts:
//   /// <reference path="./e.d.ts" />
// or add it to `include` of your jsconfig.json / tsconfig.json.

declare namespace vanilla {
    /** A value, or a function computing it from state (reactive) */
    type Reactive<T> = T | (() => T);

    type Falsy = false | null | undefined | 0 | '';

    /** Holds a DOM node of a rendered component; `undefined` while it's not rendered. See `r()` */
    type Ref<T extends Text | HTMLElement = HTMLElement | Text> = { ref: T | undefined };

    /** See `c()` */
    type Computed<T> = { value: T };

    /** Reactive state: nested objects are reactive state too, arrays notify the object they belong to */
    type State<T extends object> = {
        [K in keyof T]: T[K] extends (...args: never[]) => unknown
            ? T[K]
            : T[K] extends readonly unknown[]
              ? T[K]
              : T[K] extends object
                ? State<T[K]>
                : T[K];
    } & {
        /** Calls `cb` with the new value whenever `field` is updated */
        onUpdate<K extends keyof T & string>(field: K, cb: (value: T[K]) => void): void;
    };

    /** Value of a rendered attribute */
    type AttrValue = string | number | boolean | null | undefined | EventListener | Partial<CSSStyleDeclaration> | Ref;

    /**
     * Element attributes, named as in HTML. Event listeners use the `on` prefix (`onclick`).
     * Any value, except event listeners and `ref`, may be a function to make it reactive.
     */
    interface Attributes {
        /** identifies an element among its siblings in reactive lists */
        key?: Reactive<string | number>;
        /** receives the DOM node, see `r()` */
        ref?: Ref;
        [name: string]: Reactive<AttrValue>;
    }

    /** Called when the element is inserted; may return a function called when it's removed */
    type MountHook = () => void | (() => void);
    type LifecycleHook = { value: MountHook | undefined };

    /** A function returning what to render: re-runs whenever the state it reads changes */
    type DynamicComponent = () => DefinedComponent | string | Falsy;

    /** Anything that can be rendered as a child */
    type Component = string | DefinedComponent | DynamicComponent;

    /** Children of an element: a list, or a single text */
    type Children = Component[] | string;

    /** An element, created with `e()` */
    interface DefinedComponent {
        type: Reactive<string>;
        attrs: Reactive<Attributes | Falsy> | undefined;
        children: Reactive<Children | Falsy>;
        lifecycleHook: LifecycleHook;
        /** Sets the mount hook */
        with(hook: MountHook): DefinedComponent;
    }

    /** Renders an error in place of a failed component, see `errb()` */
    type ErrorBoundaryComponent = (error: unknown) => Component;

    /** Signature of `e()` */
    interface CreateElement {
        /** `e('br')` */
        (type: Reactive<string>): DefinedComponent;
        /** `e('div', { class: 'box' })`, `e('p', 'text')`, `e('ul', [e('li', 'one')])`, `e('p', () => text)` */
        (
            type: Reactive<string>,
            attrsOrChildren: Attributes | Reactive<Children | Falsy> | DefinedComponent,
        ): DefinedComponent;
        /** `e('a', { href }, 'text')` */
        (
            type: Reactive<string>,
            attrs: Reactive<Attributes | Falsy> | undefined,
            children: Reactive<Children | Falsy> | Component,
        ): DefinedComponent;
    }
}

/** Creates an element: `e(type)`, `e(type, attrs)`, `e(type, children)`, `e(type, attrs, children)` */
declare var e: vanilla.CreateElement;

/** Creates reactive state from an object */
declare var createState: <T extends object>(obj: T) => vanilla.State<T>;

/** Computed value: `value` is recalculated whenever the state read by `fn` changes */
declare var c: <T>(fn: () => T) => vanilla.Computed<T>;

/** Creates a ref, to pass as the `ref` attribute */
declare var r: <T extends HTMLElement | Text = HTMLElement>() => vanilla.Ref<T>;

/** Error boundary: renders `recoverComponent(error)` when rendering or updating `component` throws */
declare var errb: <C extends vanilla.DynamicComponent>(
    component: C,
    recoverComponent: vanilla.ErrorBoundaryComponent,
) => C;

/** Renders the app into `container` */
declare var renderApp: (rootComponent: vanilla.Component, container: HTMLElement) => void;

interface DocumentEventMap {
    /** fired on `document` when e.js is loaded and its globals are ready */
    'e:init': CustomEvent;
}
