import type { AttrValue, ComponentDescriptor, Ref, ResolvedSpec, TextSpec } from '../types';
import * as debug from '../debug';

export function isTextComponent(spec: ResolvedSpec): spec is TextSpec {
    return spec.type === 'textnode';
}

/** Falsy results of dynamic components render nothing */
export function isComponent<T>(value: T): value is Exclude<T, false | null | undefined | 0 | ''> {
    return Boolean(value);
}

export function setOrUpdateAttribute(
    node: HTMLElement | Text,
    attribute: string,
    value: AttrValue,
    prevValue: AttrValue,
) {
    if (node instanceof Text) return;

    // TODO: check if rerender or not
    if (attribute === 'key') return;
    // special attribute
    if (attribute === 'ref') {
        if (prevValue && value) {
            // ref update. set the new ref value and erase previous one
            (value as Ref).ref = (prevValue as Ref).ref;
            (prevValue as Ref).ref = undefined;
        }
        return;
    }

    if (attribute.startsWith('on')) {
        const eventName = attribute.slice(2) as keyof HTMLElementEventMap;
        if (prevValue && typeof prevValue === 'function') {
            node.removeEventListener(eventName, prevValue);
        }
        if (value) {
            if (typeof value === 'function') node.addEventListener(eventName, value);
            else node.setAttribute(attribute, String(value));
        }
        return;
    }

    if (typeof value === 'boolean') {
        Reflect.set(node, attribute, value);
        return;
    }

    if (attribute === 'value') {
        (node as HTMLInputElement | HTMLTextAreaElement).value = value ? String(value) : '';
        return;
    }

    if (attribute === 'style' && typeof value === 'object') {
        // `style = null` clears inline styles (assigned through the setter)
        Reflect.set(node, 'style', null);
        Object.assign(node.style, value);
        return;
    }

    if (typeof value !== 'undefined' && value !== null) node.setAttribute(attribute, String(value));
    else node.removeAttribute(attribute);
}

export function createElement(component: TextSpec): Text;
export function createElement(component: ResolvedSpec): Text | HTMLElement;
export function createElement(component: ResolvedSpec): Text | HTMLElement {
    const refObj = component?.attrs?.ref as Ref | undefined;
    debug.log('refObj', refObj);

    if (isTextComponent(component)) {
        const textNode = document.createTextNode(component.children);
        if (refObj) refObj.ref = textNode;
        return textNode;
    }

    const node = document.createElement(component.type);
    if (refObj) refObj.ref = node;

    for (const attr in component.attrs || {}) {
        setOrUpdateAttribute(node, attr, component.attrs?.[attr], undefined);
    }

    return node;
}

/** DOM element of a descriptor that has children (a parent is always an element, never a text) */
export function elementOf(descriptor: ComponentDescriptor): HTMLElement {
    return descriptor.node as HTMLElement;
}
