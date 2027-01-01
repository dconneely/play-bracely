// Putting text in, checking it, the settings and the privacy rules, in js/app.js and index.html.
"use strict";

const assert = require("node:assert/strict");
const { appTest } = require("./helpers.cjs");

const PREFERENCES_KEY = "bracely.preferences";
const storage = (page) => page.evaluate(() => ({ ...localStorage }));
const file = (name, content) => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(content),
});

appTest("starts empty, with the caret ready and nothing stored", async (app, page) => {
  await app.shows({ text: "", state: "empty", verdict: "", notice: "", measure: "", undo: null });
  assert.equal(await page.evaluate(() => document.activeElement.id), "text");
  assert.equal(await page.locator(".welcome").isVisible(), true);
  assert.deepEqual(await storage(page), {});

  await app.click("sample");
  await app.shows({ state: "valid", notice: "Example added. Select Format to lay it out." });
  assert.equal(await page.locator(".welcome").isVisible(), false);
});

appTest("a new error waits for a pause in typing, and a fix shows at once", async (app, page) => {
  // Reads the state in the same task as the input, before any timer can run.
  const type = (text) =>
    page.evaluate((value) => {
      const textarea = document.getElementById("text");
      textarea.value = value;
      textarea.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
      return document.body.dataset.state;
    }, text);

  assert.equal(await type('{"a":1'), "pending");
  await app.shows({
    state: "invalid",
    verdict: "Unexpected end of input: expected ',' or '}' to close object",
    locate: "Go to line 1, column 6",
  });
  assert.equal(await page.locator("#text").getAttribute("aria-invalid"), "true");
  assert.equal(await type('{"a":1,'), "invalid", "a changed error shows at once");
  assert.equal(await type('{"a":1}'), "valid");
  assert.equal(await page.locator("#text").getAttribute("aria-invalid"), "false");
  await app.shows({ verdict: "Valid JSON", locate: null });
  assert.equal(await type(""), "empty");
});

appTest("an error in pasted text shows at once", async (app, page) => {
  const state = await page.evaluate(() => {
    const textarea = document.getElementById("text");
    textarea.value = "[1,]";
    textarea.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    return document.body.dataset.state;
  });
  assert.equal(state, "invalid");
  await app.shows({ verdict: "Trailing comma in array before ']'" });
});

appTest("the size is counted in lines and UTF-8 bytes", async (app) => {
  await app.enter("1");
  await app.shows({ measure: "1 line, 1 byte" });
  await app.enter('[\n"\u00e9"]');
  await app.shows({ measure: "2 lines, 7 bytes" });
  await app.enter(`"${"x".repeat(2046)}"`);
  await app.shows({ measure: "1 line, 2.0 KB" });
});

appTest("Paste replaces the text and can be undone", async (app) => {
  await app.click("welcome-paste");
  await app.shows({ text: "", notice: "The clipboard has no text." });
  await app.setClipboard({ text: "[1]" });
  await app.click("welcome-paste");
  await app.shows({ text: "[1]", state: "valid", notice: "Pasted.", undo: null });
  await app.setClipboard({ text: "[2]" });
  await app.click("paste");
  await app.shows({ text: "[2]", undo: "Undo" });
  await app.click("undo");
  await app.shows({ text: "[1]" });
});

appTest("a blocked Paste says how to paste instead", async (app, page) => {
  await app.enter("[1]");
  await app.setClipboard({ blocked: true });
  await app.click("paste");
  await app.shows({
    text: "[1]",
    notice: "The browser blocked reading the clipboard. Paste with the keyboard instead.",
  });
  assert.equal(await page.evaluate(() => document.activeElement.id), "text");
});

appTest("Clear empties the editor and can be undone", async (app) => {
  await app.enter("[1]");
  await app.click("clear");
  await app.shows({ text: "", state: "empty", notice: "Cleared.", undo: "Undo" });
  await app.click("undo");
  await app.shows({ text: "[1]", state: "valid" });
});

appTest("a file opens with its text unchanged, and again after an edit", async (app, page) => {
  const input = page.locator("#file");
  const data = file("data.json", '{"Zo\u00eb": 1.00}');
  await app.enter("[1]");
  await input.setInputFiles(data);
  await app.shows({ text: '{"Zo\u00eb": 1.00}', notice: "Opened data.json.", undo: "Undo" });
  await app.click("clear");
  await app.shows({ text: "" });
  await input.setInputFiles(data);
  await app.shows({ text: '{"Zo\u00eb": 1.00}', state: "valid" });
});

appTest("a file that is not UTF-8 is refused", async (app, page) => {
  await app.enter("[1]");
  await page.locator("#file").setInputFiles(file("old.json", [0x22, 0xe9, 0x22]));
  await app.shows({
    text: "[1]",
    notice: "old.json was not opened, because it is not UTF-8 text.",
    undo: null,
  });
});

appTest("a dropped file opens instead of replacing the page", async (app, page) => {
  const drag = (type) =>
    page.evaluate((name) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["[3]"], "dropped.json"));
      const event = new DragEvent(name, { dataTransfer, bubbles: true, cancelable: true });
      document.querySelector("header").dispatchEvent(event);
      return {
        handled: event.defaultPrevented,
        marked: document.getElementById("editor").classList.contains("dropping"),
      };
    }, type);
  assert.deepEqual(await drag("dragover"), { handled: true, marked: true });
  assert.deepEqual(await drag("dragleave"), { handled: false, marked: false });
  await drag("dragover");
  assert.deepEqual(await drag("drop"), { handled: true, marked: false });
  await app.shows({ text: "[3]", notice: "Opened dropped.json." });
});

appTest("the settings survive a reload, and the text does not", async (app, page) => {
  await app.enter('{"secret":[1]}');
  await app.click("wrap");
  await app.click("autocopy");
  await app.click("theme");
  await app.click("more-button");
  await page.locator("#indent").selectOption("tab");
  await page.keyboard.press("Escape");
  await app.click("format");
  await app.shows({ text: '{\n\t"secret": [\n\t\t1\n\t]\n}', notice: "Formatted." });

  const stored = await storage(page);
  assert.deepEqual(Object.keys(stored), [PREFERENCES_KEY]);
  assert.deepEqual(JSON.parse(stored[PREFERENCES_KEY]), {
    indent: "tab",
    wrap: false,
    autocopy: false,
    theme: "dark",
  });

  await page.reload();
  await app.shows({ text: "", state: "empty" });
  assert.equal(await page.locator("#wrap").isChecked(), false);
  assert.equal(await page.locator("#autocopy").isChecked(), false);
  assert.equal(await page.locator("#indent").inputValue(), "tab");
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
});

for (const [name, stored] of [
  ["damaged", "{"],
  ["unknown", '{"indent":"3","wrap":"no","autocopy":0,"theme":"blue"}'],
]) {
  appTest(`${name} stored settings are ignored`, async (app, page) => {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
      PREFERENCES_KEY,
      stored,
    ]);
    await page.reload();
    assert.equal(await page.locator("#indent").inputValue(), "2");
    assert.equal(await page.locator("#wrap").isChecked(), true);
    assert.equal(await page.locator("#autocopy").isChecked(), true);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), undefined);
  });
}

appTest(
  "blocked storage does not stop the page",
  async (app, page) => {
    await app.click("wrap");
    await app.enter("[1]");
    await app.click("minimise");
    await app.shows({ text: "[1]", state: "valid" });
    assert.equal(await page.locator("#wrap").isChecked(), false);
  },
  {
    setUp: () => {
      Object.defineProperty(globalThis, "localStorage", {
        get: () => {
          throw new DOMException("Blocked by the test", "SecurityError");
        },
      });
    },
  },
);

appTest("the theme follows the system until the user chooses one", async (app, page) => {
  await app.enter('{"a":1}');
  const surface = () =>
    page.evaluate(() => getComputedStyle(document.querySelector("main")).backgroundColor);
  const label = () => page.locator("#theme-label").textContent();
  const light = await surface();
  assert.equal(await label(), "Dark theme");

  await page.emulateMedia({ colorScheme: "dark" });
  // The page hears of the change when it next draws.
  await app.settle();
  const dark = await surface();
  assert.notEqual(dark, light);
  assert.equal(await label(), "Light theme");

  await app.click("theme");
  assert.equal(await surface(), light);
  await page.emulateMedia({ colorScheme: "light" });
  await app.settle();
  await app.click("theme");
  assert.equal(await surface(), dark);
  assert.equal(await label(), "Light theme");
});

appTest(
  "the content security policy blocks a request",
  async (app, page) => {
    const blocked = await page.evaluate(async () => {
      const violation = new Promise((resolve) => {
        document.addEventListener("securitypolicyviolation", (event) => {
          resolve(event.effectiveDirective);
        });
        setTimeout(resolve, 2000, "none");
      });
      const sent = await fetch("http://127.0.0.1:9/").then(
        () => true,
        () => false,
      );
      return { sent, directive: await violation };
    });
    assert.deepEqual(blocked, { sent: false, directive: "connect-src" });
  },
  { allowProblems: true },
);
