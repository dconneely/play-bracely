"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../js/json.js");
require("../js/token.js");

const { readToken, describeTimes } = globalThis.BracelyToken;
const encode = (text) => Buffer.from(text).toString("base64url");
const HEADER = '{"alg":"none"}';
const token = (header, payload) => `${encode(header)}.${encode(payload)}.c2ln`;

test("decodes the header and payload without changing their literals", () => {
  const payload = '{ "sub":"Zo\u00eb \u{1F600}???>>>","id":9007199254740993 }';
  const { json, claims } = readToken(token(HEADER, payload));
  assert.equal(json, `{"header":${HEADER},"payload":${payload}}`);
  assert.equal(claims.sub, "Zo\u00eb \u{1F600}???>>>");
});

test("accepts a token as it is usually copied", () => {
  const plain = token(HEADER, "{}");
  for (const text of [`Bearer ${plain}`, `"${plain}"`, `Authorization: Bearer ${plain}\n`]) {
    assert.ok(readToken(text), text);
  }
  assert.ok(readToken(plain.replace("c2ln", "")), "unsigned");
});

test("does not mistake other text for a token", () => {
  const others = [
    "",
    '{"a":1}',
    "www.example.com",
    "1.2.3",
    `${encode(HEADER)}.${encode("{}")}`,
    token('{"typ":"JWT"}', "{}"),
    token("null", "{}"),
    token(HEADER, "not JSON"),
    token(HEADER, "[1]"),
    token(HEADER, "{}").replace(".", "!."),
  ];
  for (const text of others) assert.equal(readToken(text), null, text);
});

test("describes when the token applies", () => {
  const now = 1_000_000;
  const cases = [
    [{ exp: now - 3 * 3600 - 5 }, "Expired 3 hours ago."],
    [{ exp: now }, "Expired 0 seconds ago."],
    [{ exp: now + 60 }, "Expires in 1 minute."],
    [{ exp: now + 900, nbf: now + 120 }, "Starts in 2 minutes."],
    [{ exp: now + 900, nbf: now - 1 }, "Expires in 15 minutes."],
    [{}, "No expiry time."],
    [{ exp: "soon" }, "The expiry time is not a number."],
    [{ exp: null }, "The expiry time is not a number."],
  ];
  for (const [claims, expected] of cases) assert.equal(describeTimes(claims, now), expected);
});
