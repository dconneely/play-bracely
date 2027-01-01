# Agent instructions

`README.md` describes what Bracely does, its limits and its privacy statements. Update it in the
same commit as a change to any of them. The panel in `index.html` headed "What happens to your text"
makes the same privacy statements, so change both together.

## Constraints

- **Never send or store the user's text.** People paste confidential data. Do not loosen the content
  security policy in `index.html`, or add analytics, remote fonts or any other request. Only the
  settings go into `localStorage`.
- **Add no build step and no third-party code to the page.** The files in the repository are the
  files that run. `playwright-core` is only for the browser tests, and the page must never load it.
- **Keep `index.html` working from `file://`.** Use classic scripts, because browsers do not load
  modules from there, and relative paths.
- **Never pass the user's JSON through `JSON.parse` and back.** That changes values such as `1.00`
  and `9007199254740993`. Copy literals from the source text, as `js/json.js` does.
- **Never suggest that a decoded token is genuine.** Bracely does not check signatures.

## Interface

- The text decides what is offered: at most one suggestion at a time, in the status line. Put a new
  action in the **More** menu, not on the toolbar.
- Change the text only when the user chooses an action, and let them undo it.
- The `textarea` is transparent, over a coloured copy of its text. A style that affects the layout
  of text must apply to both, or the caret and the colours no longer line up.

## Checks

- `node --test` covers only `js/json.js` and `js/token.js`, which must not use the page. It needs no
  packages, because the deployment runs it without installing any.
- `npm run test:browser` covers `js/app.js` and `js/editor.js` in Edge or Chrome, after
  `npm ci --ignore-scripts`. Name its files `*.spec.cjs`, which `node --test` does not pick up. Keep
  the tests off the real clipboard. They do not judge appearance, so also look at a visible change
  in a browser, in both themes.
- `prek run --all-files` runs the hooks. `.github/workflows/ci.yml` runs them on pull requests and
  on `main`, except `check-pii`, `gitleaks` and `actionlint`. It scans the history with Gitleaks
  instead. It also runs the browser tests, except on `main`, where `pages.yml` runs them. Run
  `actionlint` locally before merging a change to a workflow.
- Do not merge an update of the `typos` hook to a tag with a package name in it, such as
  `varcon-core-v5.0.8`. It belongs to another package in that repository.

## Deployment

A push to `main` publishes the site if the engine and browser tests pass.
`.github/workflows/pages.yml` copies only the files it names: `index.html`, `icon.svg`, `css/*.css`
and `js/*.js`. Add a new kind of file there, and never publish the whole repository.

## Documentation

Log each change that users can see in `CHANGELOG.md`, in the same commit, under the date it is
published. Leave out internal changes.

The owner considered doc-kit on 2026-12-31 and took only the changelog from it, because this file
and `README.md` hold everything else. Reconsider the rest if this file outgrows a page.
