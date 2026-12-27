import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestStore, read } from './helpers.js';

const ROWS = 1000;
const STEPS = 1500;
const HISTORY_LIMIT = 40;

/** Mulberry32: a small seeded generator, so every run is identical. */
function createRandom(seed) {
  let state = seed;
  return (max) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % max;
  };
}

/**
 * The simplest possible store: a list of rows, copied whole for every undo
 * step. It shares no code with the implementation.
 */
class ReferenceModel {
  rows = [];
  undoStack = [];
  redoStack = [];

  static copy(rows) {
    return JSON.parse(JSON.stringify(rows));
  }

  /** Applies `edit` as one undo step, or not at all if it throws. */
  step(edit) {
    const before = ReferenceModel.copy(this.rows);
    try {
      edit();
    } catch (error) {
      this.rows = before;
      throw error;
    }
    if (JSON.stringify(before) === JSON.stringify(this.rows)) return;
    this.undoStack = [...this.undoStack, before].slice(-HISTORY_LIMIT);
    this.redoStack = [];
  }

  travel(from, to) {
    if (!from.length) return false;
    to.push(this.rows);
    this.rows = from.pop();
    return true;
  }

  index(id) {
    return this.rows.findIndex((row) => row.id === id);
  }

  insert(id, data, index) {
    this.rows.splice(index, 0, { id, data });
  }

  update(id, fields) {
    Object.assign(this.rows[this.index(id)].data, fields);
  }

  move(id, index) {
    const [row] = this.rows.splice(this.index(id), 1);
    this.rows.splice(index, 0, row);
  }

  remove(id) {
    this.rows.splice(this.index(id), 1);
  }
}

/** Works out the expected change from two row lists, the slow and plain way. */
function expectedChange(before, after) {
  const old = new Map(before.map((row) => [row.id, JSON.stringify(row.data)]));
  const now = new Map(after.map((row) => [row.id, JSON.stringify(row.data)]));
  const oldIds = [...old.keys()];
  const newIds = [...now.keys()];
  const survivors = newIds.filter((id) => old.has(id));
  return {
    inserted: newIds.filter((id) => !old.has(id)),
    updated: survivors.filter((id) => old.get(id) !== now.get(id)),
    removed: oldIds.filter((id) => !now.has(id)),
    orderChanged:
      oldIds.filter((id) => now.has(id)).join() !== survivors.join(),
  };
}

function runScenario(seed) {
  const random = createRandom(seed);
  const { store, tasks } = createTestStore({ historyLimit: HISTORY_LIMIT });
  const model = new ReferenceModel();
  const covered = new Set();
  let nextId = 0;

  model.rows = Array.from({ length: ROWS }, () => ({
    id: `r${nextId++}`,
    data: { n: random(5), label: `L${random(5)}` },
  }));
  store.load({ tasks: model.rows });

  const received = [];
  tasks.subscribe(({ get, ids, ...said }) => {
    received.push(said);
    assert.deepEqual(read({ get, ids }), model.rows);
  });
  let lastSeen = ReferenceModel.copy(model.rows);

  function flushAndCompare() {
    store.flush();
    const { inserted, updated, removed, orderChanged } = expectedChange(
      lastSeen,
      model.rows,
    );
    const isEmpty =
      !inserted.length && !updated.length && !removed.length && !orderChanged;
    assert.deepEqual(
      received.splice(0),
      isEmpty
        ? []
        : [{ source: 'change', inserted, updated, removed, orderChanged }],
    );
    lastSeen = ReferenceModel.copy(model.rows);
  }

  /** Makes the same random edit to the store and the model. */
  function edit() {
    const { id } = model.rows[random(model.rows.length)];
    // Never drop below the 1,000 rows this test is about.
    const kinds = model.rows.length > ROWS ? 5 : 4;
    switch (random(kinds)) {
      case 0: {
        const newId = `r${nextId++}`;
        const data = { n: random(5), label: `L${random(5)}` };
        const index = random(model.rows.length + 1);
        tasks.insert(data, { id: newId, index });
        model.insert(newId, { ...data }, index);
        covered.add('insert');
        break;
      }
      case 1:
      case 2: {
        // Few distinct values, so that no-op updates are common.
        const fields = { n: random(5) };
        tasks.update(id, fields);
        model.update(id, fields);
        covered.add('update');
        break;
      }
      case 3: {
        const index = random(model.rows.length);
        tasks.move(id, index);
        model.move(id, index);
        covered.add('move');
        break;
      }
      default:
        tasks.remove(id);
        model.remove(id);
        covered.add('remove');
    }
  }

  function transaction() {
    const fails = random(4) === 0;
    const run = () => {
      for (let n = random(8); n >= 0; n -= 1) edit();
      if (random(3) === 0) {
        const checkpoint = ReferenceModel.copy(model.rows);
        assert.throws(() =>
          store.transact(() => {
            edit();
            edit();
            throw new Error('inner');
          }),
        );
        model.rows = checkpoint;
        covered.add('nested rollback');
      }
      if (fails) throw new Error('outer');
    };
    // The model's step runs the edits; the store's transaction wraps them.
    if (fails) {
      assert.throws(() => model.step(() => store.transact(run)), /outer/);
      covered.add('rollback');
    } else {
      model.step(() => store.transact(run));
      covered.add('transaction');
    }
  }

  function repeat(times, action) {
    for (let n = 0; n < times; n += 1) action();
  }

  for (let step = 0; step < STEPS; step += 1) {
    const kind = random(20);
    if (kind < 11) {
      model.step(edit);
    } else if (kind < 14) {
      transaction();
    } else if (kind < 17) {
      repeat(1 + random(4), () => {
        const moved = model.travel(model.undoStack, model.redoStack);
        assert.equal(store.undo(), moved);
      });
      covered.add('undo');
    } else if (kind < 19) {
      repeat(1 + random(3), () => {
        const moved = model.travel(model.redoStack, model.undoStack);
        assert.equal(store.redo(), moved);
        if (moved) covered.add('redo');
      });
    } else {
      flushAndCompare();
    }
    assert.equal(tasks.size, model.rows.length);
    if (step % 10 === 0) assert.deepEqual(read(tasks), model.rows);
  }
  flushAndCompare();
  assert.deepEqual(read(tasks), model.rows);
  assert.ok(model.rows.length >= ROWS);
  return { covered, final: JSON.stringify(read(tasks)) };
}

describe('reference model with 1,000 rows', () => {
  for (const seed of [1, 2, 3]) {
    it(`matches after ${STEPS} random steps (seed ${seed})`, () => {
      const { covered } = runScenario(seed);
      assert.deepEqual([...covered].sort(), [
        'insert',
        'move',
        'nested rollback',
        'redo',
        'remove',
        'rollback',
        'transaction',
        'undo',
        'update',
      ]);
    });
  }

  it('is deterministic', () => {
    assert.equal(runScenario(1).final, runScenario(1).final);
  });
});
