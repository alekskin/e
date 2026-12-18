// Type-level test of the public API (checked by `bun run typecheck`, never executed)
/// <reference path="../../e.d.ts" />
document.addEventListener('e:init', () => {
    const s = createState({ count: 0, items: [{ name: 'a' }], nested: { deep: { v: 1 } } });
    s.onUpdate('count', (v) => v.toFixed());
    s.nested.deep.onUpdate('v', (v) => v + 1);
    // @ts-expect-error unknown field
    s.onUpdate('nope', () => {});
    const ref = r<HTMLInputElement>();
    const total = c(() => s.items.length);
    const App = e('main', { class: () => (s.count ? 'a' : 'b') }, [
        e('input', { ref, value: () => String(total.value), oninput: () => s.count++ }),
        () => s.count > 0 && e('p', () => `n=${s.count}`),
        errb(
            () => e('ul', () => s.items.map((i) => e('li', { key: i.name }, i.name))),
            (err) => `failed: ${err}`,
        ),
        e('br'),
        e('div', 'text').with(() => () => {}),
    ]);
    renderApp(App, document.body);
});
