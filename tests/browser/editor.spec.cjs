// The coloured copy, error underline and line numbers that js/editor.js draws behind the textarea.
"use strict";

const assert = require("node:assert/strict");
const { appTest } = require("./helpers.cjs");

/** The lines in the coloured copy, without the space that gives an empty one its height. */
const drawnLines = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll(".rows > div"), (row) =>
      row.textContent.replace("\u200b", ""),
    ),
  );

const lineNumbers = (page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll("#gutter span"), (span) => Number(span.textContent)),
  );

/** The pieces of the coloured copy that have a class, as [class, text]. */
const pieces = (page, selector = ".rows span") =>
  page.evaluate(
    (query) => Array.from(document.querySelectorAll(query), (s) => [s.className, s.textContent]),
    selector,
  );

/**
 * Asks the browser which character of the textarea is at the place where the copy draws each one.
 * Returns how many characters in view were compared, and those that are somewhere else.
 */
const compareLayers = (page) =>
  page.evaluate(() => {
    const textarea = document.getElementById("text");
    const area = textarea.getBoundingClientRect();
    const right = area.left + textarea.clientWidth;
    const bottom = area.top + textarea.clientHeight;
    const starts = [0];
    for (const line of textarea.value.split("\n")) starts.push(starts.at(-1) + line.length + 1);
    const rows = Array.from(document.querySelectorAll(".rows > div"));
    // Without wrapping, only the rows near the view exist, and the gutter numbers the same rows.
    const wrapping = document.getElementById("editor").classList.contains("wrapping");
    const first = wrapping ? 0 : Number(document.querySelector("#gutter span").textContent) - 1;
    const range = document.createRange();
    let compared = 0;
    const misplaced = [];
    rows.forEach((row, index) => {
      let offset = starts[first + index];
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (let i = 0; i < node.length; i++, offset++) {
          if (/[\s\u200b]/.test(node.data[i])) continue;
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const box = range.getBoundingClientRect();
          const x = box.left + box.width / 4;
          const y = (box.top + box.bottom) / 2;
          if (x < area.left || x > right || y < area.top || y > bottom) continue;
          compared++;
          const found = document.caretPositionFromPoint(x, y);
          if (found?.offsetNode !== textarea || found.offset !== offset) {
            misplaced.push({ character: node.data[i], offset, found: found?.offset });
          }
        }
      }
    });
    return { compared, misplaced: misplaced.slice(0, 5) };
  });

async function assertAligned(app, page, where) {
  await app.settle();
  const { compared, misplaced } = await compareLayers(page);
  assert.ok(compared > 200, `${where}: only ${compared} characters compared`);
  assert.deepEqual(misplaced, [], where);
}

const scrollTo = (page, top, left = 0) =>
  page.evaluate(([y, x]) => document.getElementById("text").scrollTo(x, y), [top, left]);

const long = "word and-more/path ".repeat(20);
const MIXED = Array.from({ length: 60 }, (_, i) =>
  [
    `\t{"key${i}":\t[1.00, true, null],`,
    "",
    `  "text": "${i % 3 === 0 ? long : "short"}",`,
    `"Zo\u00eb \u4e2d\u6587": "${"x".repeat(i % 4 === 0 ? 300 : 3)}"}   `,
  ].join("\n"),
).join("\n");

appTest("the coloured copy lines up with the text when wrapped", async (app, page) => {
  await app.enter(MIXED);
  await assertAligned(app, page, "at the top");
  await scrollTo(page, 1500);
  await assertAligned(app, page, "scrolled");
  await page.setViewportSize({ width: 700, height: 600 });
  await assertAligned(app, page, "after the window changed size");
  await scrollTo(page, 1e6);
  await assertAligned(app, page, "at the end");
});

appTest("the coloured copy lines up with the text when not wrapped", async (app, page) => {
  await app.enter(MIXED);
  await app.click("wrap");
  await assertAligned(app, page, "at the top");
  await scrollTo(page, 1500, 400);
  await assertAligned(app, page, "scrolled both ways");
  await scrollTo(page, 1e6);
  await assertAligned(app, page, "at the end");
  await app.click("wrap");
  await assertAligned(app, page, "after wrapping was turned on again");
});

appTest("each kind of token has its own class", async (app, page) => {
  await app.enter('{"k": ["s", 1.00, true, null]}');
  assert.deepEqual(await pieces(page), [
    ["punctuation", "{"],
    ["key", '"k"'],
    ["punctuation", ":"],
    ["punctuation", "["],
    ["string", '"s"'],
    ["punctuation", ","],
    ["number", "1.00"],
    ["punctuation", ","],
    ["boolean", "true"],
    ["punctuation", ","],
    ["null", "null"],
    ["punctuation", "]"],
    ["punctuation", "}"],
  ]);
});

appTest("text from the user is drawn as text, not as HTML", async (app, page) => {
  const text = '["<img src=x onerror=alert(1)>", "&amp;"]';
  await app.enter(text);
  assert.deepEqual(await drawnLines(page), [text]);
  assert.equal(await page.locator(".rows img").count(), 0);
});

appTest("without wrapping, only the lines near the view are drawn", async (app, page) => {
  const lines = Array.from({ length: 5000 }, (_, i) => `${i + 1}`);
  await app.click("wrap");
  await app.enter(lines.join("\n"));
  for (const top of [0, 50_000, 1e6]) {
    await scrollTo(page, top);
    await app.settle();
    const drawn = await drawnLines(page);
    assert.ok(drawn.length > 10 && drawn.length < 100, `${drawn.length} lines drawn`);
    // Each line holds its own number.
    assert.deepEqual(await lineNumbers(page), drawn.map(Number));
  }
  assert.equal((await lineNumbers(page)).at(-1), 5000);
});

appTest("wrapped lines stay right through edits that add and remove lines", async (app, page) => {
  const edit = (start, end, text) =>
    page.evaluate(
      ([from, to, value]) => {
        const textarea = document.getElementById("text");
        textarea.setRangeText(value, from, to);
        textarea.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
      },
      [start, end, text],
    );
  await app.enter('[\n1,\n1,\n1,\n"end"\n]');
  const edits = [
    [4, 4, "\n1,"], // Adds a line that is the same as the ones around it
    [2, 5, ""], // Removes a line from a run of equal lines
    [0, 0, "\n\n"], // Adds empty lines at the start
    [7, 8, '"new\ttext"'], // Changes the middle of a line
    [3, 12, ""], // Joins lines
    [0, 1000, "[]"], // Replaces everything
    [2, 2, "\n"], // Adds an empty line at the end
  ];
  for (const change of edits) {
    await edit(...change);
    await app.settle();
    const expected = (await app.read()).text.split("\n");
    assert.deepEqual(await drawnLines(page), expected, `after ${JSON.stringify(change)}`);
    assert.deepEqual(
      await lineNumbers(page),
      expected.map((_, i) => i + 1),
    );
  }
});

appTest("an error is underlined and its line number marked, until it is fixed", async (app, page) => {
  await app.enter('{\n  "a": bad,\n  "b": 1\n}');
  assert.deepEqual(await pieces(page, ".rows .error"), [["invalid error", "bad"]]);
  assert.deepEqual(await pieces(page, "#gutter .bad"), [["bad", "2"]]);
  await app.enter('{\n  "a": true,\n  "b": 1\n}');
  assert.deepEqual(await pieces(page, ".error, #gutter .bad"), []);
});

appTest("an error found after a pause in typing is underlined", async (app, page) => {
  await page.locator("#text").fill("[bad]");
  await app.settle();
  assert.deepEqual(await pieces(page, ".error, #gutter .bad"), []);
  await app.shows({ state: "invalid" });
  await app.settle();
  assert.deepEqual(await pieces(page, ".rows .error"), [["invalid error", "bad"]]);
});

appTest("an error on a line break is drawn at the end of the line", async (app, page) => {
  await app.enter('["a\n"]');
  await app.shows({ state: "invalid", locate: "Go to line 1, column 4" });
  assert.deepEqual(await pieces(page, ".rows .error"), [["error", " "]]);
  assert.deepEqual(await pieces(page, "#gutter .bad"), [["bad", "1"]]);
});

// Far down the text, far along a line, and both.
const lines = Array(400).fill('"row",').join("\n");
const row = '"value", '.repeat(2000);
for (const [place, text] of [
  ["far down the text", `[${lines}\nbad,\n${lines}\n1]`],
  ["far along a line", `[${row}bad, ${row}1]`],
  ["far down and along", `[${lines}\n${row}bad, ${row}\n${lines}\n1]`],
]) {
  for (const wrap of [true, false]) {
    appTest(`goes to an error ${place}, ${wrap ? "" : "not "}wrapped`, async (app, page) => {
      if (!wrap) await app.click("wrap");
      await app.enter(text);
      await app.click("locate");
      await app.settle();
      await app.shows({ caret: text.indexOf("bad") });
      assert.deepEqual(await pieces(page, ".rows .error"), [["invalid error", "bad"]]);
      const view = await page.evaluate(() => {
        const textarea = document.getElementById("text");
        const area = textarea.getBoundingClientRect();
        const mark = document.querySelector(".rows .error").getBoundingClientRect();
        return {
          focused: document.activeElement === textarea,
          down: mark.top >= area.top && mark.bottom <= area.top + textarea.clientHeight,
          along: mark.left >= area.left && mark.right <= area.left + textarea.clientWidth,
        };
      });
      assert.deepEqual(view, { focused: true, down: true, along: true });
    });
  }
}

appTest("a text with too many lines is not wrapped, and says so", async (app, page) => {
  const wrapping = () =>
    page.evaluate(() => document.getElementById("editor").classList.contains("wrapping"));
  const numbers = (count) => `[${Array(count).fill("1").join(",\n")}]`;
  await app.enter(numbers(20_001));
  await app.shows({ measure: "20,001 lines, 58.6 KB, too long to wrap", state: "valid" });
  assert.equal(await wrapping(), false);
  await app.enter(numbers(3));
  await app.shows({ measure: "3 lines, 9 bytes" });
  assert.equal(await wrapping(), true);
});

appTest("a very long line is drawn without colours", async (app, page) => {
  const text = `["${"x".repeat(100_000)}"]`;
  await app.enter(text);
  assert.deepEqual(await drawnLines(page), [text]);
  assert.deepEqual(await pieces(page), []);
});

appTest("the gutter has room for the longest line number", async (app, page) => {
  await app.enter(Array(12_345).fill("1").join("\n"));
  await scrollTo(page, 1e7);
  await app.settle();
  const fits = await page.evaluate(() => {
    const gutter = document.getElementById("gutter");
    const last = gutter.lastElementChild;
    return {
      number: last.textContent,
      inside: last.getBoundingClientRect().left >= gutter.getBoundingClientRect().left,
    };
  });
  assert.deepEqual(fits, { number: "12345", inside: true });
});
