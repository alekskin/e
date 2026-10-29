import { E_COMPONENT_KEY } from './constants';
import { isFunction, isObject, isString } from './misc';
import './model.d.ts';

// exports
window.e = e;

type Children = ejs.Component | Array<ejs.Component>;

function e(type: ejs.ElemType): ejs.Component;
function e(type: ejs.ElemType, children: Children): ejs.Component;
function e(type: ejs.ElemType, attributes: ejs.Attributes): ejs.Component;
function e(type: ejs.ElemType, attributes: ejs.Attributes, children: Children): ejs.Component;
function e(type: ejs.ElemType, attributesOrChildren?: ejs.Attributes | Children, children?: Children): ejs.Component {
    if (attributesOrChildren === undefined) {
        return createComponentWith(type, {}, []);
    }

    if (children === undefined) {
        if (isComponent(attributesOrChildren) || isString(attributesOrChildren)) {
            return createComponentWith(type, {}, [attributesOrChildren]);
        }
        if (Array.isArray(attributesOrChildren) || isFunction(attributesOrChildren)) {
            return createComponentWith(type, {}, attributesOrChildren);
        }
        if (isObject(attributesOrChildren)) {
            return createComponentWith(type, attributesOrChildren, []);
        }
        return createComponentWith(type, {}, []);
    }

    if (Array.isArray(children) || isFunction(children)) {
        return createComponentWith(type, attributesOrChildren as ejs.Attributes, children);
    }
    return createComponentWith(type, attributesOrChildren as ejs.Attributes, [children]);
}

function createComponentWith(
    type: ejs.ElemType | 'textnode',
    attrs: ejs.Attributes,
    children: ejs.DefinedComponent['children'],
): ejs.DefinedComponent {
    const lifecycleHook: ejs.LifecycleHook = { value: undefined };
    const component: ejs.DefinedComponent = {
        lifecycleHook,
        type,
        attrs,
        children,
        with: (cb) => {
            lifecycleHook.value = cb;
            return component;
        },
    };
    Object.defineProperty(component, E_COMPONENT_KEY, {
        configurable: false,
        enumerable: false,
        value: true,
        writable: false,
    });
    return component;
}

function isComponent(x: unknown): x is ejs.DefinedComponent {
    return !!x?.[E_COMPONENT_KEY];
}
