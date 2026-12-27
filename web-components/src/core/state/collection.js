import { copyPlainObject, hasOwn, isEqual } from './plain-data.js';

/**
 * @typedef {import('./plain-data.js').PlainObject} PlainObject
 */

/**
 * @typedef {object} CollectionState
 * @property {Map<string, PlainObject>} records Frozen data by ID.
 * @property {string[]} order Every ID in `records`, in list order.
 */

/** @typedef {ReturnType<typeof createCollection>} Collection */

const SPARE_ID_ATTEMPTS = 100;

/**
 * Holds the records of one collection and the rules for changing them. Each
 * operation validates everything before its first change. Transactions, history
 * and notifications belong to the store.
 *
 * @param {string} name
 * @param {() => string} createId
 */
export function createCollection(name, createId) {
  /** @type {CollectionState} */
  let state = { records: new Map(), order: [] };
  // Whether someone else holds `state`; if so, the next write copies it first.
  let captured = false;
  // Every ID this collection has ever held, so that a generated ID can never
  // take over the identity of a removed record.
  /** @type {Set<string>} */
  const usedIds = new Set();

  function draft() {
    if (captured) {
      state = { records: new Map(state.records), order: [...state.order] };
      captured = false;
    }
    return state;
  }

  /** @param {CollectionState} next A state that nobody will modify. */
  function restore(next) {
    state = next;
    captured = true;
  }

  /** @param {string} id */
  function requireRecord(id) {
    const data = state.records.get(id);
    if (!data) throw new Error(`"${name}" has no record "${String(id)}"`);
    return data;
  }

  function generateId() {
    // Enough calls for a counter to get past every ID already supplied or
    // loaded, plus some for a factory that also repeats itself.
    const attempts = usedIds.size + SPARE_ID_ATTEMPTS;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const id = createId();
      assertId(id, 'The ID returned by createId');
      if (!usedIds.has(id)) return id;
    }
    throw new Error(`createId only returns IDs already used in "${name}"`);
  }

  return {
    /** Returns the current state, which later writes will leave untouched. */
    capture() {
      captured = true;
      return state;
    },

    restore,

    /**
     * Like `restore`, for records that did not come from this collection.
     *
     * @param {CollectionState} next
     */
    replace(next) {
      restore(next);
      for (const id of next.order) usedIds.add(id);
    },

    /** @param {string} id */
    get(id) {
      return state.records.get(id);
    },

    ids() {
      return [...state.order];
    },

    size() {
      return state.order.length;
    },

    /**
     * @param {unknown} data
     * @param {string | undefined} suppliedId
     * @param {number | undefined} index
     */
    insert(data, suppliedId, index) {
      const copy = copyPlainObject(data, 'data');
      const id = suppliedId === undefined ? generateId() : suppliedId;
      assertId(id, 'id');
      if (state.records.has(id)) {
        throw new Error(`"${name}" already has a record "${id}"`);
      }
      const position = index === undefined ? state.order.length : index;
      assertIndex(position, state.order.length);

      const { records, order } = draft();
      records.set(id, copy);
      order.splice(position, 0, id);
      usedIds.add(id);
      return id;
    },

    /**
     * @param {string} id
     * @param {unknown} fields
     */
    update(id, fields) {
      const copy = copyPlainObject(fields, 'fields');
      const current = requireRecord(id);
      const changes = Object.entries(copy).filter(
        ([key, value]) =>
          !hasOwn(current, key) || !isEqual(current[key], value),
      );
      if (!changes.length) return;
      const next = { ...current, ...Object.fromEntries(changes) };
      draft().records.set(id, Object.freeze(next));
    },

    /**
     * @param {string} id
     * @param {number} index The record's position after the move.
     */
    move(id, index) {
      requireRecord(id);
      assertIndex(index, state.order.length - 1);
      const from = state.order.indexOf(id);
      if (from === index) return;
      const { order } = draft();
      order.splice(from, 1);
      order.splice(index, 0, id);
    },

    /** @param {string} id */
    remove(id) {
      requireRecord(id);
      const { records, order } = draft();
      records.delete(id);
      order.splice(order.indexOf(id), 1);
    },

    clear() {
      if (state.order.length) restore({ records: new Map(), order: [] });
    },
  };
}

/**
 * @param {unknown} id
 * @param {string} label
 * @returns {asserts id is string}
 */
export function assertId(id, label) {
  if (typeof id !== 'string' || id === '') {
    throw new TypeError(`${label} must be a non-empty string`);
  }
}

/**
 * @param {number} index
 * @param {number} max
 */
function assertIndex(index, max) {
  if (!Number.isInteger(index) || index < 0 || index > max) {
    throw new RangeError(`index must be an integer from 0 to ${max}`);
  }
}
