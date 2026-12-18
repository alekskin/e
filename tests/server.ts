const TEST_PAGES = [
    'static-render',
    'dynamic-component',
    'dynamic-type',
    'dynamic-attributes',
    'dynamic-children',
    'event-listeners',
    'memory-performance',
    'edge-cases',
    'error-boundary',
    'refs',
    'lifecycles',
];

const file = async (path: string, contentType: string) =>
    new Response(await Bun.file(path).bytes(), { headers: { 'Content-Type': contentType } });

export async function startServer() {
    const routes: Record<string, Response> = {
        // built bundle; run `bun run build` first (or use `bun run test`)
        '/e.js': await file('./e.js', 'text/javascript'),
    };
    for (const name of TEST_PAGES) {
        routes[`/${name}`] = await file(`./tests/${name}.html`, 'text/html');
        routes[`/${name}.js`] = await file(`./tests/${name}.js`, 'text/javascript');
    }

    const server = Bun.serve({ development: true, port: 3002, routes });
    console.info('Serving on port 3002...');
    return server;
}

if (process.env.START_SERVER === 'true') startServer();
