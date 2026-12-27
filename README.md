# Devarchy Web Components Kit (dWCk)

dWCk is a library of native Web Components for building web apps by composing
behavior in HTML. It uses custom elements, Shadow DOM, slots and DOM events, with
JavaScript helpers for data, routing and state. There is no framework.

**Status: being revived.** The components run in a demo bundle, but they have no
automated tests, and this repository does not produce an installable package yet.
New work starts from a tested state core without dependencies. The
[roadmap](ROADMAP.md) lists what comes next.

## Quick start

You need Node.js and a shell that supports `NAME=value command`, such as Bash or
Zsh. No cloud account or credentials are needed.

```sh
git clone https://github.com/Moonzenith/dwck.git
cd dwck/web-components
npm ci --ignore-scripts

# Development server: http://localhost:8080
DWCK_APP_NAME=playground npm run serve -- --no-open
```

To build the same demo into `web-components/dist/`:

```sh
DWCK_APP_NAME=playground npm run build:prod
```

The build prints warnings about bundle size and service worker precaching.

`DWCK_APP_NAME` selects the page `web-components/index.<name>.html`. The
`playground`, `router`, `state-machine` and `chart` pages load in Chrome without
errors. The other pages are experiments that have not all been checked.

## Using the components

Elements communicate through attributes and DOM events. `trigger` is a selector
for the elements to listen to, and `on` names the event, by default the trigger's
own main event or `click`. Once the demo bundle is loaded:

```html
<flip-card>
  <h1 slot="front">Front</h1>
  <section slot="back">Back</section>
</flip-card>

<button id="open-counter-modal">Open</button>
<app-modal
  id="counter-modal"
  trigger="#open-counter-modal"
>
  <h1 slot="title">New counter</h1>
  <section slot="main">
    <input
      type="text"
      name="name"
    />
  </section>
</app-modal>
```

## Architecture

| Part           | Source                                                             | Purpose                                                                                                                     |
| -------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Components     | [`web-components/src/components/`](web-components/src/components/) | Accordion, modal, flip card, cards, popover menu, drag and drop, charts, graphs and maps                                    |
| Layouts        | [`web-components/src/layouts/`](web-components/src/layouts/)       | App, mobile and landing layouts, router and shortcut panel                                                                  |
| Services       | [`web-components/src/services/`](web-components/src/services/)     | Elements for data, UI bindings, events, state machines and workers                                                          |
| State core     | [`web-components/src/core/state/`](web-components/src/core/state/) | In-memory store with transactions, undo and batched notifications; [documentation](web-components/src/core/state/README.md) |
| Helpers        | [`web-components/src/global/`](web-components/src/global/)         | DOM helpers, CSS tools and themes                                                                                           |
| CLI            | [`dwck/`](dwck/)                                                   | Experimental project scaffolding                                                                                            |
| Legacy CDK app | `bin/`, `lib/`, `infra/`, `lambda/`, `test/`                       | Old AWS deployment experiments, not part of the library                                                                     |

No component uses the state core yet. The existing data elements will move onto
it through adapters. Optional features use Dexie, localForage, XState, Chart.js,
Cytoscape, vis-network and MapLibre GL.

## Limitations

- **No package.** The build is one demo bundle with every component and
  dependency, about 2.5 MiB. There are no per-component imports or type
  declarations. The `dwck` and `dwck-lib` packages on npm are older releases that
  are not published from this repository.
- **Incomplete data elements.** For example, `data-sync` is a stub and
  `ui-data-repeat` can only append. [Compatibility](docs/compatibility.md) lists
  the gaps and how this source differs from the 1.5.x packages.
- **The CLI is not ready to use.** `project` clones an older repository, `serve`
  replaces `index.html` in the current folder with a link, and `element` only
  prints its options.
- **Old examples.** Pages that contain `cdn.example.invalid` depended on a retired
  CDN and do not run.

## Checks

The state core has its own tests and type check, described in its
[documentation](web-components/src/core/state/README.md#checks). The legacy CDK app
is checked from the repository root:

```sh
npm ci --ignore-scripts
npm run build
npm test
```

Its only test is an empty scaffold. Passing it says nothing about the components
or about AWS resources. [AGENTS.md](AGENTS.md) describes the code conventions.

## Origin and contributors

Diego Torres started the project in 2023. Alejandro Quiroz
([Moonzenith](https://github.com/Moonzenith)) contributed the packaging, folder
structure and CLI, and maintains it now. Marco Del Boccio, Conor Casey and the
other authors recorded in Git also contributed.

## License

The first-party manifests declare [MIT](LICENSE). Earlier manifests declared ISC;
the [historical ISC notice](LICENSES/ISC.txt) records that provenance.
Dependencies and other third-party material keep their respective licenses. The
MIT declaration does not replace a third-party license or establish another
contributor's consent.
