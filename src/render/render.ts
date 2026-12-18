import type { Component, ComponentDescriptor, DefinedComponent, ErrorBoundaryComponent } from '../types';
import { ERR_BOUNDARY_KEY } from '../constants';
import { assert, generateRandomId } from '../utils';
import { createElement, isComponent } from './dom';
import { evalAndBindUpdate } from './bind';
import { renderErrorBoundary, withErrorBoundary } from './error-boundary';
import { bound, insertNode, normalizeChildren, resolveSpec, specOf, textSpec, type Spec } from './spec';
import { runMountHook } from './unmount';
import * as debug from '../debug';

function createDescriptor(component: Component, parent: ComponentDescriptor): ComponentDescriptor {
    const descriptor: ComponentDescriptor = {
        id: generateRandomId(),
        type: 'static',
        parent,
        node: undefined,
        component,
        rendered: undefined,
        children: [],
        bindings: [],
        lifecycleHook: { onMount: undefined, onUnmount: undefined },
    };

    if ((typeof component === 'function' || typeof component === 'object') && ERR_BOUNDARY_KEY in component) {
        descriptor.errorBoundaryComponent = (component as any)[ERR_BOUNDARY_KEY] as ErrorBoundaryComponent;
        // WARN: timeout here to wait until item actually rendered
        // it could happen error appear BEFORE container is inserted in DOM, so parent<->child check won't work
        descriptor.renderErrorBoundary = (err) => setTimeout(() => renderErrorBoundary(descriptor, err), 1);
    } else if (parent.renderErrorBoundary) {
        descriptor.renderErrorBoundary = parent.renderErrorBoundary;
    }

    return descriptor;
}

/** Creates the DOM node for a resolved spec and renders its children */
function mountSpec(descriptor: ComponentDescriptor, spec: Spec) {
    descriptor.rendered = spec;
    descriptor.node = createElement(spec);

    if (spec.type === 'textnode') return;
    const children = normalizeChildren(spec);
    assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
    for (const child of children) {
        descriptor.children.push(render(child, descriptor));
    }
}

/** Renders a component into a new descriptor, subscribing it to the state it reads */
export function render(
    component: Component,
    parent: ComponentDescriptor,
    options?: { appendImmediately?: boolean },
): ComponentDescriptor {
    const descriptor = createDescriptor(component, parent);
    const appendImmediately = options?.appendImmediately ?? true;

    debug.group('RENDER');
    debug.log('rendering', component, 'in', parent);

    withErrorBoundary((descriptor) => {
        let spec: Spec;

        if (typeof component === 'function') {
            // render the marker regardless of function result
            // and before eval, because it could throw
            if (appendImmediately) {
                descriptor.markerNode = new Comment(descriptor.id);
                parent.node.appendChild(descriptor.markerNode);
            }

            descriptor.type = 'dynamic';
            const result: any = evalAndBindUpdate(descriptor, component as () => any, 'component');

            if (!isComponent(result)) {
                debug.groupEnd();
                descriptor.rendered = undefined;
                return;
            }

            if (typeof result === 'string' || result.type === 'textnode') {
                // QUIRK (kept): a returned e('textnode', ...) becomes a text with the component object as its text
                spec = textSpec(result as any);
            } else {
                spec = specOf(result);
                descriptor.lifecycleHook.onMount = result.lifecycleHook.value;
            }
        } else if (typeof component === 'string') {
            spec = textSpec(component);
        } else if (component.type === 'textnode') {
            // QUIRK (kept): rendered in place, so the component object itself gets mutated
            spec = component;
        } else {
            spec = specOf(component);
            descriptor.lifecycleHook.onMount = component.lifecycleHook.value;
        }

        resolveSpec(spec, bound(descriptor), { childrenFallback: true });
        mountSpec(descriptor, spec);

        if (appendImmediately) {
            insertNode(parent.node, descriptor.node, descriptor.markerNode);
            runMountHook(descriptor);
        }
    })(descriptor);

    debug.groupEnd();
    return descriptor;
}

/** Renders a new result of a dynamic component into its existing (emptied) descriptor */
export function rerender(descriptor: ComponentDescriptor, value: DefinedComponent | string) {
    const spec = specOf(value);
    if (typeof value !== 'string' && !descriptor.lifecycleHook.onMount) {
        descriptor.lifecycleHook.onMount = value.lifecycleHook.value;
    }

    resolveSpec(spec, bound(descriptor), { lenient: true });
    mountSpec(descriptor, spec);

    assert(!!descriptor.markerNode, 'Cannot insert dynamic component without a marker');
    descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode);
    runMountHook(descriptor);

    return descriptor;
}
