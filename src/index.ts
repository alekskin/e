// Entry point. Bundled into a single classic script (e.js) that exposes the public API as globals.

// Debug logging is compiled out by `bun run build:prod` (see src/debug.ts).

import { e, errb, r } from './h';
import { createState } from './reactivity/state';
import { c } from './reactivity/computed';
import { renderApp } from './app';

// assigned one by one, so each implementation is checked against its declaration in e.d.ts
window.e = e;
window.errb = errb;
window.r = r;
window.c = c;
window.createState = createState;
window.renderApp = renderApp;

// WARN: take another look on this
if (!document) throw new Error('No document');
document.dispatchEvent(new CustomEvent('e:init'));
