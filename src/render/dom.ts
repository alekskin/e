import type { DefinedComponent, Falsy, Ref, StaticComponent, TextComponent } from '../types';
import * as debug from '../debug';

export function isTextComponent(component: StaticComponent | TextComponent): component is TextComponent {
    return component.type === 'textnode';
}

export function isComponent(component: DefinedComponent | Falsy): component is DefinedComponent {
    return Boolean(component);
}

export function setOrUpdateAttribute(node: HTMLElement | Text, attribute: string, value: any, prevValue: any) {
    if (node instanceof Text) return;

    // TODO: check if rerender or not
    if (attribute === 'key') return;
    // special attribute
    if (attribute === 'ref') {
        if (prevValue && value) {
            // ref update. set the new ref value and erase previous one
            (value as Ref<HTMLElement>).ref = (prevValue as Ref<HTMLElement>).ref;
            (prevValue as Ref<HTMLElement>).ref = undefined;
        }
        return;
    }

    if (attribute.startsWith('on')) {
        const eventName = attribute.slice(2) as keyof HTMLElementEventMap;
        if (prevValue && typeof prevValue === 'function') {
            node.removeEventListener(eventName, prevValue as EventListener);
        }
        if (value) {
            if (typeof value === 'function') node.addEventListener(eventName, value as EventListener);
            else node.setAttribute(attribute, value.toString());
        }
        return;
    }

    if (typeof value === 'boolean') {
        (node as any)[attribute] = Boolean(value);
        return;
    }

    if (attribute === 'value') {
        (node as HTMLInputElement | HTMLTextAreaElement).value = value ? value.toString() : '';
        return;
    }

    if (attribute === 'style' && typeof value === 'object') {
        (node as any).style = null;
        Object.assign(node.style, value);
        return;
    }

    if (typeof value !== 'undefined' && value !== null) node.setAttribute(attribute, String(value));
    else node.removeAttribute(attribute);
}

export function createElement(component: StaticComponent | TextComponent): Text | HTMLElement {
    const refObj = component?.attrs?.ref;
    debug.log('refObj', refObj);

    if (isTextComponent(component)) {
        const textNode = document.createTextNode(component.children);
        if (refObj) refObj.ref = textNode;
        return textNode;
    }

    const node = document.createElement(component.type);
    if (refObj) refObj.ref = node;

    for (const attr in component.attrs || {}) {
        setOrUpdateAttribute(node, attr, component.attrs[attr], undefined);
    }

    return node;
}
