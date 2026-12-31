// Strict RFC 8259 validation, lossless printing and tokenising. No DOM access, so that it can be
// tested in Node. Literals are always copied from the source text and never converted to JavaScript
// values, which would change numbers such as 1.00 or 9007199254740993.
(() => {
  "use strict";

  const MAX_DEPTH = 512;
  const MAX_OUTPUT_LENGTH = 64 * 1024 * 1024;

  const WORD = /[A-Za-z0-9_]/;
  const DIGIT = /[0-9]/;
  const HEX = /[0-9A-Fa-f]/;
  const NUMBER_LIKE = /[A-Za-z0-9_.+-]/;

  /** An error with the range of source text to underline and its 1-based line and column. */
  class JsonError extends Error {
    constructor(message, text, start, end) {
      super(message);
      this.name = "JsonError";
      [this.start, this.end] = visibleRange(text, start, end);
      [this.line, this.column] = lineAndColumn(text, this.start);
    }
  }

  const isSpace = (c) => c === " " || c === "\n" || c === "\t" || c === "\r";
  const matches = (pattern, c) => c !== undefined && pattern.test(c);
  const charLength = (text, pos) => (text.codePointAt(pos) > 0xffff ? 2 : 1);

  function visibleRange(text, start, end) {
    if (start < end) return [start, end];
    if (start < text.length) return [start, start + charLength(text, start)];
    // An error at the end of the input marks the last visible character.
    let last = text.length - 1;
    while (last >= 0 && isSpace(text[last])) last--;
    if (last < 0) return [0, Math.min(1, text.length)];
    const pairStart = last > 0 && text.codePointAt(last - 1) > 0xffff ? last - 1 : last;
    return [pairStart, last + 1];
  }

  /** Columns count code points, so that an emoji is one column. */
  function lineAndColumn(text, offset) {
    let line = 1;
    let lineStart = 0;
    for (let i = 0; i < offset; i++) {
      const c = text[i];
      if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) {
        line++;
        lineStart = i + 1;
      }
    }
    let column = 1;
    for (let i = lineStart; i < offset; i += charLength(text, i)) column++;
    return [line, column];
  }

  function preview(token) {
    const chars = Array.from(token.slice(0, 60));
    return chars.length > 24 ? `${chars.slice(0, 24).join("")}...` : token;
  }

  class Parser {
    constructor(text) {
      this.text = text;
      this.pos = 0;
      this.depth = 0;
    }

    fail(message, start = this.pos, end = start) {
      throw new JsonError(message, this.text, start, end);
    }

    peek() {
      return this.text[this.pos];
    }

    skipSpace() {
      while (isSpace(this.text[this.pos])) this.pos++;
    }

    document() {
      if (this.text[0] === "\uFEFF") {
        this.fail("Unexpected byte order mark at the start of the JSON", 0, 1);
      }
      this.skipSpace();
      if (this.peek() === undefined) this.fail("Empty input: expected a JSON value");
      const root = this.value();
      this.skipSpace();
      if (this.peek() !== undefined) {
        const [start, end] = this.tokenRange();
        this.fail(
          `Unexpected trailing content '${preview(this.text.slice(start, end))}'`,
          start,
          end,
        );
      }
      return root;
    }

    value() {
      this.skipSpace();
      const c = this.peek();
      if (c === undefined) this.fail("Unexpected end of input: expected a JSON value");
      if (c === "{") return this.object();
      if (c === "[") return this.array();
      if (c === '"') return this.string();
      if (c === "-" || DIGIT.test(c)) return this.number();
      for (const word of ["true", "false", "null"]) {
        const end = this.pos + word.length;
        if (this.text.startsWith(word, this.pos) && !matches(WORD, this.text[end])) {
          const start = this.pos;
          this.pos = end;
          return { start, end };
        }
      }
      return this.badValue(c);
    }

    badValue(c) {
      const start = this.pos;
      if (c === "'") {
        this.fail(
          'JSON strings must use double quotes ("..."), not single quotes',
          start,
          this.singleQuotedEnd(),
        );
      }
      this.rejectComment();
      if (c === ".") {
        this.fail("JSON numbers must have a digit before '.'", start, this.numberEnd(start));
      }
      if (c === "+") {
        this.fail("Leading '+' is not allowed on JSON numbers", start, this.numberEnd(start));
      }
      const [, end] = this.tokenRange();
      const token = this.text.slice(start, end);
      let message = `Unexpected token '${preview(token)}' while expecting a JSON value`;
      if (/^(true|false)$/i.test(token)) {
        message = `Unexpected token '${token}': JSON booleans must be lowercase`;
      } else if (/^(none|null|nil)$/i.test(token)) {
        message = `Unexpected token '${token}': use lowercase 'null' in JSON`;
      } else if (/^(undefined|NaN|Infinity)$/.test(token)) {
        message = `'${token}' is not a valid JSON value`;
      }
      return this.fail(message, start, end);
    }

    enter() {
      if (++this.depth > MAX_DEPTH) {
        this.fail(`Maximum nesting depth (${MAX_DEPTH}) exceeded`, this.pos, this.pos + 1);
      }
    }

    object() {
      const start = this.pos;
      const members = [];
      this.container("object", "}", () => {
        this.propertyStart();
        const key = this.string();
        this.skipSpace();
        if (this.peek() !== ":") {
          this.fail("Expected ':' after object property name", ...this.tokenRange());
        }
        this.pos++;
        members.push({ key, value: this.value() });
      });
      return { start, end: this.pos, members };
    }

    array() {
      const start = this.pos;
      const items = [];
      this.container("array", "]", () => items.push(this.value()));
      return { start, end: this.pos, items };
    }

    /** Parses the brackets and commas around the entries that `entry` parses. */
    container(name, close, entry) {
      this.enter();
      const open = this.pos++;
      this.skipSpace();
      if (this.peek() === undefined) {
        this.fail(`Unclosed ${name}: expected '${close}'`, open, open + 1);
      }
      while (this.peek() !== close) {
        entry();
        this.skipSpace();
        const c = this.peek();
        if (c === ",") {
          const comma = this.pos++;
          this.skipSpace();
          if (this.peek() === close) {
            this.fail(`Trailing comma in ${name} before '${close}'`, comma, comma + 1);
          }
          if (this.peek() === undefined) {
            this.fail(`Trailing comma at end of unclosed ${name}`, comma, comma + 1);
          }
        } else if (c === undefined) {
          this.fail(`Unexpected end of input: expected ',' or '${close}' to close ${name}`);
        } else if (c !== close) {
          this.rejectComment();
          const [start, end] = this.tokenRange();
          const found = preview(this.text.slice(start, end));
          const after = name === "object" ? "object value" : "array element";
          this.fail(`Expected ',' or '${close}' after ${after}, found '${found}'`, start, end);
        }
      }
      this.pos++;
      this.depth--;
    }

    propertyStart() {
      const c = this.peek();
      if (c === '"') return;
      if (c === "'") {
        this.fail(
          'Object keys must use double quotes ("..."), not single quotes',
          this.pos,
          this.singleQuotedEnd(),
        );
      }
      this.rejectComment();
      const [start, end] = this.tokenRange();
      const found = preview(this.text.slice(start, end));
      this.fail(`Expected a double-quoted property name, found '${found}'`, start, end);
    }

    string() {
      const { text } = this;
      const start = this.pos++;
      while (this.pos < text.length) {
        const c = text[this.pos];
        if (c === '"') return { start, end: ++this.pos };
        if (c === "\\") {
          this.escape();
        } else if (c < " ") {
          let message = `Unescaped control character (0x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}) in string`;
          if (c === "\n" || c === "\r") {
            message = "Unescaped newline in string (use '\\n' or close the string with '\"')";
          } else if (c === "\t") {
            message = "Unescaped tab character in string (use '\\t')";
          }
          this.fail(message, this.pos, this.pos + 1);
        } else {
          this.pos++;
        }
      }
      return this.fail("Unterminated string: expected '\"'", start, this.pos);
    }

    escape() {
      const start = this.pos++;
      const c = this.peek();
      if (c === undefined) this.fail("Unterminated escape sequence in string", start, this.pos);
      if (c !== "u") {
        const end = this.pos + charLength(this.text, this.pos);
        if (!'"\\/bfnrt'.includes(c)) {
          const shown = c < " " ? "" : ` '\\${this.text.slice(this.pos, end)}'`;
          this.fail(`Invalid escape sequence${shown} in string`, start, end);
        }
        this.pos = end;
        return;
      }
      this.pos++;
      for (let i = 0; i < 4; i++, this.pos++) {
        if (!matches(HEX, this.peek())) {
          const atEnd = this.peek() === undefined;
          const end = atEnd ? this.pos : this.pos + charLength(this.text, this.pos);
          this.fail("Invalid Unicode escape: expected 4 hex digits after '\\u'", start, end);
        }
      }
    }

    digits() {
      const start = this.pos;
      while (matches(DIGIT, this.peek())) this.pos++;
      return this.pos - start;
    }

    number() {
      const start = this.pos;
      const bad = (message) => this.fail(message, start, this.numberEnd(start));
      if (this.peek() === "-") this.pos++;
      const leadingZero = this.peek() === "0";
      const count = this.digits();
      if (count === 0) bad("Expected a digit after '-' in number");
      if (leadingZero && count > 1) bad("Leading zeros are not allowed in JSON numbers");
      if (this.peek() === ".") {
        this.pos++;
        if (this.digits() === 0) bad("Expected at least one digit after the decimal point");
      }
      if (this.peek() === "e" || this.peek() === "E") {
        this.pos++;
        if (this.peek() === "+" || this.peek() === "-") this.pos++;
        if (this.digits() === 0) bad("Expected at least one digit in the number's exponent");
      }
      if (this.peek() === "." || matches(WORD, this.peek())) {
        bad(`Invalid number '${preview(this.text.slice(start, this.numberEnd(start)))}'`);
      }
      return { start, end: this.pos };
    }

    rejectComment() {
      const { text, pos } = this;
      let end;
      if (text.startsWith("//", pos)) {
        const newline = text.indexOf("\n", pos);
        end = newline < 0 ? text.length : newline;
      } else if (text.startsWith("/*", pos)) {
        const close = text.indexOf("*/", pos + 2);
        end = close < 0 ? pos + 2 : close + 2;
      } else {
        return;
      }
      this.fail("Comments are not allowed in standard JSON", pos, end);
    }

    /** The range of the whole word, number or character at the current position. */
    tokenRange() {
      const { text, pos } = this;
      const c = text[pos];
      if (c === undefined) return [pos, pos];
      if (c === "-" || DIGIT.test(c)) return [pos, this.numberEnd(pos)];
      let end = pos;
      while (matches(WORD, text[end])) end++;
      return [pos, end > pos ? end : pos + charLength(text, pos)];
    }

    numberEnd(start) {
      let end = start;
      while (matches(NUMBER_LIKE, this.text[end])) end++;
      return end;
    }

    singleQuotedEnd() {
      const { text } = this;
      let end = this.pos + 1;
      while (end < text.length && text[end] !== "\n") {
        if (text[end] === "'") return end + 1;
        end += text[end] === "\\" && end + 1 < text.length && text[end + 1] !== "\n" ? 2 : 1;
      }
      return end;
    }
  }

  /**
   * Parses `text` to a tree of source ranges, `{start, end}`. An array also has `items`, and an
   * object has `members`, each a `{key, value}`. Throws `JsonError`.
   */
  function parse(text) {
    return new Parser(text).document();
  }

  /** Returns the `JsonError` in `text`, or null if it is valid. */
  function validate(text) {
    try {
      parse(text);
      return null;
    } catch (error) {
      if (error instanceof JsonError) return error;
      throw error;
    }
  }

  /** Orders by code point. JavaScript's own comparison orders by UTF-16 code unit. */
  function compareCodePoints(a, b) {
    let i = 0;
    while (i < a.length && i < b.length) {
      const x = a.codePointAt(i);
      const y = b.codePointAt(i);
      if (x !== y) return x - y;
      i += x > 0xffff ? 2 : 1;
    }
    return a.length - b.length;
  }

  /**
   * Validates and prints `text`. An empty `indent` gives compact output. With `sortKeys`, duplicate
   * keys keep their relative order, because most parsers use the last one.
   */
  function print(text, { indent = "  ", sortKeys = false } = {}) {
    const root = parse(text);
    const colon = indent ? ": " : ":";
    let out = "";

    const newline = (level) => {
      if (indent) out += `\n${indent.repeat(level)}`;
      if (out.length > MAX_OUTPUT_LENGTH) throw new RangeError("The result is too large");
    };

    const sorted = (members) =>
      members
        .map((member) => ({
          member,
          name: JSON.parse(text.slice(member.key.start, member.key.end)),
        }))
        .sort((a, b) => compareCodePoints(a.name, b.name))
        .map(({ member }) => member);

    const write = (node, level) => {
      if (!node.items && !node.members) {
        out += text.slice(node.start, node.end);
        return;
      }
      const [open, close] = node.items ? "[]" : "{}";
      const entries = node.items ?? (sortKeys ? sorted(node.members) : node.members);
      out += open;
      entries.forEach((entry, i) => {
        if (i > 0) out += ",";
        newline(level + 1);
        if (node.items) {
          write(entry, level + 1);
        } else {
          out += text.slice(entry.key.start, entry.key.end) + colon;
          write(entry.value, level + 1);
        }
      });
      if (entries.length > 0) newline(level);
      out += close;
    };

    write(root, 0);
    return out;
  }

  /** Returns the JSONPath of the innermost value or property at `offset` in the parsed text. */
  function pathAt(root, text, offset) {
    let path = "$";
    let node = root;
    const within = (start, end) => start <= offset && offset <= end;
    for (;;) {
      if (node.items) {
        const index = node.items.findIndex((item) => within(item.start, item.end));
        if (index < 0) return path;
        path += `[${index}]`;
        node = node.items[index];
      } else if (node.members) {
        const member = node.members.find(({ key, value }) => within(key.start, value.end));
        if (!member) return path;
        const key = text.slice(member.key.start, member.key.end);
        path += /^"[A-Za-z_]\w*"$/.test(key) ? `.${key.slice(1, -1)}` : `[${key}]`;
        node = member.value;
      } else {
        return path;
      }
    }
  }

  /** Replaces every string, number and boolean with a fixed value. Keys and layout stay. */
  function redact(text) {
    let out = "";
    let copied = 0;
    const visit = (node) => {
      if (node.items) {
        node.items.forEach(visit);
      } else if (node.members) {
        node.members.forEach(({ value }) => visit(value));
      } else {
        const first = text[node.start];
        if (first === "n") return;
        const replacement =
          first === '"' ? '"redacted"' : first === "t" || first === "f" ? "false" : "0";
        out += text.slice(copied, node.start) + replacement;
        copied = node.end;
      }
    };
    visit(parse(text));
    return out + text.slice(copied);
  }

  /**
   * Returns the JSON held in a JSON string, or null if `text` is not such a string. The outer
   * quotes can be missing, as when the string is copied from a log.
   */
  function unescape(text) {
    let literal = text.trim();
    if (/^[{[](?:\s|[{[]|\\[nrt])*\\"/.test(literal)) literal = `"${literal}"`;
    if (literal[0] !== '"') return null;
    try {
      const content = JSON.parse(literal);
      return /^\s*[{["]/.test(content) && !validate(content) ? content : null;
    } catch {
      return null;
    }
  }

  const TOKEN =
    /(?<string>"[^"\\]*(?:\\.[^"\\]*)*(?:"|\\?$))|(?<number>-?[0-9][0-9.eE+-]*)|(?<word>[A-Za-z_][A-Za-z0-9_]*)|(?<punctuation>[{}[\]:,])|(?<space>[ \t\r]+)|(?<other>.)/gsu;

  /**
   * Splits the line of `text` from `start` to `end` into contiguous `{start, end, kind}` tokens for
   * colouring. It accepts malformed JSON. JSON strings cannot contain a newline, so each line can be
   * coloured without reading the ones before it.
   */
  function tokeniseLine(text, start, end) {
    const tokens = [];
    for (const match of text.slice(start, end).matchAll(TOKEN)) {
      const { string, number, word, punctuation, space } = match.groups;
      const from = start + match.index;
      const to = from + match[0].length;
      let kind = "invalid";
      if (string) {
        let next = to;
        while (isSpace(text[next])) next++;
        kind = text[next] === ":" ? "key" : "string";
      } else if (number) kind = "number";
      else if (word === "true" || word === "false") kind = "boolean";
      else if (word === "null") kind = "null";
      else if (punctuation) kind = "punctuation";
      else if (space) kind = "space";
      tokens.push({ start: from, end: to, kind });
    }
    return tokens;
  }

  globalThis.BracelyJson = {
    MAX_DEPTH,
    JsonError,
    parse,
    validate,
    print,
    pathAt,
    redact,
    unescape,
    tokeniseLine,
  };
})();
