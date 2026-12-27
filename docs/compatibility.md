# Compatibility with the 1.5.x packages

How the source in this repository differs from the last packages published to
npm, and what is planned for each difference. The two were developed separately
after version 1.2, so a higher version number does not mean a superset.

| Package                                              | Latest on npm | In this repository                               |
| ---------------------------------------------------- | ------------- | ------------------------------------------------ |
| [`dwck`](https://www.npmjs.com/package/dwck)         | 1.1.3         | The same CLI, 1.1.3                              |
| [`dwck-lib`](https://www.npmjs.com/package/dwck-lib) | 1.5.9         | Component source; its manifest still says 1.2.12 |

Reviewed in December 2026. Statements about the published packages come from
reading their code. The data element behavior of this repository was observed in
Chrome.

**Restore** means implementing the behavior again, not copying code. Only the
state core exists so far; everything else marked as restore or planned is on the
[roadmap](../ROADMAP.md).

## Data elements

| Area                         | This repository              | 1.5.8 and 1.5.9                                    | Decision                               |
| ---------------------------- | ---------------------------- | -------------------------------------------------- | -------------------------------------- |
| Store without `version`      | Throws                       | Defaults to 1                                      | Restore                                |
| Saved fields                 | Only `id`, `name` and `age`  | All fields, plus event metadata                    | Restore, without metadata              |
| Reload                       | Restores nothing             | Restores 20 rows, then saves them again            | Restore, without the limit or rewrites |
| `append` sets                | Stop at 10 saved rows        | Throw on an undeclared variable                    | Restore the documented meaning         |
| Record IDs                   | Overwritten, and can collide | Supplied `id` kept; generated IDs can collide      | Keep supplied IDs, fix generation      |
| Remove                       | Does nothing                 | Works, but a direct call saves a blank record      | Restore                                |
| Clear                        | Clears the DOM only          | Also clears the database, but lists are not told   | Restore                                |
| Update (`put`)               | Missing                      | Merges stale values; 1.5.9 throws on unknown IDs   | Restore                                |
| Query `get` and `list`       | Return the request           | Also discard the results                           | Restore                                |
| `data-point` `added` event   | Sends the values             | Wraps them in `details`                            | Keep this repository's                 |
| `data-sync`                  | Stub that logs events        | WebSocket client without reconnect, queue or close | Later, as an adapter                   |
| `ui-data-repeat`             | Append only                  | Adds filter, target and delete; update is a stub   | Restore in a keyed renderer            |
| `ui-data-sync`               | Works                        | Same binding logic                                 | Keep                                   |
| `ui-dataset-sync`            | No defect found              | Throws when created                                | Keep this repository's                 |
| Listener cleanup             | Leaks                        | Leaks                                              | Build new                              |
| Undo, transactions, batching | Only in the state core       | None                                               | Move the data elements onto the core   |

## Components and modules

| 1.5.x                                                                    | This repository                                            | Decision                                                       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------- |
| `DWCKComponent` base class, native modules, sibling HTML and CSS         | Elements extend `HTMLElement`; webpack resolves the assets | Restore with cleanup and explicit imports                      |
| `web-tools.js` helpers                                                   | Same purpose, CommonJS modules, two helpers throw          | Restore as ES modules                                          |
| `kanban-board`, `kanban-column`                                          | Missing                                                    | Restore, including the scrolling that 1.5.9 dropped            |
| `ace-editor`                                                             | Older `code-editor`                                        | Decide on an alias; load the editor only when needed           |
| `chat-modal`, `ask-llm`, `image-card`, `note-card`, `dwck-welcome`       | Missing                                                    | Optional modules, if there is a use for them                   |
| `http-request`                                                           | Missing                                                    | Consider as an optional module                                 |
| App layout, modal, router, deck reader, flip card, cards, landing, chart | Older counterparts                                         | Compare attributes, events, slots and styles one by one        |
| `state-transition`                                                       | `machine-transition`                                       | Decide on names and aliases                                    |
| Event stream, state machine, service worker                              | Older counterparts                                         | Compare; keep them optional                                    |
| `auth-service`                                                           | `app-authenication` (the tag name is misspelled)           | Keep authentication out of the core                            |
| Themes, stylesheets, partial type declarations                           | Different themes; no type declarations                     | Keep the themes; generate types and a Custom Elements Manifest |

Accordion, plain and testimonial cards, graphs, maps, drag and drop and the
popover menu exist only here.

## Known problems in `dwck-lib` 1.5.9

- `require('dwck-lib')` resolves to `dist/index.cjs`, which is not in the package.
- The type declarations are not referenced by the manifest.
- `kanban-board` imports a Dragula bundle that is not in the package.
- The manifest does not declare the runtime dependencies.
- `data-set` throws when it updates an unknown ID. This worked in 1.5.8.

## Licensing

`dwck-lib` versions up to 1.5.8 declare ISC without including a license text, and
1.5.9 declares no license. Until that is clarified, the packages serve only as a
reference for behavior. The state core contains none of their code.
