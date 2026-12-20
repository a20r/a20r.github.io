// Runs the Worker handler under plain Node so the page can be developed against http://localhost:8787/interpret.
// Owner: Engineer D. Usage: node dev-server.mjs [port] [--mock]
// Without ANTHROPIC_API_KEY (or with --mock) it answers from mock-anthropic.mjs. With a key it calls the live API.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { handle } from './src/handler.mjs';
import { BEHAVIOURS, startMock } from './mock-anthropic.mjs';

/** Starts the HTTP front for the handler. `env` plays the part of the Worker's bindings. */
export async function startDevServer({ port = 8787, env = {} } = {}) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    });
    const response = await handle(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });
  return {
    port: server.address().port,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(resolve);
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const port = Number(args.find((a) => /^\d+$/.test(a)) ?? process.env.PORT ?? 8787);
  const live = Boolean(process.env.ANTHROPIC_API_KEY) && !args.includes('--mock');
  // Localhost origins are allowed here only. The deployed Worker ships with ALLOW_LOCALHOST off.
  const env = { ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS, ALLOW_LOCALHOST: '1' };
  if (live) {
    env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
    env.ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL;
    console.log('Mode: live. Readings come from the Anthropic API and are billed to the key in ANTHROPIC_API_KEY.');
  } else {
    const mockPort = Number(process.env.MOCK_PORT ?? 8788);
    const mock = await startMock({ port: mockPort, quiet: false }).catch((error) => {
      if (error.code !== 'EADDRINUSE') throw error;
      console.error(`Port ${mockPort} is in use. Stop the process holding it or set MOCK_PORT to a free port.`);
      process.exit(1);
    });
    env.ANTHROPIC_API_KEY = 'mock-key';
    env.ANTHROPIC_BASE_URL = mock.url;
    console.log(`Mode: mock. Readings are canned by the mock on ${mock.url} and are labelled "Mock reading:". No model is called.`);
    console.log(`Type mock:<name> as the answer to trigger a failure. Names: ${BEHAVIOURS.filter((b) => !['auto', 'reading', 'raw'].includes(b)).join(', ')}.`);
  }
  const server = await startDevServer({ port, env }).catch((error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error(`Port ${port} is in use. Stop the process holding it or pass another port.`);
    process.exit(1);
  });
  console.log(`Interpreter dev server on http://localhost:${server.port}/interpret`);
}
