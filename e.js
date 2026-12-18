(() => {
  // src/constants.ts
  var ROOT_DESCRIPTOR_ID = "e:root";
  var ERR_BOUNDARY_KEY = "__e_error_boundary";
  var E_COMPONENT_KEY = "__is_e_component";
  var DEFAULT_KEY = "e:key";

  // src/h.ts
  var isEComponent = (value) => typeof value === "object" && !!value[E_COMPONENT_KEY];
  function parseArgs(rest) {
    if (rest.length === 0)
      return { attrs: {}, children: [] };
    if (rest.length === 1) {
      const [arg] = rest;
      if (isEComponent(arg))
        return { attrs: {}, children: [arg] };
      if (typeof arg === "object" && !Array.isArray(arg))
        return { attrs: arg, children: [] };
      return { attrs: undefined, children: arg };
    }
    const [attrs, children] = rest;
    const isList = Array.isArray(children) || typeof children === "function";
    return {
      attrs,
      children: isList ? children : [children]
    };
  }
  function e(type, ...rest) {
    const lifecycleHook = { value: undefined };
    const { attrs, children } = parseArgs(rest);
    const component = {
      lifecycleHook,
      type,
      attrs,
      children,
      with: (hook) => {
        lifecycleHook.value = hook;
        return component;
      }
    };
    Object.defineProperty(component, E_COMPONENT_KEY, { value: true });
    return component;
  }
  function errb(component, recoverComponent) {
    if (typeof component !== "function")
      return;
    Object.defineProperty(component, ERR_BOUNDARY_KEY, { value: recoverComponent });
    return component;
  }
  function r() {
    return { ref: undefined };
  }

  // src/utils.ts
  function assert(condition, ...messages) {
    if (!!condition === false) {
      throw new Error(messages.join(" ") || "Assertion failed");
    }
  }
  function generateRandomId() {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let result = "";
    const idLength = 16;
    for (let i = 0;i < idLength; i++) {
      const randomIndex = Math.floor(Math.random() * chars.length);
      result += chars.charAt(randomIndex);
    }
    return "e:" + result;
  }

  // src/debug.ts
  var DEV = true;
  var noop = () => {};
  var log = DEV ? (...args) => console.log(...args) : noop;
  var info = DEV ? (...args) => console.info(...args) : noop;
  var warn = DEV ? (...args) => console.warn(...args) : noop;
  var error = DEV ? (...args) => console.error(...args) : noop;
  var group = DEV ? (...args) => console.group(...args) : noop;
  var groupEnd = DEV ? () => console.groupEnd() : noop;

  // src/scheduler.ts
  var pending = new Map;
  var planned = false;
  function runUpdatesCycle() {
    const updates = [...pending.values()];
    if (updates.length === 0)
      return;
    pending = new Map;
    planned = false;
    for (const update of updates)
      update();
  }
  function planNextCycle() {
    if (planned)
      return;
    planned = true;
    window.requestAnimationFrame(runUpdatesCycle);
  }
  function scheduleNextUpdate(binding) {
    let updateKey = `${binding.id}:${binding.symbol.description}:${binding.key}:${binding.type}`;
    if (binding.type === "attribute")
      updateKey += `:${binding.attributeName}`;
    pending.set(updateKey, binding.updateFunction);
    planNextCycle();
  }

  // src/reactivity/bindings.ts
  var BINDING_TYPES = [
    "component",
    "type",
    "attributes",
    "attribute",
    "children",
    "computed_value"
  ];
  var registry = {
    component: new Map,
    type: new Map,
    attributes: new Map,
    attribute: new Map,
    children: new Map,
    computed_value: new Map
  };
  function getBindings(type, symbol, key) {
    const byKey = registry[type].get(symbol);
    return byKey ? byKey[key] : undefined;
  }
  function addBinding(binding) {
    let byKey = registry[binding.type].get(binding.symbol);
    if (!byKey) {
      byKey = {};
      registry[binding.type].set(binding.symbol, byKey);
    }
    if (!(binding.key in byKey))
      byKey[binding.key] = [];
    byKey[binding.key].push(binding);
  }
  function removeBinding(binding) {
    const byKey = registry[binding.type].get(binding.symbol);
    if (!byKey)
      return;
    const list = byKey[binding.key];
    if (!list)
      return;
    byKey[binding.key] = list.filter((b) => b.id !== binding.id);
  }
  function forEachBinding(symbol, key, cb) {
    for (const type of BINDING_TYPES) {
      getBindings(type, symbol, key)?.forEach(cb);
    }
  }

  // src/reactivity/tracking.ts
  var captureBuffer;
  function startCapture() {
    captureBuffer = [];
    return captureBuffer;
  }
  function stopCapture() {
    captureBuffer = undefined;
  }
  function trackRead(symbol, key) {
    group("[EMIT]", "get", symbol, key);
    if (captureBuffer)
      captureBuffer.push({ key, symbol });
    groupEnd();
  }
  function notifyWrite(symbol, key) {
    group("[EMIT]", "set", symbol, key);
    forEachBinding(symbol, key, (binding) => scheduleNextUpdate(binding));
    groupEnd();
  }

  // src/reactivity/array.ts
  class ArrayWithNotify {
    arr;
    notify;
    __originalObject;
    constructor(items = [], notify) {
      this.arr = Array.isArray(items) ? this._wrapItems(items) : [];
      this.notify = notify;
      this.__originalObject = this.arr;
      return new Proxy(this, {
        get: (target, prop) => {
          if (prop in target) {
            return Reflect.get(target, prop);
          }
          if (typeof Reflect.get(Array.prototype, prop) === "function") {
            return function(...args) {
              const result = Reflect.get(this.arr, prop).apply(this.arr, args);
              return result === this.arr ? this : result;
            };
          }
          return Reflect.get(this.arr, prop);
        },
        set: (target, prop, value) => {
          if (prop === "length") {
            const oldLength = this.arr.length;
            this.arr.length = value;
            if (oldLength !== value) {
              this.notify(this.arr);
            }
            return true;
          }
          if (!isNaN(Number(prop))) {
            Reflect.set(this.arr, prop, this._wrapItem(value));
            this.notify(this.arr);
            return true;
          }
          Reflect.set(target, prop, value);
          return true;
        }
      });
    }
    push(...items) {
      const result = this.arr.push(...this._wrapItems(items));
      this.notify(this.arr);
      return result;
    }
    pop() {
      const result = this.arr.pop();
      if (result)
        this.notify(this.arr);
      return this._unwrapItem(result);
    }
    splice(start, deleteCount, ...rest) {
      const result = this.arr.splice(start, deleteCount, ...this._wrapItems(rest));
      this.notify(this.arr);
      return this._unwrapItems(result);
    }
    sort(compareFn) {
      const result = this.arr.sort(compareFn);
      this.notify(this.arr);
      return result;
    }
    shift() {
      const result = this.arr.shift();
      if (result)
        this.notify(this.arr);
      return this._unwrapItem(result);
    }
    unshift(...rest) {
      const result = this.arr.unshift(...this._wrapItems(rest));
      this.notify(this.arr);
      return result;
    }
    reverse() {
      this.arr.reverse();
      this.notify(this.arr);
      return this;
    }
    fill(value, start, end) {
      this.arr.fill(this._wrapItem(value), start, end);
      this.notify(this.arr);
      return this;
    }
    onUpdate() {}
    _wrapItem(item) {
      if (item && typeof item === "object") {
        return makeState(item);
      }
      return item;
    }
    _unwrapItem(item) {
      if (!item)
        return item;
      const originalObject = item.__originalObject;
      return originalObject || item;
    }
    _wrapItems(items) {
      return Array.from(items, (item) => this._wrapItem(item));
    }
    _unwrapItems(items) {
      return Array.from(items, (item) => this._unwrapItem(item));
    }
  }

  // src/reactivity/state.ts
  function createState(obj) {
    return makeState(obj);
  }
  function makeState(obj, parentSymbol, parentKey, parentCallbacks) {
    assert(Boolean(obj), "Cannot create state of nullish value");
    assert(typeof obj === "object", "Cannot create state of plain value. Please, use Object or Array");
    const s = parentSymbol || Symbol(generateRandomId());
    const callbacks = parentCallbacks || new Map;
    const notifyUpdate = (key, symbol, value) => {
      notifyWrite(symbol, key);
      callbacks.get(key)?.forEach((cb) => cb(value));
    };
    if (Array.isArray(obj)) {
      const wrappedArr = new ArrayWithNotify(obj, (newValue) => notifyUpdate(parentKey, parentSymbol, newValue));
      return wrappedArr;
    }
    const handler = {
      set(target, p, newValue, receiver) {
        if (Reflect.get(target, p, receiver) == newValue)
          return true;
        const result = Reflect.set(target, p, Array.isArray(newValue) ? makeState(newValue, s, p, callbacks) : newValue, receiver);
        notifyUpdate(p, s, newValue);
        return result;
      },
      get(target, p, receiver) {
        if (p !== "onUpdate")
          trackRead(s, p);
        return Reflect.get(target, p, receiver);
      }
    };
    const state = {};
    for (const v in obj) {
      assert(v !== "onUpdate", "`onUpdate` is a reserved key");
      const value = obj[v];
      if (Array.isArray(value)) {
        state[v] = makeState(value, s, v, callbacks);
      } else if (typeof value === "object" && Boolean(value)) {
        state[v] = makeState(value);
      } else {
        state[v] = value;
      }
    }
    state.onUpdate = function(field, cb) {
      if (!callbacks.has(field)) {
        callbacks.set(field, []);
      }
      callbacks.get(field).push(cb);
    };
    const stateProxy = new Proxy(state, handler);
    stateProxy.__originalObject = obj;
    return stateProxy;
  }

  // src/reactivity/computed.ts
  function c(fn) {
    const buffer = startCapture();
    const value = fn();
    stopCapture();
    const container = makeState({ value });
    buffer.forEach(({ key, symbol }) => {
      const valueBinding = {
        id: generateRandomId(),
        type: "computed_value",
        key,
        symbol,
        updateFunction: () => {
          log("update computed");
          container.value = fn();
        }
      };
      addBinding(valueBinding);
    });
    return container;
  }

  // src/render/dom.ts
  function isTextComponent(spec) {
    return spec.type === "textnode";
  }
  function isComponent(value) {
    return Boolean(value);
  }
  function setOrUpdateAttribute(node, attribute, value, prevValue) {
    if (node instanceof Text)
      return;
    if (attribute === "key")
      return;
    if (attribute === "ref") {
      if (prevValue && value) {
        value.ref = prevValue.ref;
        prevValue.ref = undefined;
      }
      return;
    }
    if (attribute.startsWith("on")) {
      const eventName = attribute.slice(2);
      if (prevValue && typeof prevValue === "function") {
        node.removeEventListener(eventName, prevValue);
      }
      if (value) {
        if (typeof value === "function")
          node.addEventListener(eventName, value);
        else
          node.setAttribute(attribute, String(value));
      }
      return;
    }
    if (typeof value === "boolean") {
      Reflect.set(node, attribute, value);
      return;
    }
    if (attribute === "value") {
      node.value = value ? String(value) : "";
      return;
    }
    if (attribute === "style" && typeof value === "object") {
      Reflect.set(node, "style", null);
      Object.assign(node.style, value);
      return;
    }
    if (typeof value !== "undefined" && value !== null)
      node.setAttribute(attribute, String(value));
    else
      node.removeAttribute(attribute);
  }
  function createElement(component) {
    const refObj = component?.attrs?.ref;
    log("refObj", refObj);
    if (isTextComponent(component)) {
      const textNode = document.createTextNode(component.children);
      if (refObj)
        refObj.ref = textNode;
      return textNode;
    }
    const node = document.createElement(component.type);
    if (refObj)
      refObj.ref = node;
    for (const attr in component.attrs || {}) {
      setOrUpdateAttribute(node, attr, component.attrs?.[attr], undefined);
    }
    return node;
  }
  function elementOf(descriptor) {
    return descriptor.node;
  }

  // src/render/spec.ts
  var bound = (descriptor) => (fn, type, attributeName) => evalAndBindUpdate(descriptor, fn, type, attributeName);
  var unbound = (fn) => fn();
  var isFunction = (value) => typeof value === "function";
  var isReactiveAttr = (name, value) => isFunction(value) && !name.startsWith("on");
  function textSpec(text) {
    return { type: "textnode", attrs: {}, children: text };
  }
  function specOf(value) {
    if (typeof value === "string")
      return textSpec(value);
    return { type: value.type, attrs: value.attrs, children: value.children };
  }
  function evaluateAttrs(attrs, evaluate) {
    for (const attr in attrs) {
      const value = attrs[attr];
      if (isReactiveAttr(attr, value)) {
        attrs[attr] = evaluate(value, "attribute", attr);
      }
    }
  }
  function resolveSpec(spec, evaluate, options = {}) {
    const s = spec;
    if (isFunction(s.type))
      s.type = evaluate(s.type, "type");
    if (isFunction(s.attrs))
      s.attrs = evaluate(s.attrs, "attributes");
    if (isFunction(s.children)) {
      s.children = evaluate(s.children, "children");
      if (options.childrenFallback)
        s.children = s.children || [];
    }
    if (s.attrs || !options.lenient) {
      const attrs = { ...s.attrs };
      s.attrs = attrs;
      evaluateAttrs(attrs, evaluate);
    }
    assert(typeof s.type !== "function", "Cannot proceed with function type");
    if (!options.lenient)
      assert(!!s.type, "Cannot render nullish element");
    assert(typeof s.attrs !== "function", "Cannot proceed with function attributes");
    assert(typeof s.children !== "function", "Cannot proceed with function children");
    if (s.attrs) {
      const attrs = s.attrs;
      assert(Object.keys(attrs).every((k) => !isReactiveAttr(k, attrs[k])));
    }
    return spec;
  }
  function normalizeChildren(spec) {
    if (typeof spec.children === "string")
      spec.children = [spec.children];
    return spec.children;
  }
  function insertNode(parentNode, node, marker) {
    if (marker)
      parentNode.insertBefore(node, marker);
    else
      parentNode.appendChild(node);
  }

  // src/render/error-boundary.ts
  function hasErrorBoundary(component) {
    return (typeof component === "function" || typeof component === "object") && ERR_BOUNDARY_KEY in component;
  }
  function withErrorBoundary(fn) {
    return function(descriptor, ...args) {
      try {
        fn(descriptor, ...args);
      } catch (err) {
        groupEnd();
        error("error caught", err);
        if (descriptor.renderErrorBoundary) {
          descriptor.renderErrorBoundary(err);
        } else {
          throw err;
        }
      }
    };
  }
  function resolveDetached(component) {
    if (typeof component !== "function")
      return resolveSpec(specOf(component), unbound);
    const value = component();
    if (!isComponent(value))
      return;
    return resolveSpec(specOf(value), unbound);
  }
  function renderDetached(component, parentNode, marker) {
    group("Unbinded component");
    const spec = resolveDetached(component);
    if (!spec) {
      groupEnd();
      return { rendered: undefined, node: undefined };
    }
    const node = createElement(spec);
    if (spec.type !== "textnode") {
      const children = normalizeChildren(spec);
      assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
      const renderedChildren = children.map((child) => renderDetached(child, node).rendered).filter(Boolean);
      spec.children = renderedChildren;
    }
    insertNode(parentNode, node, marker);
    groupEnd();
    return { rendered: spec, node };
  }
  function renderErrorBoundary(descriptor, err) {
    group("Render error boundary");
    log("descriptor", descriptor, err);
    assert(!!descriptor.errorBoundaryComponent, "Cannot render absent error boundary");
    assert(typeof descriptor.errorBoundaryComponent === "function", "Cannot render absent error boundary");
    const parentNode = elementOf(descriptor.parent);
    if (descriptor.node && parentNode.contains(descriptor.node)) {
      parentNode.removeChild(descriptor.node);
    }
    descriptor.node = undefined;
    descriptor.rendered = undefined;
    const result = renderDetached(descriptor.errorBoundaryComponent(err), parentNode, descriptor.markerNode);
    descriptor.rendered = { ...result.rendered, errorBoundaryRendered: true };
    descriptor.node = result.node;
  }
  var rerenderDetached = withErrorBoundary((descriptor, component) => {
    group("Unbinded component", descriptor);
    if (component)
      descriptor.component = component;
    const spec = resolveDetached(descriptor.component);
    if (!spec) {
      groupEnd();
      return;
    }
    const oldNode = descriptor.node;
    if (oldNode && document.body.contains(oldNode))
      oldNode.parentNode?.removeChild(oldNode);
    const node = createElement(spec);
    descriptor.node = node;
    if (spec.type !== "textnode") {
      const children = normalizeChildren(spec);
      assert(children.length >= descriptor.children.length, "Children size is different");
      assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
      for (let i = 0;i < children.length; i++) {
        const childComponent = children[i];
        const child = descriptor.children[i];
        if (!child) {
          render(childComponent, descriptor, { appendImmediately: true });
          continue;
        }
        if (child.type === "dynamic") {
          child.markerNode = new Comment(child.id);
          node.appendChild(child.markerNode);
        }
        rerenderDetached(child, childComponent);
      }
      spec.children = [];
    }
    descriptor.rendered = spec;
    insertNode(elementOf(descriptor.parent), node, descriptor.markerNode);
    groupEnd();
  });
  function recoverComponent(descriptor) {
    group("[RECOVER]", descriptor.id);
    assert(descriptor.rendered && descriptor.rendered.errorBoundaryRendered, "Cannot recover actual component");
    if (hasParentCaughtError(descriptor))
      return;
    const node = descriptor.node;
    if (node && document.body.contains(node))
      node.parentNode?.removeChild(node);
    descriptor.node = undefined;
    descriptor.rendered = undefined;
    rerenderDetached(descriptor);
    groupEnd();
  }
  function hasParentCaughtError(descriptor) {
    let cur = descriptor.parent;
    while (cur.id !== ROOT_DESCRIPTOR_ID) {
      if (cur.rendered && cur.rendered.errorBoundaryRendered)
        return true;
      cur = cur.parent;
    }
    return false;
  }

  // src/render/unmount.ts
  function runMountHook(descriptor) {
    if (typeof descriptor.lifecycleHook.onMount === "function") {
      const result = descriptor.lifecycleHook.onMount();
      if (typeof result === "function")
        descriptor.lifecycleHook.onUnmount = result;
    }
  }
  function unbindAndDelete(descriptor, options) {
    log("Unbind and delete", descriptor, descriptor.parent);
    descriptor.bindings.forEach((binding) => {
      if (!options.deleteComponentBinding && binding.type === "component")
        return;
      removeBinding(binding);
    });
    descriptor.bindings = descriptor.bindings.filter((b) => !options.deleteComponentBinding && b.type === "component");
    const parentNode = elementOf(descriptor.parent);
    if (options?.deleteMarker && descriptor.markerNode) {
      parentNode.removeChild(descriptor.markerNode);
      delete descriptor.markerNode;
    }
    for (const child of descriptor.children) {
      unbindAndDelete(child, { deleteMarker: true, deleteComponentBinding: true });
    }
    descriptor.children = [];
    if (descriptor.node && parentNode.contains(descriptor.node)) {
      parentNode.removeChild(descriptor.node);
    }
    const ref = descriptor.rendered && !isTextComponent(descriptor.rendered) && descriptor.rendered.attrs?.ref;
    if (ref)
      ref.ref = undefined;
    descriptor.node = undefined;
    descriptor.rendered = undefined;
    if (typeof descriptor.lifecycleHook.onUnmount === "function") {
      descriptor.lifecycleHook.onUnmount();
    }
  }

  // src/update/reconcile.ts
  function childrenToKeys(children) {
    const keysCount = new Map;
    return children.map((child) => {
      const key = keyOf(child);
      const count = keysCount.get(key) ?? 1;
      keysCount.set(key, count + 1);
      return `${key}::${count}`;
    });
  }
  function keyOf(child) {
    const component = typeof child === "function" ? child() : child;
    if (!component)
      return DEFAULT_KEY;
    if (typeof component === "string")
      return component;
    if (typeof component !== "object")
      return DEFAULT_KEY;
    if (component.type === "textnode") {
      const children = typeof component.children === "function" ? component.children() : component.children;
      return children || DEFAULT_KEY;
    }
    const attrs = typeof component.attrs === "function" ? component.attrs() : component.attrs;
    const key = attrs ? attrs.key : undefined;
    return (typeof key === "function" ? key() : key) || DEFAULT_KEY;
  }
  function updateChildrenOrder(parent, oldOrder, newOrder) {
    const parentNode = elementOf(parent);
    const newKeys = new Set(newOrder.map(({ key }) => key));
    const oldIndexMap = new Map(oldOrder.map(({ key }, i) => [key, i]));
    const keptOldIndices = newOrder.map(({ key }) => oldIndexMap.get(key)).filter((index) => index !== undefined);
    const keepSet = new Set(computeLIS(keptOldIndices));
    let lastDescriptor = null;
    for (let i = newOrder.length - 1;i >= 0; i--) {
      const { key, descriptor } = newOrder[i];
      const oldIndex = oldIndexMap.get(key);
      if (oldIndex === undefined || !keepSet.has(oldIndex)) {
        const before = lastDescriptor?.node ?? null;
        if (lastDescriptor && !parentNode.contains(before))
          continue;
        parentNode.insertBefore(descriptor.node, before);
        if (descriptor.type === "dynamic") {
          if (!descriptor.markerNode)
            descriptor.markerNode = new Comment(descriptor.id);
          parentNode.insertBefore(descriptor.markerNode, before);
        }
      }
      lastDescriptor = descriptor;
    }
    for (const { key, descriptor } of oldOrder) {
      if (!newKeys.has(key)) {
        unbindAndDelete(descriptor, { deleteComponentBinding: true, deleteMarker: true });
      }
    }
  }
  function computeLIS(sequence) {
    if (sequence.length === 0)
      return [];
    const piles = [];
    const predecessors = Array(sequence.length).fill(-1);
    sequence.forEach((num, i) => {
      let left = 0;
      let right = piles.length;
      while (left < right) {
        const mid = Math.floor((left + right) / 2);
        if (sequence[piles[mid]] < num)
          left = mid + 1;
        else
          right = mid;
      }
      piles[left] = i;
      if (left > 0)
        predecessors[i] = piles[left - 1];
    });
    const lis = [];
    for (let k = piles[piles.length - 1];k !== -1; k = predecessors[k]) {
      lis.push(sequence[k]);
    }
    return lis.reverse();
  }

  // src/update/updates.ts
  function recoverIfFailed(descriptor) {
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
      recoverComponent(descriptor);
      return true;
    }
    return false;
  }
  function currentComponent(descriptor) {
    return typeof descriptor.component === "function" ? descriptor.component() : descriptor.component;
  }
  function assertDefinition(component, message) {
    assert(typeof component === "object", message);
  }
  var attrsOf = (component) => typeof component.attrs === "function" ? component.attrs() : component.attrs;
  var componentUpdateFunction = withErrorBoundary((descriptor) => {
    group("[UPDATE] component");
    info("descriptor", descriptor);
    assert(typeof descriptor.component === "function", "Cannot perform update on non-function-component");
    if (recoverIfFailed(descriptor))
      return;
    if (hasParentCaughtError(descriptor))
      return;
    const rendered = evalAndBindUpdate(descriptor, descriptor.component, "component");
    if (rendered && descriptor.rendered) {
      if (typeof rendered === "string" && isTextComponent(descriptor.rendered)) {
        descriptor.rendered.children = rendered;
        descriptor.node.data = rendered;
        return;
      }
      if (typeof rendered === "string") {
        const textNode = new Text(rendered);
        elementOf(descriptor.parent).replaceChild(textNode, descriptor.node);
        descriptor.node = textNode;
        descriptor.rendered = textSpec(rendered);
      } else {
        unbindAndDelete(descriptor, { deleteMarker: false });
        rerender(descriptor, rendered);
      }
    } else if (rendered) {
      log("Component appeared");
      rerender(descriptor, rendered);
    } else if (descriptor.rendered) {
      log("Component removed");
      unbindAndDelete(descriptor, { deleteMarker: false });
    }
    groupEnd();
  });
  var typeUpdateFunction = withErrorBoundary((descriptor) => {
    group("[UPDATE] Type");
    assert(descriptor.rendered, "Cannot update type on falsy element");
    if (recoverIfFailed(descriptor))
      return;
    const component = currentComponent(descriptor);
    assert(Boolean(component), "Cannot perform type update on falsy component");
    assertDefinition(component, "Cannot perform type update on text node");
    assert(typeof component.type === "function", "Cannot update type with a static descriptor");
    const newType = component.type();
    if (newType === descriptor.rendered.type) {
      groupEnd();
      return;
    }
    const attrs = { ...attrsOf(component) || {} };
    evaluateAttrs(attrs, unbound);
    const newSpec = { type: newType, attrs, children: undefined };
    const newElem = createElement(newSpec);
    const prevElem = descriptor.node;
    newElem.replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    elementOf(descriptor.parent).replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    groupEnd();
  });
  var attributesUpdateFunction = withErrorBoundary((descriptor) => {
    log("[UPDATE] Attributes", descriptor);
    if (recoverIfFailed(descriptor))
      return;
    const component = currentComponent(descriptor);
    if (!component)
      return;
    assertDefinition(component, "Cannot update attributes on a text component");
    assert(typeof component.attrs === "function", "Cannot perform attributes updates for static attrs");
    if (!descriptor.rendered)
      return;
    const renderedAttrs = descriptor.rendered.attrs;
    const newAttributes = {};
    for (const prevAttr of Object.keys(renderedAttrs)) {
      newAttributes[prevAttr] = undefined;
    }
    Object.assign(newAttributes, component.attrs());
    for (const attr in newAttributes) {
      const value = newAttributes[attr];
      const newValue = isReactiveAttr(attr, value) ? evalAndBindUpdate(descriptor, value, "attribute", attr) : value;
      newAttributes[attr] = newValue;
      if (newValue !== renderedAttrs[attr]) {
        setOrUpdateAttribute(descriptor.node, attr, newValue, renderedAttrs[attr]);
        renderedAttrs[attr] = newValue;
      }
    }
  });
  var attributeUpdateFunction = withErrorBoundary((descriptor, attribute) => {
    group("[UPDATE] Attribute", attribute, descriptor);
    assert(!!descriptor.rendered, "Cannot perform attribute update on non-existent component");
    assert(descriptor.rendered.type !== "textnode", "Cannot update attributes on a text component");
    if (recoverIfFailed(descriptor))
      return;
    const component = currentComponent(descriptor);
    assertDefinition(component, "Cannot update attributes on a plain or non-existent component");
    const attrs = attrsOf(component);
    const reactiveValue = attrs[attribute];
    assert(typeof reactiveValue === "function", `Cannot perform static attribute "${attribute}" update`);
    const renderedAttrs = descriptor.rendered.attrs;
    const attributeValue = reactiveValue.call(attrs);
    const prevValue = renderedAttrs[attribute];
    if (attributeValue !== prevValue) {
      setOrUpdateAttribute(descriptor.node, attribute, attributeValue, prevValue);
      renderedAttrs[attribute] = attributeValue;
    }
    groupEnd();
  });
  var childrenUpdateFunction = withErrorBoundary((descriptor) => {
    group("[UPDATE] Children", descriptor);
    if (recoverIfFailed(descriptor))
      return;
    const component = currentComponent(descriptor);
    if (!component || !descriptor.rendered) {
      groupEnd();
      return;
    }
    assertDefinition(component, "Cannot update children on plain component");
    assert(typeof component.children === "function", "Cannot update static children list");
    const result = component.children();
    const newChildren = typeof result === "string" ? [result] : result || [];
    const prevDescriptors = descriptor.children;
    const prevKeys = childrenToKeys(prevDescriptors.map((d) => d.component));
    const newKeys = childrenToKeys(newChildren);
    const prevByKey = new Map(prevDescriptors.map((d, i) => [prevKeys[i], d]));
    const newDescriptors = newChildren.map((child, i) => prevByKey.get(newKeys[i]) || render(child, descriptor, { appendImmediately: false }));
    updateChildrenOrder(descriptor, prevDescriptors.map((d, i) => ({ key: prevKeys[i], descriptor: d })), newDescriptors.map((d, i) => ({ key: newKeys[i], descriptor: d })));
    descriptor.children = newDescriptors;
    groupEnd();
  });

  // src/render/bind.ts
  var UPDATERS = {
    component: (d) => componentUpdateFunction(d),
    type: (d) => typeUpdateFunction(d),
    attributes: (d) => attributesUpdateFunction(d),
    attribute: (d, attributeName) => attributeUpdateFunction(d, attributeName),
    children: (d) => childrenUpdateFunction(d)
  };
  function createBinding(descriptor, type, symbol, key, attributeName) {
    const update = UPDATERS[type];
    if (!update)
      throw new Error(`Unknown binding type: ${type}`);
    const binding = {
      id: descriptor.id,
      type,
      key,
      symbol,
      descriptor,
      updateFunction: () => update(descriptor, attributeName)
    };
    if (binding.type === "attribute")
      binding.attributeName = attributeName;
    return binding;
  }
  function isBoundThroughAncestor(descriptor, bindings) {
    for (let d = descriptor;d && d.id !== ROOT_DESCRIPTOR_ID; d = d.parent) {
      if (bindings.some((b) => b.id === d.id))
        return true;
    }
    return false;
  }
  function evalAndBindUpdate(descriptor, update, type, attributeName) {
    log("[EVAL]", descriptor, type);
    if (!descriptor)
      warn("absent descriptor", update, type, attributeName);
    const reads = startCapture();
    let err;
    let result;
    try {
      result = update.call(update);
    } catch (e) {
      err = e;
    }
    stopCapture();
    for (const { key, symbol } of reads) {
      const existing = getBindings(type, symbol, key);
      if (existing) {
        const alreadyBound = existing.some((b) => b.id === descriptor.id && (b.type !== "attribute" || b.attributeName === attributeName));
        if (alreadyBound) {
          log("[EVAL]", "Binding exist", type, key);
          continue;
        }
        if (type === "component" && isBoundThroughAncestor(descriptor, existing)) {
          log("[EARLY EXIT]");
          break;
        }
      }
      const binding = createBinding(descriptor, type, symbol, key, attributeName || "");
      log("[EVAL]", "Binding created", binding);
      descriptor.bindings.push(binding);
      addBinding(binding);
    }
    if (err)
      throw err;
    return result;
  }

  // src/render/render.ts
  function createDescriptor(component, parent) {
    const descriptor = {
      id: generateRandomId(),
      type: "static",
      parent,
      node: undefined,
      component,
      rendered: undefined,
      children: [],
      bindings: [],
      lifecycleHook: { onMount: undefined, onUnmount: undefined }
    };
    if (hasErrorBoundary(component)) {
      descriptor.errorBoundaryComponent = component[ERR_BOUNDARY_KEY];
      descriptor.renderErrorBoundary = (err) => setTimeout(() => renderErrorBoundary(descriptor, err), 1);
    } else if (parent.renderErrorBoundary) {
      descriptor.renderErrorBoundary = parent.renderErrorBoundary;
    }
    return descriptor;
  }
  function mountSpec(descriptor, spec) {
    descriptor.rendered = spec;
    const node = createElement(spec);
    descriptor.node = node;
    if (spec.type === "textnode")
      return node;
    const children = normalizeChildren(spec);
    assert(Array.isArray(children), `Children of ${spec.type} should be an array`);
    for (const child of children) {
      descriptor.children.push(render(child, descriptor));
    }
    return node;
  }
  function render(component, parent, options) {
    const descriptor = createDescriptor(component, parent);
    const appendImmediately = options?.appendImmediately ?? true;
    group("RENDER");
    log("rendering", component, "in", parent);
    withErrorBoundary((descriptor) => {
      let spec;
      if (typeof component === "function") {
        if (appendImmediately) {
          descriptor.markerNode = new Comment(descriptor.id);
          elementOf(parent).appendChild(descriptor.markerNode);
        }
        descriptor.type = "dynamic";
        const result = evalAndBindUpdate(descriptor, component, "component");
        if (!isComponent(result)) {
          groupEnd();
          descriptor.rendered = undefined;
          return;
        }
        if (typeof result === "string") {
          spec = textSpec(result);
        } else if (result.type === "textnode") {
          spec = textSpec(result);
        } else {
          spec = specOf(result);
          descriptor.lifecycleHook.onMount = result.lifecycleHook.value;
        }
      } else if (typeof component === "string") {
        spec = textSpec(component);
      } else if (component.type === "textnode") {
        spec = component;
      } else {
        spec = specOf(component);
        descriptor.lifecycleHook.onMount = component.lifecycleHook.value;
      }
      const node = mountSpec(descriptor, resolveSpec(spec, bound(descriptor), { childrenFallback: true }));
      if (appendImmediately) {
        insertNode(elementOf(parent), node, descriptor.markerNode);
        runMountHook(descriptor);
      }
    })(descriptor);
    groupEnd();
    return descriptor;
  }
  function rerender(descriptor, value) {
    const spec = specOf(value);
    if (typeof value !== "string" && !descriptor.lifecycleHook.onMount) {
      descriptor.lifecycleHook.onMount = value.lifecycleHook.value;
    }
    const node = mountSpec(descriptor, resolveSpec(spec, bound(descriptor), { lenient: true }));
    assert(!!descriptor.markerNode, "Cannot insert dynamic component without a marker");
    elementOf(descriptor.parent).insertBefore(node, descriptor.markerNode);
    runMountHook(descriptor);
    return descriptor;
  }

  // src/app.ts
  var appErrorBoundary = (err) => {
    return e("div", { id: "e-root-error-boundary", style: { padding: "12px", border: "1px solid black" } }, [
      e("div", "Error occured during app rendering:"),
      e("code", err.toString())
    ]);
  };
  function renderApp(rootComponent, container) {
    Object.defineProperty(rootComponent, ERR_BOUNDARY_KEY, {
      value: appErrorBoundary,
      enumerable: false,
      writable: false,
      configurable: false
    });
    const descriptor = render(rootComponent, {
      id: ROOT_DESCRIPTOR_ID,
      node: container
    });
    window.__DESCRIPTOR = descriptor;
    log("descriptor", descriptor);
  }

  // src/index.ts
  window.e = e;
  window.errb = errb;
  window.r = r;
  window.c = c;
  window.createState = createState;
  window.renderApp = renderApp;
  if (!document)
    throw new Error("No document");
  document.dispatchEvent(new CustomEvent("e:init"));
})();
