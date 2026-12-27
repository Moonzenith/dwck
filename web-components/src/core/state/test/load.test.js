import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { change, createTestStore, read, record, rows } from './helpers.js';

describe('load', () => {
  it('replaces every collection and clears undo and redo', () => {
    const { store } = createTestStore({ collections: ['tasks', 'people'] });
    const tasks = store.collection('tasks');
    const people = store.collection('people');
    tasks.insert({}, { id: 'old' });
    people.insert({}, { id: 'old' });
    tasks.insert({}, { id: 'undone' });
    store.undo();

    store.load({ tasks: rows({ b: { n: 1 }, a: { n: 2 } }), people: [] });

    assert.deepEqual(read(tasks), rows({ b: { n: 1 }, a: { n: 2 } }));
    assert.equal(people.size, 0);
    assert.equal(store.undo(), false);
    assert.equal(store.redo(), false);

    tasks.update('a', { n: 3 });
    assert.equal(store.undo(), true);
    assert.equal(store.undo(), false);
    assert.deepEqual(read(tasks), rows({ b: { n: 1 }, a: { n: 2 } }));
  });

  it('announces 1,000 rows once, before returning', () => {
    const { store, tasks, scheduled } = createTestStore();
    const { changes } = record(tasks);
    const data = Array.from({ length: 1000 }, (_, n) => ({
      id: `r${n}`,
      data: { n },
    }));
    store.load({ tasks: data });
    const inserted = data.map(({ id }) => id);
    assert.deepEqual(changes, [change({ source: 'load', inserted })]);
    assert.equal(scheduled.length, 0);
    assert.equal(tasks.size, 1000);
  });

  it('reports only how the loaded records differ', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: { n: 1 }, b: { n: 2 }, c: { n: 3 } }) });
    const { changes } = record(tasks);
    store.load({ tasks: rows({ c: { n: 3 }, b: { n: 9 }, d: { n: 4 } }) });
    assert.deepEqual(changes, [
      change({
        source: 'load',
        inserted: ['d'],
        updated: ['b'],
        removed: ['a'],
        orderChanged: true,
      }),
    ]);
  });

  it('is a history boundary even when the records are identical', () => {
    const { store, tasks } = createTestStore();
    tasks.insert({ n: 1 }, { id: 'a' });
    store.flush();
    const { changes } = record(tasks);
    store.load({ tasks: rows({ a: { n: 1 } }) });
    assert.deepEqual(changes, []);
    assert.equal(store.undo(), false);
  });

  const valid = { id: 'ok', data: {} };
  const invalid = {
    'no snapshot': undefined,
    'an array': [],
    'an unknown collection': { tasks: [], other: [] },
    'a missing collection': {},
    'a collection that is not an array': { tasks: { a: {} } },
    'a duplicate ID': { tasks: [valid, { id: 'ok', data: { n: 1 } }] },
    'a missing ID': { tasks: [valid, { data: {} }] },
    'an empty ID': { tasks: [valid, { id: '', data: {} }] },
    'a numeric ID': { tasks: [valid, { id: 1, data: {} }] },
    'missing data': { tasks: [valid, { id: 'a' }] },
    'data that is not an object': { tasks: [valid, { id: 'a', data: [] }] },
    'fields beside id and data': {
      tasks: [valid, { id: 'a', data: {}, n: 1 }],
    },
    'a record that is not an object': { tasks: [valid, null] },
    'unsupported data': {
      tasks: [valid, { id: 'a', data: { d: new Date() } }],
    },
  };
  for (const [name, snapshot] of Object.entries(invalid)) {
    it(`rejects ${name} before anything happens`, () => {
      const { store, tasks } = createTestStore();
      const { changes } = record(tasks);
      tasks.insert({ n: 1 }, { id: 'a' });
      tasks.insert({}, { id: 'b' });
      store.undo();

      assert.throws(() => store.load(snapshot));

      assert.deepEqual(read(tasks), rows({ a: { n: 1 } }));
      assert.deepEqual(changes, [], 'pending edits are still pending');
      assert.equal(store.redo(), true);
      store.flush();
      assert.deepEqual(changes, [change({ inserted: ['a', 'b'] })]);
    });
  }
});

describe('load and pending edits', () => {
  it('delivers edits first, even to a record that is loaded again', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: { n: 1 }, b: { n: 2 } }) });
    const log = [];
    tasks.subscribe((received) => {
      const { source, updated, removed } = received;
      log.push([source, updated, removed, read(received)]);
    });
    tasks.update('a', { n: 10 });
    tasks.remove('b');
    store.load({ tasks: rows({ a: { n: 100 } }) });
    assert.deepEqual(log, [
      ['change', ['a'], ['b'], rows({ a: { n: 10 } })],
      ['load', ['a'], [], rows({ a: { n: 100 } })],
    ]);
  });

  it('reports edits made right after a load as a separate change', () => {
    const { store, tasks, runScheduled } = createTestStore();
    const { changes } = record(tasks);
    store.load({ tasks: rows({ a: { n: 1 } }) });
    tasks.update('a', { n: 2 });
    runScheduled();
    assert.deepEqual(changes, [
      change({ source: 'load', inserted: ['a'] }),
      change({ updated: ['a'] }),
    ]);
  });

  it('never labels an edit as loaded when a subscriber writes during a load', () => {
    const { store, tasks } = createTestStore();
    tasks.subscribe(({ source }) => {
      if (source !== 'load') return;
      tasks.update('a', { n: 2 });
      tasks.insert({}, { id: 'extra' });
    });
    const { changes } = record(tasks);
    store.load({ tasks: rows({ a: { n: 1 } }) });
    assert.deepEqual(changes, [
      change({ source: 'load', inserted: ['a'] }),
      change({ inserted: ['extra'], updated: ['a'] }),
    ]);
  });

  it('lets every subscriber read a loaded record that the first one removes', () => {
    const { store, tasks } = createTestStore();
    tasks.subscribe(({ source }) => {
      if (source === 'load') tasks.remove('a');
    });
    const log = [];
    tasks.subscribe(({ source, inserted, removed, get }) => {
      log.push({ source, inserted, removed, value: get('a') });
    });
    store.load({ tasks: rows({ a: { n: 1 } }) });
    assert.deepEqual(log, [
      { source: 'load', inserted: ['a'], removed: [], value: { n: 1 } },
      { source: 'change', inserted: [], removed: ['a'], value: undefined },
    ]);
  });

  it('replaces nothing when a subscriber throws on the pending edits', () => {
    const { store, tasks } = createTestStore();
    tasks.subscribe(() => {
      throw new Error('could not render');
    });
    tasks.insert({ n: 1 }, { id: 'a' });
    assert.throws(() => store.load({ tasks: [] }), { name: 'AggregateError' });
    assert.deepEqual(read(tasks), rows({ a: { n: 1 } }));
    assert.equal(store.undo(), true, 'history is kept too');
  });

  it('replaces the edits when retried, without repeating the failed notification', () => {
    const { store, tasks } = createTestStore();
    const { changes } = record(tasks);
    tasks.subscribe(({ source }) => {
      if (source === 'change') throw new Error('could not render');
    });
    tasks.insert({ n: 1 }, { id: 'a' });
    assert.throws(() => store.load({ tasks: [] }), { name: 'AggregateError' });

    store.load({ tasks: rows({ b: {} }) });

    assert.deepEqual(tasks.ids(), ['b']);
    assert.equal(store.undo(), false);
    assert.deepEqual(changes, [
      change({ inserted: ['a'] }),
      change({ source: 'load', inserted: ['b'], removed: ['a'] }),
    ]);
  });

  it('succeeds when a subscriber fails on the loaded records', () => {
    const { store, tasks, runScheduled } = createTestStore();
    const error = new Error('render failed');
    tasks.subscribe(() => {
      throw error;
    });
    const { changes } = record(tasks);
    store.load({ tasks: rows({ a: {} }) });
    assert.deepEqual(tasks.ids(), ['a']);
    assert.equal(changes.length, 1);
    assert.throws(runScheduled, ({ errors }) => errors[0] === error);
  });

  it('is rejected inside a subscriber', () => {
    const { store, tasks } = createTestStore();
    tasks.subscribe(() => store.load({ tasks: [] }));
    tasks.insert({}, { id: 'a' });
    assert.throws(
      () => store.flush(),
      ({ errors }) => /inside a subscriber/.test(errors[0].message),
    );
    assert.deepEqual(tasks.ids(), ['a']);
  });

  it('supports an adapter that queues its writes and is drained before loading', async () => {
    const { store, tasks } = createTestStore();
    const database = new Map(Object.entries({ a: { n: 1 }, b: { n: 2 } }));
    const adapter = createQueuedAdapter(tasks, database);
    const readDatabase = () => ({ tasks: rows(Object.fromEntries(database)) });

    store.load(readDatabase());
    assert.equal(adapter.queue.size, 0, 'loaded records are not written back');

    tasks.update('a', { n: 10 });
    tasks.remove('b');
    store.flush();
    adapter.isOnline = false;
    await assert.rejects(adapter.drain(), /offline/);
    assert.deepEqual([...adapter.queue.keys()], ['a', 'b'], 'nothing is lost');

    adapter.isOnline = true;
    await adapter.drain();
    store.load(readDatabase());
    assert.deepEqual(read(tasks), rows({ a: { n: 10 } }));
    assert.equal(adapter.queue.size, 0);
  });
});

/**
 * A minimal stand-in for a persistence adapter. It keeps each write until the
 * database has accepted it, which the store itself knows nothing about.
 */
function createQueuedAdapter(collection, database) {
  const queue = new Map();
  const adapter = {
    isOnline: true,
    queue,
    async drain() {
      for (const [id, data] of queue) {
        await Promise.resolve();
        if (!adapter.isOnline) throw new Error('offline');
        if (data) database.set(id, data);
        else database.delete(id);
        queue.delete(id);
      }
    },
  };
  collection.subscribe(({ source, inserted, updated, removed, get }) => {
    if (source === 'load') return;
    for (const id of [...inserted, ...updated, ...removed]) {
      queue.set(id, get(id));
    }
  });
  return adapter;
}
