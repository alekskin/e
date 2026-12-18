// Entry point. Bundled into a single classic script (e.js) that exposes the public API as globals.

// consoles causing huge performance deterioration
// uncomment for memory-performance tests
// console.group = () => void 0
// console.groupEnd = () => void 0
// console.log = () => void 0
// console.info = () => void 0

import { e, errb, r } from './h';
import { createState } from './reactivity/state';
import { c } from './reactivity/computed';
import { renderApp } from './app';

Object.assign(window, { e, errb, r, c, createState, renderApp });

// WARN: take another look on this
if (!document) throw new Error('No document');
document.dispatchEvent(new CustomEvent('e:init'));
