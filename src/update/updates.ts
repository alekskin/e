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

export const componentUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    console.group('[UPDATE] component');
    console.info('descriptor', descriptor);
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
                console.log('update text');
                // update only text
                (descriptor.rendered as TextComponent).children = rendered;
                (descriptor.node as Text).data = rendered;
                return;
            } else {
                console.log('render text instead of a component');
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
                console.log('Change from component to text');
            } else {
                console.log('Update component');
            }
            // TODO: optimize:
            // do comparisons and make an update, ...or maybe not?
            unbindAndDelete(descriptor, { deleteMarker: false });
            renderAndBindConditional(descriptor, rendered as DefinedComponent);
        }
        console.groupEnd();
        return;
    }

    // appeared
    if (rendered && !descriptor.rendered) {
        console.log('Component appeared', 'rendered:', { ...descriptor.rendered });
        renderAndBindConditional(descriptor, rendered as DefinedComponent);
        console.groupEnd();
        return;
    }

    // disappeared
    if (!rendered && descriptor.rendered) {
        console.log('Component removed');
        unbindAndDelete(descriptor, { deleteMarker: false });
        console.groupEnd();
        return;
    }

    console.groupEnd();
    // here component remains non-rendered
});

export const typeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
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

    const newElem = createElement({ type: newType, attrs, children: undefined });
    const prevElem = descriptor.node;
    (newElem as HTMLElement).replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    descriptor.parent.node.replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    descriptor.children.forEach((d) => (d.parent.node = newElem));
    console.log('Type updated');
    console.groupEnd();
});

export const attributesUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    console.log('[UPDATE] Attributes', descriptor);

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    const component = typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;

    if (!component) {
        console.log('No component');
        console.groupEnd();
        return;
    }
    assert(typeof component === 'object', 'Cannot update attributes on a text component');
    assert(typeof component.attrs === 'function', 'Cannot perform attributes updates for static attrs');

    // TODO: check whether it should be silent return or assertion failure
    if (!descriptor.rendered) {
        console.log('Nothing rendered');
        console.groupEnd();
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
            console.log('Update attribute', attr);
            setOrUpdateAttribute(descriptor.node, attr, newAttributes[attr], descriptor.rendered.attrs[attr]);
            descriptor.rendered.attrs[attr] = newAttributes[attr];
        }
    }
    console.groupEnd();
});

export const attributeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor, attribute: string) => {
    console.group('[UPDATE] Attribute', attribute, descriptor);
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
        console.log('Attribute didnt change');
        console.groupEnd();
        return;
    }
    setOrUpdateAttribute(descriptor.node, attribute, attributeValue, descriptor.rendered.attrs[attribute]);
    descriptor.rendered.attrs[attribute] = attributeValue;
    console.log('Attribute updated');
    console.groupEnd();
});

export const childrenUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    console.group('[UPDATE] Children', descriptor);

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return;
    }

    const component = typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;

    if (!component) {
        console.log('No component');
        console.groupEnd();
        return;
    }

    if (!descriptor.rendered) {
        console.log('Nothing rendered');
        console.groupEnd();
        return;
    }

    assert(typeof component === 'object', 'Cannot update children on plain component');
    assert(typeof component.children === 'function', 'Cannot update static children list');

    let newChildren = component.children();
    if (typeof newChildren === 'string') newChildren = [newChildren];
    if (!newChildren) newChildren = [];

    console.log('new children', newChildren);
    console.log(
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
    console.log('Children updated', prevDescriptors, newChildren);
    console.groupEnd();
});
