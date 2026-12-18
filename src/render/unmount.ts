import type { ComponentDescriptor, Ref } from '../types';
import { removeBinding } from '../reactivity/bindings';
import { elementOf, isTextComponent } from './dom';
import * as debug from '../debug';

export function runMountHook(descriptor: ComponentDescriptor) {
    if (typeof descriptor.lifecycleHook.onMount === 'function') {
        const result = descriptor.lifecycleHook.onMount();
        if (typeof result === 'function') descriptor.lifecycleHook.onUnmount = result;
    }
}

export function unbindAndDelete(
    descriptor: ComponentDescriptor,
    options: { deleteMarker?: boolean; deleteComponentBinding?: boolean },
) {
    debug.log('Unbind and delete', descriptor, descriptor.parent);

    descriptor.bindings.forEach((binding) => {
        if (!options.deleteComponentBinding && binding.type === 'component') return;
        removeBinding(binding);
    });

    descriptor.bindings = descriptor.bindings.filter((b) => !options.deleteComponentBinding && b.type === 'component');

    const parentNode = elementOf(descriptor.parent);
    if (options?.deleteMarker && descriptor.markerNode) {
        parentNode.removeChild(descriptor.markerNode);
        delete descriptor.markerNode;
    }

    // TODO: optimize
    for (const child of descriptor.children) {
        unbindAndDelete(child, { deleteMarker: true, deleteComponentBinding: true });
    }

    descriptor.children = [];
    if (descriptor.node && parentNode.contains(descriptor.node)) {
        parentNode.removeChild(descriptor.node);
    }

    const ref = descriptor.rendered && !isTextComponent(descriptor.rendered) && descriptor.rendered.attrs?.ref;
    if (ref) (ref as Ref).ref = undefined;
    descriptor.node = undefined;
    descriptor.rendered = undefined;

    if (typeof descriptor.lifecycleHook.onUnmount === 'function') {
        descriptor.lifecycleHook.onUnmount();
    }
}
