// The render pipeline shared by every render path:
//   component -> RawSpec (specOf/textSpec) -> ResolvedSpec (resolveSpec) -> DOM node (createElement)
import type { Component, ComponentDescriptor, DefinedComponent, RawSpec, ResolvedSpec, TextSpec } from '../types';
import { assert } from '../utils';
import { evalAndBindUpdate, type DescriptorBindingType } from './bind';

/** Evaluates a reactive part of a component */
export type Evaluate = <T>(fn: () => T, type: Exclude<DescriptorBindingType, 'component'>, attributeName?: string) => T;

/** Evaluate and subscribe the descriptor to the state it reads */
export const bound =
    (descriptor: ComponentDescriptor): Evaluate =>
    (fn, type, attributeName) =>
        evalAndBindUpdate(descriptor, fn, type, attributeName);

/** Evaluate without any subscriptions (used for error boundaries) */
export const unbound: Evaluate = (fn) => fn();

const isFunction = (value: unknown): value is () => unknown => typeof value === 'function';

/** Event listeners are functions too, but they are not reactive */
export const isReactiveAttr = (name: string, value: unknown): value is () => unknown =>
    isFunction(value) && !name.startsWith('on');

export function textSpec(text: string): TextSpec {
    return { type: 'textnode', attrs: {}, children: text };
}

export function specOf(value: DefinedComponent | string): RawSpec | TextSpec {
    if (typeof value === 'string') return textSpec(value);
    return { type: value.type, attrs: value.attrs, children: value.children };
}

/** Replaces reactive attribute functions with their values, in place */
export function evaluateAttrs(attrs: Record<string, unknown>, evaluate: Evaluate) {
    for (const attr in attrs) {
        const value = attrs[attr];
        if (isReactiveAttr(attr, value)) {
            attrs[attr] = evaluate(value, 'attribute', attr);
        }
    }
}

export interface ResolveOptions {
    /** a falsy result of reactive children becomes `[]` */
    childrenFallback?: boolean;
    /** QUIRK (kept from `renderAndBindConditional`): falsy attrs are kept as is and a falsy type is not rejected */
    lenient?: boolean;
}

/**
 * Evaluates every reactive part of the spec.
 * Works in place, because for `e('textnode', ...)` components the spec is the component itself (see render).
 */
export function resolveSpec(
    spec: RawSpec | ResolvedSpec,
    evaluate: Evaluate,
    options: ResolveOptions = {},
): ResolvedSpec {
    // values are checked at runtime below, so the spec is handled as untyped while it's being resolved
    const s: { type: unknown; attrs: unknown; children: unknown } = spec;

    if (isFunction(s.type)) s.type = evaluate(s.type, 'type');
    if (isFunction(s.attrs)) s.attrs = evaluate(s.attrs, 'attributes');
    if (isFunction(s.children)) {
        s.children = evaluate(s.children, 'children');
        if (options.childrenFallback) s.children = s.children || [];
    }

    if (s.attrs || !options.lenient) {
        // copy object, otherwise changes affect component
        const attrs: Record<string, unknown> = { ...(s.attrs as object) };
        s.attrs = attrs;
        evaluateAttrs(attrs, evaluate);
    }

    assert(typeof s.type !== 'function', 'Cannot proceed with function type');
    if (!options.lenient) assert(!!s.type, 'Cannot render nullish element');
    assert(typeof s.attrs !== 'function', 'Cannot proceed with function attributes');
    assert(typeof s.children !== 'function', 'Cannot proceed with function children');
    if (s.attrs) {
        const attrs = s.attrs as Record<string, unknown>;
        assert(Object.keys(attrs).every((k) => !isReactiveAttr(k, attrs[k])));
    }
    return spec as ResolvedSpec;
}

/** Text children (`e('p', 'text')`) become a one-element list */
export function normalizeChildren(spec: ResolvedSpec): Component[] {
    if (typeof spec.children === 'string') spec.children = [spec.children];
    return spec.children;
}

export function insertNode(parentNode: Node, node: Node, marker?: Comment) {
    if (marker) parentNode.insertBefore(node, marker);
    else parentNode.appendChild(node);
}
