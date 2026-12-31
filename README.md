# Bracely

Bracely is a web page that validates, formats, minimises and sorts JSON. The work is done in the
browser, and there is no server, build step or third-party code.

## Run it

Open `index.html` in a browser. It works from disk (`file://`) and from any static web host. To host
it, copy `index.html`, `icon.svg`, `css` and `js`.

It needs a browser version from 2024 or later. It has been tested in Edge and Firefox on Windows.

## Use it

Paste, type or drop JSON into the editor, or open a file. Files must be UTF-8.

| Action    | Shortcut      | Result                                                           |
| --------- | ------------- | ---------------------------------------------------------------- |
| Format    | `Alt+Shift+F` | One item per line, indented with 2 spaces, 4 spaces or tabs      |
| Minimise  | `Alt+Shift+M` | No spaces or line breaks between items                           |
| Sort keys | `Alt+Shift+S` | Keys of every object in Unicode code point order, `Z` before `a` |

On macOS, use `Option` in place of `Alt`.

- These actions copy their result to the clipboard unless **Copy results** is off. Invalid JSON
  leaves the text and the clipboard unchanged, and moves the caret to the error.
- Numbers and strings are kept exactly as written, such as `1.00` and `9007199254740993`.
- **Sort keys** keeps the order of arrays and of duplicate keys. The result is minimised if the text
  is an unchanged **Minimise** result, and formatted otherwise.
- Validation follows RFC 8259, so comments and trailing commas are errors. Nesting is limited to 512
  levels.
- Texts of more than 20,000 lines are not wrapped, and lines of more than 100,000 characters are not
  coloured.
- Large texts are slow, because the browser's text area is slow to lay them out. In Edge, formatting
  1 MB of minimised JSON took about 3 to 5 seconds, and 10 MB took about 45 seconds.

When the caret is inside a property or value, the status line shows its path, such as
`$.items[1].price`. Select the path to copy it.

The **More** menu has the indent setting and these actions. The status line also offers **Unescape**
or **Decode** when the text calls for it.

| Action             | Result                                                                          |
| ------------------ | ------------------------------------------------------------------------------- |
| **Copy as string** | Copies the text as an escaped JSON string, and leaves the editor unchanged      |
| **Redact values**  | Replaces every string, number and boolean with `"redacted"`, `0` or `false`     |
| **Unescape**       | Replaces a string that contains JSON with that JSON                             |
| **Decode token**   | Replaces a JSON Web Token with its header and payload, and describes its expiry |

- **Redact values** keeps key names, `null`, and the number of items in each array. Check that these
  are safe to share.
- **Decode token** does not check the signature, so it does not show that a token is genuine.
  Encrypted tokens are not supported.

## Privacy

- The page's content security policy blocks requests to any address other than its own.
- The text is not stored. The indent, wrapping, copying and theme settings are kept in the browser's
  local storage.
- Spelling and writing suggestions are turned off in the editor, because some browsers send text to
  a server for them.
- Results on the clipboard can be read by other programs.
- A browser extension that is allowed on the page can read the text.

## Development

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
