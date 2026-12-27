import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStore } from '../index.js';
import { change, createTestStore, read, record, rows } from './helpers.js';

describe('batching', () => {
  it('100 synchronous edits to one field cause one notification and one write', () => {
    const { store, tasks, scheduled, runScheduled } = createTestStore();
    store.load({ tasks: rows({ a: { title: '' }, b: { title: 'other' } }) });
    const { changes } = record(tasks);
    const written = [];
    tasks.subscribe(({ updated, get }) => {
      for (const id of updated) written.push(get(id).title);
    });

    for (let n = 1; n <= 100; n += 1) tasks.update('a', { title: `v${n}` });

    assert.equal(scheduled.length, 1);
    assert.deepEqual(changes, []);
    runScheduled();
    assert.deepEqual(changes, [change({ updated: ['a'] })]);
    assert.deepEqual(written, ['v100']);

    // Batching does not merge history: every edit is still its own step.
    let steps = 0;
    while (store.undo()) steps += 1;
    assert.equal(steps, 100);
  });

  it('one transaction of 100 edits is one step and one notification', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: { n: 0 } }) });
    const { changes } = record(tasks);
    store.transact(() => {
      for (let n = 1; n <= 100; n += 1) tasks.update('a', { n });
    });
    store.flush();
    assert.deepEqual(changes, [change({ updated: ['a'] })]);
    store.undo();
    assert.equal(tasks.get('a').n, 0);
    assert.equal(store.undo(), false);
  });

  it('uses a microtask by default', async () => {
    const store = createStore({ collections: ['tasks'] });
    const tasks = store.collection('tasks');
    const { changes } = record(tasks);
    tasks.insert({}, { id: 'a' });
    tasks.insert({}, { id: 'b' });
    assert.deepEqual(changes, []);
    await Promise.resolve();
    assert.deepEqual(changes, [change({ inserted: ['a', 'b'] })]);
  });

  it('reports the net difference with IDs in a defined order', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: {}, b: {}, c: {}, d: {}, e: {} }) });
    const { changes } = record(tasks);
    tasks.insert({}, { id: 'y' });
    tasks.insert({}, { id: 'x', index: 0 });
    tasks.insert({}, { id: 'gone' });
    tasks.remove('gone');
    tasks.update('e', { n: 1 });
    tasks.update('a', { n: 1 });
    tasks.remove('d');
    tasks.remove('b');
    store.flush();
    assert.deepEqual(changes, [
      change({
        inserted: ['x', 'y'],
        updated: ['a', 'e'],
        removed: ['b', 'd'],
      }),
    ]);
  });

  it('sets orderChanged only when surviving records are reordered', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: {}, b: {}, c: {} }) });
    const { changes } = record(tasks);
    tasks.move('c', 0);
    store.flush();
    tasks.remove('a');
    store.flush();
    assert.deepEqual(changes, [
      change({ orderChanged: true }),
      change({ removed: ['a'] }),
    ]);
  });

  it('stays silent when pending edits cancel out or are undone', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: { n: 1 } }) });
    const { changes } = record(tasks);
    tasks.update('a', { n: 2 });
    tasks.update('a', { n: 1 });
    tasks.insert({}, { id: 'b' });
    store.undo();
    store.flush();
    assert.deepEqual(changes, []);
  });

  it('reports undo and redo as ordinary changes', () => {
    const { store, tasks } = createTestStore();
    tasks.insert({}, { id: 'a' });
    const { changes } = record(tasks);
    store.undo();
    store.flush();
    store.redo();
    store.flush();
    assert.deepEqual(changes, [
      change({ removed: ['a'] }),
      change({ inserted: ['a'] }),
    ]);
  });

  it('clear notifies about every removed record', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: {}, b: {} }) });
    const { changes } = record(tasks);
    tasks.clear();
    store.flush();
    assert.deepEqual(changes, [change({ removed: ['a', 'b'] })]);
  });

  it('only notifies subscribers of the collection that changed', () => {
    const { store } = createTestStore({ collections: ['tasks', 'people'] });
    const tasks = record(store.collection('tasks'));
    const people = record(store.collection('people'));
    store.collection('people').insert({}, { id: 'p' });
    store.flush();
    assert.deepEqual(tasks.changes, []);
    assert.deepEqual(people.changes, [change({ inserted: ['p'] })]);
  });

  it('recovers when the scheduler itself throws', () => {
    let broken = true;
    const { store, tasks, scheduled } = createTestStore({
      schedule(run) {
        if (broken) throw new Error('no scheduler');
        scheduled.push(run);
      },
    });
    record(tasks);
    assert.throws(() => tasks.insert({}), /no scheduler/);
    broken = false;
    tasks.insert({});
    assert.equal(scheduled.length, 1);
    store.dispose();
  });
});

describe('subscriptions', () => {
  it('start from the current state, without earlier pending edits', () => {
    const { store, tasks } = createTestStore();
    const early = record(tasks);
    tasks.insert({}, { id: 'a' });
    const late = record(tasks);
    tasks.insert({}, { id: 'b' });
    store.flush();
    assert.deepEqual(early.changes, [change({ inserted: ['a', 'b'] })]);
    assert.deepEqual(late.changes, [change({ inserted: ['b'] })]);
  });

  it('stop at once when unsubscribed, even with a change pending', () => {
    const { tasks, runScheduled } = createTestStore();
    const { changes, unsubscribe } = record(tasks);
    tasks.insert({});
    unsubscribe();
    unsubscribe();
    runScheduled();
    assert.deepEqual(changes, []);
  });

  it('can reconnect and then only hear about newer edits', () => {
    const { store, tasks } = createTestStore();
    const inserted = [];
    const listener = (received) => inserted.push(...received.inserted);
    const unsubscribe = tasks.subscribe(listener);
    tasks.insert({}, { id: 'a' });
    unsubscribe();
    tasks.insert({}, { id: 'missed' });
    tasks.subscribe(listener);
    unsubscribe(); // The old handle must not affect the new subscription.
    tasks.insert({}, { id: 'b' });
    store.flush();
    assert.deepEqual(inserted, ['b']);
    assert.equal(tasks.subscriberCount, 1);
  });

  it('return to the baseline after 100 connect and disconnect cycles', () => {
    const { store, tasks } = createTestStore();
    const { changes } = record(tasks);
    let stale = 0;
    for (let n = 0; n < 100; n += 1) {
      const unsubscribe = tasks.subscribe(() => (stale += 1));
      tasks.insert({ n });
      unsubscribe();
    }
    assert.equal(tasks.subscriberCount, 1);
    store.flush();
    assert.equal(changes.length, 1);
    assert.equal(stale, 0);
  });

  it('are independent when the same function subscribes twice', () => {
    const { store, tasks } = createTestStore();
    let calls = 0;
    const listener = () => (calls += 1);
    const unsubscribe = tasks.subscribe(listener);
    tasks.subscribe(listener);
    tasks.insert({});
    store.flush();
    unsubscribe();
    tasks.insert({});
    store.flush();
    assert.equal(calls, 3);
  });

  it('can be removed or added by another subscriber mid-delivery', () => {
    const { store, tasks } = createTestStore();
    const added = [];
    let removeSecond;
    tasks.subscribe(() => {
      removeSecond();
      if (!added.length) added.push(record(tasks));
    });
    const second = record(tasks);
    removeSecond = second.unsubscribe;
    tasks.insert({}, { id: 'a' });
    store.flush();
    assert.deepEqual(second.changes, []);
    assert.deepEqual(added[0].changes, []);
    tasks.insert({}, { id: 'b' });
    store.flush();
    assert.deepEqual(added[0].changes, [change({ inserted: ['b'] })]);
  });

  it('made inside a transaction hear about its rollback', () => {
    const { store, tasks, runScheduled } = createTestStore();
    const seen = {};
    assert.throws(() =>
      store.transact(() => {
        tasks.insert({}, { id: 'a' });
        seen.subscriber = record(tasks);
        throw new Error('stop');
      }),
    );
    runScheduled();
    assert.deepEqual(seen.subscriber.changes, [change({ removed: ['a'] })]);
  });

  it('must be functions', () => {
    const { tasks } = createTestStore();
    assert.throws(() => tasks.subscribe({}), TypeError);
  });
});

describe('reads during a notification', () => {
  it('are stable on the change and live on the collection', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: { n: 1 }, b: { n: 1 } }) });
    tasks.subscribe(({ updated }) => {
      if (!updated.includes('a')) return;
      tasks.update('b', { n: 3 });
      tasks.move('b', 0);
    });
    const seen = [];
    tasks.subscribe((received) => {
      seen.push([received.updated, read(received), read(tasks)]);
    });
    tasks.update('a', { n: 2 });
    store.flush();

    const afterEdit = rows({ a: { n: 2 }, b: { n: 1 } });
    const afterReaction = rows({ b: { n: 3 }, a: { n: 2 } });
    assert.deepEqual(seen, [
      [['a'], afterEdit, afterReaction],
      [['b'], afterReaction, afterReaction],
    ]);
  });

  it('stay valid on a change that is kept for later', () => {
    const { store, tasks } = createTestStore();
    const kept = [];
    tasks.subscribe((received) => kept.push(received));
    tasks.insert({ n: 1 }, { id: 'a' });
    store.flush();
    tasks.update('a', { n: 2 });
    tasks.insert({}, { id: 'b' });
    store.load({ tasks: [] });
    store.dispose();
    assert.deepEqual(kept.map(read), [
      rows({ a: { n: 1 } }),
      rows({ a: { n: 2 }, b: {} }),
      [],
    ]);
    assert.equal(kept[2].get('a'), undefined);
  });

  it('share the stored records but cannot modify anything', () => {
    const { store, tasks } = createTestStore();
    let received;
    tasks.subscribe((latest) => (received = latest));
    tasks.insert({ n: 1 }, { id: 'a' });
    store.flush();
    assert.equal(received.get('a'), tasks.get('a'), 'the same object, no copy');
    received.ids().push('b');
    assert.deepEqual(received.ids(), ['a']);
    assert.deepEqual(tasks.ids(), ['a']);
    assert.throws(() => (received.source = 'load'), TypeError);
    assert.throws(() => received.inserted.push('b'), TypeError);
  });
});

describe('writes made by subscribers', () => {
  it('reach everyone in the next pass, as their own undo step', () => {
    const { store, tasks, scheduled } = createTestStore();
    const first = record(tasks);
    tasks.subscribe((received) => {
      if (received.inserted.includes('a')) tasks.insert({}, { id: 'b' });
    });
    const last = record(tasks);
    tasks.insert({}, { id: 'a' });
    scheduled.length = 0;
    store.flush();

    const expected = [change({ inserted: ['a'] }), change({ inserted: ['b'] })];
    assert.deepEqual(first.changes, expected);
    assert.deepEqual(last.changes, expected);
    assert.equal(scheduled.length, 0);

    store.undo();
    assert.deepEqual(tasks.ids(), ['a']);
  });

  it('to another collection wait for the next pass too', () => {
    const { store } = createTestStore({ collections: ['tasks', 'people'] });
    const tasks = store.collection('tasks');
    const people = store.collection('people');
    const log = [];
    tasks.subscribe(({ updated }) => {
      if (updated.length) people.update('p', { n: 2 });
    });
    people.subscribe(({ get }) => log.push(get('p').n));
    store.load({ tasks: rows({ a: {} }), people: rows({ p: { n: 0 } }) });
    tasks.update('a', { done: true });
    people.update('p', { n: 1 });
    store.flush();
    assert.deepEqual(log, [0, 1, 2]);
  });

  it('may call flush, which leaves the work to the delivery under way', () => {
    const { store, tasks } = createTestStore();
    const events = [];
    tasks.subscribe((received) => {
      events.push(`start ${received.inserted}`);
      if (received.inserted.includes('a')) {
        tasks.insert({}, { id: 'b' });
        store.flush();
      }
      events.push(`end ${received.inserted}`);
    });
    tasks.insert({}, { id: 'a' });
    store.flush();
    assert.deepEqual(events, ['start a', 'end a', 'start b', 'end b']);
  });

  it('stop with an error when they never settle', () => {
    const { store, tasks } = createTestStore();
    tasks.insert({ n: 0 }, { id: 'a' });
    let calls = 0;
    const unsubscribe = tasks.subscribe(() => {
      calls += 1;
      tasks.update('a', { n: tasks.get('a').n + 1 });
    });
    tasks.update('a', { n: 1 });
    assert.throws(
      () => store.flush(),
      ({ errors }) => /kept writing for 100 passes/.test(errors[0].message),
    );
    assert.equal(calls, 100);
    unsubscribe();

    const { changes } = record(tasks);
    tasks.update('a', { n: -1 });
    store.flush();
    assert.deepEqual(changes, [change({ updated: ['a'] })]);
  });
});

describe('failing subscribers', () => {
  it('do not stop the others, and their errors are reported together', () => {
    const { store, tasks } = createTestStore();
    const errors = [new Error('one'), new Error('two')];
    let failing = true;
    for (const error of errors) {
      tasks.subscribe(() => {
        if (failing) throw error;
      });
    }
    const { changes } = record(tasks);
    tasks.insert({}, { id: 'a' });
    assert.throws(
      () => store.flush(),
      (thrown) => {
        assert.equal(thrown.name, 'AggregateError');
        assert.deepEqual(thrown.errors, errors);
        return true;
      },
    );
    assert.deepEqual(changes, [change({ inserted: ['a'] })]);
    assert.deepEqual(tasks.ids(), ['a']);

    // Delivery is not retried, and later changes still arrive.
    failing = false;
    store.flush();
    tasks.insert({}, { id: 'b' });
    store.flush();
    assert.equal(changes.length, 2);
  });

  it('never make the write itself throw', () => {
    const { tasks, runScheduled } = createTestStore();
    tasks.subscribe(() => {
      throw new Error('subscriber');
    });
    assert.equal(tasks.insert({}, { id: 'a' }), 'a');
    assert.throws(runScheduled, { name: 'AggregateError' });
  });
});

describe('dispose', () => {
  it('drops subscribers, history and pending work, but keeps reads', () => {
    const { store, tasks, runScheduled } = createTestStore();
    const { changes, unsubscribe } = record(tasks);
    tasks.insert({ n: 1 }, { id: 'a' });
    store.dispose();
    store.dispose();
    runScheduled();
    unsubscribe();
    assert.deepEqual(changes, []);
    assert.equal(tasks.subscriberCount, 0);
    assert.deepEqual(read(tasks), rows({ a: { n: 1 } }));
    const calls = [
      () => tasks.insert({}),
      () => tasks.update('a', {}),
      () => tasks.subscribe(() => {}),
      () => store.transact(() => {}),
      () => store.undo(),
      () => store.redo(),
      () => store.flush(),
      () => store.load({ tasks: [] }),
    ];
    for (const call of calls) assert.throws(call, /disposed/);
  });

  it('stops a delivery that is under way', () => {
    const { store, tasks } = createTestStore();
    tasks.subscribe(() => store.dispose());
    const { changes } = record(tasks);
    tasks.insert({});
    store.flush();
    assert.deepEqual(changes, []);
  });
});
