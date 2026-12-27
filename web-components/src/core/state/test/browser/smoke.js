// Runs in the page against the untouched source modules. Shows its results, and
// also sends them to the server when the page is opened by smoke.test.js.
import { createStore } from '../../index.js';

const checks = {
  'delivers one change per batch in a microtask': async () => {
    const { tasks, changes } = createTasks();
    for (let n = 0; n < 100; n += 1) tasks.insert({ n }, { id: `t${n}` });
    expect(changes.length === 0, 'nothing is delivered synchronously');
    await Promise.resolve();
    expect(changes.length === 1, 'one change is delivered');
    expect(changes[0].inserted.length === 100, 'it lists 100 records');
  },

  'generates unique IDs': () => {
    const { store, tasks } = createTasks();
    store.transact(() => {
      for (let n = 0; n < 1000; n += 1) tasks.insert({ n });
    });
    expect(new Set(tasks.ids()).size === 1000, 'IDs are unique');
  },

  'loads 1,000 rows, then edits, undoes and redoes': () => {
    const { store, tasks, changes } = createTasks();
    const rows = Array.from({ length: 1000 }, (_, n) => ({
      id: `r${n}`,
      data: { n },
    }));
    store.load({ tasks: rows });
    expect(changes[0].source === 'load', 'the change is marked as loaded');
    tasks.update('r0', { n: 5 });
    expect(changes[0].get('r0').n === 0, 'the change keeps its own values');
    store.undo();
    expect(!store.undo(), 'a load cannot be undone');
    store.transact(() => {
      tasks.update('r0', { n: -1 });
      tasks.move('r999', 0);
      tasks.remove('r1');
    });
    expect(store.undo() && tasks.get('r0').n === 0, 'undo restores data');
    expect(tasks.ids()[999] === 'r999', 'undo restores the order');
    expect(store.redo() && tasks.get('r1') === undefined, 'redo removes');
  },

  'rejects live DOM values': () => {
    const { tasks } = createTasks();
    for (const value of [
      document.body,
      document.body.dataset,
      new Event('x'),
    ]) {
      let error;
      try {
        tasks.insert({ value });
      } catch (caught) {
        error = caught;
      }
      expect(error instanceof TypeError, `${value} is rejected`);
    }
  },

  'reports subscriber failures as page errors': async () => {
    const { tasks, changes } = createTasks(() => {
      throw new Error('expected by the smoke test');
    });
    const reported = new Promise((resolve) => {
      window.addEventListener(
        'error',
        (event) => {
          event.preventDefault();
          resolve(event.error);
        },
        { once: true },
      );
    });
    tasks.insert({});
    const error = await reported;
    expect(error instanceof AggregateError, 'the page sees the error');
    expect(changes.length === 1, 'the other subscriber was still notified');
  },
};

function createTasks(firstSubscriber = () => {}) {
  const store = createStore({ collections: ['tasks'] });
  const tasks = store.collection('tasks');
  const changes = [];
  tasks.subscribe(firstSubscriber);
  tasks.subscribe((change) => changes.push(change));
  return { store, tasks, changes };
}

function expect(condition, message) {
  if (!condition) throw new Error(`Expected: ${message}`);
}

const results = [];
for (const [name, check] of Object.entries(checks)) {
  let error = null;
  try {
    await check();
  } catch (caught) {
    error = String(caught);
  }
  results.push({ name, error });
  const item = document.createElement('li');
  item.textContent = `${error ? 'FAIL' : 'ok'}: ${name}${
    error ? ` (${error})` : ''
  }`;
  document.querySelector('#results').append(item);
}
const failed = results.filter(({ error }) => error).length;
document.querySelector('#summary').textContent = failed
  ? `${failed} of ${results.length} checks failed`
  : `All ${results.length} checks passed`;

if (new URLSearchParams(location.search).has('report')) {
  await fetch('/report', { method: 'POST', body: JSON.stringify(results) });
}
