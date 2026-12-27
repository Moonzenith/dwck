import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { change, createTestStore, read, record, rows } from './helpers.js';

const failure = new Error('stop');
const fail = () => {
  throw failure;
};

function createLoadedStore(options) {
  const context = createTestStore(options);
  context.store.load({
    tasks: rows({ a: { n: 1 }, b: { n: 2 }, c: { n: 3 } }),
  });
  return context;
}

describe('undo and redo', () => {
  it('treats each effective write outside a transaction as one step', () => {
    const { store, tasks } = createLoadedStore();
    const states = [read(tasks)];
    const writes = [
      () => tasks.insert({ n: 4 }, { id: 'd', index: 1 }),
      () => tasks.update('a', { n: 10, added: true }),
      () => tasks.move('c', 0),
      () => tasks.remove('b'),
      () => tasks.clear(),
    ];
    for (const run of writes) {
      run();
      states.push(read(tasks));
    }
    for (const state of states.slice(0, -1).reverse()) {
      assert.equal(store.undo(), true);
      assert.deepEqual(read(tasks), state);
    }
    assert.equal(store.undo(), false);
    for (const state of states.slice(1)) {
      assert.equal(store.redo(), true);
      assert.deepEqual(read(tasks), state);
    }
    assert.equal(store.redo(), false);
  });

  it('discards redo after a new write', () => {
    const { store, tasks } = createLoadedStore();
    tasks.update('a', { n: 5 });
    store.undo();
    tasks.update('b', { n: 6 });
    assert.equal(store.redo(), false);
  });

  it('keeps only the latest steps up to the limit', () => {
    const { store, tasks } = createLoadedStore({ historyLimit: 2 });
    for (const n of [5, 6, 7]) tasks.update('a', { n });
    assert.deepEqual(
      [store.undo(), store.undo(), store.undo()],
      [true, true, false],
    );
    assert.equal(tasks.get('a').n, 5);

    const disabled = createLoadedStore({ historyLimit: 0 });
    disabled.tasks.update('a', { n: 5 });
    assert.equal(disabled.store.undo(), false);
  });

  // Each of these changes nothing overall, so there is nothing to undo.
  const withoutEffect = {
    'an update to equal values': ({ tasks }) => tasks.update('a', { n: 1 }),
    'an update with no fields': ({ tasks }) => tasks.update('a', {}),
    'a move to the same position': ({ tasks }) => tasks.move('b', 1),
    'an empty transaction': ({ store }) => store.transact(() => {}),
    'a transaction that restores values': ({ store, tasks }) =>
      store.transact(() => {
        tasks.update('a', { n: 9 });
        tasks.update('a', { n: 1 });
      }),
    'a transaction that restores the order': ({ store, tasks }) =>
      store.transact(() => {
        tasks.move('a', 2);
        tasks.move('a', 0);
      }),
    'a transaction that inserts and removes': ({ store, tasks }) =>
      store.transact(() => {
        tasks.insert({}, { id: 'x' });
        tasks.remove('x');
      }),
    'a transaction that removes and restores': ({ store, tasks }) =>
      store.transact(() => {
        tasks.remove('b');
        tasks.insert({ n: 2 }, { id: 'b', index: 1 });
      }),
    'a failed write': ({ tasks }) =>
      assert.throws(() => tasks.update('x', { n: 1 })),
    'a failed transaction': ({ store, tasks }) =>
      assert.throws(() =>
        store.transact(() => {
          tasks.clear();
          fail();
        }),
      ),
  };
  for (const [name, run] of Object.entries(withoutEffect)) {
    it(`${name} adds no step, keeps redo and notifies nobody`, () => {
      const context = createLoadedStore();
      const { store, tasks, scheduled } = context;
      tasks.update('c', { n: 30 });
      store.undo();
      store.flush();
      scheduled.length = 0;
      const { changes } = record(tasks);
      const before = read(tasks);
      const recordBefore = tasks.get('b');

      run(context);

      assert.deepEqual(read(tasks), before);
      assert.equal(tasks.get('b'), recordBefore);
      assert.equal(scheduled.length, 0);
      store.flush();
      assert.deepEqual(changes, []);
      assert.equal(store.undo(), false);
      assert.equal(store.redo(), true);
      assert.equal(tasks.get('c').n, 30);
    });
  }

  it('clearing an empty collection is also without effect', () => {
    const { store, tasks } = createTestStore();
    tasks.clear();
    assert.equal(store.undo(), false);
  });
});

describe('transactions', () => {
  it('group any number of writes across collections into one step', () => {
    const { store } = createTestStore({ collections: ['tasks', 'people'] });
    const tasks = store.collection('tasks');
    const people = store.collection('people');
    const result = store.transact(() => {
      for (let n = 0; n < 50; n += 1) tasks.insert({ n }, { id: `t${n}` });
      people.insert({ name: 'Ada' }, { id: 'p' });
      tasks.update('t0', { owner: 'p' });
      return 'done';
    });
    assert.equal(result, 'done');
    store.undo();
    assert.deepEqual([tasks.size, people.size], [0, 0]);
    assert.equal(store.undo(), false);
    store.redo();
    assert.deepEqual([tasks.size, people.size], [50, 1]);
    assert.equal(tasks.get('t0').owner, 'p');
  });

  it('roll back every collection and rethrow the original error', () => {
    const { store } = createTestStore({ collections: ['tasks', 'people'] });
    const tasks = store.collection('tasks');
    const people = store.collection('people');
    tasks.insert({ n: 1 }, { id: 'a' });
    const run = () =>
      store.transact(() => {
        tasks.update('a', { n: 2 });
        people.insert({}, { id: 'p' });
        fail();
      });
    assert.throws(run, (error) => error === failure);
    assert.equal(tasks.get('a').n, 1);
    assert.equal(people.size, 0);
  });

  it('nested: a caught failure rolls back only the inner writes', () => {
    const { store, tasks } = createLoadedStore();
    store.transact(() => {
      tasks.update('a', { n: 10 });
      assert.throws(() =>
        store.transact(() => {
          tasks.update('a', { n: 11 });
          tasks.remove('b');
          store.transact(() => tasks.move('c', 0));
          fail();
        }),
      );
      assert.deepEqual(
        read(tasks),
        rows({ a: { n: 10 }, b: { n: 2 }, c: { n: 3 } }),
      );
      store.transact(() => tasks.update('b', { n: 20 }));
    });
    assert.deepEqual(
      read(tasks),
      rows({ a: { n: 10 }, b: { n: 20 }, c: { n: 3 } }),
    );
    store.undo();
    assert.deepEqual(
      read(tasks),
      rows({ a: { n: 1 }, b: { n: 2 }, c: { n: 3 } }),
    );
    assert.equal(store.undo(), false);
  });

  it('nested: an inner failure before the first outer write is harmless', () => {
    const { store, tasks } = createLoadedStore();
    const before = read(tasks);
    const run = (finish) =>
      store.transact(() => {
        assert.throws(() =>
          store.transact(() => {
            tasks.update('b', { n: 20 });
            fail();
          }),
        );
        tasks.remove('a');
        finish();
      });
    assert.throws(() => run(fail));
    assert.deepEqual(read(tasks), before);
    run(() => {});
    assert.deepEqual(tasks.ids(), ['b', 'c']);
    store.undo();
    assert.deepEqual(read(tasks), before);
  });

  it('nested: an outer failure rolls back inner successes too', () => {
    const { store, tasks } = createLoadedStore();
    const before = read(tasks);
    assert.throws(() =>
      store.transact(() => {
        store.transact(() => tasks.remove('a'));
        fail();
      }),
    );
    assert.deepEqual(read(tasks), before);
  });

  it('continue after a caught invalid write', () => {
    const { store, tasks } = createLoadedStore();
    store.transact(() => {
      assert.throws(() => tasks.remove('x'));
      tasks.update('a', { n: 10 });
    });
    assert.equal(tasks.get('a').n, 10);
  });

  it('reject async functions without calling them', async () => {
    const { store, tasks } = createLoadedStore();
    const before = read(tasks);
    let calls = 0;
    const callback = async () => {
      calls += 1;
      tasks.update('a', { n: 9 });
      await null;
      tasks.update('a', { n: 10 });
    };
    const generator = async function* () {
      calls += 1;
    };
    for (const run of [callback, callback.bind(null), generator]) {
      assert.throws(() => store.transact(run), /must be synchronous/);
    }
    await new Promise(setImmediate);
    assert.equal(calls, 0);
    assert.deepEqual(read(tasks), before);
    assert.equal(store.undo(), false);
    assert.throws(() => store.transact('x'), TypeError);
  });

  it('roll back other callbacks that return a promise, but not later work', async () => {
    const { store, tasks } = createLoadedStore();
    const run = () =>
      store.transact(() => {
        tasks.update('a', { n: 9 });
        return Promise.resolve().then(() => tasks.update('b', { n: 20 }));
      });
    assert.throws(run, /must be synchronous/);
    assert.deepEqual([tasks.get('a').n, tasks.get('b').n], [1, 2]);
    await new Promise(setImmediate);
    assert.deepEqual([tasks.get('a').n, tasks.get('b').n], [1, 20]);
    assert.equal(store.undo(), true, 'the later write is its own step');
    assert.equal(store.undo(), false);
  });

  it('reject undo, redo, flush, load and dispose inside', () => {
    const { store, tasks } = createLoadedStore();
    tasks.update('a', { n: 5 });
    store.transact(() => {
      tasks.update('b', { n: 6 });
      assert.throws(() => store.undo(), /inside a transaction/);
      assert.throws(() => store.redo(), /inside a transaction/);
      assert.throws(() => store.flush(), /inside a transaction/);
      assert.throws(() => store.load({ tasks: [] }), /inside a transaction/);
      assert.throws(() => store.dispose(), /inside a transaction/);
    });
    assert.deepEqual([tasks.get('a').n, tasks.get('b').n], [5, 6]);
  });

  it('report a replaced record as updated, which also removes fields', () => {
    const { store, tasks } = createLoadedStore();
    const { changes } = record(tasks);
    store.transact(() => {
      tasks.remove('b');
      tasks.insert({ other: true }, { id: 'b', index: 1 });
    });
    store.flush();
    assert.deepEqual(changes, [change({ updated: ['b'] })]);
    assert.deepEqual(tasks.get('b'), { other: true });
    store.undo();
    assert.deepEqual(tasks.get('b'), { n: 2 });
  });
});
