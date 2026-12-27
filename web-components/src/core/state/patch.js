import { isEqual } from './plain-data.js';

/**
 * @typedef {import('./plain-data.js').PlainObject} PlainObject
 * @typedef {import('./collection.js').CollectionState} CollectionState
 */

/**
 * The net difference between two states of one collection.
 *
 * @typedef {object} Difference
 * @property {readonly string[]} inserted IDs that are new, in current order.
 * @property {readonly string[]} updated IDs whose data differs, in current order.
 * @property {readonly string[]} removed IDs that are gone, in their old order.
 * @property {boolean} orderChanged Whether the records present in both states
 *   changed their order relative to each other.
 */

/**
 * A reversible difference that keeps only the records that changed.
 *
 * @typedef {object} Patch
 * @property {{ id: string, before?: PlainObject, after?: PlainObject }[]} records
 * @property {{ before: string[], after: string[] } | null} order
 */

/**
 * Compares two whole states, so the cost grows with the size of the collection.
 *
 * @param {CollectionState} before
 * @param {CollectionState} after
 * @returns {Difference | null} `null` when nothing changed overall.
 */
export function compareStates(before, after) {
  if (before === after) return null;

  /** @type {string[]} */
  const inserted = [];
  /** @type {string[]} */
  const updated = [];
  /** @type {string[]} */
  const kept = [];
  for (const id of after.order) {
    const previous = before.records.get(id);
    const current = after.records.get(id);
    if (!previous || !current) {
      inserted.push(id);
      continue;
    }
    kept.push(id);
    if (!isEqual(previous, current)) updated.push(id);
  }

  /** @type {string[]} */
  const removed = [];
  let keptIndex = 0;
  let orderChanged = false;
  for (const id of before.order) {
    if (!after.records.has(id)) {
      removed.push(id);
    } else {
      orderChanged = orderChanged || kept[keptIndex] !== id;
      keptIndex += 1;
    }
  }

  if (!inserted.length && !updated.length && !removed.length && !orderChanged) {
    return null;
  }
  return Object.freeze({
    inserted: Object.freeze(inserted),
    updated: Object.freeze(updated),
    removed: Object.freeze(removed),
    orderChanged,
  });
}

/**
 * @param {CollectionState} before
 * @param {CollectionState} after
 * @returns {Patch | null} `null` when nothing changed overall.
 */
export function createPatch(before, after) {
  const difference = compareStates(before, after);
  if (!difference) return null;
  const { inserted, updated, removed, orderChanged } = difference;
  return {
    records: [...inserted, ...updated, ...removed].map((id) => ({
      id,
      before: before.records.get(id),
      after: after.records.get(id),
    })),
    order:
      inserted.length || removed.length || orderChanged
        ? { before: before.order, after: after.order }
        : null,
  };
}

/**
 * @param {CollectionState} state
 * @param {Patch} patch
 * @param {'before' | 'after'} side Which side of the patch to end up on.
 * @returns {CollectionState}
 */
export function applyPatch(state, patch, side) {
  const records = new Map(state.records);
  for (const entry of patch.records) {
    const data = entry[side];
    if (data) records.set(entry.id, data);
    else records.delete(entry.id);
  }
  return { records, order: patch.order ? patch.order[side] : state.order };
}
