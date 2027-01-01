// The actions on the toolbar, in the More menu and in the status line, in js/app.js.
"use strict";

const assert = require("node:assert/strict");
const { appTest } = require("./helpers.cjs");

// JSON.parse and back would change both numbers.
const SOURCE = '{"b":1.00,"a":[9007199254740993,true]}';
const FORMATTED = '{\n  "b": 1.00,\n  "a": [\n    9007199254740993,\n    true\n  ]\n}';
const SORTED = '{\n  "a": [\n    9007199254740993,\n    true\n  ],\n  "b": 1.00\n}';
const SORTED_SMALL = '{"a":[9007199254740993,true],"b":1.00}';

const encode = (text) => Buffer.from(text).toString("base64url");
const token = (payload) => `${encode('{"alg":"none"}')}.${encode(payload)}.c2ln`;

appTest("Format lays out the text, copies it and can be undone", async (app) => {
  await app.enter(SOURCE);
  await app.click("format");
  await app.shows({
    text: FORMATTED,
    caret: 0,
    state: "valid",
    verdict: "Valid JSON",
    notice: "Formatted and copied.",
    undo: "Undo",
    writes: [FORMATTED],
  });
  await app.click("undo");
  await app.shows({ text: SOURCE, notice: "Undone.", undo: null, writes: [FORMATTED] });
});

appTest("the browser's own undo also reverses an action", async (app, page) => {
  await app.enter(SOURCE);
  await app.click("format");
  await app.shows({ text: FORMATTED });
  await page.keyboard.press("ControlOrMeta+z");
  await app.shows({ text: SOURCE, state: "valid", notice: "", undo: null });
});

appTest("an action that changes nothing offers no undo", async (app) => {
  await app.enter(FORMATTED);
  await app.click("format");
  await app.shows({ text: FORMATTED, notice: "Formatted and copied.", undo: null });
});

appTest("typing after an action withdraws its undo", async (app, page) => {
  await app.enter(SOURCE);
  await app.click("format");
  await app.shows({ undo: "Undo", notice: "Formatted and copied." });
  await page.keyboard.type(" ");
  await app.shows({ text: ` ${FORMATTED}`, undo: null, notice: "" });
});

appTest("Sort keys keeps the style of an unchanged Minimise result", async (app, page) => {
  await app.enter(FORMATTED);
  await app.click("minimise");
  await app.shows({ text: SOURCE, notice: "Minimised and copied." });
  await app.click("sort");
  await app.shows({ text: SORTED_SMALL, notice: "Sorted and copied." });

  await page.keyboard.type(" ");
  await app.click("sort");
  await app.shows({ text: SORTED });
});

appTest("the keyboard shortcuts run the three main actions", async (app, page) => {
  await app.enter(SOURCE);
  await page.keyboard.press("Alt+Shift+F");
  await app.shows({ text: FORMATTED });
  await page.keyboard.press("Alt+Shift+M");
  await app.shows({ text: SOURCE });
  await page.keyboard.press("Alt+Shift+S");
  await app.shows({ text: SORTED_SMALL });
  assert.equal(await page.locator("#format").getAttribute("aria-keyshortcuts"), "Alt+Shift+F");
});

appTest(
  "on macOS the shortcuts use the physical key and are labelled Option",
  async (app, page) => {
    await app.enter(SOURCE);
    await page.evaluate(() => {
      const init = { key: "\u00cf", code: "KeyF", altKey: true, shiftKey: true, bubbles: true };
      document.getElementById("text").dispatchEvent(new KeyboardEvent("keydown", init));
    });
    await app.shows({ text: FORMATTED });
    assert.equal(await page.locator("#format").getAttribute("title"), "Option+Shift+F");
    const labels = await page.locator("#shortcuts kbd:first-child").allTextContents();
    assert.deepEqual(labels, ["Option", "Option", "Option"]);
  },
  { setUp: () => Object.defineProperty(navigator, "platform", { value: "MacIntel" }) },
);

appTest("invalid JSON leaves the text and clipboard alone and shows the error", async (app) => {
  const text = '{\n  "a": 1,\n}';
  for (const id of ["format", "minimise", "sort"]) {
    await app.enter(text);
    await app.click(id);
    await app.shows({ text, caret: text.indexOf(","), state: "invalid", undo: null, writes: [] });
  }
});

appTest("an action on an empty editor asks for JSON", async (app) => {
  await app.click("format");
  await app.shows({ text: "", notice: "Add some JSON first.", undo: null, writes: [] });
  await app.click("copy");
  await app.shows({ notice: "There is nothing to copy.", writes: [] });
});

appTest("Copy results can be turned off", async (app) => {
  await app.click("autocopy");
  await app.enter(SOURCE);
  await app.click("format");
  await app.shows({ text: FORMATTED, notice: "Formatted.", undo: "Undo" });
  await app.settle();
  await app.shows({ notice: "Formatted.", writes: [] });
});

appTest("a blocked clipboard is reported and the result is kept", async (app) => {
  await app.setClipboard({ blocked: true });
  await app.enter(SOURCE);
  await app.click("format");
  await app.shows({
    text: FORMATTED,
    notice: "Formatted. The browser blocked copying.",
    undo: "Undo",
  });
  await app.click("copy");
  await app.shows({ notice: "The browser blocked copying." });
});

appTest("Copy and Copy as string leave the text alone", async (app) => {
  await app.enter('{"a":"b"}');
  await app.click("copy");
  await app.shows({ notice: "Copied.", writes: ['{"a":"b"}'] });
  await app.choose("copy-string");
  await app.shows({
    text: '{"a":"b"}',
    notice: "Copied as a string.",
    writes: ['{"a":"b"}', String.raw`"{\"a\":\"b\"}"`],
  });
});

appTest("the path follows the caret and can be copied", async (app) => {
  const text = '{"items":[{"price":1},{"price":2}]}';
  await app.enter(text);
  await app.shows({ path: null });
  await app.putCaret(text.indexOf("2"));
  await app.shows({ path: "$.items[1].price" });
  await app.click("path");
  await app.shows({ notice: "Path copied.", writes: ["$.items[1].price"] });
});

appTest("Redact values keeps the structure and does not copy", async (app) => {
  await app.enter('{"name": "Ada", "age": 36, "ok": true, "note": null}');
  await app.choose("redact");
  await app.shows({
    text: '{"name": "redacted", "age": 0, "ok": false, "note": null}',
    notice: "Values replaced. Check that the key names are safe to share.",
    undo: "Undo",
  });
  await app.settle();
  await app.shows({ writes: [] });
});

appTest("Sort keys keeps the minimised style after Redact values", async (app) => {
  await app.enter('{"b": 1, "a": 2}');
  await app.click("minimise");
  await app.shows({ text: '{"b":1,"a":2}' });
  await app.choose("redact");
  await app.shows({ text: '{"b":0,"a":0}' });
  await app.click("sort");
  await app.shows({ text: '{"a":0,"b":0}' });
});

appTest("Unescape is offered for JSON in a string", async (app) => {
  const quoted = String.raw`"{\"a\":1.00}"`;
  await app.enter(quoted);
  await app.shows({ state: "valid", verdict: "This string contains JSON", offer: "Unescape" });
  await app.enter(quoted.slice(1, -1));
  await app.shows({ state: "pending", verdict: "Escaped JSON", offer: "Unescape" });
  await app.click("offer");
  await app.shows({ text: '{"a":1.00}', state: "valid", notice: "Unescaped.", offer: null });
  await app.settle();
  await app.shows({ undo: "Undo", writes: [] });
});

appTest("a decoded token is never shown as valid or genuine", async (app) => {
  const payload = '{"exp":946684800,"id":9007199254740993}';
  const caution = async () => (await app.read()).caution;
  await app.enter(token(payload));
  await app.shows({ state: "pending", verdict: "JSON Web Token", offer: "Decode" });

  await app.click("offer");
  await app.shows({ state: "pending", verdict: "Decoded token", offer: null, notice: "Decoded." });
  assert.match((await app.read()).text, /"id": 9007199254740993/);
  assert.match(await caution(), /^Expired \d+ years ago\. Signature not checked\.$/);
  await app.settle();
  await app.shows({ writes: [] });

  // A new layout of the same token keeps the warning.
  await app.click("minimise");
  await app.shows({
    text: `{"header":{"alg":"none"},"payload":${payload}}`,
    state: "pending",
    verdict: "Decoded token",
  });
  assert.match(await caution(), /Signature not checked\.$/);

  await app.enter('{"a":1}');
  await app.shows({ state: "valid", verdict: "Valid JSON", caution: "" });
});

appTest("the More menu enables only what the text calls for", async (app, page) => {
  const enabled = async () => {
    await app.click("more-button");
    const result = {
      unescape: await page.locator("#unescape").isEnabled(),
      decode: await page.locator("#decode").isEnabled(),
    };
    await page.keyboard.press("Escape");
    return result;
  };
  await app.enter('{"a":1}');
  assert.deepEqual(await enabled(), { unescape: false, decode: false });
  await app.enter(String.raw`"{\"a\":1}"`);
  assert.deepEqual(await enabled(), { unescape: true, decode: false });
  await app.enter(token("{}"));
  assert.deepEqual(await enabled(), { unescape: false, decode: true });
});

appTest(
  "the More menu stays inside a narrow window",
  async (app, page) => {
    await app.click("more-button");
    const menu = await page.locator("#more").boundingBox();
    const button = await page.locator("#more-button").boundingBox();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= 360, `from ${menu.x}, ${menu.width} wide`);
    assert.ok(menu.y >= button.y + button.height, "below its button");
  },
  { context: { viewport: { width: 360, height: 700 } } },
);

appTest("a long text shows that work is under way, and can be undone", async (app, page) => {
  // Longer than both the limit for the notice and the limit for the browser's own undo history.
  const row = `  ${JSON.stringify({ name: "x".repeat(80) })}`;
  const text = `[\n${Array(6000).fill(row).join(",\n")}\n]`;
  assert.ok(text.length > 500_000);
  await app.click("wrap");
  await app.enter(text);
  await page.evaluate(() => {
    globalThis.seen = [];
    const notice = document.getElementById("notice");
    new MutationObserver(() => {
      seen.push([notice.textContent, document.body.classList.contains("busy")]);
    }).observe(notice, { childList: true });
  });
  await app.click("minimise");
  await app.shows({ notice: "Minimised and copied.", undo: "Undo", state: "valid" });
  assert.deepEqual((await page.evaluate(() => seen))[0], ["Working...", true]);
  assert.equal(await page.evaluate(() => document.body.classList.contains("busy")), false);
  assert.equal((await app.read()).text, text.replace(/\s/g, ""));
  await app.click("undo");
  await app.shows({ notice: "Undone.", undo: null });
  assert.equal((await app.read()).text, text);
});
