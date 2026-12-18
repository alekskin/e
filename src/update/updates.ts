import type { AttrValue, ComponentDescriptor, DefinedComponent, Falsy, TextComponent } from '../types';
import { assert } from '../utils';
import { createElement, isTextComponent, setOrUpdateAttribute } from '../render/dom';
import { hasParentCaughtError, recoverComponent, withErrorBoundary } from '../render/error-boundary';
import { evalAndBindUpdate } from '../render/bind';
import { render, rerender } from '../render/render';
import { evaluateAttrs, isReactiveAttr, textSpec, unbound } from '../render/spec';
import { unbindAndDelete } from '../render/unmount';
import { childrenToKeys, updateChildrenOrder } from './reconcile';
import * as debug from '../debug';

/** If an error boundary is shown in place of the component, tries to render the component again */
function recoverIfFailed(descriptor: ComponentDescriptor): boolean {
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor);
        return true;
    }
    return false;
}

/** The component definition: the descriptor's component, or what its function returns now */
function currentComponent(descriptor: ComponentDescriptor) {
    return typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;
}

export const componentUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] component');
    debug.info('descriptor', descriptor);
    assert(typeof descriptor.component === 'function', 'Cannot perform update on non-function-component');

    if (recoverIfFailed(descriptor)) return;
    if (hasParentCaughtError(descriptor)) return;

    const rendered: DefinedComponent | Falsy = evalAndBindUpdate(descriptor, descriptor.component, 'component');

    if (rendered && descriptor.rendered) {
        // component remains, check if it changed
        if (typeof rendered === 'string' && isTextComponent(descriptor.rendered)) {
            // update only text
            (descriptor.rendered as TextComponent).children = rendered;
            (descriptor.node as Text).data = rendered;
            return;
        }

        if (typeof rendered === 'string') {
            // QUIRK (kept): children of the replaced element are not unbound
            const textNode = new Text(rendered);
            descriptor.parent.node.replaceChild(textNode, descriptor.node);
            descriptor.node = textNode;
            descriptor.rendered = textSpec(rendered);
        } else {
            // TODO: optimize: do comparisons and make an update, ...or maybe not?
            unbindAndDelete(descriptor, { deleteMarker: false });
            rerender(descriptor, rendered as DefinedComponent);
        }
    } else if (rendered) {
        debug.log('Component appeared');
        rerender(descriptor, rendered as DefinedComponent);
    } else if (descriptor.rendered) {
        debug.log('Component removed');
        unbindAndDelete(descriptor, { deleteMarker: false });
    }
    // otherwise component remains non-rendered

    debug.groupEnd();
});

export const typeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] Type');
    assert(descriptor.rendered, 'Cannot update type on falsy element');

    if (recoverIfFailed(descriptor)) return;

    const component = currentComponent(descriptor);
    assert(Boolean(component), 'Cannot perform type update on falsy component');
    assert(typeof component === 'object', 'Cannot perform type update on text node');
    assert(typeof component.type === 'function', 'Cannot update type with a static descriptor');

    const newType = component.type();
    if (newType === descriptor.rendered.type) {
        debug.groupEnd();
        return;
    }

    // TODO: Consider NOT evaluating attributes but rather take them from descriptor
    // if ther were updated, that updated would be registered and eventually taken care of
    const attributesRaw = typeof component.attrs === 'function' ? component.attrs() : component.attrs;
    const attrs = { ...(attributesRaw || {}) };
    evaluateAttrs(attrs, unbound);

    const newElem = createElement({ type: newType, attrs, children: undefined }) as HTMLElement;
    const prevElem = descriptor.node;
    newElem.replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    descriptor.parent.node.replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    debug.groupEnd();
});

export const attributesUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.log('[UPDATE] Attributes', descriptor);

    if (recoverIfFailed(descriptor)) return;

    const component = currentComponent(descriptor);
    if (!component) return;

    assert(typeof component === 'object', 'Cannot update attributes on a text component');
    assert(typeof component.attrs === 'function', 'Cannot perform attributes updates for static attrs');

    // TODO: check whether it should be silent return or assertion failure
    if (!descriptor.rendered) return;

    // attributes that disappeared are reset to undefined
    const newAttributes: Record<string, AttrValue | (() => AttrValue)> = {};
    for (const prevAttr of Object.keys(descriptor.rendered.attrs)) {
        newAttributes[prevAttr] = undefined;
    }
    Object.assign(newAttributes, component.attrs());

    for (const attr in newAttributes) {
        if (isReactiveAttr(attr, newAttributes[attr])) {
            newAttributes[attr] = evalAndBindUpdate(
                descriptor,
                newAttributes[attr] as () => AttrValue,
                'attribute',
                attr,
            );
        }

        if (newAttributes[attr] !== descriptor.rendered.attrs[attr]) {
            setOrUpdateAttribute(descriptor.node, attr, newAttributes[attr], descriptor.rendered.attrs[attr]);
            descriptor.rendered.attrs[attr] = newAttributes[attr];
        }
    }
});

export const attributeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor, attribute: string) => {
    debug.group('[UPDATE] Attribute', attribute, descriptor);
    assert(!!descriptor.rendered, 'Cannot perform attribute update on non-existent component');
    assert(descriptor.rendered.type !== 'textnode', 'Cannot update attributes on a text component');

    if (recoverIfFailed(descriptor)) return;

    const component = currentComponent(descriptor);
    assert(typeof component === 'object', 'Cannot update attributes on a plain or non-existent component');

    const attrs = typeof component.attrs === 'function' ? component.attrs() : component.attrs;
    assert(typeof attrs[attribute] === 'function', `Cannot perform static attribute "${attribute}" update`);

    const attributeValue: AttrValue = attrs[attribute]();
    const prevValue = descriptor.rendered.attrs[attribute];
    if (attributeValue !== prevValue) {
        setOrUpdateAttribute(descriptor.node, attribute, attributeValue, prevValue);
        descriptor.rendered.attrs[attribute] = attributeValue;
    }
    debug.groupEnd();
});

export const childrenUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] Children', descriptor);

    if (recoverIfFailed(descriptor)) return;

    const component = currentComponent(descriptor);
    if (!component || !descriptor.rendered) {
        debug.groupEnd();
        return;
    }

    assert(typeof component === 'object', 'Cannot update children on plain component');
    assert(typeof component.children === 'function', 'Cannot update static children list');

    let newChildren = component.children();
    if (typeof newChildren === 'string') newChildren = [newChildren];
    if (!newChildren) newChildren = [];

    const prevDescriptors = descriptor.children;
    const prevKeys = childrenToKeys(prevDescriptors.map((d) => d.component));
    const newKeys = childrenToKeys(newChildren);

    // reuse descriptors with the same key, render the new ones (inserted by updateChildrenOrder)
    const prevByKey = new Map(prevDescriptors.map((d, i) => [prevKeys[i], d]));
    const newDescriptors: ComponentDescriptor[] = newChildren.map(
        (child, i) => prevByKey.get(newKeys[i]) || render(child, descriptor, { appendImmediately: false }),
    );

    updateChildrenOrder(
        descriptor,
        prevDescriptors.map((d, i) => ({ key: prevKeys[i], descriptor: d })),
        newDescriptors.map((d, i) => ({ key: newKeys[i], descriptor: d })),
    );

    descriptor.children = newDescriptors;
    debug.groupEnd();
});
