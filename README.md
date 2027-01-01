# Bracely

Bracely is a web page for reading, checking and tidying JSON text. You paste some JSON in, and it
tells you whether it is valid and lays it out so that you can read it.

Open it at <https://bracely.davidconneely.com/>.

You can paste in text that you would not want to put into an online tool, such as customer records,
logs or access tokens. The text stays in the browser tab: it is not sent anywhere, and it is gone
when you close the tab. There is nothing to install and no account.

## What you see

There's a large text area with a few buttons above it and a status line below. You provide text by
typing, pasting, dropping a file or opening one. Results appear in the same text area, and **Undo**
brings back what was there before.

The large braces around the text area show the state of the JSON: green when it is valid and red
when it has an error. The status line says the same in words.

## What you can do

- **Find out what is wrong**

  Bracely checks the JSON as you type or paste. If there is an error, it explains the problem in
  plain words, such as a trailing comma or a missing quote, underlines the place, and takes you
  there when you click.

- **Make it readable, or make it small**

  - **Format** puts each item on its own line, indented to show the structure, with colours for the
    different kinds of value.
  - **Minimise** removes the spaces and line breaks, to make the JSON as short as possible.
  - **Sort keys** puts the names in each object in order, which makes two versions easier to
    compare.

  The result is also copied, ready to paste elsewhere. You can turn that off. Your values are not
  altered: long numbers and decimals such as `1.00` stay exactly as they were.

- **Share the structure without the data**

  **Redact values** replaces every piece of text, number and true or false value with a placeholder.
  You can then show someone the shape of the data, for example in a bug report. The names of the
  fields stay, so check that they are safe to share.

- **Find your place**

  Click anywhere in the JSON to see the path to that value, such as `$.items[1].price`. Click the
  path to copy it for use in code or a query.

- **Move JSON in and out of strings**

  Logs and other programs often store JSON inside a string, full of backslashes. Bracely recognises
  this and offers **Unescape** to recover the original. **Copy as string** does the reverse.

- **Look inside a token**

  Paste a JSON Web Token, which many websites use to identify a signed-in user, and Bracely offers
  to decode it. You see its contents and when it expires. Bracely does not check the signature, so
  it cannot tell you whether the token is genuine, and it says so.

## How it stays out of the way

The everyday actions are on the toolbar, and the rest are in the **More** menu. **Unescape** and
**Decode** are offered in the status line only when your text calls for them. Bracely changes your
text only when you choose an action.

It remembers your choice of indent, line wrapping, automatic copying and light or dark theme, but
never your text.

## Details

| Action    | Shortcut      |
| --------- | ------------- |
| Format    | `Alt+Shift+F` |
| Minimise  | `Alt+Shift+M` |
| Sort keys | `Alt+Shift+S` |

On macOS, use `Option` in place of `Alt`.

- Bracely needs a browser version from 2024 or later. It has been tested in Edge and Firefox on
  Windows.
- Files must be UTF-8.
- Validation follows RFC 8259, so comments and trailing commas are errors. Nesting is limited to 512
  levels.
- If the JSON is invalid, these three actions leave the text and the clipboard unchanged, and move
  the caret to the error.
- The indent is 2 spaces, 4 spaces or tabs, and is set in the **More** menu.
- **Sort keys** uses Unicode code point order, which puts `Z` before `a`. It keeps the order of
  arrays and of duplicate keys. The result is minimised if the text is an unchanged **Minimise**
  result, and formatted otherwise.
- **Redact values** uses `"redacted"`, `0` and `false` as placeholders. It keeps `null` and the
  number of items in each array, as well as the key names.
- **Redact values**, **Unescape** and **Decode** do not copy their results.
- Encrypted tokens are not supported.
- Texts of more than 20,000 lines are not wrapped, and lines of more than 100,000 characters are not
  coloured.
- Large texts are slow, because the browser's text area is slow to lay them out. In Edge, formatting
  1 MB of minimised JSON took about 3 to 5 seconds, and 10 MB took about 45 seconds.

## Privacy

- The page's content security policy blocks requests to any address other than its own.
- GitHub Pages hosts the page. It logs the IP addresses of visitors, but does not receive the text.
- The text is not stored. The indent, wrapping, copying and theme settings are kept in the browser's
  local storage.
- Spelling and writing suggestions are turned off in the editor, because some browsers send text to
  a server for them.
- Results on the clipboard can be read by other programs.
- A browser extension that is allowed on the page can read the text.

## Development

Bracely is static files, with no build step or third-party code. To run a local copy, open
`index.html`. Only the browser tests need a package, `playwright-core`, which is not published with
the page.

- `js/json.js` validates, prints and tokenises JSON, and does not use the page.
- `js/token.js` reads JSON Web Tokens, and does not use the page.
- `js/editor.js` draws the colours, error underline and line numbers behind a transparent
  `textarea`.
- `js/app.js` connects the controls, clipboard, files and settings.

The scripts are classic scripts rather than modules, because browsers do not load modules from
`file://`. Run the tests of `js/json.js` and `js/token.js` with Node.js:

```sh
node --test
```

The tests in `tests/browser/` open the page in an installed Microsoft Edge or Google Chrome, without
a window, and check `js/app.js`, `js/editor.js` and the layout. They do not use your clipboard. Set
`BROWSER_CHANNEL` to `msedge` or `chrome` to choose the browser.

```sh
npm ci --ignore-scripts
npm run test:browser
```

[CHANGELOG.md](CHANGELOG.md) lists what has changed.

## Licence

[MIT](LICENCE).
