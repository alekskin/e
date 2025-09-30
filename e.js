/// <reference path="./e.d.ts" />
/// <reference path="./global.d.ts" />

// TODO: remove all consoles
// TODO: remove assertions in prod release

// TODO: wrap everything to avoid global pollution
window.__APP_STATE = {
    lastSymbols: [],
    updates: {
        // TODO: use WeakMap tied to DOM nodes, so unmounting will handle unbinding automatically
        component: new Map(),
        type: new Map(),
        attributes: new Map(),
        attribute: new Map(),
        children: new Map(),

        computed_value: new Map(),
    },
}

const ROOT_DESCRIPTOR_ID = 'e:root'
const ERR_BOUNDARY_KEY = '__e_error_boundary'
const E_COMPONENT_KEY = '__is_e_component'

// consoles causing huge performance deterioration
// uncomment for memory-performance tests
// console.group = () => void 0
// console.groupEnd = () => void 0
// console.log = () => void 0
// console.info = () => void 0

/** @returns {vanilla.Component} */
function e() {
    /** @type {vanilla.LifecycleHook} */
    const lifecycleHook = { value: undefined }
    /** @type {vanilla.DefinedComponent} */
    const component = {
        lifecycleHook,
    }
    component.with = (h) => {
        lifecycleHook.value = h
        return component
    }

    Object.defineProperty(component, E_COMPONENT_KEY, {
        configurable: false,
        enumerable: false,
        value: true,
        writable: false
    })

    component.type = arguments[0]

    if (arguments.length === 1) {
        component.attrs = {}
        component.children = []
        return component
    }

    if (arguments.length === 2) {
        const secondArgumentsIsObject = typeof arguments[1] === 'object' && !Array.isArray(arguments[1])
        const isComponent = typeof arguments[1] === 'object' && !!arguments[1][E_COMPONENT_KEY]
        if (isComponent) {
            component.attrs = {}
            component.children = [arguments[1]]
        } else if (secondArgumentsIsObject) {
            component.attrs = arguments[1]
            component.children = []
        } else {
            if (!Array.isArray(arguments[1]) && typeof arguments[1] !== 'function') {
                component.children = [arguments[1]]
            }
            component.children = arguments[1]
        }
        return component
    }

    component.attrs = arguments[1]
    component.children = arguments[2]

    if (!Array.isArray(component.children) && typeof component.children !== 'function') {
        component.children = [component.children]
    }

    return component
}

/** Error boundary 
    * @param {vanilla.Component} component
    * @param {vanilla.Component} recoverComponent */
function errb(component, recoverComponent) {
    if (typeof component !== 'function') return

    Object.defineProperty(component, ERR_BOUNDARY_KEY, {
        value: recoverComponent,
        enumerable: false,
        writable: false,
        configurable: false
    })

    return component
}

/* SCHEDULER STUFF */
// INFO: This is more about rapid updates handling rather than performance thing
// User may want to update several state values at once, which would trigger updates on each of values
// It could be the case, when partial update is not what user wants
// Also, it deduplicates equal updates without user noticing any difference
const CURRENT_CYCLE = { key: Symbol(), planned: false }
/** @type {WeakMap<Symbol, Map<string, () => void>>} */
const UPDATES_MAP = new WeakMap()
UPDATES_MAP.set(CURRENT_CYCLE.key, new Map())

/** Runs every N milliseconds (depends on monitor refresh rate) */
function runUpdatesCycle() {
    const updates = [...UPDATES_MAP.get(CURRENT_CYCLE.key).values()]

    if (updates.length > 0) {
        UPDATES_MAP.delete(CURRENT_CYCLE.key)
        delete CURRENT_CYCLE.key
        CURRENT_CYCLE.key = Symbol()

        UPDATES_MAP.set(CURRENT_CYCLE.key, new Map())
        CURRENT_CYCLE.planned = false

        for (const update of updates) {
            update.call(update)
        }
    }
}

function planNextCycle() {
    if (CURRENT_CYCLE.planned) return
    CURRENT_CYCLE.planned = true
    window.requestAnimationFrame(runUpdatesCycle)
}

/** @param {vanilla.Binding} binding */
function scheduleNextUpdate(binding) {
    assert(UPDATES_MAP.has(CURRENT_CYCLE.key), 'Cannot find updates key for curreny cycle')
    const { id, symbol, key, type } = binding
    // key to deduplicate update of the same element
    // e.g. conditional component that subscribed to more than one state fields
    let updateKey = `${id}:${symbol.description}:${key}:${type}`
    if (binding.type === 'attribute') updateKey += `:${binding.attributeName}`
    UPDATES_MAP.get(CURRENT_CYCLE.key).set(updateKey, binding.updateFunction)

    planNextCycle()
}

/** @param {'get'|'set'} type
* @param {Symbol} symbol
* @param {string} [key] */
function emit(type, symbol, key) {
    console.group('[EMIT]', type, symbol, key)
    // TODO: add debounce

    if (type === 'get') {
        // FIXME: this one currently is just a buffer. Needs a proper cleanup, or another solution
        // 'cause after initial setup it keeps getting bigger while state is updated
        window.__APP_STATE.lastSymbols.push({ key, symbol })
        console.groupEnd()
        return
    }

    if (type === 'set') {
        /** @type {vanilla.Binding['type'][]} */
        const bindingsTypes = ['component', 'type', 'attributes', 'attribute', 'children', 'computed_value']

        bindingsTypes.forEach((bType) => {
            /** @type {Record<string, vanilla.Binding[]> | void} */
            const objBindings = window.__APP_STATE.updates[bType].get(symbol)
            if (objBindings) {
                console.log('obj bindings', objBindings)
                /** @type {vanilla.Binding[] | void} */
                const propertyBindings = objBindings[key]
                if (propertyBindings) {
                    console.log('prop bindings', propertyBindings)
                    propertyBindings.forEach((binding) => {
                        scheduleNextUpdate(binding)
                    })
                }
            }
        })
        console.groupEnd()
    }
}

const computedProperty = Symbol('computed')

/** @template T extends (Object | Array)
    * @param {T} obj
    * @param {Symbol} [parentSymbol]
    * @param {string} [parentKey]
    * @param {Map<string|symbol, Array<Function>>} [parentCallbacks]
    * @returns {vanilla.State<T>} */
function createState(obj, parentSymbol, parentKey, parentCallbacks) {
    assert(Boolean(obj), 'Cannot create state of nullish value')
    assert(typeof obj === 'object', 'Cannot create state of plain value. Please, use Object or Array')

    const s = parentSymbol || Symbol(generateRandomId())

    /** @type {Map<string|symbol, Array<Function>>} */
    const callbacks = parentCallbacks || new Map()
    const notifyUpdate = (key, symbol, value) => {
        emit('set', symbol, /** @type {string} */(key))
        if (callbacks.has(key)) {
            callbacks.get(key).forEach((cb) => cb(value))
        }
    }

    if (Array.isArray(obj)) {
        const wrappedArr = new ArrayWithNotify(obj.map((item) => {
            if (typeof item === 'object') {
                return createState(item)
            }
            return item
        }), (newValue) => notifyUpdate(parentKey, parentSymbol, newValue))

        return /** @type {vanilla.State<T>} */(wrappedArr)
    }

    /** @type {ProxyHandler<Object>} */
    const handler = {
        /** @returns {boolean} */
        set(target, p, newValue, receiver) {
            if (Reflect.get(target, p, receiver) == newValue) return true

            const result = Reflect.set(
                target,
                p,
                // bind only new arrays
                Array.isArray(newValue)
                    ? createState(newValue, s, /** @type {string} */(p), callbacks)
                    : newValue,
                receiver
            )

            notifyUpdate(p, s, newValue)

            return result
        },

        get(target, p, receiver) {
            if (p !== 'onUpdate') emit('get', s, /** @type {string} */(p))
            return Reflect.get(target, p, receiver)
        }
    }

    /** @type {vanilla.State<T>} */
    const state = {}
    for (const v in obj) {
        assert(v !== 'onUpdate', '`onUpdate` is a reserved key')
        if (Array.isArray(obj[v])) {
            state[v] = createState(obj[v], s, v, callbacks)
        } else if (typeof obj[v] === 'object' && Boolean(obj[v])) {
            state[v] = createState(obj[v])
        } else {
            state[v] = obj[v]
        }
    }

    state.onUpdate = function(field, cb) {
        if (!callbacks.has(field)) {
            callbacks.set(field, [])
        }
        callbacks.get(field).push(cb)
    }


    /** @type {vanilla.State<T>} */
    const stateProxy = new Proxy(state, handler)
    stateProxy.__originalObject = obj

    return /** @type {T} */ (stateProxy)
}

/** @template T
    * @param {() => T} fn
    * @returns {vanilla.Computed<T>} */
function c(fn) {
    window.__APP_STATE.lastSymbols.length = 0
    const value = fn()
    const container = createState({ value })
    window.__APP_STATE.lastSymbols.forEach(({ key, symbol }) => {
        if (!window.__APP_STATE.updates.computed_value.has(symbol)) {
            window.__APP_STATE.updates.computed_value.set(symbol, {})
        }
        const state = window.__APP_STATE.updates.computed_value.get(symbol)
        if (!(key in state)) {
            state[key] = []
        }

        /** @type {vanilla.ComputedValueBinding} */
        const valueBinding = {
            id: generateRandomId(),
            type: 'computed_value',
            key,
            symbol,
            updateFunction: () => {
                console.log('update computed')
                container.value = fn()
            }
        }

        state[key].push(valueBinding)
    })

    return container
}

/** Holds the reference to a DOM element of a component
    * If element is not rendered, value is undefined
    * @returns {vanilla.Ref<HTMLElement>} */
function r() {
    return { ref: undefined }
}

/** @param {vanilla.StaticComponent | vanilla.TextComponent} component
  * @returns {component is vanilla.TextComponent} */
function isTextComponent(component) {
    return component.type === 'textnode'
}

/** @param {unknown} item
    * @returns {item is vanilla.Ref<Text|HTMLElement>}*/
function isRef(item) {
    return !!item && typeof item === 'object' && ('ref' in item)
}

/**
    * @param {string | number | boolean | void | EventListener | CSSStyleDeclaration | vanilla.Ref<HTMLElement>} value
    * @param {HTMLElement | Text} node
    * @param {string} attribute
    * @param {string | number | boolean | void | EventListener | CSSStyleDeclaration | vanilla.Ref<HTMLElement>} prevValue 
    * */
function setOrUpdateAttribute(node, attribute, value, prevValue) {
    if (node instanceof Text) return

    // TODO: check if rerender or not
    if (attribute === 'key') return
    // special attribute
    if (attribute === 'ref') {
        if (prevValue && value) {
            // ref update. set the new ref value and erase previous one
            /** @type {vanilla.Ref<HTMLElement>|undefined} */(value).ref = /** @type {vanilla.Ref<HTMLElement>|undefined} */ (prevValue).ref;
            /** @type {vanilla.Ref<HTMLElement>|undefined} */(prevValue).ref = undefined
        }
        return
    }

    if (attribute.startsWith('on')) {
        const eventName = /** @type {keyof HTMLElementEventMap} */(attribute.slice(2))
        if (prevValue && typeof prevValue === 'function') {
            node.removeEventListener(eventName, /** @type {EventListener} */(prevValue))
        }
        if (value) {
            if (typeof value === 'function') node.addEventListener(eventName, /** @type {EventListener} */(value))
            else node.setAttribute(attribute, value.toString())
        }
        return
    }

    if (typeof value === 'boolean') {
        /** @type {HTMLInputElement} */ (node)[attribute] = Boolean(value);
        return
    }

    if (attribute === 'value') {
        /** @type {HTMLInputElement | HTMLTextAreaElement} */ (node).value = value ? value.toString() : ''
        return
    }

    if (attribute === 'style' && typeof value === 'object') {
        node.style = null
        Object.assign(node.style, value)
        return
    }

    if (typeof value !== 'undefined' && value !== null) node.setAttribute(attribute, String(value))
    else node.removeAttribute(attribute)
}

/** @param {vanilla.StaticComponent} component
  * @returns {Text | HTMLElement} */
function createElement(component) {
    const refObj = component?.attrs?.ref
    console.log('refObj', refObj)

    if (isTextComponent(component)) {
        const textNode = document.createTextNode(component.children)
        if (refObj) refObj.ref = textNode
        return textNode
    }

    const node = document.createElement(component.type)
    if (refObj) refObj.ref = node

    for (const attr in (component.attrs || {})) {
        setOrUpdateAttribute(node, attr, component.attrs[attr], undefined)
    }

    return node;
}

/** @param {(d: vanilla.ComponentDescriptor, ...args: any[]) => void} fn
    * @returns {(d: vanilla.ComponentDescriptor, ...args: any[]) => void} */
function withErrorBoundary(fn) {
    return function(descriptor, ...args) {
        try {
            fn(descriptor, ...args)
        } catch (err) {
            // highly likely group won't be closed otherwise
            console.groupEnd()
            console.error("error caught", err)
            console.log("Error boundary?", descriptor.renderErrorBoundary)
            if (descriptor.renderErrorBoundary) {
                descriptor.renderErrorBoundary(err)
            } else {
                throw err
            }
        }
    }
}

/** @param {vanilla.ComponentDescriptor} descriptor */
const componentUpdateFunction = withErrorBoundary((descriptor) => {
    console.group('[UPDATE] component')
    console.info('descriptor', descriptor)
    assert(typeof descriptor.component === 'function', 'Cannot perform update on non-function-component')

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor)
        return
    }

    let cur = descriptor.parent
    while (cur.id !== ROOT_DESCRIPTOR_ID) {
        // return early if parent element has thrown
        if (cur.rendered && cur.rendered.errorBoundaryRendered) return
        cur = cur.parent
    }

    /** @type {vanilla.DefinedComponent | vanilla.Falsy} */
    const rendered = typeof descriptor.component === 'function'
        ? evalAndBindUpdate(descriptor, /** @type {() => (vanilla.DefinedComponent | vanilla.Falsy)} */(descriptor.component), 'component')
        : descriptor.component

    // component remains, check if it changed
    if (rendered && descriptor.rendered) {
        if (typeof rendered === 'string') {
            if (isTextComponent(descriptor.rendered)) {
                console.log('update text');
                // update only text
                /** @type {vanilla.TextComponent} */(descriptor.rendered).children = rendered;
                /** @type {Text} */(descriptor.node).data = rendered
                return
            } else {
                console.log('render text instead of a component');
                // render text instead of a component
                // unbindAndDelete(descriptor)
                const textNode = new Text(rendered)
                descriptor.parent.node.replaceChild(textNode, descriptor.node)
                descriptor.node = textNode
                /** @type {vanilla.TextComponent} */
                descriptor.rendered = {
                    type: 'textnode',
                    attrs: {},
                    children: rendered
                }
            }
        } else {
            if (typeof descriptor.rendered === 'string') {
                // it was a component, now it's a text
                // TODO: optimize
                console.log('Change from component to text');
            } else {
                // it was text, but now it's not
                console.log('Update component');
            }
            // TODO: optimize:
            // do comparisons and make an update, ...or maybe not?
            unbindAndDelete(descriptor, { deleteMarker: false })
            renderAndBindConditional(descriptor, rendered)
        }
        console.groupEnd()
        return
    }

    // appeared
    if (rendered && !descriptor.rendered) {
        console.log('Component appeared', 'rendered:', { ...descriptor.rendered });
        renderAndBindConditional(descriptor, rendered)
        console.groupEnd()
        return
    }

    // disappeared
    if (!rendered && descriptor.rendered) {
        console.log('Component removed');
        unbindAndDelete(descriptor, { deleteMarker: false })
        console.groupEnd()
        return
    }

    console.groupEnd()
    // here component remains non-rendered
})

/** @param {vanilla.ComponentDescriptor} descriptor */
const typeUpdateFunction = withErrorBoundary((descriptor) => {
    console.group('[UPDATE] Type')
    assert(descriptor.rendered, "Cannot update type on falsy element")

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor)
        return
    }

    const component = typeof descriptor.component === 'function'
        ? descriptor.component()
        : descriptor.component

    assert(Boolean(component), 'Cannot perform type update on falsy component')
    assert(typeof component === 'object', 'Cannot perform type update on text node')
    assert(typeof component.type === 'function', 'Cannot update type with a static descriptor')

    const newType = component.type()

    // type didn't change, no update needed
    if (newType === descriptor.rendered.type) {
        console.log('Type didnt change')
        console.groupEnd()
        return
    }

    // TODO: separate rendering
    const attributesRaw = typeof component.attrs === 'function'
        ? component.attrs()
        : component.attrs
    const attrs = { ...(attributesRaw || {}) }
    for (const attr in attrs) {
        if (typeof attrs[attr] === 'function' && !attr.startsWith('on')) {
            attrs[attr] = attrs[attr].call(attrs[attr])
        }
    }

    const newElem = createElement({ type: newType, attrs })
    const prevElem = descriptor.node
    newElem.replaceChildren(...prevElem.childNodes)
    descriptor.rendered.type = newType
    descriptor.parent.node.replaceChild(newElem, prevElem)
    descriptor.node = newElem
    descriptor.children.forEach((d) => d.parent.node = newElem)
    console.log('Type updated')
    console.groupEnd()
})

/** @param {vanilla.ComponentDescriptor} descriptor
    * @param {Object} [options]
    * @param {boolean} [options.deleteMarker]
    * @param {boolean} [options.deleteComponentBinding]
    * */
function unbindAndDelete(descriptor, options) {
    console.log('Unbind and delete', descriptor, descriptor.parent)

    descriptor.bindings.forEach((binding) => {
        if (!options.deleteComponentBinding && binding.type === 'component') return

        const stateUpdatesMap = window.__APP_STATE.updates[binding.type].get(binding.symbol)
        if (!stateUpdatesMap) return

        const propertyBindings = stateUpdatesMap[binding.key]
        if (!propertyBindings) return

        stateUpdatesMap[binding.key] = propertyBindings.filter((b) => b.id !== binding.id)
    })

    descriptor.bindings = descriptor.bindings.filter((b) => !options.deleteComponentBinding && b.type === 'component')

    if (options?.deleteMarker && descriptor.markerNode) {
        descriptor.parent.node.removeChild(descriptor.markerNode)
        delete descriptor.markerNode
    }

    // TODO: optimize
    for (const child of descriptor.children) {
        unbindAndDelete(child, { deleteMarker: true, deleteComponentBinding: true })
    }

    descriptor.children = []
    if (descriptor.parent.node.contains(descriptor.node)) {
        descriptor.parent.node.removeChild(descriptor.node)
    }


    if (descriptor.rendered && !isTextComponent(descriptor.rendered) && descriptor.rendered.attrs?.ref) descriptor.rendered.attrs.ref.ref = undefined
    descriptor.node = undefined
    descriptor.rendered = undefined

    if (typeof descriptor.lifecycleHook.onUnmount === 'function') {
        descriptor.lifecycleHook.onUnmount()
    }
}


/** @param {vanilla.ComponentDescriptor} descriptor */
const attributesUpdateFunction = withErrorBoundary((descriptor) => {
    console.log('[UPDATE] Attributes', descriptor)

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor)
        return
    }

    const component = typeof descriptor.component === 'function'
        ? descriptor.component()
        : descriptor.component

    if (!component) {
        console.log('No component')
        console.groupEnd()
        return
    }
    assert(typeof component === 'object', 'Cannot update attributes on a text component')
    assert(typeof component.attrs === 'function', 'Cannot perform attributes updates for static attrs')

    // TODO: check whether it should be silent return or assertion failure
    if (!descriptor.rendered) {
        console.log('Nothing rendered')
        console.groupEnd()
        return
    }

    /** @type {Record<string, (vanilla.AttrValue|(() => vanilla.AttrValue))>} */
    const newAttributes = {}
    for (const prevAttr of Object.keys(descriptor.rendered.attrs)) {
        newAttributes[prevAttr] = undefined
    }
    Object.assign(newAttributes, component.attrs())

    // assert(!!descriptor.rendered, 'Cannot update attributes on empty component')

    for (const attr in newAttributes) {
        if (typeof newAttributes[attr] === 'function' && !attr.startsWith('on')) {
            /** @type {vanilla.AttrValue} */
            newAttributes[attr] = evalAndBindUpdate(
                descriptor,
                /** @type {() => vanilla.AttrValue} */(newAttributes[attr]),
                'attribute',
                attr
            )
        }

        if (newAttributes[attr] !== descriptor.rendered.attrs[attr]) {
            console.log('Update attribute', attr)
            setOrUpdateAttribute(descriptor.node, attr, newAttributes[attr], descriptor.rendered.attrs[attr])
            descriptor.rendered.attrs[attr] = newAttributes[attr]
        }
    }
    console.groupEnd()
})

/** @param {vanilla.ComponentDescriptor} descriptor
    * @param {string} attribute */
const attributeUpdateFunction = withErrorBoundary((descriptor, attribute) => {
    console.group('[UPDATE] Attribute', attribute, descriptor)
    // assert(typeof descriptor.component !== 'function', 'Cannot update attributes on dynamic component')
    assert(!!descriptor.rendered, 'Cannot perform attribute update on non-existent component')
    assert(descriptor.rendered.type !== 'textnode', 'Cannot update attributes on a text component')

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor)
        return
    }

    const component = typeof descriptor.component === 'function'
        ? descriptor.component()
        : descriptor.component

    assert(typeof component === 'object', 'Cannot update attributes on a plain or non-existent component')

    const attrs = typeof component.attrs === 'function'
        ? component.attrs()
        : component.attrs

    assert(typeof attrs[attribute] === 'function', `Cannot perform static attribute "${attribute}" update`)
    /** @type {vanilla.AttrValue} */
    const attributeValue = attrs[attribute]()

    // no updates
    if (attributeValue === descriptor.rendered.attrs[attribute]) {
        console.log('Attribute didnt change')
        console.groupEnd()
        return
    }
    setOrUpdateAttribute(descriptor.node, attribute, attributeValue, descriptor.rendered.attrs[attribute])
    descriptor.rendered.attrs[attribute] = attributeValue
    console.log('Attribute updated')
    console.groupEnd()
})

/** @param {vanilla.ComponentDescriptor} descriptor */
const childrenUpdateFunction = withErrorBoundary((descriptor) => {
    console.group('[UPDATE] Children', descriptor)

    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
        recoverComponent(descriptor)
        return
    }

    const component = typeof descriptor.component === 'function'
        ? descriptor.component()
        : descriptor.component

    if (!component) {
        console.log('No component')
        console.groupEnd()
        return
    }

    if (!descriptor.rendered) {
        console.log('Nothing rendered')
        console.groupEnd()
        return
    }

    assert(typeof component === 'object', 'Cannot update children on plain component')
    assert(typeof component.children === 'function', 'Cannot update static children list')

    let newChildren = component.children()
    if (typeof newChildren === 'string') newChildren = [newChildren]
    if (!newChildren) newChildren = []

    console.log('new children', newChildren)
    console.log('prev children', descriptor.children.map((c) => c.rendered))

    const prevDescriptors = descriptor.children
    const prevDescriptorsKeys = childrenToKeys(descriptor.children.map(d => d.component))
    const newChildrenKeys = childrenToKeys(newChildren)

    const prevDescriptorsByKey = prevDescriptors.reduce((m, d, i) => {
        const key = prevDescriptorsKeys[i]
        m.set(key, d)
        return m
    }, /** @type {Map<string, vanilla.ComponentDescriptor>} */(new Map()))

    const newDescriptors = newChildren.map((nc, i) => {
        const key = newChildrenKeys[i]
        const prev = prevDescriptorsByKey.get(key)
        if (prev) return prev
        return render(nc, /** @type {vanilla.ParentDescriptor} */(descriptor), { appendImmediately: false })
    })

    const oldOrder = prevDescriptors.map((descriptor, i) => ({ key: prevDescriptorsKeys[i], descriptor }))
    const newOrder = newDescriptors.map((descriptor, i) => ({ key: newChildrenKeys[i], descriptor }))

    updateChildrenOrder(descriptor, oldOrder, newOrder)

    descriptor.children = newDescriptors;
    console.log('Children updated', prevDescriptors, newChildren)
    console.groupEnd()
})

/** @param {Array<vanilla.Component>} children
    * @returns {Array<string|number>}*/
function childrenToKeys(children) {
    const keysTracker = new Map()
    const keys = []
    for (let i = 0; i < children.length; i++) {
        const key = getKeyFromAttributes(children[i])
        if (!keysTracker.has(key)) keysTracker.set(key, 1)
        const currentCount = keysTracker.get(key)
        keys.push(`${key}::${currentCount}`)
        keysTracker.set(key, currentCount + 1)
    }
    return keys
}

const DEFAULT_KEY = 'e:key'
/** @param {vanilla.Component | vanilla.TextComponent | vanilla.StaticComponent | void} comp
    * @returns {string | number} */
function getKeyFromAttributes(comp) {
    const component = typeof comp === 'function'
        ? comp()
        : comp


    if (!component) return DEFAULT_KEY
    if (typeof component === 'string') return component || DEFAULT_KEY
    if (typeof component === 'object' && component.type === 'textnode') {
        const children = typeof component.children === 'function'
            ? component.children()
            : component.children

        return /** @type {string} */(children) || DEFAULT_KEY
    }

    let attrs;
    attrs = typeof component === 'object' ? component.attrs : {}
    if (typeof attrs === 'function') attrs = attrs()

    let key = undefined
    if (attrs && (typeof attrs.key !== 'undefined')) key = attrs.key
    if (typeof key === 'function') key = key()
    return key || DEFAULT_KEY
}

/** @param {vanilla.ComponentDescriptor} descriptor
    * @param {vanilla.DefinedComponent | string} r */
function renderAndBindConditional(descriptor, r) {
    let rendered = undefined

    if (typeof r === 'string') {
        rendered = {
            type: 'textnode',
            attrs: undefined,
            children: r
        }
    } else {
        rendered = {
            type: r.type,
            attrs: r.attrs,
            children: r.children
        }
        if (!descriptor.lifecycleHook.onMount) {
            descriptor.lifecycleHook.onMount = r.lifecycleHook.value
        }
    }

    if (typeof rendered.type === 'function') {
        rendered.type = evalAndBindUpdate(descriptor, rendered.type, 'type')
    }
    if (typeof rendered.attrs === 'function') {
        rendered.attrs = evalAndBindUpdate(descriptor, rendered.attrs, 'attributes')
    }
    if (typeof rendered.children === 'function') {
        rendered.children = evalAndBindUpdate(descriptor, rendered.children, 'children')
    }

    // attrs
    if (rendered.attrs) {
        rendered.attrs = { ...rendered.attrs }

        for (const attr in rendered.attrs) {
            if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
                rendered.attrs[attr] = evalAndBindUpdate(
                    descriptor,
                    /** @type {() => vanilla.AttrValue} */(rendered.attrs[attr]),
                    'attribute',
                    attr
                )
            }
        }
    }


    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type')
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes')
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children')
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'))
    }

    descriptor.rendered = /** @type {vanilla.StaticComponent} */ (rendered)
    descriptor.node = createElement(descriptor.rendered)

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children]
        }
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`)
        for (const child of rendered.children) {
            descriptor.children.push(render(child, /** @type {vanilla.ParentDescriptor} */(descriptor)))
        }
    }

    assert(!!descriptor.markerNode, 'Cannot insert dynamic component without a marker')
    descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode)

    if (typeof descriptor.lifecycleHook.onMount === 'function') {
        const result = descriptor.lifecycleHook.onMount()
        if (typeof result === 'function') descriptor.lifecycleHook.onUnmount = result
    }

    return descriptor
}

/** @template T
    * @param {vanilla.ComponentDescriptor} descriptor 
    * @param {() => T} update
    * @param {vanilla.Binding['type']} type 
    * @param {string | void} arg0 
    * @returns T */
function evalAndBindUpdate(descriptor, update, type, arg0) {
    console.log('[EVAL]', descriptor, type)
    if (!descriptor) console.warn('absent descriptor', update, type, arg0)
    window.__APP_STATE.lastSymbols.length = 0

    /** @type {Error|undefined} */
    let err;
    /** @type {T} */
    let result;

    // exception could be thrown during eval,
    // but we want to register any bindings anyway
    // and throw afterwards
    try {
        result = update.call(update)
    } catch (e) {
        err = e
    }


    /// FIXME: This approach creates a lot of unnecessary bindings, when 'children' is statically rendered
    // which means on every 'EVAL' call, every child property call is also bond to 'children' update

    for (const { key, symbol } of window.__APP_STATE.lastSymbols) {
        // TODO: optimize deduplication
        const symbolBindings = window.__APP_STATE.updates[type].get(symbol)
        if (symbolBindings) {
            const propertyBindings = symbolBindings[key]
            if (propertyBindings) {
                const bindingExist = Boolean(propertyBindings.find((b) =>
                    b.id == descriptor.id
                    && b.type === type
                    && (b.type === 'attribute' ? b.attributeName === arg0 : true)
                ))
                if (bindingExist) {
                    console.log('[EVAL]', 'Binding exist', type, key)
                    continue
                }

                if (type === 'component') {
                    // TODO: optimize
                    // check if parent already bond to the same component update
                    // which makes child binding useless, and harmfull (memory leaks occur)
                    let d = descriptor
                    if (typeof d === "undefined") console.log("[NOT FOUND] descriptor is undefined")
                    while (d && d.id !== 'root') {
                        for (const binding of propertyBindings) {
                            if (binding.id === d.id) {
                                console.log('[EARLY EXIT]')
                                // window.__APP_STATE.lastSymbols.length = 0
                                if (err) throw err
                                return result
                            }
                        }
                        d = d.parent
                    }
                }
            }
        }

        /** @type {vanilla.Binding | void} */
        let binding;
        switch (type) {
            case "type": {
                /** @type {vanilla.TypeBinding} */
                const typeBinding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => typeUpdateFunction(descriptor)
                }
                binding = typeBinding
                break;
            }

            case "component": {
                /** @type {vanilla.ComponentBinding} */
                const componentBinding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => componentUpdateFunction(descriptor)
                }
                binding = componentBinding
                break;
            }

            case "attributes": {
                /** @type {vanilla.AttributesBinding} */
                const attributesBinding = {
                    id: descriptor.id,
                    type,
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => attributesUpdateFunction(descriptor)
                }
                binding = attributesBinding;
                break
            }

            case "attribute": {
                /** @type {vanilla.AttributeBinding} */
                const attributeBinding = {
                    id: descriptor.id,
                    type: 'attribute',
                    attributeName: arg0 || '',
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => attributeUpdateFunction(descriptor, arg0 || '')
                }
                binding = attributeBinding
                break
            }

            case "children": {
                /** @type {vanilla.ChildrenBinding} */
                const childrenBinding = {
                    id: descriptor.id,
                    type: 'children',
                    key,
                    symbol,
                    descriptor,
                    updateFunction: () => childrenUpdateFunction(descriptor)
                }
                binding = childrenBinding
                break
            }

            default:
                throw new Error(`Unknown binding type: ${type}`)
        }

        console.log('[EVAL]', 'Binding created', binding)
        assert(!!binding, 'Binding was not set')
        descriptor.bindings.push(binding)

        if (!window.__APP_STATE.updates[type].has(symbol)) {
            window.__APP_STATE.updates[type].set(symbol, {})
        }
        const state = window.__APP_STATE.updates[type].get(symbol)
        if (!(key in state)) {
            state[key] = []
        }
        state[key].push(binding)
    }
    window.__APP_STATE.lastSymbols.length = 0

    if (err) throw err

    return result
}

/** @param {vanilla.Component} component 
    * @param {vanilla.ParentDescriptor} parent
    * @param {Object} [options]
    * @param {boolean} [options.appendImmediately]
* @returns {vanilla.ComponentDescriptor} */
function render(component, parent, options) {
    /** @type {vanilla.ComponentDescriptor} */
    const descriptor = {
        id: generateRandomId(),
        type: 'static',
        parent,
        node: undefined,
        component: component,
        rendered: undefined,
        children: [],
        bindings: [],
        lifecycleHook: { onMount: undefined, onUnmount: undefined }
    }

    if ((typeof component === 'function' || typeof component === 'object') && ERR_BOUNDARY_KEY in component) {
        descriptor.errorBoundaryComponent = /** @type {vanilla.ErrorBoundaryComponent} */ (component[ERR_BOUNDARY_KEY])
        // WARN: timeout here to wait until item actually rendered
        // it could happen error appear BEFORE container is inserted in DOM, so parent<->child check won't work
        descriptor.renderErrorBoundary = (err) => setTimeout(() => renderErrorBoundary(descriptor, err), 1)
    } else if (parent.renderErrorBoundary) {
        descriptor.renderErrorBoundary = parent.renderErrorBoundary
    }

    const appendImmediately = options && options.appendImmediately !== undefined
        ? options.appendImmediately
        : true

    console.group('RENDER')
    console.log('rendering', component, 'in', parent)

    withErrorBoundary((descriptor) => {
        let rendered = undefined

        if (typeof component === 'function') {
            console.log('its a function btw')

            // render regardless of function result
            // and before eval, because it could throw
            if (appendImmediately) {
                descriptor.markerNode = new Comment(descriptor.id)
                parent.node.appendChild(descriptor.markerNode)
            }

            descriptor.type = 'dynamic'
            const result = evalAndBindUpdate(descriptor, /** @type {() => (vanilla.DefinedComponent | vanilla.Falsy)} */(component), 'component')

            if (!isComponent(result)) {
                console.log('its not a component')
                console.groupEnd()
                rendered = undefined
                descriptor.rendered = undefined
                return descriptor
            }

            if (typeof result === 'string' || (typeof result === 'object' && result.type === 'textnode')) {
                console.log('its resulted as textnode', result)
                if (typeof component === 'object') {
                    rendered = result
                } else {
                    /** @type {vanilla.TextComponent} */
                    rendered = {
                        type: 'textnode',
                        attrs: {},
                        children: result
                    }
                }
            } else {
                console.log('its resulted as component', result)
                rendered = {
                    type: result.type,
                    attrs: result.attrs || {},
                    children: result.children
                }
                descriptor.lifecycleHook.onMount = result.lifecycleHook.value
            }
        } else if (typeof component === 'string' || (typeof component === 'object' && component.type === 'textnode')) {
            console.log('its a string', component)
            if (typeof component === 'object') {
                rendered = component
            } else {
                /** @type {vanilla.TextComponent} */
                rendered = {
                    type: 'textnode',
                    attrs: {},
                    children: component
                }
            }
        } else {
            rendered = {
                type: component.type,
                attrs: component.attrs || {},
                children: component.children
            }
            descriptor.lifecycleHook.onMount = component.lifecycleHook.value
            console.log('component rendered', rendered)
        }

        if (typeof rendered.type === 'function') {
            console.log('eval type')
            rendered.type = evalAndBindUpdate(descriptor, rendered.type, 'type')
        }
        if (typeof rendered.attrs === 'function') {
            console.log('eval attrs')
            rendered.attrs = evalAndBindUpdate(descriptor, /** @type {() => vanilla.AttrValue} */(rendered.attrs), 'attributes') || {}
        }
        if (typeof rendered.children === 'function') {
            console.log('eval children')
            rendered.children = evalAndBindUpdate(descriptor, rendered.children, 'children') || []
        }

        // attrs
        // copy object, otherwise changes affect component
        rendered.attrs = { ...rendered.attrs }

        for (const attr in rendered.attrs) {
            if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
                /** @type {vanilla.AttrValue} */
                rendered.attrs[attr] = evalAndBindUpdate(
                    descriptor,
                /** @type {() => vanilla.AttrValue} */(rendered.attrs[attr]),
                    'attribute',
                    attr
                )
            }
        }

        assert(typeof rendered.type !== 'function', 'Cannot proceed with function type')
        assert(!!rendered.type, 'Cannot render nullish element')
        assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes')
        assert(typeof rendered.children !== 'function', 'Cannot proceed with function children')
        if (rendered.attrs) {
            assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'))
        }

        descriptor.rendered = /** @type {vanilla.StaticComponent} */ (rendered)
        descriptor.node = createElement(descriptor.rendered)

        if (descriptor.rendered.type !== 'textnode') {
            if (typeof descriptor.rendered.children === 'string') {
                descriptor.rendered.children = [descriptor.rendered.children]
            }
            console.log('rendering children', descriptor.rendered.children)
            assert(Array.isArray(descriptor.rendered.children), `Children of ${descriptor.rendered.type} should be an array`)
            for (const child of descriptor.rendered.children) {
                descriptor.children.push(render(child, /** @type {vanilla.ParentDescriptor} */(descriptor)))
            }
        }

        if (appendImmediately) {
            if (descriptor.type === 'dynamic') parent.node.insertBefore(descriptor.node, descriptor.markerNode)
            else parent.node.appendChild(descriptor.node)

            if (typeof descriptor.lifecycleHook.onMount === 'function') {
                const result = descriptor.lifecycleHook.onMount()
                if (typeof result === 'function') descriptor.lifecycleHook.onUnmount = result
            }
        }
    })(descriptor)

    console.groupEnd()
    return descriptor
}

/** @param {vanilla.ComponentDescriptor} descriptor
    * @param {Error} err */
function renderErrorBoundary(descriptor, err) {
    console.group('Render error boundary')
    console.log('descriptor', descriptor, err)
    assert(!!descriptor.errorBoundaryComponent, 'Cannot render absent error boundary')
    assert(typeof descriptor.errorBoundaryComponent === 'function', 'Cannot render absent error boundary')

    if (descriptor.parent.node.contains(descriptor.node)) {
        descriptor.parent.node.removeChild(descriptor.node)
        console.log("removing child", descriptor.parent.node, descriptor.node)
    }

    descriptor.node = undefined
    descriptor.rendered = undefined

    const renderResult = renderUnbindedComponent(descriptor.errorBoundaryComponent(err), descriptor.parent.node, descriptor.markerNode)

    descriptor.rendered = { ...renderResult.rendered, errorBoundaryRendered: true }
    descriptor.node = renderResult.node
}

// TODO: delete if not needed (not it's not used)
/** @param {vanilla.ComponentDescriptor} descriptor  */
function rerender(descriptor) {
    const component = descriptor.component
    console.group('RE-RENDER')
    console.log('rendering', component, 'in', parent)

    withErrorBoundary(() => {
        let rendered = undefined

        if (typeof component === 'function') {
            console.log('its a function btw')
            const result = evalAndBindUpdate(descriptor, /** @type {() => (vanilla.DefinedComponent | vanilla.Falsy)} */(component), 'component')

            if (!isComponent(result)) {
                console.log('its not a component')
                console.groupEnd()
                rendered = undefined
                descriptor.rendered = undefined
                return descriptor
            }

            if (typeof result === 'string') {
                console.log('its resulted as textnode', result)
                /** @type {vanilla.TextComponent} */
                rendered = {
                    type: 'textnode',
                    attrs: {},
                    children: result
                }
            } else {
                console.log('its resulted as component', result)
                rendered = {
                    type: result.type,
                    attrs: result.attrs || {},
                    children: result.children
                }
            }
        } else if (typeof component === 'string') {
            console.log('its a string', component)
            /** @type {vanilla.TextComponent} */
            rendered = {
                type: 'textnode',
                attrs: {},
                children: component
            }
        } else {
            rendered = {
                type: component.type,
                attrs: component.attrs || {},
                children: component.children
            }
            console.log('component rendered', rendered)
        }

        if (typeof rendered.type === 'function') {
            console.log('eval type')
            rendered.type = evalAndBindUpdate(descriptor, rendered.type, 'type')
        }
        if (typeof rendered.attrs === 'function') {
            console.log('eval attrs')
            rendered.attrs = evalAndBindUpdate(descriptor, /** @type {() => vanilla.AttrValue} */(rendered.attrs), 'attributes') || {}
        }
        if (typeof rendered.children === 'function') {
            console.log('eval children')
            rendered.children = evalAndBindUpdate(descriptor, rendered.children, 'children') || []
        }

        // attrs
        // copy object, otherwise changes affect component
        rendered.attrs = { ...rendered.attrs }

        for (const attr in rendered.attrs) {
            if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
                /** @type {vanilla.AttrValue} */
                rendered.attrs[attr] = evalAndBindUpdate(
                    descriptor,
                    /** @type {() => vanilla.AttrValue} */(rendered.attrs[attr]),
                    'attribute',
                    attr
                )
            }
        }

        assert(typeof rendered.type !== 'function', 'Cannot proceed with function type')
        assert(!!rendered.type, 'Cannot render nullish element')
        assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes')
        assert(typeof rendered.children !== 'function', 'Cannot proceed with function children')
        if (rendered.attrs) {
            assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'))
        }

        const oldNode = descriptor.node

        descriptor.rendered = /** @type {vanilla.StaticComponent} */ (rendered)
        descriptor.node = createElement(descriptor.rendered)

        if (descriptor.rendered.type !== 'textnode') {
            if (typeof descriptor.rendered.children === 'string') {
                descriptor.rendered.children = [descriptor.rendered.children]
            }
            console.log('rendering children', descriptor.rendered.children)
            assert(Array.isArray(descriptor.rendered.children), `Children of ${descriptor.rendered.type} should be an array`)
            // for (const child of descriptor.rendered.children) {
            //     descriptor.children.push(render(child, /** @type {vanilla.ParentDescriptor} */(descriptor)))
            // }
        }


        if (oldNode && descriptor.parent.node.contains(oldNode)) {
            descriptor.parent.node.replaceChild(descriptor.node, oldNode)
        } else if (descriptor.type === 'dynamic') {
            assert(!!descriptor.markerNode, 'Cannot insert dynamic node without marker')
        } else {
            const renderedChildren = descriptor.parent.children
                .filter((d) => d.node && descriptor.parent.node.contains(d.node))
            const nextNode = renderedChildren[renderedChildren.findIndex((d) => d.id === descriptor.id) + 1]?.node

            descriptor.parent.node.insertBefore(descriptor.node, nextNode)
        }
    })(descriptor)

    console.groupEnd()
    return descriptor
}


/** @param {vanilla.ComponentDescriptor} descriptor */
const renderUnbinded = withErrorBoundary((descriptor, component) => {
    console.group('Unbinded component', descriptor)
    if (component) descriptor.component = component
    let rendered = undefined

    if (typeof descriptor.component === 'function') {
        console.log('its a function btw')

        const result = descriptor.component()

        if (!isComponent(result)) {
            console.log('its not a component')
            console.groupEnd()
            return { rendered: undefined, node: undefined }
        }

        if (typeof result === 'string') {
            console.log('its resulted as textnode', result)
            /** @type {vanilla.TextComponent} */
            rendered = {
                type: 'textnode',
                attrs: {},
                children: result
            }
        } else {
            console.log('its resulted as component', result)
            rendered = {
                type: result.type,
                attrs: result.attrs || {},
                children: result.children
            }
        }
    } else if (typeof descriptor.component === 'string') {
        console.log('its a string', descriptor.component)
        /** @type {vanilla.TextComponent} */
        rendered = {
            type: 'textnode',
            attrs: {},
            children: descriptor.component
        }
    } else {
        rendered = {
            type: /** @type {vanilla.DefinedComponent | vanilla.StaticComponent} */ (descriptor.component).type,
            attrs: /** @type {vanilla.DefinedComponent | vanilla.StaticComponent} */ (descriptor.component).attrs || {},
            children: /** @type {vanilla.DefinedComponent | vanilla.StaticComponent} */ (descriptor.component).children
        }
        console.log('component rendered', rendered)
    }

    if (typeof rendered.type === 'function') {
        console.log('eval type')
        rendered.type = rendered.type()
    }
    if (typeof rendered.attrs === 'function') {
        console.log('eval attrs')
        rendered.attrs = rendered.attrs()
    }
    if (typeof rendered.children === 'function') {
        console.log('eval children')
        rendered.children = rendered.children()
    }

    // attrs
    // copy object, otherwise changes affect component
    rendered.attrs = { ...rendered.attrs }

    for (const attr in rendered.attrs) {
        if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
            /** @type {vanilla.AttrValue} */
            rendered.attrs[attr] = rendered.attrs[attr]()
        }
    }

    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type')
    assert(!!rendered.type, 'Cannot render nullish element')
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes')
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children')
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'))
    }

    const oldNode = descriptor.node
    if (document.body.contains(oldNode)) oldNode.parentNode.removeChild(oldNode)

    descriptor.node = createElement(rendered)
    const children = []

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children]
        }
        console.log('rendering children', rendered.children.map(x => x), descriptor.children.map(x => x))
        // >=, because during rerender, descriptor's children could be unbinded and deleted first
        // and then, during new render, error could be thrown, which will leave children size 0
        assert(rendered.children.length >= descriptor.children.length, 'Children size is different')
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`)
        for (let i = 0; i < rendered.children.length; i++) {
            const child = descriptor.children[i]
            if (!child) {
                render(rendered.children[i], /** @type {vanilla.ParentDescriptor} */(descriptor), { appendImmediately: true })
            } else {
                if (child.type === 'dynamic') {
                    delete child.markerNode
                    child.markerNode = new Comment(child.id)
                    descriptor.node.appendChild(child.markerNode)
                }
                renderUnbinded(child, rendered.children[i])
            }
        }
        rendered.children = children
    }
    descriptor.rendered = /** @type {vanilla.TextComponent | vanilla.StaticComponent } */ (rendered)

    console.log('about to insert', descriptor.id, descriptor.node, descriptor.markerNode)
    if (descriptor.markerNode) {
        descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode)
    } else {
        descriptor.parent.node.appendChild(descriptor.node)
    }

    console.groupEnd()
})

/** @param {vanilla.ComponentDescriptor} descriptor */
function recoverComponent(descriptor) {
    console.group('[RECOVER]', descriptor.id)
    assert(descriptor.rendered && descriptor.rendered.errorBoundaryRendered, 'Cannot recover actual component')

    // check the parent
    // if it has thrown previously, trying to recover will lead to errors
    let cur = descriptor.parent
    while (cur.id !== ROOT_DESCRIPTOR_ID) {
        // return early if parent element has thrown
        if (cur.rendered && cur.rendered.errorBoundaryRendered) return
        cur = cur.parent
    }


    if (document.body.contains(descriptor.node)) {
        console.log('Removing error boundary component')
        descriptor.node.parentNode.removeChild(descriptor.node)
    }

    descriptor.node = undefined
    descriptor.rendered = undefined
    renderUnbinded(descriptor)

    console.groupEnd()
}

/** 
    * @typedef {Object} RenderResult
    * @property {vanilla.StaticComponent} [RenderResult.rendered]
    * @property {HTMLElement} [RenderResult.node]
    *
    * @param {vanilla.Component | (string | vanilla.DefinedComponent | vanilla.StaticComponent | vanilla.Falsy)} component
    * @param {HTMLElement} parentNode
    * @param {Comment | void} marker
    * @returns {RenderResult} result */
function renderUnbindedComponent(component, parentNode, marker) {
    console.group('Unbinded component')
    let rendered = undefined

    if (typeof component === 'function') {
        console.log('its a function btw')

        const result = component()

        if (!isComponent(result)) {
            console.log('its not a component')
            console.groupEnd()
            return { rendered: undefined, node: undefined }
        }

        if (typeof result === 'string') {
            console.log('its resulted as textnode', result)
            /** @type {vanilla.TextComponent} */
            rendered = {
                type: 'textnode',
                attrs: {},
                children: result
            }
        } else {
            console.log('its resulted as component', result)
            rendered = {
                type: result.type,
                attrs: result.attrs || {},
                children: result.children
            }
        }
    } else if (typeof component === 'string') {
        console.log('its a string', component)
        /** @type {vanilla.TextComponent} */
        rendered = {
            type: 'textnode',
            attrs: {},
            children: component
        }
    } else {
        rendered = {
            type: /** @type {vanilla.DefinedComponent | vanilla.StaticComponent} */ (component).type,
            attrs: /** @type {vanilla.DefinedComponent | vanilla.StaticComponent} */ (component).attrs || {},
            children: /** @type {vanilla.DefinedComponent | vanilla.StaticComponent} */ (component).children
        }
        console.log('component rendered', rendered)
    }

    if (typeof rendered.type === 'function') {
        console.log('eval type')
        rendered.type = rendered.type()
    }
    if (typeof rendered.attrs === 'function') {
        console.log('eval attrs')
        rendered.attrs = rendered.attrs()
    }
    if (typeof rendered.children === 'function') {
        console.log('eval children')
        rendered.children = rendered.children()
    }

    // attrs
    // copy object, otherwise changes affect component
    rendered.attrs = { ...rendered.attrs }

    for (const attr in rendered.attrs) {
        if (typeof rendered.attrs[attr] === 'function' && !attr.startsWith('on')) {
            /** @type {vanilla.AttrValue} */
            rendered.attrs[attr] = rendered.attrs[attr]()
        }
    }

    assert(typeof rendered.type !== 'function', 'Cannot proceed with function type')
    assert(!!rendered.type, 'Cannot render nullish element')
    assert(typeof rendered.attrs !== 'function', 'Cannot proceed with function attributes')
    assert(typeof rendered.children !== 'function', 'Cannot proceed with function children')
    if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith('on') || typeof rendered.attrs[k] !== 'function'))
    }

    const node = createElement(rendered)
    const children = []

    if (rendered.type !== 'textnode') {
        if (typeof rendered.children === 'string') {
            rendered.children = [rendered.children]
        }
        console.log('rendering children', rendered.children)
        assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`)
        for (const child of rendered.children) {
            const res = renderUnbindedComponent(child, node)
            if (res.rendered) children.push(res.rendered)
        }
        rendered.children = children
    }

    if (marker) parentNode.insertBefore(node, marker)
    else parentNode.appendChild(node)
    console.groupEnd()
    return { rendered: /** @type {vanilla.StaticComponent }*/ (rendered), node }
}

/** @param {vanilla.DefinedComponent | vanilla.Falsy} component
    * @returns {component is vanilla.DefinedComponent} */
function isComponent(component) {
    return Boolean(component)
}

const appErrorBoundary = (err) => {
    return e('div', { id: 'e-root-error-boundary', style: { padding: '12px', border: '1px solid black' } }, [
        e('div', 'Error occured during app rendering:'),
        e('code', err.toString())
    ])
}

/** @param {vanilla.Component} rootComponent
    * @param {HTMLElement} container */
function renderApp(rootComponent, container) {
    // TODO: make in a more elegant way
    Object.defineProperty(rootComponent, ERR_BOUNDARY_KEY, {
        value: appErrorBoundary,
        enumerable: false,
        writable: false,
        configurable: false
    })

    const descriptor = render(
        rootComponent,
        /** @type {vanilla.ComponentDescriptor<vanilla.StaticComponent, vanilla.StaticComponent, HTMLElement>} */({
            id: ROOT_DESCRIPTOR_ID,
            node: container
        })
    )
    window.__DESCRIPTOR = descriptor
    console.log("descriptor", descriptor)
}

/** @param {Record<string, string|number> | string} styles  */
function stringifyStyles(styles) {
    if (typeof styles === 'string') return styles

    const result = []
    for (const styleName in styles) {
        result.push(`${camelCaseToPascalCase(styleName)}:${styles[styleName]}`)
    }

    return result.join(';')
}

/** @param {string} str
    * @returns string */
function camelCaseToPascalCase(str) {
    let result = '';
    for (let i = 0; i < str.length; i++) {
        if (str[i] >= 'A' && str[i] <= 'Z') {
            result += `-${str[i].toLowerCase()}`
        } else {
            result += str[i]
        }
    }
    return result
}

/** @param {unknown} condition
* @param {string[]} messages
    * @returns {asserts condition}*/
function assert(condition, ...messages) {
    if (!!condition === false) {
        throw new Error(messages.join(' ') || "Assertion failed")
    }
}

function generateRandomId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    const idLength = 16;

    for (let i = 0; i < idLength; i++) {
        const randomIndex = Math.floor(Math.random() * chars.length);
        result += chars.charAt(randomIndex);
    }

    return 'e:' + result;
}

/** @template T */
class ArrayWithNotify {
    /**
     * @param {Array<T>} items
     * @param {(newValue: Array<T>) => void} notify
     */
    constructor(items = [], notify) {
        this.arr = Array.isArray(items) ? items : [];
        this.notify = notify;
        this.__originalObject = this.arr;

        // Automatically proxy all Array methods that aren't explicitly defined
        return new Proxy(this, {
            get: (target, prop) => {
                // If we have our own implementation, use it
                if (prop in target) {
                    return target[prop];
                }

                // If it's an array method, return a wrapped version that delegates to the internal array
                if (typeof Array.prototype[prop] === 'function') {
                    return function() {
                        const result = this.arr[prop].apply(this.arr, arguments)

                        // If the result is the array itself, return this wrapper instead
                        if (result === this.arr) {
                            return this;
                        }

                        return result;
                    };
                }

                // For array properties (like length)
                return this.arr[prop];
            },

            set: (target, prop, value) => {
                if (prop === 'length') {
                    const oldLength = this.arr.length;
                    this.arr.length = value;
                    if (oldLength !== value) {
                        this.notify(this.arr);
                    }
                    return true;
                }

                // Handle numeric indices
                if (!isNaN(Number(prop))) {
                    this.arr[prop] = this._wrapItem(value);
                    this.notify(this.arr);
                    return true;
                }

                target[prop] = value;
                return true;
            }
        });
    }

    push() {
        const result = this.arr.push.apply(this.arr, this._wrapItems(arguments))
        this.notify(this.arr)
        return result;
    }

    pop() {
        const result = this.arr.pop.call(this.arr)
        if (result) this.notify(this.arr)
        return this._unwrapItem(result);
    }

    splice() {
        const start = arguments[0]
        const deleteCount = arguments[1]
        const items = this._wrapItems(Array.prototype.slice.call(arguments, 2))
        const result = this.arr.splice.call(this.arr, start, deleteCount, ...items)
        this.notify(this.arr)
        return this._unwrapItems(result);
    }

    sort() {
        const result = this.arr.sort.apply(this.arr, arguments)
        this.notify(this.arr)
        return result;
    }

    shift() {
        const result = this.arr.shift.apply(this.arr, arguments)
        if (result) this.notify(this.arr)
        return this._unwrapItem(result);
    }

    unshift() {
        const items = this._wrapItems(Array.prototype.slice.call(arguments))
        const result = this.arr.unshift.apply(this.arr, items)
        this.notify(this.arr)
        return result;
    }

    reverse() {
        this.arr.reverse.apply(this.arr, arguments)
        this.notify(this.arr)
        return this;
    }

    fill() {
        const value = this._wrapItem(arguments[0])
        this.arr.fill.call(this.arr, value, arguments[1], arguments[2])
        this.notify(this.arr)
        return this
    }

    onUpdate() { }

    // Your existing methods for push, pop, splice, etc. can be kept
    // but the Proxy will handle any methods you don't explicitly define

    /** @param {T} item @returns {T} */
    _wrapItem(item) {
        if (item && typeof item === 'object') {
            return createState(item);
        }
        return item;
    }

    /** @param {T} item @returns {T} */
    _unwrapItem(item) {
        if (!item) return item;
        const originalObject = item.__originalObject;
        return originalObject || item;
    }

    /** @param {Iterable<T>} items @returns {Array<T>} */
    _wrapItems(items) {
        const result = [];
        for (const item of items) {
            result.push(this._wrapItem(item));
        }
        return result;
    }

    /** @param {Iterable<T>} items @returns {Array<T>} */
    _unwrapItems(items) {
        const result = [];
        for (const item of items) {
            result.push(this._unwrapItem(item));
        }
        return result;
    }
}

/** @param {vanilla.ComponentDescriptor} parent
    * @param {Array<{ key: string|number, descriptor: vanilla.ComponentDescriptor}>} oldOrder
    * @param {Array<{ key: string|number, descriptor: vanilla.ComponentDescriptor}>} newOrder */
function updateChildrenOrder(parent, oldOrder, newOrder) {
    const newKeys = new Set(newOrder.map(({ key }) => key))
    const oldIndexMap = new Map(oldOrder.map(({ key }, i) => [key, i]));

    // Map new keys to old index (or -1 if new element)
    const newIndexToOldIndex = newOrder.map(
        ({ key }) => (oldIndexMap.has(key) ? oldIndexMap.get(key) : -1)
    );

    // Find LIS of the mapped old indices (ignoring -1)
    const filtered = newIndexToOldIndex
        .map((val, i) => ({ val, i }))
        .filter((x) => x.val !== -1);

    const lis = computeLIS(filtered.map((x) => x.val));
    const keepSet = new Set(lis);

    // Now patch DOM: walk backwards from newKeys (to insert in correct order)
    let lastDescriptor = null; // marks insertion point
    for (let i = newOrder.length - 1; i >= 0; i--) {
        const { key, descriptor } = newOrder[i];
        const oldIndex = oldIndexMap.get(key);

        if (oldIndex === undefined || !keepSet.has(oldIndex)) {
            // sometimes node exist, but not inserted in to node yet
            // ...ugh, I cannot tell why, but continuing here resolves the problem
            if (lastDescriptor && !parent.node.contains(lastDescriptor.node)) continue

            parent.node.insertBefore(descriptor.node, lastDescriptor ? lastDescriptor.node : undefined);
            if (descriptor.type === 'dynamic') {
                if (!descriptor.markerNode) descriptor.markerNode = new Comment(descriptor.id)
                parent.node.insertBefore(descriptor.markerNode, lastDescriptor ? lastDescriptor.node : undefined)
            }
        }

        lastDescriptor = descriptor;
    }

    // Remove old nodes not in newKeys
    oldOrder.forEach(({ key, descriptor }) => {
        if (!newKeys.has(key)) {
            unbindAndDelete(descriptor, { deleteComponentBinding: true, deleteMarker: true })
        }
    });
}

/**
    * Longest Increasing Sequence algorithm. Binary implementation. O (log n)
    * Basically, tells which nodes could stay at the same position */
/** @param {Array<number>} sequence  */
function computeLIS(sequence) {
    if (!sequence || sequence.length === 0) return []
    const piles = [];
    const predecessors = Array(sequence.length).fill(-1);
    const pileTops = [];

    for (let i = 0; i < sequence.length; i++) {
        const num = sequence[i];
        let left = 0, right = piles.length;
        while (left < right) {
            const mid = Math.floor((left + right) / 2);
            if (sequence[piles[mid]] < num) left = mid + 1;
            else right = mid;
        }
        if (left >= piles.length) {
            piles.push(i);
        } else {
            piles[left] = i;
        }
        if (left > 0) predecessors[i] = piles[left - 1];
        pileTops[left] = i;
    }

    const lis = [];
    let k = piles[piles.length - 1];
    while (k !== -1) {
        lis.push(sequence[k]);
        k = predecessors[k];
    }
    return lis.reverse();
}

// WARN: take another look on this
if (!document) throw new Error('No document')
document.dispatchEvent(new CustomEvent('e:init'))
