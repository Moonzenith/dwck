import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStore } from '../index.js';
import { createTestStore, read, rows } from './helpers.js';

describe('records', () => {
  it('inserts at the end or at an index and returns the ID', () => {
    const { tasks } = createTestStore();
    assert.equal(tasks.insert({ n: 1 }, { id: 'a' }), 'a');
    tasks.insert({ n: 2 }, { id: 'b' });
    tasks.insert({ n: 3 }, { id: 'c', index: 1 });
    assert.deepEqual(
      read(tasks),
      rows({ a: { n: 1 }, c: { n: 3 }, b: { n: 2 } }),
    );
    assert.equal(tasks.size, 3);
  });

  it('merges updates into the current record, so partial edits both survive', () => {
    const { tasks } = createTestStore();
    tasks.insert({ title: 'Draft', points: 3, tags: ['x'] }, { id: 'a' });
    tasks.update('a', { title: 'Final' });
    tasks.update('a', { points: 5 });
    assert.deepEqual(tasks.get('a'), {
      title: 'Final',
      points: 5,
      tags: ['x'],
    });
  });

  it('moves a record to its final position in both directions', () => {
    const { tasks } = createTestStore();
    for (const id of ['a', 'b', 'c', 'd']) tasks.insert({}, { id });
    tasks.move('a', 2);
    assert.deepEqual(tasks.ids(), ['b', 'c', 'a', 'd']);
    tasks.move('d', 0);
    assert.deepEqual(tasks.ids(), ['d', 'b', 'c', 'a']);
  });

  it('removes and clears without leaving anything readable behind', () => {
    const { tasks } = createTestStore();
    for (const id of ['a', 'b', 'c']) tasks.insert({}, { id });
    tasks.remove('b');
    assert.equal(tasks.get('b'), undefined);
    assert.deepEqual(tasks.ids(), ['a', 'c']);
    tasks.clear();
    assert.deepEqual(read(tasks), []);
  });

  it('rejects invalid calls without changing anything', () => {
    const { store, tasks } = createTestStore();
    store.load({ tasks: rows({ a: { n: 1 }, b: { n: 2 } }) });
    const before = read(tasks);

    const unknownId = /has no record "x"/;
    assert.throws(() => tasks.update('x', { n: 1 }), unknownId);
    assert.throws(() => tasks.move('x', 0), unknownId);
    assert.throws(() => tasks.remove('x'), unknownId);
    assert.throws(() => tasks.insert({}, { id: 'a' }), /already has/);
    for (const id of ['', 1, null]) {
      assert.throws(() => tasks.insert({}, { id }), TypeError);
    }
    for (const index of [-1, 3, 0.5, '0', NaN]) {
      assert.throws(() => tasks.insert({}, { index }), RangeError);
    }
    assert.throws(() => tasks.move('a', 2), RangeError);
    assert.throws(() => tasks.update('a', { n: new Date() }), TypeError);
    assert.throws(() => store.collection('other'), /Unknown collection/);

    assert.deepEqual(read(tasks), before);
    assert.equal(store.undo(), false);
  });

  it('rejects invalid options', () => {
    for (const collections of [undefined, 'tasks', [''], [1], ['a', 'a']]) {
      assert.throws(() => createStore({ collections }));
    }
    for (const historyLimit of [-1, 1.5, Infinity, '1']) {
      assert.throws(() => createTestStore({ historyLimit }), RangeError);
    }
    assert.throws(() => createTestStore({ createId: 'x' }), TypeError);
    assert.throws(() => createTestStore({ schedule: null }), TypeError);
  });
});

describe('generated IDs', () => {
  it('are unique for 1,000 records inserted in the same tick', () => {
    const { store, tasks } = createTestStore();
    store.transact(() => {
      for (let n = 0; n < 1000; n += 1) tasks.insert({ n });
    });
    assert.equal(new Set(tasks.ids()).size, 1000);
  });

  it('skip supplied IDs that an injected factory repeats', () => {
    const ids = ['a', 'a', 'b', 'c'];
    const { tasks } = createTestStore({ createId: () => ids.shift() });
    tasks.insert({}, { id: 'a' });
    tasks.insert({}, { id: 'b' });
    assert.equal(tasks.insert({}), 'c');
  });

  it('skip any number of loaded IDs that a counter repeats', () => {
    let count = 0;
    const { store, tasks } = createTestStore({ createId: () => `r${++count}` });
    const loaded = Array.from({ length: 1000 }, (_, n) => ({
      id: `r${n + 1}`,
      data: {},
    }));
    store.load({ tasks: loaded });
    assert.equal(tasks.insert({}), 'r1001');
  });

  it('never reuse the ID of a removed, replaced or undone record', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const { store, tasks } = createTestStore({ createId: () => ids.shift() });
    tasks.insert({}, { id: 'a' });
    tasks.remove('a');
    store.load({ tasks: rows({ b: {} }) });
    store.load({ tasks: [] });
    tasks.insert({}, { id: 'c' });
    store.undo();
    assert.equal(tasks.insert({}), 'd');
  });

  it('fail clearly when the factory cannot produce an unused or valid ID', () => {
    const constant = createTestStore({ createId: () => 'a' });
    constant.tasks.insert({});
    assert.throws(() => constant.tasks.insert({}), /only returns IDs already/);
    assert.deepEqual(constant.tasks.ids(), ['a']);

    const invalid = createTestStore({ createId: () => 7 });
    assert.throws(() => invalid.tasks.insert({}), TypeError);
    assert.equal(invalid.tasks.size, 0);
  });
});
