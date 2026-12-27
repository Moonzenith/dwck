# State core

An in-memory store for ordered collections of records, with transactions, undo
and batched notifications. It is plain JavaScript modules with no dependencies,
no build step and no DOM access, and it runs the same way in Node and browsers.

It is the first slice of the reactive runtime in the
[roadmap](../../../../ROADMAP.md). Nothing else uses it yet: the existing
`data-*` and `ui-data-*` components, persistence and the package exports are
unchanged.

## Example

```js
import { createStore } from './core/state/index.js';

const store = createStore({ collections: ['tasks'] });
const tasks = store.collection('tasks');

store.load({ tasks: [{ id: 'a', data: { title: 'Draft', points: 3 } }] });

const unsubscribe = tasks.subscribe((change) => {
  // Called once, in a microtask, with source 'change', inserted ['b'],
  // updated ['a'], removed [] and orderChanged false.
  for (const id of change.updated) console.log(id, change.get(id));
});

tasks.update('a', { title: 'Final' }); // one undo step
store.transact(() => {
  // one undo step
  tasks.insert({ title: 'Review' }, { id: 'b' });
  tasks.move('b', 0);
});
store.undo(); // reverts the transaction
store.redo();
```

## API

`createStore({ collections, historyLimit, createId, schedule })`

| Option         | Default         | Meaning                                                   |
| -------------- | --------------- | --------------------------------------------------------- |
| `collections`  | required        | The name of every collection                              |
| `historyLimit` | 100             | Undo steps to keep; 0 disables undo                       |
| `createId`     | 128 random bits | Creates IDs for records inserted without one              |
| `schedule`     | microtask       | Runs a callback later, once; must not call it immediately |

| Store method       | Meaning                                                                     |
| ------------------ | --------------------------------------------------------------------------- |
| `collection(name)` | The collection, always the same object                                      |
| `transact(fn)`     | Runs `fn` as one atomic undo step and returns its result                    |
| `undo()`, `redo()` | Move one step; return whether there was one                                 |
| `load(snapshot)`   | Replaces everything and clears history                                      |
| `flush()`          | Delivers pending notifications now                                          |
| `dispose()`        | Drops subscribers, history and pending notifications; only reads still work |

| Collection member             | Meaning                                                           |
| ----------------------------- | ----------------------------------------------------------------- |
| `insert(data, { id, index })` | Adds a record, at the end by default; returns its ID              |
| `update(id, fields)`          | Replaces the given top-level fields and keeps the others          |
| `move(id, index)`             | Moves a record; `index` is its final position                     |
| `remove(id)`, `clear()`       | Remove one record or all of them                                  |
| `get(id)`, `ids()`, `size`    | Read frozen data, the IDs in order, or the count, as they are now |
| `subscribe(fn)`               | Reports later changes; returns an unsubscribe function            |
| `subscriberCount`             | For checking that components clean up                             |

| Member of a change               | Meaning                                                  |
| -------------------------------- | -------------------------------------------------------- |
| `source`                         | `'load'` for loaded records, otherwise `'change'`        |
| `inserted`, `updated`, `removed` | The IDs that differ from what this subscriber last saw   |
| `orderChanged`                   | Whether records present before and after switched places |
| `get(id)`, `ids()`               | Read the collection as it was when this delivery began   |

Unknown IDs, duplicate IDs, indexes out of range and unsupported data throw. A
write that throws has changed nothing.

## Rules

### Records

- **Data is JSON.** A record is an object that may contain `null`, booleans,
  strings, finite numbers, arrays and plain objects. Everything else throws an
  error that names the path, including `undefined`, `NaN`, `BigInt`, `Date`,
  `Map`, class instances, getters, symbol keys, array holes and circular
  references. `-0` is stored as `0`.
- **Records are isolated.** Input is copied and stored data is deeply frozen, so
  a record can only change through the store. Types are kept: `3` stays a number.
- **IDs are non-empty strings and are not part of the data.** An `id` field
  inside `data` has no special meaning.
- **A generated ID is never one the collection has already used,** including IDs
  of removed or replaced records. If `createId` returns a used ID, it is called
  again. It fails with an error if it keeps repeating itself.

### Transactions and undo

- Each write outside a transaction is its own undo step. A transaction is one
  step, however many writes and collections it covers.
- A write or transaction with no net effect adds no step, notifies nobody and
  keeps redo.
- If a transaction throws, all its writes are rolled back. A nested transaction
  rolls back only its own writes if the outer one catches the error.
- Transactions are synchronous. Native `async` functions are rejected without
  being called. Any other function that returns a promise has already run, so its
  writes are rolled back and an error is thrown. Work it scheduled for later, such
  as a timer or a promise callback, still runs as ordinary writes and cannot be
  rolled back. This includes `async` functions compiled to older JavaScript.
- `undo`, `redo`, `load`, `flush` and `dispose` are not allowed inside one.

### Notifications

- Writes in the same tick are delivered together. Each subscriber gets the net
  difference from what it last saw, so edits that cancel out are never reported.
  This does not merge undo steps.
- `inserted` and `updated` follow the current order, `removed` the old one.
  `orderChanged` stays `false` when records were only inserted or removed around
  the others.
- Delivery happens in passes. A pass describes the state at its start, to every
  subscriber alike. What a subscriber writes is a separate undo step and arrives
  in the next pass of the same flush. After 100 passes without settling, the
  flush stops with an error.
- A new subscriber hears only about later changes. Read the current state first
  when connecting or reconnecting.
- A subscriber that throws does not stop the others. `flush()` throws the errors
  together as an `AggregateError`; a scheduled flush reports it as an uncaught
  error.
- **Each notification is delivered once.** It is never repeated, even to a
  subscriber that threw. Returning normally only means that the subscriber was
  called, not that a write to a database or server has finished.

### Reading inside a subscriber

| Read                             | Sees                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `change.get(id)`, `change.ids()` | The state this notification describes                                        |
| `tasks.get(id)`, `tasks.ids()`   | The state right now, which may include newer writes by an earlier subscriber |

Use the reads on the change to process that change. Every inserted or updated ID
is readable there and every removed ID is gone, even if the collection has moved
on. They stay valid afterwards, for example in a queue, and share the stored
records instead of copying them. A change that is kept also keeps that version of
the collection in memory. Other collections can only be read live.

### Loading

`load()` takes `{ [collection]: [{ id, data }] }` and must list every collection.
It works in this order:

1. The whole snapshot is validated. If anything is wrong, it throws and nothing
   has happened: records, history and pending notifications are untouched.
2. Pending edits are delivered as `source: 'change'`. If a subscriber throws,
   `load()` throws the `AggregateError` and replaces nothing.
3. All records are replaced, and undo and redo are cleared.
4. The difference is delivered as `source: 'load'`, before `load()` returns. A
   subscriber that throws here is reported like in a scheduled flush, because the
   load has succeeded.

An edit is never labelled as loaded, even if a subscriber makes it during the
load.

**Stopping in step 2 is an error report, not protection for unsaved edits.** The
failed notification counts as delivered, so calling `load()` again replaces those
edits. The store does not retry, and it cannot know whether the failure mattered:
it may have come from a subscriber that only draws the page. After a failure, the
caller decides whether to load again.

### What a persistence adapter must do

There is no adapter yet. Because the store does not track whether anything was
saved, an adapter has to:

1. Ignore `load`, and queue its own writes from every `change`, using
   `change.get(id)`.
2. Keep each write until the database has accepted it, and handle retries itself.
3. Before loading a replacement, call `store.flush()`, wait until its queue is
   empty, and only then read the new snapshot and load it. If the queue fills
   again while waiting, repeat this. Edits still pending when `load()` is called
   do reach the queue, but the snapshot does not contain them.

## Costs

The core favors simple, complete states over change tracking. These operations
touch every record of a collection:

- The first write of each transaction, and each write outside one, copies the
  collection's ID map and order. Record data is shared, not copied. Committing
  compares the states before and after.
- A flush compares two states for each subscriber.
- Undo and redo copy the map once. `load()` copies and compares everything.

Medians in milliseconds, on one Linux development machine with Node 26.15
(2026-12-26). Run `npm run measure` to repeat them:

| Operation                           | 100 rows | 1,000 rows | 10,000 rows |
| ----------------------------------- | -------- | ---------- | ----------- |
| One edit                            | 0.04     | 0.11       | 1.3         |
| 100 edits, separate undo steps      | 0.7      | 6.6        | 96          |
| 100 edits in one transaction        | 0.1      | 0.2        | 1.3         |
| Flush to 1 subscriber               | 0.01     | 0.04       | 0.4         |
| Flush to 50 subscribers             | 0.1      | 1.5        | 21          |
| Undo one edit                       | 0.01     | 0.04       | 0.7         |
| Load                                | 0.2      | 2.4        | 28          |
| Insert every row in one transaction | 0.2      | 1.9        | 21          |

At 1,000 rows this is well within a frame. At 10,000 rows, group bulk edits in a
transaction, and avoid one subscriber per row. If real use needs more, writes
could be tracked individually without changing the API.

Memory: an undo step keeps the records it changed, plus the old and new order if
that changed. Every ID ever used is remembered until the store is discarded.

## Trade-offs

- `update` cannot remove a field. Use `null`, or remove and insert the record
  under the same ID in one transaction, which is reported as an update.
- A subscriber that writes in response to every change also does so after an undo,
  which discards redo. Compute derived values when reading instead.
- Subscriptions are per collection, so a transaction across two collections
  arrives as two notifications. A persistence adapter that must save both
  atomically needs a store-wide subscription, to be decided in that slice.
- `dispose()` drops pending notifications. Call `flush()` first to deliver them.

## Checks

Run these from this folder. They need no installation beyond the repository root's
existing TypeScript, and an installed Chrome or Chromium for the browser test.

```sh
npm test               # node:test, includes the 1,000-row reference model
npm run test:browser   # serves the source over HTTP and opens it in Chrome
npm run check          # type check with checkJs, emits nothing
```

To try another browser, serve this folder with any static server and open
`test/browser/index.html`. The local `package.json` only marks this folder as ES
modules and holds these scripts. It is private and does not affect the
`web-components` package.
