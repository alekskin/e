import type {
    AttributeBinding,
    AttributesBinding,
    Binding,
    ChildrenBinding,
    Component,
    ComponentBinding,
    ComponentDescriptor,
    DefinedComponent,
    ErrorBoundaryComponent,
    ParentDescriptor,
    StaticComponent,
    TextComponent,
    TypeBinding,
    UpdateType,
} from '../types';
import { ERR_BOUNDARY_KEY, ROOT_DESCRIPTOR_ID } from '../constants';
import { assert, generateRandomId } from '../utils';
import { startCapture, stopCapture, UPDATES_STATE } from '../reactivity/tracking';
import { createElement, isComponent, isTextComponent } from './dom';
import { renderErrorBoundary, withErrorBoundary } from './error-boundary';
import {
    attributesUpdateFunction,
    attributeUpdateFunction,
    childrenUpdateFunction,
    componentUpdateFunction,
    typeUpdateFunction,
} from '../update/updates';

export function unbindAndDelete(
    descriptor: ComponentDescriptor,
    options: { deleteMarker?: boolean; deleteComponentBinding?: boolean },
) {
    console.log('Unbind and delete', descriptor, descriptor.parent);

    descriptor.bindings.forEach((binding) => {
        if (!options.deleteComponentBinding && binding.type === 'component') return;

        const stateUpdatesMap = UPDATES_STATE[binding.type].get(binding.symbol);
        if (!stateUpdatesMap) return;

        const propertyBindings = stateUpdatesMap[binding.key];
        if (!propertyBindings) return;

        stateUpdatesMap[binding.key] = propertyBindings.filter((b) => b.id !== binding.id);
    });

    descriptor.bindings = descriptor.bindings.filter((b) => !options.deleteComponentBinding && b.type === 'component');

    if (options?.deleteMarker && descriptor.markerNode) {
        descriptor.parent.node.removeChild(descriptor.markerNode);
        delete descriptor.markerNode;
    }

    // TODO: optimize
    for (const child of descriptor.children) {
        unbindAndDelete(child, { deleteMarker: true, deleteComponentBinding: true });
    }

    descriptor.children = [];
    if (descriptor.parent.node.contains(descriptor.node)) {
        descriptor.parent.node.removeChild(descriptor.node);
    }

    if (descriptor.rendered && !isTextComponent(descriptor.rendered) && descriptor.rendered.attrs?.ref)
        descriptor.rendered.attrs.ref.ref = undefined;
    descriptor.node = undefined;
    descriptor.rendered = undefined;

    if (typeof descriptor.lifecycleHook.onUnmount === 'function') {
        descriptor.lifecycleHook.onUnmount();
    }
}

export function renderAndBindConditional(descriptor: ComponentDescriptor, r: DefinedComponent | string) {
    let rendered: any = undefined;

    if (typeof r === 'string') {
        rendered = {
            type: 'textnode',
            attrs: undefined,
            children: r,
        };
    } else {
        rendered = {
            type: r.type,
            attrs: r.attrs,
            children: r.children,
        };
        if (!descriptor.lifecycleHook.onMount) {
            descriptor.lifecycleHook.onMount = r.lifecycleHook.value;
        }
    }

    if (typeof rendered.type === 'function') {
        rendered.type = evalAndBindUpdate(descriptor, rendered.type, 'type');
    }
    if (typeof rendered.attrs === 'function') {
        rendered.attrs = evalAndBindUpdate(descriptor, rendered.attrs, 'attributes');
    }
    if (typeof rendered.children === 'function') {
        rendered.children = evalAndBindUpdate(descriptor, rendered.children, 'children');
    }

    // attrs
    if (rendered.attrs) {
        rendered.attrs = { ...rendered.attrs };

        for (const attr in rendered.attrs) {
            if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
                rendered.attrs[attr] = evalAndBindUpdate(descriptor, rendered.attrs[attr], 'attribute', attr);
            }
        }
    }

    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type');
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes');
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children');
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'));
    }

    descriptor.rendered = rendered as StaticComponent;
    descriptor.node = createElement(descriptor.rendered);

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children];
        }
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
        for (const child of rendered.children) {
            descriptor.children.push(render(child, descriptor as ParentDescriptor));
        }
    }

    assert(!!descriptor.markerNode, 'Cannot insert dynamic component without a marker');
    descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode);

    if (typeof descriptor.lifecycleHook.onMount === 'function') {
        const result = descriptor.lifecycleHook.onMount();
        if (typeof result === 'function') descriptor.lifecycleHook.onUnmount = result;
    }

    return descriptor;
}

export function evalAndBindUpdate<T>(
    descriptor: ComponentDescriptor,
    update: () => T,
    type: UpdateType,
    arg0?: string | void,
): T {
    console.log('[EVAL]', descriptor, type);
    if (!descriptor) console.warn('absent descriptor', update, type, arg0);
    const buffer = startCapture();

    let err: Error | undefined;
    let result: T;

    // exception could be thrown during eval,
    // but we want to register any bindings anyway
    // and throw afterwards
    try {
        result = update.call(update);
    } catch (e) {
        err = e;
    }

    stopCapture();

    /// FIXME: This approach creates a lot of unnecessary bindings, when 'children' is statically rendered
    // which means on every 'EVAL' call, every child property call is also bond to 'children' update

    for (const { key, symbol } of buffer) {
        // TODO: optimize deduplication
        const symbolBindings = UPDATES_STATE[type].get(symbol);
        if (symbolBindings) {
            const propertyBindings = symbolBindings[key];
            if (propertyBindings) {
                const bindingExist = Boolean(
                    propertyBindings.find(
                        (b) =>
                            b.id == descriptor.id &&
                            b.type === type &&
                            (b.type === 'attribute' ? b.attributeName === arg0 : true),
                    ),
                );
                if (bindingExist) {
                    console.log('[EVAL]', 'Binding exist', type, key);
                    continue;
                }

                if (type === 'component') {
                    // TODO: optimize
                    // check if parent already bond to the same component update
                    // which makes child binding useless, and harmfull (memory leaks occur)
                    let d = descriptor;
                    if (typeof d === 'undefined') console.log('[NOT FOUND] descriptor is undefined');
                    while (d && d.id !== ROOT_DESCRIPTOR_ID) {
                        for (const binding of propertyBindings) {
                            if (binding.id === d.id) {
                                console.log('[EARLY EXIT]');
                                if (err) throw err;
                                return result;
                            }
                        }
                        d = d.parent;
                    }
                }
            }
        }

        let binding: Binding | void;
        switch (type) {
            case 'type': {
                const typeBinding: TypeBinding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => typeUpdateFunction(descriptor),
                };
                binding = typeBinding;
                break;
            }

            case 'component': {
                const componentBinding: ComponentBinding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => componentUpdateFunction(descriptor),
                };
                binding = componentBinding;
                break;
            }

            case 'attributes': {
                const attributesBinding: AttributesBinding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => attributesUpdateFunction(descriptor),
                };
                binding = attributesBinding;
                break;
            }

            case 'attribute': {
                const attributeBinding: AttributeBinding = {
                    id: descriptor.id,
                    type: 'attribute',
                    attributeName: arg0 || '',
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => attributeUpdateFunction(descriptor, arg0 || ''),
                };
                binding = attributeBinding;
                break;
            }

            case 'children': {
                const childrenBinding: ChildrenBinding = {
                    id: descriptor.id,
                    type: 'children',
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => childrenUpdateFunction(descriptor),
                };
                binding = childrenBinding;
                break;
            }

            default:
                throw new Error(`Unknown binding type: ${type}`);
        }

        console.log('[EVAL]', 'Binding created', binding);
        assert(!!binding, 'Binding was not set');
        descriptor.bindings.push(binding);

        if (!UPDATES_STATE[type].has(symbol)) {
            UPDATES_STATE[type].set(symbol, {});
        }
        const state = UPDATES_STATE[type].get(symbol);
        if (!(key in state)) {
            state[key] = [];
        }
        state[key].push(binding);
    }

    if (err) throw err;

    return result;
}

export function render(
    component: Component,
    parent: ParentDescriptor,
    options?: { appendImmediately?: boolean },
): ComponentDescriptor {
    const descriptor: ComponentDescriptor = {
        id: generateRandomId(),
        type: 'static',
        parent,
        node: undefined,
        component: component,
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

    const appendImmediately = options && options.appendImmediately !== undefined ? options.appendImmediately : true;

    console.group('RENDER');
    console.log('rendering', component, 'in', parent);

    withErrorBoundary((descriptor) => {
        let rendered: any = undefined;

        if (typeof component === 'function') {
            console.log('its a function btw');

            // render regardless of function result
            // and before eval, because it could throw
            if (appendImmediately) {
                descriptor.markerNode = new Comment(descriptor.id);
                parent.node.appendChild(descriptor.markerNode);
            }

            descriptor.type = 'dynamic';
            const result: any = evalAndBindUpdate(descriptor, component as () => any, 'component');

            if (!isComponent(result)) {
                console.log('its not a component');
                console.groupEnd();
                rendered = undefined;
                descriptor.rendered = undefined;
                return descriptor;
            }

            if (typeof result === 'string' || (typeof result === 'object' && result.type === 'textnode')) {
                console.log('its resulted as textnode', result);
                if (typeof component === 'object') {
                    rendered = result;
                } else {
                    rendered = {
                        type: 'textnode',
                        attrs: {},
                        children: result,
                    };
                }
            } else {
                console.log('its resulted as component', result);
                rendered = {
                    type: result.type,
                    attrs: result.attrs || {},
                    children: result.children,
                };
                descriptor.lifecycleHook.onMount = result.lifecycleHook.value;
            }
        } else if (
            typeof component === 'string' ||
            (typeof component === 'object' && (component as any).type === 'textnode')
        ) {
            console.log('its a string', component);
            if (typeof component === 'object') {
                rendered = component;
            } else {
                rendered = {
                    type: 'textnode',
                    attrs: {},
                    children: component,
                } as TextComponent;
            }
        } else {
            rendered = {
                type: component.type,
                attrs: component.attrs || {},
                children: component.children,
            };
            descriptor.lifecycleHook.onMount = component.lifecycleHook.value;
            console.log('component rendered', rendered);
        }

        if (typeof rendered.type === 'function') {
            console.log('eval type');
            rendered.type = evalAndBindUpdate(descriptor, rendered.type, 'type');
        }
        if (typeof rendered.attrs === 'function') {
            console.log('eval attrs');
            rendered.attrs = evalAndBindUpdate(descriptor, rendered.attrs, 'attributes') || {};
        }
        if (typeof rendered.children === 'function') {
            console.log('eval children');
            rendered.children = evalAndBindUpdate(descriptor, rendered.children, 'children') || [];
        }

        // attrs
        // copy object, otherwise changes affect component
        rendered.attrs = { ...rendered.attrs };

        for (const attr in rendered.attrs) {
            if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
                rendered.attrs[attr] = evalAndBindUpdate(descriptor, rendered.attrs[attr], 'attribute', attr);
            }
        }

        assert(typeof rendered.type !== 'function', 'Cannot proceed with function type');
        assert(!!rendered.type, 'Cannot render nullish element');
        assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes');
        assert(typeof rendered.children !== 'function', 'Cannot proceed with function children');
        if (rendered.attrs) {
            assert(
                Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'),
            );
        }

        descriptor.rendered = rendered as StaticComponent;
        descriptor.node = createElement(descriptor.rendered);

        if (descriptor.rendered.type !== 'textnode') {
            if (typeof descriptor.rendered.children === 'string') {
                descriptor.rendered.children = [descriptor.rendered.children];
            }
            console.log('rendering children', descriptor.rendered.children);
            assert(
                Array.isArray(descriptor.rendered.children),
                `Children of ${descriptor.rendered.type} should be an array`,
            );
            for (const child of descriptor.rendered.children) {
                descriptor.children.push(render(child, descriptor as ParentDescriptor));
            }
        }

        if (appendImmediately) {
            if (descriptor.type === 'dynamic') parent.node.insertBefore(descriptor.node, descriptor.markerNode);
            else parent.node.appendChild(descriptor.node);

            if (typeof descriptor.lifecycleHook.onMount === 'function') {
                const result = descriptor.lifecycleHook.onMount();
                if (typeof result === 'function') descriptor.lifecycleHook.onUnmount = result;
            }
        }
    })(descriptor);

    console.groupEnd();
    return descriptor;
}
