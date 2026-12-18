import type {
    AttrValue,
    ComponentDescriptor,
    DefinedComponent,
    Falsy,
    ParentDescriptor,
    TextComponent,
} from '../types';
import { assert } from '../utils';
import { createElement, isTextComponent, setOrUpdateAttribute } from '../render/dom';
import { hasParentCaughtError, recoverComponent, withErrorBoundary } from '../render/error-boundary';
import { evalAndBindUpdate, render, renderAndBindConditional, unbindAndDelete } from '../render/render';
import { childrenToKeys, updateChildrenOrder } from './reconcile';
import * as debug from '../debug';

export const componentUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] component');
    debug.info('descriptor', descriptor);
    assert(typeof descriptor.component === 'function', 'Cannot perform update on non-function-component');

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    if (hasParentCaughtError(descriptor)) return;

    const rendered: DefinedComponent | Falsy =
        typeof descriptor.component === 'function'
            ? evalAndBindUpdate(descriptor, descriptor.component as () => DefinedComponent | Falsy, 'component')
            : descriptor.component;

    // component remains, check if it changed
    if (rendered && descriptor.rendered) {
        if (typeof rendered === 'string') {
            if (isTextComponent(descriptor.rendered)) {
                debug.log('update text');
                // update only text
                (descriptor.rendered as TextComponent).children = rendered;
                (descriptor.node as Text).data = rendered;
                return;
            } else {
                debug.log('render text instead of a component');
                const textNode = new Text(rendered);
                descriptor.parent.node.replaceChild(textNode, descriptor.node);
                descriptor.node = textNode;
                descriptor.rendered = {
                    type: 'textnode',
                    attrs: {},
                    children: rendered,
                } as TextComponent;
            }
        } else {
            if (typeof descriptor.rendered === 'string') {
                // it was a component, now it's a text
                // TODO: optimize
                debug.log('Change from component to text');
            } else {
                debug.log('Update component');
            }
            // TODO: optimize:
            // do comparisons and make an update, ...or maybe not?
            unbindAndDelete(descriptor, { deleteMarker: false });
            renderAndBindConditional(descriptor, rendered as DefinedComponent);
        }
        debug.groupEnd();
        return;
    }

    // appeared
    if (rendered && !descriptor.rendered) {
        debug.log('Component appeared', 'rendered:', { ...descriptor.rendered });
        renderAndBindConditional(descriptor, rendered as DefinedComponent);
        debug.groupEnd();
        return;
    }

    // disappeared
    if (!rendered && descriptor.rendered) {
        debug.log('Component removed');
        unbindAndDelete(descriptor, { deleteMarker: false });
        debug.groupEnd();
        return;
    }

    debug.groupEnd();
    // here component remains non-rendered
});

export const typeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] Type');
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
        debug.log('Type didnt change');
        debug.groupEnd();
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

    const newElem = createElement({ type: newType, attrs, children: undefined });
    const prevElem = descriptor.node;
    (newElem as HTMLElement).replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    descriptor.parent.node.replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    descriptor.children.forEach((d) => (d.parent.node = newElem));
    debug.log('Type updated');
    debug.groupEnd();
});

export const attributesUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.log('[UPDATE] Attributes', descriptor);

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    const component = typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;

    if (!component) {
        debug.log('No component');
        debug.groupEnd();
        return;
    }
    assert(typeof component === 'object', 'Cannot update attributes on a text component');
    assert(typeof component.attrs === 'function', 'Cannot perform attributes updates for static attrs');

    // TODO: check whether it should be silent return or assertion failure
    if (!descriptor.rendered) {
        debug.log('Nothing rendered');
        debug.groupEnd();
        return;
    }

    const newAttributes: Record<string, AttrValue | (() => AttrValue)> = {};
    for (const prevAttr of Object.keys(descriptor.rendered.attrs)) {
        newAttributes[prevAttr] = undefined;
    }
    Object.assign(newAttributes, component.attrs());

    for (const attr in newAttributes) {
        if (typeof newAttributes[attr] === 'function' && !attr.startsWith('on')) {
            newAttributes[attr] = evalAndBindUpdate(
                descriptor,
                newAttributes[attr] as () => AttrValue,
                'attribute',
                attr,
            );
        }

        if (newAttributes[attr] !== descriptor.rendered.attrs[attr]) {
            debug.log('Update attribute', attr);
            setOrUpdateAttribute(descriptor.node, attr, newAttributes[attr], descriptor.rendered.attrs[attr]);
            descriptor.rendered.attrs[attr] = newAttributes[attr];
        }
    }
    debug.groupEnd();
});

export const attributeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor, attribute: string) => {
    debug.group('[UPDATE] Attribute', attribute, descriptor);
    assert(!!descriptor.rendered, 'Cannot perform attribute update on non-existent component');
    assert(descriptor.rendered.type !== 'textnode', 'Cannot update attributes on a text component');

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    const component = typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;

    assert(typeof component === 'object', 'Cannot update attributes on a plain or non-existent component');

    const attrs = typeof component.attrs === 'function' ? component.attrs() : component.attrs;

    assert(typeof attrs[attribute] === 'function', `Cannot perform static attribute "${attribute}" update`);
    const attributeValue: AttrValue = attrs[attribute]();

    // no updates
    if (attributeValue === descriptor.rendered.attrs[attribute]) {
        debug.log('Attribute didnt change');
        debug.groupEnd();
        return;
    }
    setOrUpdateAttribute(descriptor.node, attribute, attributeValue, descriptor.rendered.attrs[attribute]);
    descriptor.rendered.attrs[attribute] = attributeValue;
    debug.log('Attribute updated');
    debug.groupEnd();
});

export const childrenUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] Children', descriptor);

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    const component = typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;

    if (!component) {
        debug.log('No component');
        debug.groupEnd();
        return;
    }

    if (!descriptor.rendered) {
        debug.log('Nothing rendered');
        debug.groupEnd();
        return;
    }

    assert(typeof component === 'object', 'Cannot update children on plain component');
    assert(typeof component.children === 'function', 'Cannot update static children list');

    let newChildren = component.children();
    if (typeof newChildren === 'string') newChildren = [newChildren];
    if (!newChildren) newChildren = [];

    debug.log('new children', newChildren);
    debug.log(
        'prev children',
        descriptor.children.map((c) => c.rendered),
    );

    const prevDescriptors = descriptor.children;
    const prevDescriptorsKeys = childrenToKeys(descriptor.children.map((d) => d.component));
    const newChildrenKeys = childrenToKeys(newChildren);

    const prevDescriptorsByKey = prevDescriptors.reduce((m, d, i) => {
        const key = prevDescriptorsKeys[i];
        m.set(key, d);
        return m;
    }, new Map<string | number, ComponentDescriptor>());

    const newDescriptors = newChildren.map((nc, i) => {
        const key = newChildrenKeys[i];
        const prev = prevDescriptorsByKey.get(key);
        if (prev) return prev;
        return render(nc, descriptor as ParentDescriptor, { appendImmediately: false });
    });

    const oldOrder = prevDescriptors.map((descriptor, i) => ({ key: prevDescriptorsKeys[i], descriptor }));
    const newOrder = newDescriptors.map((descriptor, i) => ({ key: newChildrenKeys[i], descriptor }));

    updateChildrenOrder(descriptor, oldOrder, newOrder);

    descriptor.children = newDescriptors;
    debug.log('Children updated', prevDescriptors, newChildren);
    debug.groupEnd();
});
