(() => {
  // src/constants.ts
  var ROOT_DESCRIPTOR_ID = "e:root";
  var ERR_BOUNDARY_KEY = "__e_error_boundary";
  var E_COMPONENT_KEY = "__is_e_component";
  var DEFAULT_KEY = "e:key";

  // src/h.ts
  function e(...args) {
    const lifecycleHook = { value: undefined };
    const component = {
      lifecycleHook
    };
    component.with = (h) => {
      lifecycleHook.value = h;
      return component;
    };
    Object.defineProperty(component, E_COMPONENT_KEY, {
      configurable: false,
      enumerable: false,
      value: true,
      writable: false
    });
    component.type = args[0];
    if (args.length === 1) {
      component.attrs = {};
      component.children = [];
      return component;
    }
    if (args.length === 2) {
      const secondArgumentsIsObject = typeof args[1] === "object" && !Array.isArray(args[1]);
      const isComponent = typeof args[1] === "object" && !!args[1][E_COMPONENT_KEY];
      if (isComponent) {
        component.attrs = {};
        component.children = [args[1]];
      } else if (secondArgumentsIsObject) {
        component.attrs = args[1];
        component.children = [];
      } else {
        if (!Array.isArray(args[1]) && typeof args[1] !== "function") {
          component.children = [args[1]];
        }
        component.children = args[1];
      }
      return component;
    }
    component.attrs = args[1];
    component.children = args[2];
    if (!Array.isArray(component.children) && typeof component.children !== "function") {
      component.children = [component.children];
    }
    return component;
  }
  function errb(component, recoverComponent) {
    if (typeof component !== "function")
      return;
    Object.defineProperty(component, ERR_BOUNDARY_KEY, {
      value: recoverComponent,
      enumerable: false,
      writable: false,
      configurable: false
    });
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

  // src/scheduler.ts
  var CURRENT_CYCLE = { key: Symbol(), planned: false };
  var UPDATES_MAP = new WeakMap;
  UPDATES_MAP.set(CURRENT_CYCLE.key, new Map);
  function runUpdatesCycle() {
    const updates = [...UPDATES_MAP.get(CURRENT_CYCLE.key).values()];
    if (updates.length > 0) {
      UPDATES_MAP.delete(CURRENT_CYCLE.key);
      delete CURRENT_CYCLE.key;
      CURRENT_CYCLE.key = Symbol();
      UPDATES_MAP.set(CURRENT_CYCLE.key, new Map);
      CURRENT_CYCLE.planned = false;
      for (const update of updates) {
        update.call(update);
      }
    }
  }
  function planNextCycle() {
    if (CURRENT_CYCLE.planned)
      return;
    CURRENT_CYCLE.planned = true;
    window.requestAnimationFrame(runUpdatesCycle);
  }
  function scheduleNextUpdate(binding) {
    assert(UPDATES_MAP.has(CURRENT_CYCLE.key), "Cannot find updates key for curreny cycle");
    const { id, symbol, key, type } = binding;
    let updateKey = `${id}:${symbol.description}:${key}:${type}`;
    if (binding.type === "attribute")
      updateKey += `:${binding.attributeName}`;
    UPDATES_MAP.get(CURRENT_CYCLE.key).set(updateKey, binding.updateFunction);
    planNextCycle();
  }

  // src/reactivity/tracking.ts
  var UPDATES_STATE = {
    component: new Map,
    type: new Map,
    attributes: new Map,
    attribute: new Map,
    children: new Map,
    computed_value: new Map
  };
  var EVENTS_STATE = {
    buffer: undefined,
    isCapturing: false
  };
  var startCapture = () => {
    const buffer = [];
    EVENTS_STATE.buffer = buffer;
    EVENTS_STATE.isCapturing = true;
    return buffer;
  };
  var stopCapture = () => {
    delete EVENTS_STATE.buffer;
    EVENTS_STATE.isCapturing = false;
  };
  function emit(type, symbol, key) {
    console.group("[EMIT]", type, symbol, key);
    if (type === "get") {
      if (EVENTS_STATE.isCapturing)
        EVENTS_STATE.buffer.push({ key, symbol });
      console.groupEnd();
      return;
    }
    if (type === "set") {
      const bindingsTypes = [
        "component",
        "type",
        "attributes",
        "attribute",
        "children",
        "computed_value"
      ];
      bindingsTypes.forEach((bType) => {
        const objBindings = UPDATES_STATE[bType].get(symbol);
        if (objBindings) {
          console.log("obj bindings", objBindings);
          const propertyBindings = objBindings[key];
          if (propertyBindings) {
            console.log("prop bindings", propertyBindings);
            propertyBindings.forEach((binding) => {
              scheduleNextUpdate(binding);
            });
          }
        }
      });
      console.groupEnd();
    }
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
            return target[prop];
          }
          if (typeof Array.prototype[prop] === "function") {
            return function() {
              const result = this.arr[prop].apply(this.arr, arguments);
              if (result === this.arr) {
                return this;
              }
              return result;
            };
          }
          return this.arr[prop];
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
            this.arr[prop] = this._wrapItem(value);
            this.notify(this.arr);
            return true;
          }
          target[prop] = value;
          return true;
        }
      });
    }
    push(...items) {
      const result = this.arr.push.apply(this.arr, this._wrapItems(items));
      this.notify(this.arr);
      return result;
    }
    pop() {
      const result = this.arr.pop.call(this.arr);
      if (result)
        this.notify(this.arr);
      return this._unwrapItem(result);
    }
    splice(start, deleteCount, ...rest) {
      const items = this._wrapItems(rest);
      const result = this.arr.splice.call(this.arr, start, deleteCount, ...items);
      this.notify(this.arr);
      return this._unwrapItems(result);
    }
    sort(compareFn) {
      const result = this.arr.sort.call(this.arr, compareFn);
      this.notify(this.arr);
      return result;
    }
    shift() {
      const result = this.arr.shift.call(this.arr);
      if (result)
        this.notify(this.arr);
      return this._unwrapItem(result);
    }
    unshift(...rest) {
      const items = this._wrapItems(rest);
      const result = this.arr.unshift.apply(this.arr, items);
      this.notify(this.arr);
      return result;
    }
    reverse() {
      this.arr.reverse.call(this.arr);
      this.notify(this.arr);
      return this;
    }
    fill(value, start, end) {
      this.arr.fill.call(this.arr, this._wrapItem(value), start, end);
      this.notify(this.arr);
      return this;
    }
    onUpdate() {}
    _wrapItem(item) {
      if (item && typeof item === "object") {
        return createState(item);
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
      const result = [];
      for (const item of items) {
        result.push(this._wrapItem(item));
      }
      return result;
    }
    _unwrapItems(items) {
      const result = [];
      for (const item of items) {
        result.push(this._unwrapItem(item));
      }
      return result;
    }
  }

  // src/reactivity/state.ts
  function createState(obj, parentSymbol, parentKey, parentCallbacks) {
    assert(Boolean(obj), "Cannot create state of nullish value");
    assert(typeof obj === "object", "Cannot create state of plain value. Please, use Object or Array");
    const s = parentSymbol || Symbol(generateRandomId());
    const callbacks = parentCallbacks || new Map;
    const notifyUpdate = (key, symbol, value) => {
      emit("set", symbol, key);
      if (callbacks.has(key)) {
        callbacks.get(key).forEach((cb) => cb(value));
      }
    };
    if (Array.isArray(obj)) {
      const wrappedArr = new ArrayWithNotify(obj, (newValue) => notifyUpdate(parentKey, parentSymbol, newValue));
      return wrappedArr;
    }
    const handler = {
      set(target, p, newValue, receiver) {
        if (Reflect.get(target, p, receiver) == newValue)
          return true;
        const result = Reflect.set(target, p, Array.isArray(newValue) ? createState(newValue, s, p, callbacks) : newValue, receiver);
        notifyUpdate(p, s, newValue);
        return result;
      },
      get(target, p, receiver) {
        if (p !== "onUpdate")
          emit("get", s, p);
        return Reflect.get(target, p, receiver);
      }
    };
    const state = {};
    for (const v in obj) {
      assert(v !== "onUpdate", "`onUpdate` is a reserved key");
      if (Array.isArray(obj[v])) {
        state[v] = createState(obj[v], s, v, callbacks);
      } else if (typeof obj[v] === "object" && Boolean(obj[v])) {
        state[v] = createState(obj[v]);
      } else {
        state[v] = obj[v];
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
    const container = createState({ value });
    buffer.forEach(({ key, symbol }) => {
      if (!UPDATES_STATE.computed_value.has(symbol)) {
        UPDATES_STATE.computed_value.set(symbol, {});
      }
      const state = UPDATES_STATE.computed_value.get(symbol);
      if (!(key in state)) {
        state[key] = [];
      }
      const valueBinding = {
        id: generateRandomId(),
        type: "computed_value",
        key,
        symbol,
        updateFunction: () => {
          console.log("update computed");
          container.value = fn();
        }
      };
      state[key].push(valueBinding);
    });
    return container;
  }

  // src/render/dom.ts
  function isTextComponent(component) {
    return component.type === "textnode";
  }
  function isComponent(component) {
    return Boolean(component);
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
          node.setAttribute(attribute, value.toString());
      }
      return;
    }
    if (typeof value === "boolean") {
      node[attribute] = Boolean(value);
      return;
    }
    if (attribute === "value") {
      node.value = value ? value.toString() : "";
      return;
    }
    if (attribute === "style" && typeof value === "object") {
      node.style = null;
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
    console.log("refObj", refObj);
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
      setOrUpdateAttribute(node, attr, component.attrs[attr], undefined);
    }
    return node;
  }

  // src/render/error-boundary.ts
  function withErrorBoundary(fn) {
    return function(descriptor, ...args) {
      try {
        fn(descriptor, ...args);
      } catch (err) {
        console.groupEnd();
        console.error("error caught", err);
        console.log("Error boundary?", descriptor.renderErrorBoundary);
        if (descriptor.renderErrorBoundary) {
          descriptor.renderErrorBoundary(err);
        } else {
          throw err;
        }
      }
    };
  }
  function renderErrorBoundary(descriptor, err) {
    console.group("Render error boundary");
    console.log("descriptor", descriptor, err);
    assert(!!descriptor.errorBoundaryComponent, "Cannot render absent error boundary");
    assert(typeof descriptor.errorBoundaryComponent === "function", "Cannot render absent error boundary");
    if (descriptor.parent.node.contains(descriptor.node)) {
      descriptor.parent.node.removeChild(descriptor.node);
      console.log("removing child", descriptor.parent.node, descriptor.node);
    }
    descriptor.node = undefined;
    descriptor.rendered = undefined;
    const renderResult = renderUnbindedComponent(descriptor.errorBoundaryComponent(err), descriptor.parent.node, descriptor.markerNode);
    descriptor.rendered = { ...renderResult.rendered, errorBoundaryRendered: true };
    descriptor.node = renderResult.node;
  }
  var renderUnbinded = withErrorBoundary((descriptor, component) => {
    console.group("Unbinded component", descriptor);
    if (component)
      descriptor.component = component;
    let rendered = undefined;
    if (typeof descriptor.component === "function") {
      console.log("its a function btw");
      const result = descriptor.component();
      if (!isComponent(result)) {
        console.log("its not a component");
        console.groupEnd();
        return { rendered: undefined, node: undefined };
      }
      if (typeof result === "string") {
        console.log("its resulted as textnode", result);
        rendered = {
          type: "textnode",
          attrs: {},
          children: result
        };
      } else {
        console.log("its resulted as component", result);
        rendered = {
          type: result.type,
          attrs: result.attrs || {},
          children: result.children
        };
      }
    } else if (typeof descriptor.component === "string") {
      console.log("its a string", descriptor.component);
      rendered = {
        type: "textnode",
        attrs: {},
        children: descriptor.component
      };
    } else {
      rendered = {
        type: descriptor.component.type,
        attrs: descriptor.component.attrs || {},
        children: descriptor.component.children
      };
      console.log("component rendered", rendered);
    }
    if (typeof rendered.type === "function") {
      console.log("eval type");
      rendered.type = rendered.type();
    }
    if (typeof rendered.attrs === "function") {
      console.log("eval attrs");
      rendered.attrs = rendered.attrs();
    }
    if (typeof rendered.children === "function") {
      console.log("eval children");
      rendered.children = rendered.children();
    }
    rendered.attrs = { ...rendered.attrs };
    for (const attr in rendered.attrs) {
      if (typeof rendered.attrs[attr] === "function" && !attr.startsWith("on")) {
        rendered.attrs[attr] = rendered.attrs[attr]();
      }
    }
    assert(typeof rendered.type !== "function", "Cannot proceed with function type");
    assert(!!rendered.type, "Cannot render nullish element");
    assert(typeof rendered.attrs !== "function", "Cannot proceed with function attributes");
    assert(typeof rendered.children !== "function", "Cannot proceed with function children");
    if (rendered.attrs) {
      assert(Object.keys(rendered.attrs).every((k) => k.startsWith("on") || typeof rendered.attrs[k] !== "function"));
    }
    const oldNode = descriptor.node;
    if (document.body.contains(oldNode))
      oldNode.parentNode.removeChild(oldNode);
    descriptor.node = createElement(rendered);
    const children = [];
    if (rendered.type !== "textnode") {
      if (typeof rendered.children === "string") {
        rendered.children = [rendered.children];
      }
      console.log("rendering children", rendered.children.map((x) => x), descriptor.children.map((x) => x));
      assert(rendered.children.length >= descriptor.children.length, "Children size is different");
      assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
      for (let i = 0;i < rendered.children.length; i++) {
        const child = descriptor.children[i];
        if (!child) {
          render(rendered.children[i], descriptor, {
            appendImmediately: true
          });
        } else {
          if (child.type === "dynamic") {
            delete child.markerNode;
            child.markerNode = new Comment(child.id);
            descriptor.node.appendChild(child.markerNode);
          }
          renderUnbinded(child, rendered.children[i]);
        }
      }
      rendered.children = children;
    }
    descriptor.rendered = rendered;
    console.log("about to insert", descriptor.id, descriptor.node, descriptor.markerNode);
    if (descriptor.markerNode) {
      descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode);
    } else {
      descriptor.parent.node.appendChild(descriptor.node);
    }
    console.groupEnd();
  });
  function recoverComponent(descriptor) {
    console.group("[RECOVER]", descriptor.id);
    assert(descriptor.rendered && descriptor.rendered.errorBoundaryRendered, "Cannot recover actual component");
    if (hasParentCaughtError(descriptor))
      return;
    if (document.body.contains(descriptor.node)) {
      console.log("Removing error boundary component");
      descriptor.node.parentNode.removeChild(descriptor.node);
    }
    descriptor.node = undefined;
    descriptor.rendered = undefined;
    renderUnbinded(descriptor);
    console.groupEnd();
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
  function renderUnbindedComponent(component, parentNode, marker) {
    console.group("Unbinded component");
    let rendered = undefined;
    if (typeof component === "function") {
      console.log("its a function btw");
      const result = component();
      if (!isComponent(result)) {
        console.log("its not a component");
        console.groupEnd();
        return { rendered: undefined, node: undefined };
      }
      if (typeof result === "string") {
        console.log("its resulted as textnode", result);
        rendered = {
          type: "textnode",
          attrs: {},
          children: result
        };
      } else {
        console.log("its resulted as component", result);
        rendered = {
          type: result.type,
          attrs: result.attrs || {},
          children: result.children
        };
      }
    } else if (typeof component === "string") {
      console.log("its a string", component);
      rendered = {
        type: "textnode",
        attrs: {},
        children: component
      };
    } else {
      rendered = {
        type: component.type,
        attrs: component.attrs || {},
        children: component.children
      };
      console.log("component rendered", rendered);
    }
    if (typeof rendered.type === "function") {
      console.log("eval type");
      rendered.type = rendered.type();
    }
    if (typeof rendered.attrs === "function") {
      console.log("eval attrs");
      rendered.attrs = rendered.attrs();
    }
    if (typeof rendered.children === "function") {
      console.log("eval children");
      rendered.children = rendered.children();
    }
    rendered.attrs = { ...rendered.attrs };
    for (const attr in rendered.attrs) {
      if (typeof rendered.attrs[attr] === "function" && !attr.startsWith("on")) {
        rendered.attrs[attr] = rendered.attrs[attr]();
      }
    }
    assert(typeof rendered.type !== "function", "Cannot proceed with function type");
    assert(!!rendered.type, "Cannot render nullish element");
    assert(typeof rendered.attrs !== "function", "Cannot proceed with function attributes");
    assert(typeof rendered.children !== "function", "Cannot proceed with function children");
    if (rendered.attrs) {
      assert(Object.keys(rendered.attrs).every((k) => k.startsWith("on") || typeof rendered.attrs[k] !== "function"));
    }
    const node = createElement(rendered);
    const children = [];
    if (rendered.type !== "textnode") {
      if (typeof rendered.children === "string") {
        rendered.children = [rendered.children];
      }
      console.log("rendering children", rendered.children);
      assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
      for (const child of rendered.children) {
        const res = renderUnbindedComponent(child, node);
        if (res.rendered)
          children.push(res.rendered);
      }
      rendered.children = children;
    }
    if (marker)
      parentNode.insertBefore(node, marker);
    else
      parentNode.appendChild(node);
    console.groupEnd();
    return { rendered, node };
  }

  // src/update/reconcile.ts
  function childrenToKeys(children) {
    const keysTracker = new Map;
    const keys = [];
    for (let i = 0;i < children.length; i++) {
      const key = getKeyFromAttributes(children[i]);
      if (!keysTracker.has(key))
        keysTracker.set(key, 1);
      const currentCount = keysTracker.get(key);
      keys.push(`${key}::${currentCount}`);
      keysTracker.set(key, currentCount + 1);
    }
    return keys;
  }
  function getKeyFromAttributes(comp) {
    const component = typeof comp === "function" ? comp() : comp;
    if (!component)
      return DEFAULT_KEY;
    if (typeof component === "string")
      return component || DEFAULT_KEY;
    if (typeof component === "object" && component.type === "textnode") {
      const children = typeof component.children === "function" ? component.children() : component.children;
      return children || DEFAULT_KEY;
    }
    let attrs;
    attrs = typeof component === "object" ? component.attrs : {};
    if (typeof attrs === "function")
      attrs = attrs();
    let key = undefined;
    if (attrs && typeof attrs.key !== "undefined")
      key = attrs.key;
    if (typeof key === "function")
      key = key();
    return key || DEFAULT_KEY;
  }
  function updateChildrenOrder(parent, oldOrder, newOrder) {
    const newKeys = new Set(newOrder.map(({ key }) => key));
    const oldIndexMap = new Map(oldOrder.map(({ key }, i) => [key, i]));
    const newIndexToOldIndex = newOrder.map(({ key }) => oldIndexMap.has(key) ? oldIndexMap.get(key) : -1);
    const filtered = newIndexToOldIndex.map((val, i) => ({ val, i })).filter((x) => x.val !== -1);
    const lis = computeLIS(filtered.map((x) => x.val));
    const keepSet = new Set(lis);
    let lastDescriptor = null;
    for (let i = newOrder.length - 1;i >= 0; i--) {
      const { key, descriptor } = newOrder[i];
      const oldIndex = oldIndexMap.get(key);
      if (oldIndex === undefined || !keepSet.has(oldIndex)) {
        if (lastDescriptor && !parent.node.contains(lastDescriptor.node))
          continue;
        parent.node.insertBefore(descriptor.node, lastDescriptor ? lastDescriptor.node : undefined);
        if (descriptor.type === "dynamic") {
          if (!descriptor.markerNode)
            descriptor.markerNode = new Comment(descriptor.id);
          parent.node.insertBefore(descriptor.markerNode, lastDescriptor ? lastDescriptor.node : undefined);
        }
      }
      lastDescriptor = descriptor;
    }
    oldOrder.forEach(({ key, descriptor }) => {
      if (!newKeys.has(key)) {
        unbindAndDelete(descriptor, { deleteComponentBinding: true, deleteMarker: true });
      }
    });
  }
  function computeLIS(sequence) {
    if (!sequence || sequence.length === 0)
      return [];
    const piles = [];
    const predecessors = Array(sequence.length).fill(-1);
    const pileTops = [];
    for (let i = 0;i < sequence.length; i++) {
      const num = sequence[i];
      let left = 0, right = piles.length;
      while (left < right) {
        const mid = Math.floor((left + right) / 2);
        if (sequence[piles[mid]] < num)
          left = mid + 1;
        else
          right = mid;
      }
      if (left >= piles.length) {
        piles.push(i);
      } else {
        piles[left] = i;
      }
      if (left > 0)
        predecessors[i] = piles[left - 1];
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

  // src/update/updates.ts
  var componentUpdateFunction = withErrorBoundary((descriptor) => {
    console.group("[UPDATE] component");
    console.info("descriptor", descriptor);
    assert(typeof descriptor.component === "function", "Cannot perform update on non-function-component");
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
      recoverComponent(descriptor);
      return;
    }
    if (hasParentCaughtError(descriptor))
      return;
    const rendered = typeof descriptor.component === "function" ? evalAndBindUpdate(descriptor, descriptor.component, "component") : descriptor.component;
    if (rendered && descriptor.rendered) {
      if (typeof rendered === "string") {
        if (isTextComponent(descriptor.rendered)) {
          console.log("update text");
          descriptor.rendered.children = rendered;
          descriptor.node.data = rendered;
          return;
        } else {
          console.log("render text instead of a component");
          const textNode = new Text(rendered);
          descriptor.parent.node.replaceChild(textNode, descriptor.node);
          descriptor.node = textNode;
          descriptor.rendered = {
            type: "textnode",
            attrs: {},
            children: rendered
          };
        }
      } else {
        if (typeof descriptor.rendered === "string") {
          console.log("Change from component to text");
        } else {
          console.log("Update component");
        }
        unbindAndDelete(descriptor, { deleteMarker: false });
        renderAndBindConditional(descriptor, rendered);
      }
      console.groupEnd();
      return;
    }
    if (rendered && !descriptor.rendered) {
      console.log("Component appeared", "rendered:", { ...descriptor.rendered });
      renderAndBindConditional(descriptor, rendered);
      console.groupEnd();
      return;
    }
    if (!rendered && descriptor.rendered) {
      console.log("Component removed");
      unbindAndDelete(descriptor, { deleteMarker: false });
      console.groupEnd();
      return;
    }
    console.groupEnd();
  });
  var typeUpdateFunction = withErrorBoundary((descriptor) => {
    console.group("[UPDATE] Type");
    assert(descriptor.rendered, "Cannot update type on falsy element");
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
      recoverComponent(descriptor);
      return;
    }
    const component = typeof descriptor.component === "function" ? descriptor.component() : descriptor.component;
    assert(Boolean(component), "Cannot perform type update on falsy component");
    assert(typeof component === "object", "Cannot perform type update on text node");
    assert(typeof component.type === "function", "Cannot update type with a static descriptor");
    const newType = component.type();
    if (newType === descriptor.rendered.type) {
      console.log("Type didnt change");
      console.groupEnd();
      return;
    }
    const attributesRaw = typeof component.attrs === "function" ? component.attrs() : component.attrs;
    const attrs = { ...attributesRaw || {} };
    for (const attr in attrs) {
      if (typeof attrs[attr] === "function" && !attr.startsWith("on")) {
        attrs[attr] = attrs[attr].call(attrs[attr]);
      }
    }
    const newElem = createElement({ type: newType, attrs, children: undefined });
    const prevElem = descriptor.node;
    newElem.replaceChildren(...prevElem.childNodes);
    descriptor.rendered.type = newType;
    descriptor.parent.node.replaceChild(newElem, prevElem);
    descriptor.node = newElem;
    descriptor.children.forEach((d) => d.parent.node = newElem);
    console.log("Type updated");
    console.groupEnd();
  });
  var attributesUpdateFunction = withErrorBoundary((descriptor) => {
    console.log("[UPDATE] Attributes", descriptor);
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
      recoverComponent(descriptor);
      return;
    }
    const component = typeof descriptor.component === "function" ? descriptor.component() : descriptor.component;
    if (!component) {
      console.log("No component");
      console.groupEnd();
      return;
    }
    assert(typeof component === "object", "Cannot update attributes on a text component");
    assert(typeof component.attrs === "function", "Cannot perform attributes updates for static attrs");
    if (!descriptor.rendered) {
      console.log("Nothing rendered");
      console.groupEnd();
      return;
    }
    const newAttributes = {};
    for (const prevAttr of Object.keys(descriptor.rendered.attrs)) {
      newAttributes[prevAttr] = undefined;
    }
    Object.assign(newAttributes, component.attrs());
    for (const attr in newAttributes) {
      if (typeof newAttributes[attr] === "function" && !attr.startsWith("on")) {
        newAttributes[attr] = evalAndBindUpdate(descriptor, newAttributes[attr], "attribute", attr);
      }
      if (newAttributes[attr] !== descriptor.rendered.attrs[attr]) {
        console.log("Update attribute", attr);
        setOrUpdateAttribute(descriptor.node, attr, newAttributes[attr], descriptor.rendered.attrs[attr]);
        descriptor.rendered.attrs[attr] = newAttributes[attr];
      }
    }
    console.groupEnd();
  });
  var attributeUpdateFunction = withErrorBoundary((descriptor, attribute) => {
    console.group("[UPDATE] Attribute", attribute, descriptor);
    assert(!!descriptor.rendered, "Cannot perform attribute update on non-existent component");
    assert(descriptor.rendered.type !== "textnode", "Cannot update attributes on a text component");
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
      recoverComponent(descriptor);
      return;
    }
    const component = typeof descriptor.component === "function" ? descriptor.component() : descriptor.component;
    assert(typeof component === "object", "Cannot update attributes on a plain or non-existent component");
    const attrs = typeof component.attrs === "function" ? component.attrs() : component.attrs;
    assert(typeof attrs[attribute] === "function", `Cannot perform static attribute "${attribute}" update`);
    const attributeValue = attrs[attribute]();
    if (attributeValue === descriptor.rendered.attrs[attribute]) {
      console.log("Attribute didnt change");
      console.groupEnd();
      return;
    }
    setOrUpdateAttribute(descriptor.node, attribute, attributeValue, descriptor.rendered.attrs[attribute]);
    descriptor.rendered.attrs[attribute] = attributeValue;
    console.log("Attribute updated");
    console.groupEnd();
  });
  var childrenUpdateFunction = withErrorBoundary((descriptor) => {
    console.group("[UPDATE] Children", descriptor);
    if (descriptor.rendered && descriptor.rendered.errorBoundaryRendered) {
      recoverComponent(descriptor);
      return;
    }
    const component = typeof descriptor.component === "function" ? descriptor.component() : descriptor.component;
    if (!component) {
      console.log("No component");
      console.groupEnd();
      return;
    }
    if (!descriptor.rendered) {
      console.log("Nothing rendered");
      console.groupEnd();
      return;
    }
    assert(typeof component === "object", "Cannot update children on plain component");
    assert(typeof component.children === "function", "Cannot update static children list");
    let newChildren = component.children();
    if (typeof newChildren === "string")
      newChildren = [newChildren];
    if (!newChildren)
      newChildren = [];
    console.log("new children", newChildren);
    console.log("prev children", descriptor.children.map((c) => c.rendered));
    const prevDescriptors = descriptor.children;
    const prevDescriptorsKeys = childrenToKeys(descriptor.children.map((d) => d.component));
    const newChildrenKeys = childrenToKeys(newChildren);
    const prevDescriptorsByKey = prevDescriptors.reduce((m, d, i) => {
      const key = prevDescriptorsKeys[i];
      m.set(key, d);
      return m;
    }, new Map);
    const newDescriptors = newChildren.map((nc, i) => {
      const key = newChildrenKeys[i];
      const prev = prevDescriptorsByKey.get(key);
      if (prev)
        return prev;
      return render(nc, descriptor, { appendImmediately: false });
    });
    const oldOrder = prevDescriptors.map((descriptor, i) => ({ key: prevDescriptorsKeys[i], descriptor }));
    const newOrder = newDescriptors.map((descriptor, i) => ({ key: newChildrenKeys[i], descriptor }));
    updateChildrenOrder(descriptor, oldOrder, newOrder);
    descriptor.children = newDescriptors;
    console.log("Children updated", prevDescriptors, newChildren);
    console.groupEnd();
  });

  // src/render/render.ts
  function unbindAndDelete(descriptor, options) {
    console.log("Unbind and delete", descriptor, descriptor.parent);
    descriptor.bindings.forEach((binding) => {
      if (!options.deleteComponentBinding && binding.type === "component")
        return;
      const stateUpdatesMap = UPDATES_STATE[binding.type].get(binding.symbol);
      if (!stateUpdatesMap)
        return;
      const propertyBindings = stateUpdatesMap[binding.key];
      if (!propertyBindings)
        return;
      stateUpdatesMap[binding.key] = propertyBindings.filter((b) => b.id !== binding.id);
    });
    descriptor.bindings = descriptor.bindings.filter((b) => !options.deleteComponentBinding && b.type === "component");
    if (options?.deleteMarker && descriptor.markerNode) {
      descriptor.parent.node.removeChild(descriptor.markerNode);
      delete descriptor.markerNode;
    }
    for (const child of descriptor.children) {
      unbindAndDelete(child, { deleteMarker: true, deleteComponentBinding: true });
    }
    descriptor.children = [];
    if (descriptor.parent.node.contains(descriptor.node)) {
      descriptor.parent.node.removeChild(descriptor.node);
    }
    if (descriptor.rendered && !isTextComponent(descriptor.rendered) && descriptor.rendered.attrs?.ref)
      descriptor.rendered.attrs.ref.ref = undefined;
    descriptor.node = undefined;
    descriptor.rendered = undefined;
    if (typeof descriptor.lifecycleHook.onUnmount === "function") {
      descriptor.lifecycleHook.onUnmount();
    }
  }
  function renderAndBindConditional(descriptor, r) {
    let rendered = undefined;
    if (typeof r === "string") {
      rendered = {
        type: "textnode",
        attrs: undefined,
        children: r
      };
    } else {
      rendered = {
        type: r.type,
        attrs: r.attrs,
        children: r.children
      };
      if (!descriptor.lifecycleHook.onMount) {
        descriptor.lifecycleHook.onMount = r.lifecycleHook.value;
      }
    }
    if (typeof rendered.type === "function") {
      rendered.type = evalAndBindUpdate(descriptor, rendered.type, "type");
    }
    if (typeof rendered.attrs === "function") {
      rendered.attrs = evalAndBindUpdate(descriptor, rendered.attrs, "attributes");
    }
    if (typeof rendered.children === "function") {
      rendered.children = evalAndBindUpdate(descriptor, rendered.children, "children");
    }
    if (rendered.attrs) {
      rendered.attrs = { ...rendered.attrs };
      for (const attr in rendered.attrs) {
        if (typeof rendered.attrs[attr] === "function" && !attr.startsWith("on")) {
          rendered.attrs[attr] = evalAndBindUpdate(descriptor, rendered.attrs[attr], "attribute", attr);
        }
      }
    }
    assert(typeof rendered.type !== "function", "Cannot proceed with function type");
    assert(typeof rendered.attrs !== "function", "Cannot proceed with function attributes");
    assert(typeof rendered.children !== "function", "Cannot proceed with function children");
    if (rendered.attrs) {
      assert(Object.keys(rendered.attrs).every((k) => k.startsWith("on") || typeof rendered.attrs[k] !== "function"));
    }
    descriptor.rendered = rendered;
    descriptor.node = createElement(descriptor.rendered);
    if (rendered.type !== "textnode") {
      if (typeof rendered.children === "string") {
        rendered.children = [rendered.children];
      }
      assert(Array.isArray(rendered.children), `Children of ${rendered.type} should be an array`);
      for (const child of rendered.children) {
        descriptor.children.push(render(child, descriptor));
      }
    }
    assert(!!descriptor.markerNode, "Cannot insert dynamic component without a marker");
    descriptor.parent.node.insertBefore(descriptor.node, descriptor.markerNode);
    if (typeof descriptor.lifecycleHook.onMount === "function") {
      const result = descriptor.lifecycleHook.onMount();
      if (typeof result === "function")
        descriptor.lifecycleHook.onUnmount = result;
    }
    return descriptor;
  }
  function evalAndBindUpdate(descriptor, update, type, arg0) {
    console.log("[EVAL]", descriptor, type);
    if (!descriptor)
      console.warn("absent descriptor", update, type, arg0);
    const buffer = startCapture();
    let err;
    let result;
    try {
      result = update.call(update);
    } catch (e) {
      err = e;
    }
    stopCapture();
    for (const { key, symbol } of buffer) {
      const symbolBindings = UPDATES_STATE[type].get(symbol);
      if (symbolBindings) {
        const propertyBindings = symbolBindings[key];
        if (propertyBindings) {
          const bindingExist = Boolean(propertyBindings.find((b) => b.id == descriptor.id && b.type === type && (b.type === "attribute" ? b.attributeName === arg0 : true)));
          if (bindingExist) {
            console.log("[EVAL]", "Binding exist", type, key);
            continue;
          }
          if (type === "component") {
            let d = descriptor;
            if (typeof d === "undefined")
              console.log("[NOT FOUND] descriptor is undefined");
            while (d && d.id !== ROOT_DESCRIPTOR_ID) {
              for (const binding of propertyBindings) {
                if (binding.id === d.id) {
                  console.log("[EARLY EXIT]");
                  if (err)
                    throw err;
                  return result;
                }
              }
              d = d.parent;
            }
          }
        }
      }
      let binding;
      switch (type) {
        case "type": {
          const typeBinding = {
            id: descriptor.id,
            type,
            key,
            symbol,
            descriptor,
            updateFunction: () => typeUpdateFunction(descriptor)
          };
          binding = typeBinding;
          break;
        }
        case "component": {
          const componentBinding = {
            id: descriptor.id,
            type,
            key,
            symbol,
            descriptor,
            updateFunction: () => componentUpdateFunction(descriptor)
          };
          binding = componentBinding;
          break;
        }
        case "attributes": {
          const attributesBinding = {
            id: descriptor.id,
            type,
            key,
            symbol,
            descriptor,
            updateFunction: () => attributesUpdateFunction(descriptor)
          };
          binding = attributesBinding;
          break;
        }
        case "attribute": {
          const attributeBinding = {
            id: descriptor.id,
            type: "attribute",
            attributeName: arg0 || "",
            key,
            symbol,
            descriptor,
            updateFunction: () => attributeUpdateFunction(descriptor, arg0 || "")
          };
          binding = attributeBinding;
          break;
        }
        case "children": {
          const childrenBinding = {
            id: descriptor.id,
            type: "children",
            key,
            symbol,
            descriptor,
            updateFunction: () => childrenUpdateFunction(descriptor)
          };
          binding = childrenBinding;
          break;
        }
        default:
          throw new Error(`Unknown binding type: ${type}`);
      }
      console.log("[EVAL]", "Binding created", binding);
      assert(!!binding, "Binding was not set");
      descriptor.bindings.push(binding);
      if (!UPDATES_STATE[type].has(symbol)) {
        UPDATES_STATE[type].set(symbol, {});
      }
      const state = UPDATES_STATE[type].get(symbol);
      if (!(key in state)) {
        state[key] = [];
      }
      state[key].push(binding);
    }
    if (err)
      throw err;
    return result;
  }
  function render(component, parent, options) {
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
    if ((typeof component === "function" || typeof component === "object") && ERR_BOUNDARY_KEY in component) {
      descriptor.errorBoundaryComponent = component[ERR_BOUNDARY_KEY];
      descriptor.renderErrorBoundary = (err) => setTimeout(() => renderErrorBoundary(descriptor, err), 1);
    } else if (parent.renderErrorBoundary) {
      descriptor.renderErrorBoundary = parent.renderErrorBoundary;
    }
    const appendImmediately = options && options.appendImmediately !== undefined ? options.appendImmediately : true;
    console.group("RENDER");
    console.log("rendering", component, "in", parent);
    withErrorBoundary((descriptor) => {
      let rendered = undefined;
      if (typeof component === "function") {
        console.log("its a function btw");
        if (appendImmediately) {
          descriptor.markerNode = new Comment(descriptor.id);
          parent.node.appendChild(descriptor.markerNode);
        }
        descriptor.type = "dynamic";
        const result = evalAndBindUpdate(descriptor, component, "component");
        if (!isComponent(result)) {
          console.log("its not a component");
          console.groupEnd();
          rendered = undefined;
          descriptor.rendered = undefined;
          return descriptor;
        }
        if (typeof result === "string" || typeof result === "object" && result.type === "textnode") {
          console.log("its resulted as textnode", result);
          if (typeof component === "object") {
            rendered = result;
          } else {
            rendered = {
              type: "textnode",
              attrs: {},
              children: result
            };
          }
        } else {
          console.log("its resulted as component", result);
          rendered = {
            type: result.type,
            attrs: result.attrs || {},
            children: result.children
          };
          descriptor.lifecycleHook.onMount = result.lifecycleHook.value;
        }
      } else if (typeof component === "string" || typeof component === "object" && component.type === "textnode") {
        console.log("its a string", component);
        if (typeof component === "object") {
          rendered = component;
        } else {
          rendered = {
            type: "textnode",
            attrs: {},
            children: component
          };
        }
      } else {
        rendered = {
          type: component.type,
          attrs: component.attrs || {},
          children: component.children
        };
        descriptor.lifecycleHook.onMount = component.lifecycleHook.value;
        console.log("component rendered", rendered);
      }
      if (typeof rendered.type === "function") {
        console.log("eval type");
        rendered.type = evalAndBindUpdate(descriptor, rendered.type, "type");
      }
      if (typeof rendered.attrs === "function") {
        console.log("eval attrs");
        rendered.attrs = evalAndBindUpdate(descriptor, rendered.attrs, "attributes") || {};
      }
      if (typeof rendered.children === "function") {
        console.log("eval children");
        rendered.children = evalAndBindUpdate(descriptor, rendered.children, "children") || [];
      }
      rendered.attrs = { ...rendered.attrs };
      for (const attr in rendered.attrs) {
        if (typeof rendered.attrs[attr] === "function" && !attr.startsWith("on")) {
          rendered.attrs[attr] = evalAndBindUpdate(descriptor, rendered.attrs[attr], "attribute", attr);
        }
      }
      assert(typeof rendered.type !== "function", "Cannot proceed with function type");
      assert(!!rendered.type, "Cannot render nullish element");
      assert(typeof rendered.attrs !== "function", "Cannot proceed with function attributes");
      assert(typeof rendered.children !== "function", "Cannot proceed with function children");
      if (rendered.attrs) {
        assert(Object.keys(rendered.attrs).every((k) => k.startsWith("on") || typeof rendered.attrs[k] !== "function"));
      }
      descriptor.rendered = rendered;
      descriptor.node = createElement(descriptor.rendered);
      if (descriptor.rendered.type !== "textnode") {
        if (typeof descriptor.rendered.children === "string") {
          descriptor.rendered.children = [descriptor.rendered.children];
        }
        console.log("rendering children", descriptor.rendered.children);
        assert(Array.isArray(descriptor.rendered.children), `Children of ${descriptor.rendered.type} should be an array`);
        for (const child of descriptor.rendered.children) {
          descriptor.children.push(render(child, descriptor));
        }
      }
      if (appendImmediately) {
        if (descriptor.type === "dynamic")
          parent.node.insertBefore(descriptor.node, descriptor.markerNode);
        else
          parent.node.appendChild(descriptor.node);
        if (typeof descriptor.lifecycleHook.onMount === "function") {
          const result = descriptor.lifecycleHook.onMount();
          if (typeof result === "function")
            descriptor.lifecycleHook.onUnmount = result;
        }
      }
    })(descriptor);
    console.groupEnd();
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
    console.log("descriptor", descriptor);
  }

  // src/index.ts
  Object.assign(window, { e, errb, r, c, createState, renderApp });
  if (!document)
    throw new Error("No document");
  document.dispatchEvent(new CustomEvent("e:init"));
})();
