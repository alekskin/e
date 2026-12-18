import type {
    AttrValue,
    Component,
    ComponentDescriptor,
    DefinedComponent,
    DynamicComponent,
    Falsy,
    ResolvedAttributes,
    ResolvedSpec,
} from '../types';
import { assert } from '../utils';
import { createElement, elementOf, isTextComponent, setOrUpdateAttribute } from '../render/dom';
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
function currentComponent(descriptor: ComponentDescriptor): DefinedComponent | string | Falsy {
    return typeof descriptor.component === 'function' ? descriptor.component() : descriptor.component;
}

/** NOTE: like before, `null` passes this check and fails right after, on property access */
function assertDefinition(component: unknown, message: string): asserts component is DefinedComponent {
    assert(typeof component === 'object', message);
}

const attrsOf = (component: DefinedComponent) =>
    typeof component.attrs === 'function' ? component.attrs() : component.attrs;

export const componentUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.group('[UPDATE] component');
    debug.info('descriptor', descriptor);
    assert(typeof descriptor.component === 'function', 'Cannot perform update on non-function-component');

    if (recoverIfFailed(descriptor)) return;
    if (hasParentCaughtError(descriptor)) return;

    const rendered = evalAndBindUpdate(descriptor, descriptor.component as DynamicComponent, 'component');

    if (rendered && descriptor.rendered) {
        // component remains, check if it changed
        if (typeof rendered === 'string' && isTextComponent(descriptor.rendered)) {
            // update only text
            descriptor.rendered.children = rendered;
            (descriptor.node as Text).data = rendered;
            return;
        }

        if (typeof rendered === 'string') {
            // QUIRK (kept): children of the replaced element are not unbound
            const textNode = new Text(rendered);
            elementOf(descriptor.parent).replaceChild(textNode, descriptor.node as Node);
            descriptor.node = textNode;
            descriptor.rendered = textSpec(rendered);
        } else {
            // TODO: optimize: do comparisons and make an update, ...or maybe not?
            unbindAndDelete(descriptor, { deleteMarker: false });
            rerender(descriptor, rendered);
        }
    } else if (rendered) {
        debug.log('Component appeared');
        rerender(descriptor, rendered);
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
    assertDefinition(component, 'Cannot perform type update on text node');
    assert(typeof component.type === 'function', 'Cannot update type with a static descriptor');

    const newType = component.type();
    if (newType === descriptor.rendered.type) {
        debug.groupEnd();
        return;
    }

    // TODO: Consider NOT evaluating attributes but rather take them from descriptor
    // if ther were updated, that updated would be registered and eventually taken care of
    const attrs: Record<string, unknown> = { ...(attrsOf(component) || {}) };
    evaluateAttrs(attrs, unbound);

    // `children` is never read for elements (left undefined, as before)
    const newSpec = { type: newType, attrs, children: undefined } as unknown as ResolvedSpec;
    const newElem = createElement(newSpec) as HTMLElement;
    const prevElem = descriptor.node as HTMLElement;
    newElem.replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    elementOf(descriptor.parent).replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    debug.groupEnd();
});

export const attributesUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor) => {
    debug.log('[UPDATE] Attributes', descriptor);

    if (recoverIfFailed(descriptor)) return;

    const component = currentComponent(descriptor);
    if (!component) return;

    assertDefinition(component, 'Cannot update attributes on a text component');
    assert(typeof component.attrs === 'function', 'Cannot perform attributes updates for static attrs');

    // TODO: check whether it should be silent return or assertion failure
    if (!descriptor.rendered) return;

    // QUIRK (kept): `attrs` is undefined when a re-rendered component had falsy attrs, which throws here
    const renderedAttrs = descriptor.rendered.attrs as ResolvedAttributes;

    // attributes that disappeared are reset to undefined
    const newAttributes: Record<string, unknown> = {};
    for (const prevAttr of Object.keys(renderedAttrs)) {
        newAttributes[prevAttr] = undefined;
    }
    Object.assign(newAttributes, component.attrs());

    for (const attr in newAttributes) {
        const value = newAttributes[attr];
        const newValue = (
            isReactiveAttr(attr, value) ? evalAndBindUpdate(descriptor, value, 'attribute', attr) : value
        ) as AttrValue;
        newAttributes[attr] = newValue;

        if (newValue !== renderedAttrs[attr]) {
            setOrUpdateAttribute(descriptor.node as HTMLElement, attr, newValue, renderedAttrs[attr]);
            renderedAttrs[attr] = newValue;
        }
    }
});

export const attributeUpdateFunction = withErrorBoundary((descriptor: ComponentDescriptor, attribute: string) => {
    debug.group('[UPDATE] Attribute', attribute, descriptor);
    assert(!!descriptor.rendered, 'Cannot perform attribute update on non-existent component');
    assert(descriptor.rendered.type !== 'textnode', 'Cannot update attributes on a text component');

    if (recoverIfFailed(descriptor)) return;

    const component = currentComponent(descriptor);
    assertDefinition(component, 'Cannot update attributes on a plain or non-existent component');

    // attribute bindings exist only for rendered attributes, so attrs are there
    const attrs = attrsOf(component) as Record<string, unknown>;
    const reactiveValue = attrs[attribute];
    assert(typeof reactiveValue === 'function', `Cannot perform static attribute "${attribute}" update`);

    const renderedAttrs = descriptor.rendered.attrs as ResolvedAttributes;
    const attributeValue = reactiveValue.call(attrs) as AttrValue;
    const prevValue = renderedAttrs[attribute];
    if (attributeValue !== prevValue) {
        setOrUpdateAttribute(descriptor.node as HTMLElement, attribute, attributeValue, prevValue);
        renderedAttrs[attribute] = attributeValue;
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

    assertDefinition(component, 'Cannot update children on plain component');
    assert(typeof component.children === 'function', 'Cannot update static children list');

    const result = component.children();
    const newChildren: Component[] = typeof result === 'string' ? [result] : result || [];

    const prevDescriptors = descriptor.children;
    const prevKeys = childrenToKeys(prevDescriptors.map((d) => d.component));
    const newKeys = childrenToKeys(newChildren);

    // reuse descriptors with the same key, render the new ones (inserted by updateChildrenOrder)
    const prevByKey = new Map(prevDescriptors.map((d, i) => [prevKeys[i], d]));
    const newDescriptors = newChildren.map(
        (child, i) => prevByKey.get(newKeys[i]) || render(child, descriptor, { appendImmediately: false }),
    );

    updateChildrenOrder(
        descriptor,
        prevDescriptors.map((d, i) => ({ key: prevKeys[i]!, descriptor: d })),
        newDescriptors.map((d, i) => ({ key: newKeys[i]!, descriptor: d })),
    );

    descriptor.children = newDescriptors;
    debug.groupEnd();
});
