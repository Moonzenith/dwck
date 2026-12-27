import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestStore } from './helpers.js';

function store(data) {
  const { tasks } = createTestStore();
  tasks.insert(data, { id: 'a' });
  return tasks.get('a');
}

describe('plain data', () => {
  it('keeps value types and key names, and survives a JSON round trip', () => {
    const data = {
      count: 3,
      ratio: -0.5,
      text: '3',
      empty: '',
      done: false,
      nothing: null,
      dueDate: '2026-12-26',
      nested: { list: [1, 'two', [true, null], { deepKey: 1 }] },
    };
    assert.deepEqual(store(data), data);
    assert.deepEqual(JSON.parse(JSON.stringify(store(data))), data);
  });

  it('normalizes what JSON cannot tell apart', () => {
    assert.ok(Object.is(store({ n: -0 }).n, 0));
    const withoutPrototype = Object.assign(Object.create(null), { n: 1 });
    assert.deepEqual(store({ withoutPrototype }), {
      withoutPrototype: { n: 1 },
    });
  });

  class Custom {}
  const circular = { list: [] };
  circular.list.push(circular);
  const hidden = Object.defineProperty({}, 'x', { value: 1 });
  const rejected = {
    'undefined': undefined,
    'NaN': NaN,
    'Infinity': Infinity,
    'bigint': 1n,
    'symbol': Symbol('x'),
    'function': () => {},
    'Date': new Date(0),
    'Map': new Map(),
    'Set': new Set(),
    'RegExp': /x/,
    'typed array': new Uint8Array(1),
    'boxed number': Object(1),
    'class instance': new Custom(),
    'array subclass': new (class extends Array {})(),
    'array hole': [1, , 3],
    'array hole hidden by an extra property': Object.assign([, 1], { x: 1 }),
    'array with extra properties': Object.assign([1], { x: 1 }),
    'symbol key': { [Symbol('x')]: 1 },
    'getter': {
      get x() {
        return 1;
      },
    },
    'non-enumerable property': hidden,
    'circular reference': circular,
  };
  for (const [name, value] of Object.entries(rejected)) {
    it(`rejects ${name} and says where it is`, () => {
      const { store: target, tasks } = createTestStore();
      assert.throws(() => tasks.insert({ outer: [value] }), {
        name: 'TypeError',
        message: /^data\.outer\[0\]/,
      });
      assert.equal(tasks.size, 0);
      assert.equal(target.undo(), false);
    });
  }

  it('requires a record to be an object', () => {
    for (const value of [null, 'x', 1, [], undefined]) {
      assert.throws(() => store(value), TypeError);
    }
  });

  it('copies a value that is shared but not circular', () => {
    const shared = { n: 1 };
    assert.deepEqual(store({ a: shared, b: shared }), {
      a: { n: 1 },
      b: { n: 1 },
    });
  });

  it('treats a "__proto__" key as data', () => {
    const data = JSON.parse('{"__proto__": {"admin": true}, "n": 1}');
    const { tasks } = createTestStore();
    tasks.insert(data, { id: 'a' });
    tasks.update('a', { n: 2 });
    const stored = tasks.get('a');
    assert.equal(stored.admin, undefined);
    assert.equal(Object.getPrototypeOf(stored), Object.prototype);
    assert.equal(JSON.stringify(stored), '{"__proto__":{"admin":true},"n":2}');
  });
});

describe('isolation', () => {
  it('ignores later changes to inserted, updated and loaded input', () => {
    const { store: target, tasks } = createTestStore();
    const input = { nested: { n: 1 } };
    tasks.insert(input, { id: 'a' });
    input.nested.n = 99;
    assert.equal(tasks.get('a').nested.n, 1);

    const fields = { nested: { n: 2 } };
    tasks.update('a', fields);
    fields.nested.n = 99;
    assert.equal(tasks.get('a').nested.n, 2);

    const snapshot = { tasks: [{ id: 'b', data: { nested: { n: 3 } } }] };
    target.load(snapshot);
    snapshot.tasks[0].data.nested.n = 99;
    snapshot.tasks.length = 0;
    assert.equal(tasks.get('b').nested.n, 3);
  });

  it('does not let readers change stored records or order', () => {
    const { tasks } = createTestStore();
    tasks.insert({ nested: { list: [1] } }, { id: 'a' });
    tasks.update('a', { title: 'x' });
    const data = tasks.get('a');
    assert.throws(() => (data.title = 'y'), TypeError);
    assert.throws(() => (data.nested.added = 1), TypeError);
    assert.throws(() => data.nested.list.push(2), TypeError);
    tasks.ids().push('b');
    assert.deepEqual(tasks.ids(), ['a']);
  });

  it('keeps an earlier read unchanged after an update', () => {
    const { tasks } = createTestStore();
    tasks.insert({ n: 1 }, { id: 'a' });
    const earlier = tasks.get('a');
    tasks.update('a', { n: 2 });
    assert.equal(earlier.n, 1);
  });
});
