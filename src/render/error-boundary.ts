import type { ComponentDescriptor, ParentDescriptor, StaticComponent, TextComponent } from '../types';
import { ROOT_DESCRIPTOR_ID } from '../constants';
import { assert } from '../utils';
import { createElement, isComponent } from './dom';
import { render } from './render';

export function withErrorBoundary<A extends any[]>(
    fn: (d: ComponentDescriptor, ...args: A) => any,
): (d: ComponentDescriptor, ...args: A) => void {
    return function (descriptor, ...args) {
        try {
            fn(descriptor, ...args);
        } catch (err) {
            // highly likely group won't be closed otherwise
            console.groupEnd();
            console.error('error caught', err);
            console.log('Error boundary?', descriptor.renderErrorBoundary);
            if (descriptor.renderErrorBoundary) {
                descriptor.renderErrorBoundary(err);
            } else {
                throw err;
            }
        }
    };
}

export function renderErrorBoundary(descriptor: ComponentDescriptor, err: Error) {
    console.group('Render error boundary');
    console.log('descriptor', descriptor, err);
    assert(!!descriptor.errorBoundaryComponent, 'Cannot render absent error boundary');
    assert(typeof descriptor.errorBoundaryComponent === 'function', 'Cannot render absent error boundary');

    if (descriptor.parent.node.contains(descriptor.node)) {
        descriptor.parent.node.removeChild(descriptor.node);
        console.log('removing child', descriptor.parent.node, descriptor.node);
    }

    descriptor.node = undefined;
    descriptor.rendered = undefined;

    const renderResult = renderUnbindedComponent(
        descriptor.errorBoundaryComponent(err),
        descriptor.parent.node,
        descriptor.markerNode,
    );

    descriptor.rendered = { ...renderResult.rendered, errorBoundaryRendered: true };
    descriptor.node = renderResult.node;
}

const renderUnbinded = withErrorBoundary((descriptor: ComponentDescriptor, component?: any) => {
    console.group('Unbinded component', descriptor);
    if (component) descriptor.component = component;
    let rendered: any = undefined;

    if (typeof descriptor.component === 'function') {
        console.log('its a function btw');

        const result = descriptor.component();

        if (!isComponent(result)) {
            console.log('its not a component');
            console.groupEnd();
            return { rendered: undefined, node: undefined };
        }

        if (typeof result === 'string') {
            console.log('its resulted as textnode', result);
            rendered = {
                type: 'textnode',
                attrs: {},
                children: result,
            } as TextComponent;
        } else {
            console.log('its resulted as component', result);
            rendered = {
                type: result.type,
                attrs: result.attrs || {},
                children: result.children,
            };
        }
    } else if (typeof descriptor.component === 'string') {
        console.log('its a string', descriptor.component);
        rendered = {
            type: 'textnode',
            attrs: {},
            children: descriptor.component,
        } as TextComponent;
    } else {
        rendered = {
            type: descriptor.component.type,
            attrs: descriptor.component.attrs || {},
            children: descriptor.component.children,
        };
        console.log('component rendered', rendered);
    }

    if (typeof rendered.type === 'function') {
        console.log('eval type');
        rendered.type = rendered.type();
    }
    if (typeof rendered.attrs === 'function') {
        console.log('eval attrs');
        rendered.attrs = rendered.attrs();
    }
    if (typeof rendered.children === 'function') {
        console.log('eval children');
        rendered.children = rendered.children();
    }

    // attrs
    // copy object, otherwise changes affect component
    rendered.attrs = { ...rendered.attrs };

    for (const attr in rendered.attrs) {
        if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
            rendered.attrs[attr] = rendered.attrs[attr]();
        }
    }

    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type');
    assert(!!rendered.type, 'Cannot render nullish element');
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes');
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children');
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'));
    }

    const oldNode = descriptor.node;
    if (document.body.contains(oldNode)) oldNode.parentNode.removeChild(oldNode);

    descriptor.node = createElement(rendered);
    const children = [];

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children];
        }
        console.log(
            'rendering children',
            rendered.children.map((x) => x),
            descriptor.children.map((x) => x),
        );
        // >=, because during rerender, descriptor's children could be unbinded and deleted first
        // and then, during new render, error could be thrown, which will leave children size 0
        assert(rendered.children.length >= descriptor.children.length, 'Children size is different');
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
        for (let i = 0; i < rendered.children.length; i++) {
            const child = descriptor.children[i];
            if (!child) {
                render(rendered.children[i], descriptor as ParentDescriptor, {
                    appendImmediately: true,
                });
            } else {
                if (child.type === 'dynamic') {
                    delete child.markerNode;
                    child.markerNode = new Comment(child.id);
                    descriptor.node.appendChild(child.markerNode);
                }
                renderUnbinded(child, rendered.children[i]);
            }
        }
        rendered.children = children;
    }
    descriptor.rendered = rendered as TextComponent | StaticComponent;

    console.log('about to insert', descriptor.id, descriptor.node, descriptor.markerNode);
    if (descriptor.markerNode) {
        descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode);
    } else {
        descriptor.parent.node.appendChild(descriptor.node);
    }

    console.groupEnd();
});

export function recoverComponent(descriptor: ComponentDescriptor) {
    console.group('[RECOVER]', descriptor.id);
    assert(descriptor.rendered && descriptor.rendered.errorBoundaryRendered, 'Cannot recover actual component');

    // check the parent
    // if it has thrown previously, trying to recover will lead to errors
    if (hasParentCaughtError(descriptor)) return;

    if (document.body.contains(descriptor.node)) {
        console.log('Removing error boundary component');
        descriptor.node.parentNode.removeChild(descriptor.node);
    }

    descriptor.node = undefined;
    descriptor.rendered = undefined;
    renderUnbinded(descriptor);

    console.groupEnd();
}

export function hasParentCaughtError(descriptor: ComponentDescriptor): boolean {
    let cur = descriptor.parent;
    while (cur.id !== ROOT_DESCRIPTOR_ID) {
        if (cur.rendered && cur.rendered.errorBoundaryRendered) return true;
        cur = cur.parent;
    }
    return false;
}

type RenderResult = { rendered?: StaticComponent; node?: HTMLElement };

function renderUnbindedComponent(component: any, parentNode: HTMLElement, marker?: Comment | void): RenderResult {
    console.group('Unbinded component');
    let rendered: any = undefined;

    if (typeof component === 'function') {
        console.log('its a function btw');

        const result = component();

        if (!isComponent(result)) {
            console.log('its not a component');
            console.groupEnd();
            return { rendered: undefined, node: undefined };
        }

        if (typeof result === 'string') {
            console.log('its resulted as textnode', result);
            rendered = {
                type: 'textnode',
                attrs: {},
                children: result,
            } as TextComponent;
        } else {
            console.log('its resulted as component', result);
            rendered = {
                type: result.type,
                attrs: result.attrs || {},
                children: result.children,
            };
        }
    } else if (typeof component === 'string') {
        console.log('its a string', component);
        rendered = {
            type: 'textnode',
            attrs: {},
            children: component,
        } as TextComponent;
    } else {
        rendered = {
            type: component.type,
            attrs: component.attrs || {},
            children: component.children,
        };
        console.log('component rendered', rendered);
    }

    if (typeof rendered.type === 'function') {
        console.log('eval type');
        rendered.type = rendered.type();
    }
    if (typeof rendered.attrs === 'function') {
        console.log('eval attrs');
        rendered.attrs = rendered.attrs();
    }
    if (typeof rendered.children === 'function') {
        console.log('eval children');
        rendered.children = rendered.children();
    }

    // attrs
    // copy object, otherwise changes affect component
    rendered.attrs = { ...rendered.attrs };

    for (const attr in rendered.attrs) {
        if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
            rendered.attrs[attr] = rendered.attrs[attr]();
        }
    }

    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type');
    assert(!!rendered.type, 'Cannot render nullish element');
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes');
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children');
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'));
    }

    const node = createElement(rendered) as HTMLElement;
    const children = [];

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children];
        }
        console.log('rendering children', rendered.children);
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
        for (const child of rendered.children) {
            const res = renderUnbindedComponent(child, node);
            if (res.rendered) children.push(res.rendered);
        }
        rendered.children = children;
    }

    if (marker) parentNode.insertBefore(node, marker);
    else parentNode.appendChild(node);
    console.groupEnd();
    return { rendered: rendered as StaticComponent, node };
}
