import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, it } from 'node:test';

const root = new URL('../', import.meta.url);
const sources = readdirSync(root).filter((name) => name.endsWith('.js'));

describe('module boundary', () => {
  it('imports directly in a plain Node process outside the project', () => {
    const script = `
      import { createStore } from ${JSON.stringify(
        new URL('index.js', root).href,
      )};
      const store = createStore({ collections: ['tasks'] });
      const tasks = store.collection('tasks');
      tasks.subscribe(({ inserted }) => console.log(inserted.length));
      tasks.insert({ title: 'one' });
      tasks.insert({ title: 'two' });
    `;
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '--eval', script],
      { cwd: tmpdir(), encoding: 'utf8' },
    );
    assert.equal(output, '2\n');
  });

  it('only imports its own files, by explicit relative .js path', () => {
    assert.ok(sources.includes('index.js'));
    for (const name of sources) {
      const code = readFileSync(new URL(name, root), 'utf8');
      const specifiers = [
        ...code.matchAll(/^(?:import|export)\b[^'"]*?from '([^']+)'/gm),
      ].map((match) => match[1]);
      for (const specifier of specifiers) {
        assert.ok(
          specifier.startsWith('./') && sources.includes(specifier.slice(2)),
          `${name} imports ${specifier}`,
        );
      }
    }
  });
});
