import type { ComponentDescriptor } from '../types';
import { ROOT_DESCRIPTOR_ID } from '../constants';
import { assert } from '../utils';
import { createElement, isComponent } from './dom';
import { render } from './render';
import { insertNode, normalizeChildren, resolveSpec, specOf, unbound, type Spec } from './spec';
import * as debug from '../debug';

export function withErrorBoundary<A extends any[]>(
    fn: (d: ComponentDescriptor, ...args: A) => any,
): (d: ComponentDescriptor, ...args: A) => void {
    return function (descriptor, ...args) {
        try {
            fn(descriptor, ...args);
        } catch (err) {
            // highly likely group won't be closed otherwise
            debug.groupEnd();
            debug.error('error caught', err);
            debug.log('Error boundary?', descriptor.renderErrorBoundary);
            if (descriptor.renderErrorBoundary) {
                descriptor.renderErrorBoundary(err);
            } else {
                throw err;
            }
        }
    };
}

/** Resolves a component without subscribing to state. Returns undefined for falsy function results */
function resolveDetached(component: any): Spec | undefined {
    let value = component;
    if (typeof value === 'function') {
        value = value();
        if (!isComponent(value)) return undefined;
    }
    return resolveSpec(specOf(value), unbound);
}

type DetachedResult = { rendered?: Spec; node?: Node };

/** Renders a component tree without descriptors or bindings (error boundary content) */
function renderDetached(component: any, parentNode: Node, marker?: Comment): DetachedResult {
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
        spec.children = children.map((child) => renderDetached(child, node).rendered).filter(Boolean);
    }

    insertNode(parentNode, node, marker);
    debug.groupEnd();
    return { rendered: spec, node };
}

export function renderErrorBoundary(descriptor: ComponentDescriptor, err: Error) {
    debug.group('Render error boundary');
    debug.log('descriptor', descriptor, err);
    assert(!!descriptor.errorBoundaryComponent, 'Cannot render absent error boundary');
    assert(typeof descriptor.errorBoundaryComponent === 'function', 'Cannot render absent error boundary');

    if (descriptor.parent.node.contains(descriptor.node)) {
        descriptor.parent.node.removeChild(descriptor.node);
    }

    descriptor.node = undefined;
    descriptor.rendered = undefined;

    const result = renderDetached(
        descriptor.errorBoundaryComponent(err),
        descriptor.parent.node,
        descriptor.markerNode,
    );

    descriptor.rendered = { ...result.rendered, errorBoundaryRendered: true };
    descriptor.node = result.node;
}

/** Renders the descriptor's component again, reusing the existing descriptor tree, without new subscriptions */
const rerenderDetached = withErrorBoundary((descriptor: ComponentDescriptor, component?: any) => {
    debug.group('Unbinded component', descriptor);
    if (component) descriptor.component = component;

    const spec = resolveDetached(descriptor.component);
    if (!spec) {
        debug.groupEnd();
        return;
    }

    const oldNode = descriptor.node;
    if (document.body.contains(oldNode)) oldNode.parentNode.removeChild(oldNode);
    descriptor.node = createElement(spec);

    if (spec.type !== 'textnode') {
        const children = normalizeChildren(spec);
        // >=, because during rerender, descriptor's children could be unbinded and deleted first
        // and then, during new render, error could be thrown, which will leave children size 0
        assert(children.length >= descriptor.children.length, 'Children size is different');
        assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
        for (let i = 0; i < children.length; i++) {
            const child = descriptor.children[i];
            if (!child) {
                render(children[i], descriptor, { appendImmediately: true });
                continue;
            }
            if (child.type === 'dynamic') {
                child.markerNode = new Comment(child.id);
                descriptor.node.appendChild(child.markerNode);
            }
            rerenderDetached(child, children[i]);
        }
        // QUIRK (kept): rendered children list is left empty here
        spec.children = [];
    }
    descriptor.rendered = spec;

    insertNode(descriptor.parent.node, descriptor.node, descriptor.markerNode);
    debug.groupEnd();
});

export function recoverComponent(descriptor: ComponentDescriptor) {
    debug.group('[RECOVER]', descriptor.id);
    assert(descriptor.rendered && descriptor.rendered.errorBoundaryRendered, 'Cannot recover actual component');

    // check the parent
    // if it has thrown previously, trying to recover will lead to errors
    if (hasParentCaughtError(descriptor)) return;

    if (document.body.contains(descriptor.node)) {
        descriptor.node.parentNode.removeChild(descriptor.node);
    }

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
