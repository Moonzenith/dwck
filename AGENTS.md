# AGENTS.md

Conventions for changing this repository.

## Commands

| Area                 | Folder                           | Commands                                                                                  |
| -------------------- | -------------------------------- | ----------------------------------------------------------------------------------------- |
| Components and demos | `web-components/`                | `DWCK_APP_NAME=playground npm run serve`<br>`DWCK_APP_NAME=playground npm run build:prod` |
| State core           | `web-components/src/core/state/` | `npm test`<br>`npm run test:browser`<br>`npm run check`                                   |
| Legacy CDK app       | repository root                  | `npm run build`<br>`npm test`<br>`npm test -- --testNamePattern=<name>`                   |

There is no lint command. The components have no automated tests yet, so build a
demo and check your change in a browser.

## Code style

- Formatting: Prettier, with the settings in `.prettierrc` and `.editorconfig`.
- Naming: camelCase for variables and functions, PascalCase for classes and
  kebab-case for element tags.
- Library code is native JavaScript: ES modules, relative imports, and JSDoc for
  public APIs. Only the legacy CDK app uses TypeScript.
- Keep a component's HTML, CSS and JavaScript in sibling files.
- Handle errors of asynchronous operations with `try`/`catch`.

## State core exception

`web-components/src/core/state/` has stricter rules:

- Imports: explicit relative paths, including the `.js` extension.
- Types: JSDoc checked with `checkJs`. No TypeScript source and no build step.
- Tests: only `node:test` and `node:assert/strict`.
- Dependencies: no runtime dependencies and no browser-only globals.

## Content

- Use synthetic data, `example.com` addresses and placeholders in examples.
- Do not commit credentials, private notes, data dumps or generated files.
