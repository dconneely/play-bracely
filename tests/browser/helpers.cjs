// Opens the real page from file:// in an installed browser, and reads what it shows the user.
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright-core");

const APP_URL = pathToFileURL(path.resolve(__dirname, "..", "..", "index.html")).href;
const TIMEOUT_MS = 10_000;

async function launchBrowser() {
  const { BROWSER_CHANNEL } = process.env;
  const channels = BROWSER_CHANNEL ? [BROWSER_CHANNEL] : ["msedge", "chrome"];
  const failures = [];
  for (const channel of channels) {
    try {
      return await chromium.launch({ channel });
    } catch (failure) {
      failures.push(`${channel}: ${failure.message.split("\n")[0]}`);
    }
  }
  throw new Error(`No browser could be started.\n${failures.join("\n")}`);
}

/**
 * Replaces the clipboard, so that the tests neither read nor overwrite the one on this computer.
 * Runs in the page, before its own scripts.
 */
function installClipboard() {
  const clipboard = { text: "", writes: [], blocked: false };
  const guard = () => {
    if (clipboard.blocked) throw new DOMException("Blocked by the test", "NotAllowedError");
  };
  globalThis.testClipboard = clipboard;
  Object.defineProperty(navigator, "clipboard", {
    value: {
      async writeText(text) {
        guard();
        clipboard.text = text;
        clipboard.writes.push(text);
      },
      async readText() {
        guard();
        return clipboard.text;
      },
    },
  });
}

/** What the page shows. A hidden control is null. Runs in the page. */
function readPage() {
  const $ = (id) => document.getElementById(id);
  const label = (id) => ($(id).hidden ? null : $(id).textContent);
  return {
    text: $("text").value,
    caret: $("text").selectionStart,
    state: document.body.dataset.state,
    verdict: $("verdict").textContent,
    caution: $("caution").textContent,
    notice: $("notice").textContent,
    measure: $("measure").textContent,
    locate: label("locate"),
    offer: label("offer"),
    path: label("path"),
    undo: label("undo"),
    writes: [...globalThis.testClipboard.writes],
  };
}

class App {
  constructor(page) {
    this.page = page;
    this.problems = [];
    page.on("pageerror", (error) => this.problems.push(`error: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") this.problems.push(`console: ${message.text()}`);
    });
    page.on("request", (request) => {
      if (!request.url().startsWith("file:")) this.problems.push(`request: ${request.url()}`);
    });
  }

  read() {
    return this.page.evaluate(readPage);
  }

  /** Waits until the page shows `expected`, which holds any of the values from `readPage`. */
  async shows(expected) {
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const actual = await this.read();
      const compared = Object.fromEntries(Object.keys(expected).map((key) => [key, actual[key]]));
      try {
        assert.deepEqual(compared, expected);
        return;
      } catch (failure) {
        if (Date.now() > deadline) throw failure;
      }
      await this.page.waitForTimeout(20);
    }
  }

  /** Waits until the page has drawn, and has finished any work that it had queued. */
  async settle() {
    await this.page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  }

  /** Replaces the text as one paste, which the page checks at once. */
  async enter(text) {
    await this.page.evaluate((value) => {
      const textarea = document.getElementById("text");
      textarea.focus();
      textarea.value = value;
      textarea.setSelectionRange(0, 0);
      textarea.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    }, text);
    await this.settle();
  }

  async click(id) {
    await this.page.locator(`#${id}`).click();
  }

  /** Chooses an action in the More menu. */
  async choose(id) {
    await this.click("more-button");
    await this.click(id);
  }

  async putCaret(offset) {
    await this.page.evaluate((at) => {
      const textarea = document.getElementById("text");
      textarea.focus();
      textarea.setSelectionRange(at, at);
    }, offset);
  }

  async setClipboard(changes) {
    await this.page.evaluate(
      (values) => Object.assign(globalThis.testClipboard, values),
      changes,
    );
  }
}

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(() => browser?.close());

/**
 * Runs `body` with the page open in a browser profile of its own. The test also fails if the page
 * reports an error or makes a request, unless `allowProblems` is set.
 */
function appTest(name, body, { context = {}, setUp, allowProblems = false } = {}) {
  test(name, { timeout: 6 * TIMEOUT_MS }, async () => {
    const profile = await browser.newContext({
      viewport: { width: 1200, height: 800 },
      locale: "en-GB",
      ...context,
    });
    try {
      profile.setDefaultTimeout(TIMEOUT_MS);
      await profile.addInitScript(installClipboard);
      if (setUp) await profile.addInitScript(setUp);
      const app = new App(await profile.newPage());
      await app.page.goto(APP_URL);
      await app.settle();
      await body(app, app.page);
      if (!allowProblems) assert.deepEqual(app.problems, []);
    } finally {
      await profile.close();
    }
  });
}

module.exports = { appTest };
