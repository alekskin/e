// The render pipeline shared by every render path:
//   component -> spec (specOf/textSpec) -> resolved spec (resolveSpec) -> DOM node
import type { DefinedComponent, TextComponent } from '../types';
import { assert } from '../utils';
import { evalAndBindUpdate, type DescriptorBindingType } from './bind';
import type { ComponentDescriptor } from '../types';

/** `type`, `attrs` and `children` may still be functions (reactive) until resolved */
export interface Spec {
    type: any;
    attrs: any;
    children: any;
    errorBoundaryRendered?: boolean;
}

/** Evaluates a reactive part of a component */
export type Evaluate = <T>(fn: () => T, type: Exclude<DescriptorBindingType, 'component'>, attributeName?: string) => T;

/** Evaluate and subscribe the descriptor to the state it reads */
export const bound =
    (descriptor: ComponentDescriptor): Evaluate =>
    (fn, type, attributeName) =>
        evalAndBindUpdate(descriptor, fn, type, attributeName);

/** Evaluate without any subscriptions (used for error boundaries) */
export const unbound: Evaluate = (fn) => fn();

/** Event listeners are functions too, but they are not reactive */
export const isReactiveAttr = (name: string, value: unknown) => typeof value === 'function' && !name.startsWith('on');

export function textSpec(text: string): TextComponent {
    return { type: 'textnode', attrs: {}, children: text };
}

export function specOf(value: DefinedComponent | string): Spec {
    if (typeof value === 'string') return textSpec(value);
    return { type: value.type, attrs: value.attrs, children: value.children };
}

/** Replaces reactive attribute functions with their values, in place */
export function evaluateAttrs(attrs: Record<string, any>, evaluate: Evaluate) {
    for (const attr in attrs) {
        if (isReactiveAttr(attr, attrs[attr])) {
            attrs[attr] = evaluate(attrs[attr], 'attribute', attr);
        }
    }
}

export interface ResolveOptions {
    /** a falsy result of reactive children becomes `[]` */
    childrenFallback?: boolean;
    /** QUIRK (kept from `renderAndBindConditional`): falsy attrs are kept as is and a falsy type is not rejected */
    lenient?: boolean;
}

/** Evaluates every reactive part of the spec, in place */
export function resolveSpec<S extends Spec>(spec: S, evaluate: Evaluate, options: ResolveOptions = {}): S {
    if (typeof spec.type === 'function') spec.type = evaluate(spec.type, 'type');
    if (typeof spec.attrs === 'function') spec.attrs = evaluate(spec.attrs, 'attributes');
    if (typeof spec.children === 'function') {
        spec.children = evaluate(spec.children, 'children');
        if (options.childrenFallback) spec.children = spec.children || [];
    }

    if (spec.attrs || !options.lenient) {
        // copy object, otherwise changes affect component
        spec.attrs = { ...spec.attrs };
        evaluateAttrs(spec.attrs, evaluate);
    }

    assert(typeof spec.type !== 'function', 'Cannot proceed with function type');
    if (!options.lenient) assert(!!spec.type, 'Cannot render nullish element');
    assert(typeof spec.attrs !== 'function', 'Cannot proceed with function attributes');
    assert(typeof spec.children !== 'function', 'Cannot proceed with function children');
    if (spec.attrs) {
        assert(Object.keys(spec.attrs).every((k) => !isReactiveAttr(k, spec.attrs[k])));
    }
    return spec;
}

/** Text children (`e('p', 'text')`) become a one-element list */
export function normalizeChildren(spec: Spec): any[] {
    if (typeof spec.children === 'string') spec.children = [spec.children];
    return spec.children;
}

export function insertNode(parentNode: Node, node: Node, marker?: Comment) {
    if (marker) parentNode.insertBefore(node, marker);
    else parentNode.appendChild(node);
}
