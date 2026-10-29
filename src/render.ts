import { ERR_BOUNDARY_KEY } from './constants';
import { UPDATES_STATE } from './reactivity';
import {
    assert,
    isFunction,
    isObject,
    isString,
    hasErrorBoundary,
    generateRandomId,
    logInfo,
    logError,
    logGroup,
    logGroupEnd,
    logWarn,
    isTextComponent,
} from './misc';
import { startCapture, scheduleNextUpdate } from './scheduling';

export function renderApp(rootComponent: ejs.Component, container: HTMLElement) {
    // TODO: make in a more elegant way
    Object.defineProperty(rootComponent, ERR_BOUNDARY_KEY, {
        value: appErrorBoundary,
        enumerable: false,
        writable: false,
        configurable: false,
    });

    const descriptor: ejs.ParentDescriptor = {
        id: ROOT_DESCRIPTOR_ID,
        type: 'static',
        parent: undefined,
        node: container,
        component: undefined,
        rendered: undefined,
        children: [],
        bindings: [],
        lifecycleHook: { onMount: undefined, onUnmount: undefined },
    };

    render(rootComponent, descriptor);
}

export function render(
    component: ejs.Component,
    parent: ejs.ParentDescriptor,
    options: { appendImmediately: boolean } = { appendImmediately: true },
): ejs.ComponentDescriptor {
    const descriptor: ejs.ComponentDescriptor = {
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

    const appendImmediately = options?.appendImmediately ?? true;
    let rendered = undefined;

    if (isFunction(component)) {
        descriptor.type = 'dynamic';

        // render regardless of function result
        // and before eval, because it could throw
        if (appendImmediately) {
            descriptor.markerNode = new Comment(descriptor.id);
            parent.node.appendChild(descriptor.markerNode);
        }

        const result = evalAndBindUpdate(
            descriptor,
            /** @type {() => (vanilla.DefinedComponent | vanilla.Falsy)} */ component,
            'component',
        );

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
                /** @type {vanilla.TextComponent} */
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
    } else if (typeof component === 'string' || (typeof component === 'object' && component.type === 'textnode')) {
        console.log('its a string', component);
        if (typeof component === 'object') {
            rendered = component;
        } else {
            /** @type {vanilla.TextComponent} */
            rendered = {
                type: 'textnode',
                attrs: {},
                children: component,
            };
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
        rendered.attrs =
            evalAndBindUpdate(descriptor, /** @type {() => vanilla.AttrValue} */ rendered.attrs, 'attributes') || {};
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
            /** @type {vanilla.AttrValue} */
            rendered.attrs[attr] = evalAndBindUpdate(
                descriptor,
                /** @type {() => vanilla.AttrValue} */ rendered.attrs[attr],
                'attribute',
                attr,
            );
        }
    }

    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type');
    assert(!!rendered.type, 'Cannot render nullish element');
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes');
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children');
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'));
    }

    descriptor.rendered = /** @type {vanilla.StaticComponent} */ rendered;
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
            descriptor.children.push(render(child, /** @type {vanilla.ParentDescriptor} */ descriptor));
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

    console.groupEnd();
    return descriptor;
}

function emit(type: 'get' | 'set', symbol: Symbol, key: string) {
    if (type === 'get') {
        if (EVENTS_STATE.isCapturing) EVENTS_STATE.buffer.push({ key, symbol });
        return;
    }

    if (type === 'set') {
        const bindingsTypes: Array<ejs.Binding['type']> = [
            'component',
            'attributes',
            'attribute',
            'children',
            'computed_value',
        ];

        bindingsTypes.forEach((bType) => {
            const propertyBindings = UPDATES_STATE[bType].get(symbol)?.[key];
            if (!propertyBindings) return;
            propertyBindings.forEach((binding) => {
                scheduleNextUpdate(binding);
            });
        });
        console.groupEnd();
    }
}

function evalAndBindUpdate<T>(
    descriptor: ejs.ComponentDescriptor,
    update: () => T,
    type: ejs.Binding['type'],
    arg0?: string,
): T {
    logInfo('[EVAL]', descriptor, type);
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

    // FIXME: This approach creates a lot of unnecessary bindings, when 'children' is statically rendered
    // which means on every 'EVAL' call, every child property call is also bond to 'children' update

    //
    for (const { key, symbol } of buffer) {
        // TODO: optimize deduplication
        const propertyBindings = UPDATES_STATE[type].get(symbol)?.[key];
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
                continue;
            }

            if (type === 'component') {
                // check if parent already bond to the same component update
                // which makes child binding useless, and harmfull (memory leaks occur)
                let d = descriptor;
                if (!d) logWarn('[NOT FOUND] descriptor is undefined');
                const propertyBindingsById = new Map(propertyBindings.map((b) => [b.id, b]));
                while (d && d.id !== ROOT_DESCRIPTOR_ID) {
                    if (propertyBindingsById.has(d.id)) {
                        // parent found. end with result: throw or return result
                        if (err) throw err;
                        return result;
                    }
                    d = d.parent;
                }
            }
        }

        let binding: ejs.Binding;
        switch (type) {
            case 'component': {
                binding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => componentUpdateFunction(descriptor),
                } as ejs.ComponentBinding;
                break;
            }

            case 'attributes': {
                /** @type {vanilla.AttributesBinding} */
                const attributesBinding: vanilla.AttributesBinding = {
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
                /** @type {vanilla.AttributeBinding} */
                const attributeBinding: vanilla.AttributeBinding = {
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
                /** @type {vanilla.ChildrenBinding} */
                const childrenBinding: vanilla.ChildrenBinding = {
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

function componentUpdateFunction(descriptor: ejs.ComponentDescriptor) {
    assert(isFunction(descriptor.component === 'function'), 'Cannot perform update on non-function-component');
    if (!isFunction(descriptor.component === 'function')) return;

    const rendered = evalAndBindUpdate(
        descriptor,
        descriptor.component as () => vanilla.DefinedComponent | vanilla.Falsy,
        'component',
    );

    // component remains, check if it changed
    if (rendered && descriptor.rendered) {
        const isStr = isString(rendered);
        const wasStr = isString(descriptor.rendered);

        switch (true) {
            case isStr && isTextComponent(descriptor.rendered): {
                assert(descriptor.node instanceof Text, 'Text node is expected');
                // update only text
                descriptor.rendered.children = rendered;
                descriptor.node.data = rendered;
            }

            case isStr: {
                // render text instead of a component
                const textNode = new Text(rendered);
                descriptor.parent.node.replaceChild(textNode, descriptor.node);
                descriptor.node = textNode;
                descriptor.rendered = {
                    type: 'textnode',
                    attrs: {},
                    children: rendered,
                } as ejs.TextComponent;
            }

            // TODO: optimize:
            // do comparisons and make an update, ...or maybe not?
            case wasStr:
            case !wasStr: {
                unbindAndDelete(descriptor, { deleteMarker: false });
                renderAndBindConditional(descriptor, rendered);
            }
        }
        return;
    }

    // appeared
    if (rendered && !descriptor.rendered) {
        renderAndBindConditional(descriptor, rendered);
        return;
    }

    // disappeared
    if (!rendered && descriptor.rendered) {
        unbindAndDelete(descriptor, { deleteMarker: false });
        return;
    }

    logWarn('Unexpected component update state');
    assert(false, 'Unexpected component update state');
}

/** @param {vanilla.ComponentDescriptor} descriptor */
const typeUpdateFunction = withErrorBoundary((descriptor) => {
    console.group('[UPDATE] Type');
    assert(descriptor.rendered, 'Cannot update type on falsy element');

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    const component = typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;

    assert(Boolean(component), 'Cannot perform type update on falsy component');
    assert(typeof component === 'object', 'Cannot perform type update on text node');
    assert(typeof component.type === 'function', 'Cannot update type with a static descriptor');

    const newType = component.type();

    // type didn't change, no update needed
    if (newType === descriptor.rendered.type) {
        console.log('Type didnt change');
        console.groupEnd();
        return;
    }

    // TODO: separate rendering
    // Or better consider NOT evaluating attributes but rather take them from descriptor
    // if ther were updated, that updated would be registered and eventually taken care of
    const attributesRaw = typeof component.attrs === 'function' ? component.attrs() : component.attrs;
    const attrs = { ...(attributesRaw || {}) };
    for (const attr in attrs) {
        if (typeof attrs[attr] === 'function' && !attr.startsWith('on')) {
            attrs[attr] = attrs[attr].call(attrs[attr]);
        }
    }

    const newElem = createElement({ type: newType, attrs });
    const prevElem = descriptor.node;
    newElem.replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    descriptor.parent.node.replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    descriptor.children.forEach((d) => (d.parent.node = newElem));
    console.log('Type updated');
    console.groupEnd();
});

function renderAndBindConditional<T extends ejs.ComponentDescriptor>(
    descriptor: T,
    r: ejs.DefinedComponent | string,
): T {
    let rendered: ejs.TextComponent | ejs.StaticComponent = undefined;
    let type: ejs.ElemType = isString(r) ? 'textnode' : r.type;
    let attrs: ejs.Attributes | void;
    let children: ejs.Component | Array<ejs.Component> | (() => ejs.Component) | (() => Array<ejs.Component>);

    if (isString(r)) {
        type = 'textnode';
    } else {
        type = r.type;
        if (isFunction(r.attrs)) {
            attrs = evalAndBindUpdate(descriptor, r.attrs, 'attributes');
        } else {
            attrs = r.attrs;
        }
        if (isFunction(r.children)) {
            children = evalAndBindUpdate(descriptor, r.children, 'children');
        }
    }

    if (isString(r)) {
        rendered = {
            type: 'textnode',
            attrs: undefined,
            children: r,
        } as ejs.TextComponent;
    } else {
        rendered = {
            type: r.type,
            attrs: r.attrs,
            children: r.children,
        };
    }

    if (isFunction(rendered.attrs)) {
        rendered.attrs = evalAndBindUpdate(descriptor, rendered.attrs, 'attributes');
    }
    if (isFunction(rendered.children)) {
        rendered.children = evalAndBindUpdate(descriptor, rendered.children, 'children');
    }

    if (rendered.attrs) {
        rendered.attrs = { ...rendered.attrs };

        for (const attr in rendered.attrs) {
            if (isFunction(rendered.attrs[attr]) && !attr.startsWith('on')) {
                rendered.attrs[attr] = evalAndBindUpdate(descriptor, rendered.attrs[attr], 'attribute', attr);
            }
        }
    }

    const rendered = { type };

    assert(!isFunction(rendered.attrs), 'Cannot proceed with function attributes');
    assert(!isFunction(rendered.children), 'Cannot proceed with function children');
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || !isFunction(rendered.attrs[k])));
    }

    descriptor.rendered = /** @type {vanilla.StaticComponent} */ rendered;
    descriptor.node = createElement(descriptor.rendered);

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children];
        }
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
        for (const child of rendered.children) {
            descriptor.children.push(render(child, /** @type {vanilla.ParentDescriptor} */ descriptor));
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
