import type { Component, ComponentDescriptor, ErrorBoundaryComponent, ResolvedSpec } from '../types';
import { ERR_BOUNDARY_KEY, ROOT_DESCRIPTOR_ID } from '../constants';
import { assert } from '../utils';
import { createElement, elementOf, isComponent } from './dom';
import { render } from './render';
import { insertNode, normalizeChildren, resolveSpec, specOf, unbound } from './spec';
import * as debug from '../debug';

type WithErrorBoundary = { [ERR_BOUNDARY_KEY]: ErrorBoundaryComponent };

/** Whether the component was wrapped with `errb` (or is the app root) */
export function hasErrorBoundary(component: Component): component is Component & WithErrorBoundary {
    return (typeof component === 'function' || typeof component === 'object') && ERR_BOUNDARY_KEY in component;
}

/** Errors thrown by `fn` are rendered by the closest error boundary, or rethrown if there is none */
export function withErrorBoundary<A extends unknown[]>(
    fn: (d: ComponentDescriptor, ...args: A) => void,
): (d: ComponentDescriptor, ...args: A) => void {
    return function (descriptor, ...args) {
        try {
            fn(descriptor, ...args);
        } catch (err) {
            // highly likely group won't be closed otherwise
            debug.groupEnd();
            debug.error('error caught', err);
            if (descriptor.renderErrorBoundary) {
                descriptor.renderErrorBoundary(err);
            } else {
                throw err;
            }
        }
    };
}

/** Resolves a component without subscribing to state. Returns undefined for falsy function results */
function resolveDetached(component: Component): ResolvedSpec | undefined {
    if (typeof component !== 'function') return resolveSpec(specOf(component), unbound);

    const value = component();
    if (!isComponent(value)) return undefined;
    return resolveSpec(specOf(value), unbound);
}

type DetachedResult = { rendered?: ResolvedSpec; node?: HTMLElement | Text };

/** Renders a component tree without descriptors or bindings (error boundary content) */
function renderDetached(component: Component, parentNode: Node, marker?: Comment): DetachedResult {
    debug.group('Unbinded component');
    const spec = resolveDetached(component);
    if (!spec) {
        debug.groupEnd();
        return { rendered: undefined, node: undefined };
    }

    const node = createElement(spec);
    if (spec.type !== 'textnode') {
        const children = normalizeChildren(spec);
        assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
        const renderedChildren = children.map((child) => renderDetached(child, node).rendered).filter(Boolean);
        // rendered specs are kept in place of the children (never read back)
        spec.children = renderedChildren as unknown as Component[];
    }

    insertNode(parentNode, node, marker);
    debug.groupEnd();
    return { rendered: spec, node };
}

export function renderErrorBoundary(descriptor: ComponentDescriptor, err: unknown) {
    debug.group('Render error boundary');
    debug.log('descriptor', descriptor, err);
    assert(!!descriptor.errorBoundaryComponent, 'Cannot render absent error boundary');
    assert(typeof descriptor.errorBoundaryComponent === 'function', 'Cannot render absent error boundary');

    const parentNode = elementOf(descriptor.parent);
    if (descriptor.node && parentNode.contains(descriptor.node)) {
        parentNode.removeChild(descriptor.node);
    }

    descriptor.node = undefined;
    descriptor.rendered = undefined;

    const result = renderDetached(descriptor.errorBoundaryComponent(err), parentNode, descriptor.markerNode);

    // without `type` when the boundary rendered nothing
    descriptor.rendered = { ...result.rendered, errorBoundaryRendered: true } as ResolvedSpec;
    descriptor.node = result.node;
}

/** Renders the descriptor's component again, reusing the existing descriptor tree, without new subscriptions */
const rerenderDetached = withErrorBoundary((descriptor: ComponentDescriptor, component?: Component) => {
    debug.group('Unbinded component', descriptor);
    if (component) descriptor.component = component;

    const spec = resolveDetached(descriptor.component);
    if (!spec) {
        debug.groupEnd();
        return;
    }

    const oldNode = descriptor.node;
    if (oldNode && document.body.contains(oldNode)) oldNode.parentNode?.removeChild(oldNode);
    const node = createElement(spec);
    descriptor.node = node;

    if (spec.type !== 'textnode') {
        const children = normalizeChildren(spec);
        // >=, because during rerender, descriptor's children could be unbinded and deleted first
        // and then, during new render, error could be thrown, which will leave children size 0
        assert(children.length >= descriptor.children.length, 'Children size is different');
        assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
        for (let i = 0; i < children.length; i++) {
            const childComponent = children[i] as Component;
            const child = descriptor.children[i];
            if (!child) {
                render(childComponent, descriptor, { appendImmediately: true });
                continue;
            }
            if (child.type === 'dynamic') {
                child.markerNode = new Comment(child.id);
                node.appendChild(child.markerNode);
            }
            rerenderDetached(child, childComponent);
        }
        // QUIRK (kept): rendered children list is left empty here
        spec.children = [];
    }
    descriptor.rendered = spec;

    insertNode(elementOf(descriptor.parent), node, descriptor.markerNode);
    debug.groupEnd();
});

export function recoverComponent(descriptor: ComponentDescriptor) {
    debug.group('[RECOVER]', descriptor.id);
    assert(descriptor.rendered && descriptor.rendered.errorBoundaryRendered, 'Cannot recover actual component');

    // check the parent
    // if it has thrown previously, trying to recover will lead to errors
    if (hasParentCaughtError(descriptor)) return;

    const node = descriptor.node;
    if (node && document.body.contains(node)) node.parentNode?.removeChild(node);

    descriptor.node = undefined;
    descriptor.rendered = undefined;
    rerenderDetached(descriptor);

    debug.groupEnd();
}

export function hasParentCaughtError(descriptor: ComponentDescriptor): boolean {
    let cur = descriptor.parent;
    while (cur.id !== ROOT_DESCRIPTOR_ID) {
        if (cur.rendered && cur.rendered.errorBoundaryRendered) return true;
        cur = cur.parent;
    }
    return false;
}
