// Entry point. Bundled into a single classic script (e.js) that exposes the public API as globals.

// Debug logging is compiled out by `bun run build:prod` (see src/debug.ts).

import { e, errb, r } from './h';
import { createState } from './reactivity/state';
import { c } from './reactivity/computed';
import { renderApp } from './app';

Object.assign(window, { e, errb, r, c, createState, renderApp });

// WARN: take another look on this
if (!document) throw new Error('No document');
document.dispatchEvent(new CustomEvent('e:init'));
