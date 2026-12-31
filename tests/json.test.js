"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../js/json.js");

const { MAX_DEPTH, parse, validate, print, pathAt, redact, unescape, tokeniseLine } =
  globalThis.BracelyJson;
const format = (text) => print(text);
const minify = (text) => print(text, { indent: "" });
const sort = (text) => print(text, { indent: "", sortKeys: true });

test("formats with the chosen indent and keeps empty containers on one line", () => {
  const input = '{"b":1.00,"a":[true,null,{"o":{},"l":[ ]}]}';
  const expected = `{
  "b": 1.00,
  "a": [
    true,
    null,
    {
      "o": {},
      "l": []
    }
  ]
}`;
  assert.equal(format(input), expected);
  assert.equal(print(input, { indent: "\t" }), expected.replaceAll("  ", "\t"));
  assert.equal(minify(expected), input.replace("[ ]", "[]"));
});

test("keeps key order and exact literals", () => {
  const input = '{"z":9007199254740993,"a":1.0000,"m":1e+20,"s":"\\u0041\\/\\"","__proto__":-0}';
  assert.equal(minify(input), input);
  assert.equal(minify(format(input)), input);
});

test("accepts any scalar as a document", () => {
  for (const scalar of ["1", '"a"', "null", "true", "false", "[]", "{}", "-0.5E-3"]) {
    assert.equal(format(` ${scalar}\n`), scalar);
  }
});

test("sorts keys by decoded code point at every level, but not arrays", () => {
  assert.equal(
    sort('{"b": [3, 1, {"z": 1.00, "y": {}}], "a": {"d": [], "c": "x,}\\"]"}}'),
    '{"a":{"c":"x,}\\"]","d":[]},"b":[3,1,{"y":{},"z":1.00}]}',
  );
  assert.equal(
    sort('{"c":1,"\\u0062":2,"a":3,"\\uD83D\\uDE00":4,"\\uFF61":5,"Z":6,"\\uD800":7}'),
    '{"Z":6,"a":3,"\\u0062":2,"c":1,"\\uD800":7,"\\uFF61":5,"\\uD83D\\uDE00":4}',
  );
});

test("sorting keeps duplicate keys in order", () => {
  assert.equal(sort('{"b":0,"a":1,"\\u0061":2,"a":3}'), '{"a":1,"\\u0061":2,"a":3,"b":0}');
});

// Input, underlined text, expected message.
const invalid = [
  ['{\n  "a": 1,\n}', ",", /Trailing comma in object/],
  ["[1, 2, ]", ",", /Trailing comma in array/],
  ["[1,", ",", /Trailing comma at end/],
  ['{"n": 0123}', "0123", /Leading zeros/],
  ["[1.2.3]", "1.2.3", /Invalid number/],
  ["[1.]", "1.", /decimal point/],
  ["[1e+]", "1e+", /exponent/],
  ["[-]", "-", /digit after '-'/],
  ["[.5]", ".5", /digit before/],
  ["[+5]", "+5", /Leading '\+'/],
  ["{'a': 1}", "'a'", /double quotes/],
  ["['a']", "'a'", /double quotes/],
  ['{"flag": True}', "True", /lowercase/],
  ["[None]", "None", /lowercase 'null'/],
  ["[NaN]", "NaN", /not a valid JSON value/],
  ["[truely]", "truely", /Unexpected token/],
  ['{"a": "hello\nworld"}', "\n", /newline/],
  ['["a\tb"]', "\t", /tab/],
  ['["a\u0001"]', "\u0001", /0x01/],
  ['["\\u12GZ"]', "\\u12G", /Unicode escape/],
  ['["\\x"]', "\\x", /Invalid escape sequence '\\x'/],
  ['["abc', '"abc', /Unterminated string/],
  ['{"a": 1} extra', "extra", /trailing content/],
  ['{"a": 1', "1", /end of input/],
  ['["\u{1F600}"', '"', /end of input/],
  ['{"a" 1}', "1", /Expected ':'/],
  ["{a: 1}", "a", /double-quoted property name/],
  ["[1 2]", "2", /Expected ',' or ']'/],
  ['{\n  // note\n  "a": 1\n}', "// note", /Comments/],
  ["[1 /* note */]", "/* note */", /Comments/],
  ["[", "[", /Unclosed array/],
  ["\uFEFF[]", "\uFEFF", /byte order mark/],
  ["[1, \u{1F600}]", "\u{1F600}", /Unexpected token/],
];

for (const [input, underlined, message] of invalid) {
  test(`rejects ${JSON.stringify(input)}`, () => {
    const error = validate(input);
    assert.match(error.message, message);
    assert.equal(input.slice(error.start, error.end), underlined);
    assert.throws(() => JSON.parse(input));
    assert.throws(() => format(input), { name: "JsonError" });
  });
}

test("reports empty input", () => {
  assert.match(validate("").message, /Empty input/);
  assert.match(validate(" \n").message, /Empty input/);
});

test("counts lines and code point columns", () => {
  const position = ({ line, column }) => [line, column];
  assert.deepEqual(position(validate('{\n  "a": 1,\n}')), [2, 9]);
  assert.deepEqual(position(validate('{\r"a": True\r\n}')), [2, 6]);
  assert.deepEqual(position(validate('["\u{1F600}", x]')), [1, 7]);
  assert.deepEqual(position(validate('{\n  "a": 1\n\n')), [2, 8]);
});

test("limits nesting depth", () => {
  const nested = (depth) => "[".repeat(depth) + "]".repeat(depth);
  assert.equal(validate(nested(MAX_DEPTH)), null);
  assert.equal(minify(nested(MAX_DEPTH)), nested(MAX_DEPTH));
  assert.match(validate(nested(MAX_DEPTH + 1)).message, /nesting depth/);
});

test("agrees with JSON.parse on randomly damaged documents", () => {
  const source = '{"a":[1,-2.5e+3,"x\\n\\u0041"],"b":{"c":null,"d":true},"e":""}';
  const alphabet = "{}[]:,\"\\ \n0123.eE+-tfnu/'";
  let seed = 1;
  const random = (limit) => {
    seed = (seed * 48271) % 2147483647;
    return seed % limit;
  };
  for (let i = 0; i < 20000; i++) {
    const at = random(source.length);
    const removed = random(3);
    const text =
      source.slice(0, at) + alphabet[random(alphabet.length)] + source.slice(at + removed);
    let accepted = true;
    try {
      JSON.parse(text);
    } catch {
      accepted = false;
    }
    assert.equal(validate(text) === null, accepted, text);
    if (accepted) assert.deepEqual(JSON.parse(format(text)), JSON.parse(text));
  }
});

test("gives the path of the value or property at an offset", () => {
  const text = '{"items": [1, {"unit price": 2, "a": {}}], "\\u0062": "x"}';
  const pathOf = (part) => pathAt(parse(text), text, text.indexOf(part) + 1);
  assert.equal(pathOf("items"), "$.items");
  assert.equal(pathOf("1,"), "$.items[0]");
  assert.equal(pathOf("unit"), '$.items[1]["unit price"]');
  assert.equal(pathOf("{}"), "$.items[1].a");
  assert.equal(pathOf('"x'), '$["\\u0062"]');
  assert.equal(pathAt(parse(text), text, 0), "$");
  assert.equal(pathAt(parse(" 1"), " 1", 1), "$");
});

test("redacts every value but keeps keys, null and layout", () => {
  assert.equal(
    redact('{\n  "name": "Ada", "n": [-1.5e3, true, false, null, ""],\n  "o": {}\n}\n'),
    '{\n  "name": "redacted", "n": [0, false, false, null, "redacted"],\n  "o": {}\n}\n',
  );
  assert.throws(() => redact("[1,"), { name: "JsonError" });
});

test("unescapes JSON held in a string, with or without its quotes", () => {
  const inner = '{\n  "a": "\\"x\\\\"\n}';
  const literal = JSON.stringify(inner);
  assert.equal(unescape(literal), inner);
  assert.equal(unescape(` ${literal.slice(1, -1)}\n`), inner);
  assert.equal(unescape(JSON.stringify(literal)), literal);
  for (const other of ["", '"text"', '"{"', '"1"', '{"a":1}', '{"a":"\\""}', "{\\", "[1]"]) {
    assert.equal(unescape(other), null, other);
  }
});

test("tokens cover each line without gaps and carry the right kinds", () => {
  const line = '  "k" : "v", -4.5 true null True @ "open\\';
  const tokens = tokeniseLine(line, 0, line.length);
  assert.equal(tokens.map(({ start, end }) => line.slice(start, end)).join(""), line);
  const kinds = tokens
    .filter(({ kind }) => kind !== "space" && kind !== "punctuation")
    .map(({ start, end, kind }) => [line.slice(start, end), kind]);
  assert.deepEqual(kinds, [
    ['"k"', "key"],
    ['"v"', "string"],
    ["-4.5", "number"],
    ["true", "boolean"],
    ["null", "null"],
    ["True", "invalid"],
    ["@", "invalid"],
    ['"open\\', "string"],
  ]);
});

test("recognises a key whose colon is on the next line", () => {
  const text = '{"k"\n: 1}';
  assert.equal(tokeniseLine(text, 0, 4)[1].kind, "key");
});
