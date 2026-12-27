# Roadmap

Planned work for dWCk, in rough order. Unchecked items are not done, and nothing
here is a promised delivery date. [Compatibility](docs/compatibility.md) compares
this source with the 1.5.x packages on npm.

## 1. Establish the browser baseline

- [ ] Run every `web-components/index.*.html` demo and record which components
      load, render and respond to their documented events.
- [ ] Reproduce and fix the known problems: broken accordion styles; no accordion
      event, and no way to open a section from an attribute or JavaScript; router
      hidden states that depend on where their styles are loaded; and `app-layout`
      defects.
- [ ] Add browser tests for a small supported set: flip card, modal, accordion,
      routing, and one data/event wiring flow. Cover attributes, slots, events
      and connect/disconnect cleanup.
- [ ] Resolve the mixed CommonJS/ES module exports in
      `web-components/src/global/web-tools/index.js` and the misspelled
      `app-authenication` tag, with an explicit compatibility decision.

**Done when:** there is a published demo inventory, failing behaviors have
reproducible issues, and a browser suite exercises the supported components.

## 2. Reactive native Web Components runtime

The main goal is a framework-independent reactive runtime, not a collection of
showcase pages. Every guarantee needs a test.

Accepted decisions for the runtime core:

- An independent state core, with the existing data tags ported onto it later
  through compatibility adapters. The old datastore is not extended, because it
  keeps its state in DOM attributes.
- Standards-based JavaScript in native ES modules with explicit relative `.js`
  imports, and JSDoc checked by TypeScript. Consumers need no build step.
- Tests use `node:test` and `node:assert/strict` with no added dependencies, plus
  a browser smoke test on the unbundled source.
- Each effective write is one undo step, a transaction is one step, and writes
  without effect add none. Notification batching is independent of undo.
- Records hold JSON data only. Identity and event metadata stay outside them.
- Loading replaces everything, starts a new history, and is reported separately
  from edits, so that an adapter can tell them apart.
- Every subscriber in a delivery pass is told about the same state and can read
  it from the change itself. Writes made by subscribers belong to the next pass.
- Notifications are delivered once and never retried. They do not confirm that
  anything was saved; an adapter must own its unsaved writes.
- Original code only. Published packages are a behavior reference until their
  licensing is confirmed.

The work itself:

- [ ] Separate the core custom-element lifecycle and template/style loading from
      the demo, keeping HTML, CSS and JS as sibling assets. Resolve scoped
      registration, attribute/property conversion and deterministic teardown.
- [x] Extract a testable, browser-independent store with insertion, edit, move and
      removal operations, transactions, undo, loading, batched subscriptions and
      cleanup. API, rules, costs and trade-offs are in the
      [state core documentation](web-components/src/core/state/README.md). No
      component uses it yet.
- [ ] Port the data tags onto the core through adapters that accept both `id` and
      `__id`, keep the documented events and remove their listeners on disconnect.
- [ ] Replace ad-hoc event wiring with declarative store-to-DOM and DOM-to-store
      bindings that use the core's batching and release their subscriptions.
- [ ] Add a persistence adapter that queues its own writes, keeps them until the
      database accepts them, and is drained before a replacement snapshot is read
      and loaded. Decide whether it needs a store-wide subscription to save a
      transaction across collections atomically.
- [ ] Replace the stub `UIDataRepeatComponent.#updateItem()` with a keyed,
      incremental list renderer: insert/edit/move/delete a row; a moved row must
      retain its node identity and removed rows must detach with no stale
      listeners, subscriptions, queued work or duplicate nodes. Undo/rollback
      must restore the backing model and the UI consistently.
- [ ] Add unit and browser tests with a deterministic model oracle, assertion of
      writes and update cycles, lifecycle regression tests and documented state
      persistence/rollback behavior.

**Done when:** the DOM matches the model after mixed batches over at least 1,000
rows; 100 synchronous edits to the same field produce one update cycle and one
write; 100 mount/unmount cycles return active subscriptions to baseline; moves
retain identity, deletes detach, and rollback restores model and DOM without
duplicates. Tests must pass using native component APIs, not a showcase.

The state core meets the model side of this in its own tests: random mixed edits
over 1,000 rows match a reference model, 100 edits cause one notification, and 100
subscribe/unsubscribe cycles return to baseline. The DOM side is still open.

## 3. Build a consumable library

- [ ] Split the core, optional components and adapters, and showcase pages.
      Replace useful examples before removing them. Separate the library build
      from the webpack demo app and its HTML plugin. Keep the legacy CDK app and
      cloud experiments outside the core packages.
- [ ] Define ES module and per-component entry points, `exports`, `files`,
      stylesheet handling and `sideEffects` behavior.
- [ ] Load heavy visualization, map, state and data dependencies only where
      needed, and measure the resulting bundles.
- [ ] Audit unused dependencies, including the declared AWS/browser packages.
- [ ] Generate type declarations and a Custom Elements Manifest, and verify that
      every export target exists and loads. The 1.5.9 package
      [has gaps there](docs/compatibility.md#known-problems-in-dwck-lib-159).
- [ ] Test a packed tarball in a small consumer app without the demo scaffolder.

**Done when:** a clean consumer can import documented components from the
packed package and build them without pulling in the entire demo application.

## 4. Restore selected 1.5.x features

- [ ] Keep the [compatibility tables](docs/compatibility.md) current, and cover
      deliberate changes to tags or APIs with tests. Support CommonJS only if a
      real consumer build needs it.
- [ ] Port the data elements onto the state core, and replace the `data-sync` stub
      with a tested transport adapter. Consider `http-request` as a separate
      optional module.
- [ ] Restore `kanban-board` and `kanban-column` with per-component imports,
      stable task IDs, drag and reorder, and the scroll controls and edge scrolling
      that 1.5.9 dropped. Timers and listeners must end on disconnect.
- [ ] Decide whether the Ace editor, chat modal, image and note cards and welcome
      element become optional modules. Check dependency and asset licenses first.
- [ ] Align the event stream, state machine, worker and service worker APIs. Any
      authentication support stays an optional adapter with external
      configuration.
- [ ] Implement restored behavior independently. Reuse published code only where
      its license is confirmed.

**Done when:** each retained or restored component has its own import path, browser
behavior tests and documented attributes, events and slots, and importing it does
not load or register maps, the CLI, showcase pages or AWS code.

## 5. Repair the scaffolding CLI

- [ ] Replace the old upstream/development-branch dependency with an explicit
      source strategy for this continuation or its eventual published package.
- [ ] Fix template paths, build command selection and asynchronous error handling
      in `dwck/bin/projectTools.js`.
- [ ] Replace shell interpolation of project names and selectors with argument
      APIs; validate names and refuse existing destination directories.
- [ ] Make `serve` preserve existing files and surface child-process failures.
- [ ] Implement or remove the `element` stub.
- [ ] Test project generation, safe failure, build and local serving in a clean
      temporary directory.

**Done when:** documented CLI commands generate a working project from the
intended source, fail safely and do not destroy an existing `index.html`.

## 6. Modernize checks and dependencies

- [ ] Audit the locked dependency graph and plan compatible upgrades for the
      webpack toolchain and component dependencies.
- [ ] Remove deprecated type stubs already supplied by their libraries.
- [ ] Add a real lint/format command and a CI workflow that runs install, lint,
      build and browser tests.
- [ ] Replace the root Jest scaffold, which currently has no assertions, or
      retire it with the legacy CDK app.
- [ ] Decide which infrastructure experiments belong in the maintained project
      before modernizing TypeScript/CDK and testing deployment behavior.

**Done when:** a pull request has meaningful automated checks and the project
documents its supported Node/browser versions and dependency decisions.

## 7. Document and release the supported scope

- [ ] Write concise API docs for each supported component (attributes, events and
      slots) with practical, runnable examples.
- [ ] Replace or remove the pages that depended on the retired CDN.
- [ ] Check keyboard behavior, focus management and ARIA for interactive components.
- [ ] Review licenses and origins of bundled assets and dependencies before release.
- [ ] Choose package names and a version strategy, confirm that they can be
      published, and define a release procedure. Keep the original attribution.
- [ ] Publish a working demo/docs site after its content and hosting are reviewed.

**Done when:** a new user can follow the documentation, install the intended
release and run the supported examples without a retired AWS deployment.

## Later decisions

- The `p2p` service has a vision document, not an implementation.
- Decide which experimental components remain core and which become separate packages.
