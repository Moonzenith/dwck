// Prints what whole-collection copying and comparing costs at several sizes.
// Run with `npm run measure`. Not a test: the numbers depend on the machine.
import { createTestStore } from './helpers.js';

const SIZES = [100, 1000, 10000];
const REPEATS = 15;

/** Median milliseconds of `run`, with a fresh `prepare()` result each time. */
function median(prepare, run) {
  const times = Array.from({ length: REPEATS }, () => {
    const context = prepare();
    const start = performance.now();
    run(context);
    return performance.now() - start;
  });
  return times.sort((a, b) => a - b)[Math.floor(REPEATS / 2)];
}

function createRows(size) {
  return Array.from({ length: size }, (_, n) => ({
    id: `r${n}`,
    data: { title: `Row ${n}`, points: n, done: false, tags: ['a', 'b'] },
  }));
}

function loaded(size, subscriberCount = 0) {
  const context = createTestStore();
  context.store.load({ tasks: createRows(size) });
  for (let n = 0; n < subscriberCount; n += 1)
    context.tasks.subscribe(() => {});
  return context;
}

const edit = ({ tasks }, n) => tasks.update('r5', { points: -n });
const edit100 = (context) => {
  for (let n = 1; n <= 100; n += 1) edit(context, n);
};

const measurements = {
  'one edit': (size) =>
    median(
      () => loaded(size),
      (context) => edit(context, 1),
    ),
  '100 edits, separate steps': (size) => median(() => loaded(size), edit100),
  '100 edits, one transaction': (size) =>
    median(
      () => loaded(size),
      (context) => context.store.transact(() => edit100(context)),
    ),
  'flush to 1 subscriber': (size) => measureFlush(size, 1),
  'flush to 50 subscribers': (size) => measureFlush(size, 50),
  'undo one edit': (size) =>
    median(
      () => {
        const context = loaded(size);
        edit(context, 1);
        return context;
      },
      ({ store }) => store.undo(),
    ),
  'load': (size) =>
    median(
      () => ({ ...createTestStore(), rows: createRows(size) }),
      ({ store, rows }) => store.load({ tasks: rows }),
    ),
  'insert every row, one transaction': (size) =>
    median(
      () => ({ ...createTestStore(), rows: createRows(size) }),
      ({ store, tasks, rows }) =>
        store.transact(() => {
          for (const { id, data } of rows) tasks.insert(data, { id });
        }),
    ),
};

function measureFlush(size, subscriberCount) {
  return median(
    () => {
      const context = loaded(size, subscriberCount);
      edit(context, 1);
      return context;
    },
    ({ store }) => store.flush(),
  );
}

console.table(
  Object.fromEntries(
    Object.entries(measurements).map(([name, measure]) => [
      name,
      Object.fromEntries(
        SIZES.map((size) => [`${size} rows (ms)`, +measure(size).toFixed(3)]),
      ),
    ]),
  ),
);
