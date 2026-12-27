# dWCk component package

The component source and its webpack demo app. The [root README](../README.md)
covers setup, architecture, limitations and licensing.

```sh
# From web-components/
npm ci --ignore-scripts
DWCK_APP_NAME=playground npm run serve -- --no-open

# Build the same demo into dist/
DWCK_APP_NAME=playground npm run build:prod
```

The entry point, `src/index.js`, imports every component into one application
bundle, except the elements in `src/workshop/`. There is no library build yet, and
`npm test` is a placeholder that fails.

## Source map

| Area               | Source                                                                                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI                 | [Accordion](src/components/accordion/), [flip card](src/components/flip-card/), [modal](src/components/modal/), [cards](src/components/cards/), [popover menu](src/components/pop-over-menu/) |
| Data visualization | [Charts](src/components/chart/), [graphs](src/components/graph/), [map](src/components/geo-map/)                                                                                              |
| Layout             | [App layout](src/layouts/app/), [router](src/layouts/router/), [mobile](src/layouts/mobile/), [landing](src/layouts/landing/)                                                                 |
| Data               | [Data services](src/services/data/), [UI data bindings](src/services/ui/)                                                                                                                     |
| Behavior           | [Events](src/services/event-stream/), [state machine](src/services/state-machine/), [workers](src/services/web-worker/)                                                                       |
| State core         | [Store with transactions and undo](src/core/state/), not used by the components yet                                                                                                           |
| Game elements      | [Memory board, secret card and grid](src/workshop/)                                                                                                                                           |
| Helpers and styles | [DOM helpers](src/global/web-tools/), [themes](src/global/themes/)                                                                                                                            |

Some entries are only an implementation or a design sketch, so not every component
works. Pages that contain `cdn.example.invalid` need local imports first.
