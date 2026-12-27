// Serves the source files as they are over HTTP and opens the smoke page in an
// installed Chrome or Chromium. Set CHROME_PATH if it is not found by name.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'node:test';

const root = new URL('../../', import.meta.url);
const contentTypes = { html: 'text/html', js: 'text/javascript' };
const browserNames = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

function findBrowser() {
  const candidates = process.env.CHROME_PATH
    ? [process.env.CHROME_PATH]
    : browserNames;
  const found = candidates.find(
    (name) => spawnSync(name, ['--version']).status === 0,
  );
  assert.ok(found, 'No Chrome or Chromium found. Set CHROME_PATH to one.');
  return found;
}

/** Serves files below `root` and resolves `report` with the page's results. */
async function serve() {
  const served = [];
  let resolveReport;
  const report = new Promise((resolve) => (resolveReport = resolve));
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (request.method === 'POST' && pathname === '/report') {
      let body = '';
      for await (const chunk of request) body += chunk;
      response.end();
      resolveReport(JSON.parse(body));
      return;
    }
    try {
      // URL parsing has already resolved any "..", so this stays below root.
      const content = await readFile(new URL(`.${pathname}`, root));
      const extension = pathname.split('.').pop();
      response.setHeader('Content-Type', contentTypes[extension]);
      response.end(content);
      served.push(pathname);
    } catch {
      response.writeHead(404).end();
      served.push(`missing ${pathname}`);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, served, report, port: server.address().port };
}

it(
  'runs the unbundled source modules in a real browser',
  { timeout: 45000 },
  async (t) => {
    const command = findBrowser();
    const { server, served, report, port } = await serve();
    t.after(() => server.close());
    const profile = await mkdtemp(join(tmpdir(), 'state-core-smoke-'));
    const browser = spawn(
      command,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${profile}`,
        `http://127.0.0.1:${port}/test/browser/index.html?report`,
      ],
      { stdio: 'ignore' },
    );
    const exited = once(browser, 'exit');
    t.after(async () => {
      browser.kill();
      await exited;
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    });

    const results = await Promise.race([
      report,
      exited.then(([code]) =>
        assert.fail(`The browser exited early (${code})`),
      ),
    ]);

    assert.ok(results.length > 0);
    for (const { name, error } of results) {
      t.diagnostic(`${error ? 'FAIL' : 'ok'}: ${name}`);
    }
    assert.deepEqual(
      results.filter(({ error }) => error),
      [],
    );

    const sources = (await readdir(root)).filter((name) =>
      name.endsWith('.js'),
    );
    assert.deepEqual(
      served.sort(),
      [
        ...sources.map((name) => `/${name}`),
        '/test/browser/index.html',
        '/test/browser/smoke.js',
      ].sort(),
      'the browser loads each source module itself, and nothing else',
    );
  },
);
