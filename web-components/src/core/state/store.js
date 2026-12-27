import { assertId, createCollection } from './collection.js';
import { createHistory } from './history.js';
import { applyPatch, compareStates, createPatch } from './patch.js';
import { copyPlainObject, hasOwn, isPlainObject } from './plain-data.js';

/**
 * @typedef {import('./plain-data.js').PlainObject} PlainObject
 * @typedef {import('./plain-data.js').PlainValue} PlainValue
 * @typedef {import('./patch.js').Difference} Difference
 * @typedef {import('./patch.js').Patch} Patch
 * @typedef {import('./collection.js').Collection} Collection
 * @typedef {import('./collection.js').CollectionState} CollectionState
 */

/**
 * What a subscriber receives: the difference from what it last saw, and the
 * collection as it was at that moment. Later writes do not affect either.
 *
 * @typedef {object} ChangeContext
 * @property {'change' | 'load'} source 'load' for records that came from
 *   `load()`, 'change' for everything else, including undo and redo.
 * @property {(id: string) => PlainObject | undefined} get
 * @property {() => string[]} ids
 *
 * @typedef {Difference & Readonly<ChangeContext>} Change
 */

/** @typedef {(change: Change) => void} Listener */

/**
 * @typedef {object} Subscription
 * @property {Collection} collection
 * @property {Listener} listener
 * @property {CollectionState} seen The state this subscriber was last told about.
 */

/**
 * @typedef {object} StoreOptions
 * @property {readonly string[]} collections The name of every collection.
 * @property {number} [historyLimit] Undo steps to keep; 0 disables undo.
 * @property {() => string} [createId] Creates IDs for records inserted without
 *   one. IDs that a collection has already used are skipped.
 * @property {(run: () => void) => void} [schedule] Runs a callback later, once.
 *   Must not throw or call it immediately. Defaults to a microtask.
 */

/**
 * The public view of one collection.
 *
 * @typedef {object} CollectionHandle
 * @property {string} name
 * @property {number} size
 * @property {number} subscriberCount
 * @property {(id: string) => PlainObject | undefined} get Returns frozen data
 *   as it is now, including writes that subscribers have not been told about.
 * @property {() => string[]} ids Returns a new array in list order.
 * @property {(data: object, options?: { id?: string, index?: number }) => string} insert
 *   Returns the ID. Appends unless `index` is given.
 * @property {(id: string, fields: object) => void} update Replaces the given
 *   top-level fields and keeps the others.
 * @property {(id: string, index: number) => void} move `index` is the final position.
 * @property {(id: string) => void} remove
 * @property {() => void} clear
 * @property {(listener: Listener) => () => void} subscribe Reports changes made
 *   from now on. Returns an unsubscribe function that is safe to call twice.
 */

/** @typedef {ReturnType<typeof createStore>} Store */

// Subscribers may write, which causes another pass. Two that keep undoing each
// other's work would never settle, so give up instead of hanging the page.
const MAX_PASSES = 100;

// Standard in Node and browsers, but missing from the checker's non-DOM types.
const host = /** @type {{
 *   queueMicrotask(run: () => void): void,
 *   crypto: { getRandomValues(bytes: Uint8Array): Uint8Array },
 * }} */ (/** @type {unknown} */ (globalThis));

/**
 * Creates an in-memory store: ordered collections of plain-data records with
 * transactions, undo and batched notifications. A write that throws has changed
 * nothing.
 *
 * @param {StoreOptions} options
 */
export function createStore({
  collections: names,
  historyLimit = 100,
  createId = createRandomId,
  schedule = (run) => host.queueMicrotask(run),
}) {
  if (!Array.isArray(names)) {
    throw new TypeError('collections must be an array of names');
  }
  if (!Number.isInteger(historyLimit) || historyLimit < 0) {
    throw new RangeError('historyLimit must be a non-negative integer');
  }
  assertFunction(createId, 'createId');
  assertFunction(schedule, 'schedule');

  /** @type {Map<string, Collection>} */
  const collections = new Map();
  /** @type {Map<string, CollectionHandle>} */
  const handles = new Map();
  /** @type {Set<Subscription>} */
  const subscriptions = new Set();
  /** @type {import('./history.js').History<Map<Collection, Patch>>} */
  const history = createHistory(historyLimit);

  let transactionDepth = 0;
  let isDelivering = false;
  let isFlushScheduled = false;
  let isDisposed = false;

  for (const name of names) {
    assertId(name, 'A collection name');
    if (collections.has(name)) {
      throw new Error(`Collection "${name}" is listed twice`);
    }
    const collection = createCollection(name, createId);
    collections.set(name, collection);
    handles.set(name, createHandle(name, collection));
  }

  /** @param {string} action */
  function assertActive(action) {
    if (isDisposed) throw new Error(`Cannot ${action}: the store is disposed`);
  }

  /** @param {string} action */
  function assertOutsideTransaction(action) {
    assertActive(action);
    if (transactionDepth) {
      throw new Error(`Cannot ${action} inside a transaction`);
    }
  }

  // Transactions and history

  /**
   * Runs `run` as one atomic undo step. If it throws, everything it wrote is
   * rolled back. A nested call rolls back only its own writes, and joins the
   * outer step when it succeeds.
   *
   * @template Result
   * @param {() => Result} run Must be synchronous. Work that it schedules for
   *   later runs outside the transaction and cannot be rolled back.
   * @returns {Result}
   */
  function transact(run) {
    assertActive('start a transaction');
    assertFunction(run, 'The transaction');
    if (isNativeAsync(run)) throw createAsyncError();
    const savepoint = captureAll();
    transactionDepth += 1;
    try {
      const result = run();
      if (isThenable(result)) throw createAsyncError();
      if (transactionDepth === 1) commit(savepoint);
      return result;
    } catch (error) {
      for (const [collection, state] of savepoint) collection.restore(state);
      throw error;
    } finally {
      transactionDepth -= 1;
      if (!transactionDepth) scheduleFlush();
    }
  }

  function captureAll() {
    return new Map(
      [...collections.values()].map((collection) => [
        collection,
        collection.capture(),
      ]),
    );
  }

  /** @param {Map<Collection, CollectionState>} savepoint */
  function commit(savepoint) {
    /** @type {Map<Collection, Patch>} */
    const step = new Map();
    for (const [collection, before] of savepoint) {
      const patch = createPatch(before, collection.capture());
      if (patch) step.set(collection, patch);
      else collection.restore(before);
    }
    if (step.size) history.record(step);
  }

  /**
   * @template Result
   * @param {() => Result} run
   */
  function write(run) {
    assertActive('write');
    return transactionDepth ? run() : transact(run);
  }

  /**
   * @param {Map<Collection, Patch> | undefined} step
   * @param {'before' | 'after'} side
   */
  function applyStep(step, side) {
    if (!step) return false;
    for (const [collection, patch] of step) {
      collection.restore(applyPatch(collection.capture(), patch, side));
    }
    scheduleFlush();
    return true;
  }

  // Notifications

  function hasPendingChanges() {
    return [...subscriptions].some(
      ({ collection, seen }) => collection.capture() !== seen,
    );
  }

  function scheduleFlush() {
    if (isFlushScheduled || isDelivering || !hasPendingChanges()) return;
    isFlushScheduled = true;
    try {
      schedule(() => {
        isFlushScheduled = false;
        if (!isDisposed) flush();
      });
    } catch (error) {
      isFlushScheduled = false;
      throw error;
    }
  }

  /**
   * Delivers in passes until no subscriber is behind. Every pass describes the
   * state at its start, so what subscribers write belongs to the next pass.
   *
   * @param {Change['source']} source Applies to the first pass only.
   * @returns {unknown[]} What subscribers threw.
   */
  function deliver(source) {
    /** @type {unknown[]} */
    const errors = [];
    isDelivering = true;
    try {
      for (let pass = 0; hasPendingChanges(); pass += 1) {
        if (pass === MAX_PASSES) {
          errors.push(
            new Error(`Subscribers kept writing for ${MAX_PASSES} passes`),
          );
          break;
        }
        const deliveries = [...subscriptions].map((subscription) => ({
          subscription,
          target: subscription.collection.capture(),
        }));
        for (const { subscription, target } of deliveries) {
          // An earlier subscriber in this pass may have removed this one.
          if (!subscriptions.has(subscription)) continue;
          const change = createChange(
            subscription.seen,
            target,
            pass === 0 ? source : 'change',
          );
          // Counts as delivered even if the subscriber throws.
          subscription.seen = target;
          if (!change) continue;
          try {
            subscription.listener(change);
          } catch (error) {
            errors.push(error);
          }
        }
      }
    } finally {
      isDelivering = false;
    }
    return errors;
  }

  /**
   * Delivers pending notifications now. Does nothing inside a subscriber,
   * because the delivery already under way will include its writes.
   *
   * @throws {AggregateError} After everyone was notified, if a subscriber threw.
   */
  function flush() {
    assertOutsideTransaction('flush');
    if (isDelivering) return;
    const errors = deliver('change');
    if (errors.length) throw createSubscriberError(errors);
  }

  // Loading

  /**
   * Replaces the contents of every collection and clears undo and redo.
   *
   * Pending edits are delivered as 'change' before the replacement and the
   * loaded records as 'load' after it, both before this returns. If a subscriber
   * throws on the pending edits, so does this, and nothing is replaced. They
   * count as delivered all the same, so calling this again replaces them.
   * A failure after the replacement is thrown from the scheduler instead,
   * because the load itself succeeded.
   *
   * @param {Readonly<Record<string, readonly { id: string, data: object }[]>>} snapshot
   *   Must list every collection, with `[]` for an empty one.
   */
  function load(snapshot) {
    assertOutsideTransaction('load');
    if (isDelivering) throw new Error('Cannot load inside a subscriber');
    const loaded = readSnapshot(snapshot);

    flush();
    assertActive('load');

    for (const [collection, state] of loaded) collection.replace(state);
    history.clear();
    const errors = deliver('load');
    if (errors.length) {
      schedule(() => {
        throw createSubscriberError(errors);
      });
    }
  }

  /**
   * @param {unknown} snapshot
   * @returns {Map<Collection, CollectionState>}
   */
  function readSnapshot(snapshot) {
    const copy = copyPlainObject(snapshot, 'snapshot');
    for (const name of Object.keys(copy)) requireNamed(collections, name);
    return new Map(
      [...collections].map(([name, collection]) => [
        collection,
        readRecords(hasOwn(copy, name) ? copy[name] : undefined, name),
      ]),
    );
  }

  // Public surface

  /**
   * @param {string} name
   * @param {Collection} collection
   * @returns {CollectionHandle}
   */
  function createHandle(name, collection) {
    return Object.freeze({
      name,
      get size() {
        return collection.size();
      },
      get subscriberCount() {
        return [...subscriptions].filter((s) => s.collection === collection)
          .length;
      },
      get: collection.get,
      ids: collection.ids,
      /** @type {CollectionHandle['insert']} */
      insert: (data, { id, index } = {}) =>
        write(() => collection.insert(data, id, index)),
      /** @type {CollectionHandle['update']} */
      update: (id, fields) => write(() => collection.update(id, fields)),
      /** @type {CollectionHandle['move']} */
      move: (id, index) => write(() => collection.move(id, index)),
      /** @type {CollectionHandle['remove']} */
      remove: (id) => write(() => collection.remove(id)),
      clear: () => write(() => collection.clear()),
      /** @type {CollectionHandle['subscribe']} */
      subscribe(listener) {
        assertActive('subscribe');
        assertFunction(listener, 'The subscriber');
        const subscription = {
          collection,
          listener,
          seen: collection.capture(),
        };
        subscriptions.add(subscription);
        return () => {
          subscriptions.delete(subscription);
        };
      },
    });
  }

  return Object.freeze({
    /** @param {string} name */
    collection: (name) => requireNamed(handles, name),
    transact,
    /** Reverts the latest step. Returns whether there was one. */
    undo() {
      assertOutsideTransaction('undo');
      return applyStep(history.undo(), 'before');
    },
    /** Reapplies the latest undone step. Returns whether there was one. */
    redo() {
      assertOutsideTransaction('redo');
      return applyStep(history.redo(), 'after');
    },
    load,
    flush,
    /**
     * Drops subscribers, history and undelivered notifications. Reads keep
     * working, everything else throws. Safe to call twice.
     */
    dispose() {
      if (isDisposed) return;
      assertOutsideTransaction('dispose');
      isDisposed = true;
      subscriptions.clear();
      history.clear();
    },
  });
}

/**
 * @param {CollectionState} seen
 * @param {CollectionState} target
 * @param {Change['source']} source
 * @returns {Change | null} `null` when there is nothing to report.
 */
function createChange(seen, target, source) {
  const difference = compareStates(seen, target);
  if (!difference) return null;
  return Object.freeze({
    ...difference,
    source,
    /** @param {string} id */
    get: (id) => target.records.get(id),
    ids: () => [...target.order],
  });
}

/**
 * @param {PlainValue | undefined} rows
 * @param {string} name
 * @returns {CollectionState}
 */
function readRecords(rows, name) {
  if (!Array.isArray(rows)) {
    throw new TypeError(`snapshot.${name} must be an array, even if empty`);
  }
  /** @type {CollectionState['records']} */
  const records = new Map();
  rows.forEach((row, index) => {
    const path = `snapshot.${name}[${index}]`;
    if (!isPlainObject(row) || Object.keys(row).sort().join() !== 'data,id') {
      throw new TypeError(`${path} must have exactly "id" and "data"`);
    }
    const { id, data } = row;
    assertId(id, `${path}.id`);
    if (!isPlainObject(data)) {
      throw new TypeError(`${path}.data must be an object`);
    }
    if (records.has(id)) {
      throw new Error(`${path}.id repeats "${id}"`);
    }
    records.set(id, data);
  });
  return { records, order: [...records.keys()] };
}

/**
 * @template Value
 * @param {Map<string, Value>} byName
 * @param {string} name
 * @returns {Value}
 */
function requireNamed(byName, name) {
  const value = byName.get(name);
  if (!value) throw new Error(`Unknown collection "${String(name)}"`);
  return value;
}

/**
 * @param {unknown} value
 * @param {string} label
 */
function assertFunction(value, label) {
  if (typeof value !== 'function') {
    throw new TypeError(`${label} must be a function`);
  }
}

/**
 * Recognizes `async` functions and async generators without calling them.
 *
 * @param {unknown} run
 */
function isNativeAsync(run) {
  return Object.prototype.toString.call(run).startsWith('[object Async');
}

/** @param {any} value */
function isThenable(value) {
  return typeof value?.then === 'function';
}

function createAsyncError() {
  return new TypeError('A transaction must be synchronous');
}

/** @param {unknown[]} errors */
function createSubscriberError(errors) {
  return new AggregateError(errors, 'State subscribers failed');
}

/** 128 random bits. Unlike randomUUID, this also works on plain HTTP pages. */
function createRandomId() {
  const bytes = host.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}
