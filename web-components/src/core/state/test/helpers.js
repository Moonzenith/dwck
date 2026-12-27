import { createStore } from '../index.js';

/**
 * A store whose scheduler only runs when the test says so. `scheduled` holds
 * the callbacks that are waiting.
 */
export function createTestStore(options = {}) {
  const scheduled = [];
  const store = createStore({
    collections: ['tasks'],
    schedule: (run) => scheduled.push(run),
    ...options,
  });
  return {
    store,
    tasks: store.collection('tasks'),
    scheduled,
    runScheduled() {
      while (scheduled.length) scheduled.shift()();
    },
  };
}

/** Records what every change of a collection says, without its read methods. */
export function record(collection) {
  const changes = [];
  const unsubscribe = collection.subscribe(({ get, ids, ...said }) =>
    changes.push(said),
  );
  return { changes, unsubscribe };
}

/** Builds what `record` should have recorded for one change. */
export function change(parts) {
  return {
    source: 'change',
    inserted: [],
    updated: [],
    removed: [],
    orderChanged: false,
    ...parts,
  };
}

/** Reads a collection, or a change, in the same shape that `load` accepts. */
export function read(source) {
  return source.ids().map((id) => ({ id, data: source.get(id) }));
}

/** Turns `{ a: data }` into rows for `load`. */
export function rows(byId) {
  return Object.entries(byId).map(([id, data]) => ({ id, data }));
}
