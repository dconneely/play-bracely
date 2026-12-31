// Connects the toolbar, status line and preferences to the editor. The text itself is never stored.
(() => {
  "use strict";

  const { JsonError, parse, print, pathAt, redact, unescape, tokeniseLine } =
    globalThis.BracelyJson;
  const { readToken, describeTimes } = globalThis.BracelyToken;

  // While typing, an error waits this long, so that a half-typed value is not reported.
  const ERROR_DELAY_MS = 600;
  // Longer texts are checked only after typing pauses.
  const LONG_TEXT = 500_000;
  // The browser's own undo history is kept up to this length. Beyond it, that insertion is slow.
  const MAX_NATIVE_INSERT = 200_000;
  const PREFERENCES_KEY = "bracely.preferences";

  const EXAMPLE = `{"order":"A-1042","placed":"2026-03-14T09:26:53Z","customer":{"name":"Ada Example","id":9007199254740993},"items":[{"sku":"TEA-01","name":"Assam tea","quantity":2,"price":4.50},{"sku":"MUG-07","name":"Blue mug","quantity":1,"price":12.00}],"gift":false,"note":null}`;

  const $ = (id) => document.getElementById(id);
  const textarea = $("text");
  const editor = globalThis.BracelyEditor.createEditor({
    root: $("editor"),
    textarea,
    backdrop: $("backdrop"),
    gutter: $("gutter"),
    tokeniseLine,
  });

  let error = null;
  // The parsed text, or null while the text is invalid or not yet checked.
  let root = null;
  // The warning for a decoded token, and the layouts of its JSON for which the warning is shown.
  let caution = { message: "", texts: new Set() };
  let checkTimer = 0;
  let undoText = null;
  // The last result, so that Sort keys can keep its style.
  let lastResult = { text: null, minimised: false };

  // Preferences

  const preferences = { indent: "2", wrap: true, autocopy: true, theme: null };

  function loadPreferences() {
    try {
      const stored = JSON.parse(localStorage.getItem(PREFERENCES_KEY)) ?? {};
      if (["2", "4", "tab"].includes(stored.indent)) preferences.indent = stored.indent;
      if (typeof stored.wrap === "boolean") preferences.wrap = stored.wrap;
      if (typeof stored.autocopy === "boolean") preferences.autocopy = stored.autocopy;
      if (["light", "dark"].includes(stored.theme)) preferences.theme = stored.theme;
    } catch {
      // Storage can be blocked or damaged. The defaults apply.
    }
  }

  function savePreferences() {
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // The preference still applies until the page closes.
    }
  }

  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => (preferences.theme ? preferences.theme === "dark" : systemDark.matches);

  function applyTheme() {
    if (preferences.theme) document.documentElement.dataset.theme = preferences.theme;
    $("theme-label").textContent = isDark() ? "Light theme" : "Dark theme";
  }

  // Status line

  function notify(message, previousText = null) {
    $("notice").textContent = message;
    undoText = previousText;
    $("undo").hidden = previousText === null;
  }

  const plural = (count, noun) =>
    `${count.toLocaleString("en-GB")} ${noun}${count === 1 ? "" : "s"}`;

  function showMeasure() {
    const bytes = new TextEncoder().encode(textarea.value).length;
    const size =
      bytes < 1024
        ? plural(bytes, "byte")
        : bytes < 1024 * 1024
          ? `${(bytes / 1024).toFixed(1)} KB`
          : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    const wrap = editor.wrapRefused ? ", too long to wrap" : "";
    $("measure").textContent = textarea.value
      ? `${plural(editor.lineCount, "line")}, ${size}${wrap}`
      : "";
  }

  function showVerdict(state, message = "") {
    document.body.dataset.state = state;
    $("verdict").textContent = message;
    $("locate").hidden = state !== "invalid";
    if (state === "invalid") {
      $("locate").textContent = `Go to line ${error.line}, column ${error.column}`;
    }
    textarea.setAttribute("aria-invalid", String(state === "invalid"));
    offerAction(null);
    $("caution").textContent = "";
  }

  /** Shows the one action that the text calls for, by the id of its button in the More menu. */
  function offerAction(id, label = "") {
    $("offer").hidden = id === null;
    $("offer").textContent = label;
    $("offer").dataset.action = id ?? "";
  }

  function showPath() {
    const path = root ? pathAt(root, textarea.value, textarea.selectionStart) : "$";
    $("path").hidden = path === "$";
    $("path").textContent = path;
    $("path").title = `Copy ${path}`;
  }

  // Validation

  /** Parses `value` into `root` and returns the error, or null if there is none. */
  function examine(value) {
    root = null;
    try {
      root = parse(value);
      return null;
    } catch (failure) {
      if (failure instanceof JsonError) return failure;
      throw failure;
    }
  }

  function showResult(result) {
    const { value } = textarea;
    // Neither is an error to be corrected, although only a quoted string is valid JSON.
    const isToken = readToken(value) !== null;
    const isEscaped = unescape(value) !== null;
    error = isToken || isEscaped ? null : result;
    editor.setError(error);
    if (value.trim() === "") {
      showVerdict(value ? "pending" : "empty");
    } else if (isToken) {
      showVerdict("pending", "JSON Web Token");
      offerAction("decode", "Decode");
    } else if (isEscaped) {
      showVerdict(root ? "valid" : "pending", root ? "This string contains JSON" : "Escaped JSON");
      offerAction("unescape", "Unescape");
    } else if (error) {
      showVerdict("invalid", error.message);
    } else if (caution.texts.has(value)) {
      // Not shown as valid, which could be taken to mean that the token is genuine.
      showVerdict("pending", "Decoded token");
      $("caution").textContent = caution.message;
    } else {
      showVerdict("valid", "Valid JSON");
    }
    showPath();
  }

  function check() {
    clearTimeout(checkTimer);
    const { value } = textarea;
    root = null;
    showResult(value.trim() === "" ? null : examine(value));
  }

  /** Reports a fixed error at once, but gives a new one time to be typed away. */
  function checkWhileTyping() {
    clearTimeout(checkTimer);
    root = null;
    const { value } = textarea;
    if (value.trim() === "") {
      showResult(null);
      return;
    }
    const wasInvalid = document.body.dataset.state === "invalid";
    const result = value.length > LONG_TEXT ? undefined : examine(value);
    if (result === null || (result && wasInvalid)) {
      showResult(result);
      return;
    }
    error = null;
    showVerdict("pending");
    showPath();
    checkTimer = setTimeout(check, ERROR_DELAY_MS);
  }

  textarea.addEventListener("input", (event) => {
    editor.update();
    notify("");
    showMeasure();
    if (event.inputType === "insertFromPaste" || event.inputType === "insertFromDrop") check();
    else checkWhileTyping();
  });

  /** Replaces the whole text, keeping the browser's undo history where that is fast enough. */
  function setText(value) {
    if (value !== textarea.value) {
      let inserted = false;
      if (Math.max(value.length, textarea.value.length) <= MAX_NATIVE_INSERT) {
        textarea.focus({ preventScroll: true });
        textarea.select();
        // Deprecated, but nothing else adds a scripted change to the undo history.
        inserted = value
          ? document.execCommand("insertText", false, value)
          : document.execCommand("delete");
      }
      if (!inserted) textarea.value = value;
      editor.update();
    }
    textarea.setSelectionRange(0, 0);
    textarea.scrollTo(0, 0);
    showMeasure();
    check();
  }

  // Clipboard

  async function writeClipboard(value) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }

  async function copy(value, message) {
    if (!textarea.value) {
      notify("There is nothing to copy.");
      return;
    }
    const copied = await writeClipboard(value);
    notify(copied ? message : "The browser blocked copying.");
  }

  async function pasteText() {
    let value;
    try {
      value = await navigator.clipboard.readText();
    } catch {
      textarea.focus();
      notify("The browser blocked reading the clipboard. Paste with the keyboard instead.");
      return;
    }
    if (value) await replaceInput(value, "Pasted.");
    else notify("The clipboard has no text.");
  }

  /** Puts new input in the editor and offers to bring back what it replaced. */
  async function replaceInput(value, message) {
    const previous = textarea.value;
    await announceWork(value.length);
    setText(value);
    endWork();
    notify(message, previous || null);
  }

  // Tools

  /** Shows that work is under way before a long text stops the page from responding. */
  async function announceWork(length) {
    if (length <= LONG_TEXT) return;
    document.body.classList.add("busy");
    notify("Working...");
    // The second frame starts only after the first one has been drawn.
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  const endWork = () => document.body.classList.remove("busy");

  const indentText = () => (preferences.indent === "tab" ? "\t" : " ".repeat(preferences.indent));

  /**
   * Replaces the text with `produce(text)`, unless that throws or returns null. With `copies`, the
   * result also goes to the clipboard if the preference is on.
   */
  async function transform(done, produce, copies = false) {
    if (document.body.classList.contains("busy")) return;
    await announceWork(textarea.value.length);
    try {
      await transformNow(done, produce, copies);
    } finally {
      endWork();
    }
  }

  async function transformNow(done, produce, copies) {
    const previous = textarea.value;
    if (previous.trim() === "") {
      notify("Add some JSON first.");
      textarea.focus();
      return;
    }
    let result;
    try {
      result = produce(previous);
    } catch (failure) {
      if (failure instanceof JsonError) {
        check();
        notify("");
        editor.revealError();
      } else {
        notify(`${failure.message}. Nothing was changed.`);
      }
      return;
    }
    if (result === null) {
      notify("");
      return;
    }
    if (caution.texts.has(previous)) caution.texts.add(result);
    setText(result);
    const undoable = result === previous ? null : previous;
    notify(`${done}.`, undoable);
    if (!copies || !preferences.autocopy) return;
    const copied = await writeClipboard(result);
    // The text can have changed while the browser asked for permission.
    if (textarea.value !== result) return;
    notify(copied ? `${done} and copied.` : `${done}. The browser blocked copying.`, undoable);
  }

  function layOut(done, minimised, sortKeys) {
    const produce = (text) => {
      const result = print(text, { indent: minimised ? "" : indentText(), sortKeys });
      lastResult = { text: result, minimised };
      return result;
    };
    return transform(done, produce, true);
  }

  const format = () => layOut("Formatted", false, false);
  const minimise = () => layOut("Minimised", true, false);
  const sortKeys = () =>
    layOut("Sorted", lastResult.minimised && lastResult.text === textarea.value, true);

  function decodeToken(text) {
    const token = readToken(text);
    if (!token) return null;
    const result = print(token.json, { indent: indentText() });
    const message = `${describeTimes(token.claims)} Signature not checked.`;
    caution = { message, texts: new Set([result]) };
    return result;
  }

  /** Sort keys keeps the style of a redacted result, which has the layout of the original. */
  function redactValues(text) {
    const result = redact(text);
    if (lastResult.text === text) lastResult.text = result;
    return result;
  }

  // Files

  async function openFile(file) {
    if (!file) return;
    try {
      const bytes = await file.arrayBuffer();
      const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      await replaceInput(value, `Opened ${file.name}.`);
    } catch (failure) {
      const reason = failure instanceof TypeError ? "it is not UTF-8 text" : "it cannot be read";
      notify(`${file.name} was not opened, because ${reason}.`);
    }
  }

  const hasFiles = (event) => event.dataTransfer?.types.includes("Files");
  const showDropping = (dropping) => $("editor").classList.toggle("dropping", dropping);

  // On the whole document, because a file dropped elsewhere would replace the page.
  document.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    showDropping(true);
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) showDropping(false);
  });
  document.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    showDropping(false);
    openFile(event.dataTransfer.files[0]);
  });

  // Controls

  const actions = {
    format,
    minimise,
    sort: sortKeys,
    paste: pasteText,
    "welcome-paste": pasteText,
    copy: () => copy(textarea.value, "Copied."),
    "copy-string": () => copy(JSON.stringify(textarea.value), "Copied as a string."),
    path: () => copy($("path").textContent, "Path copied."),
    redact: () =>
      transform("Values replaced. Check that the key names are safe to share", redactValues),
    unescape: () => transform("Unescaped", unescape),
    decode: () => transform("Decoded", decodeToken),
    offer: () => actions[$("offer").dataset.action]?.(),
    open: () => $("file").click(),
    clear: () => {
      if (textarea.value) replaceInput("", "Cleared.");
      textarea.focus();
    },
    sample: () => replaceInput(EXAMPLE, "Example added. Select Format to lay it out."),
    locate: () => editor.revealError(),
    undo: () => {
      setText(undoText);
      notify("Undone.");
    },
    theme: () => {
      preferences.theme = isDark() ? "light" : "dark";
      applyTheme();
      savePreferences();
    },
  };
  for (const [id, action] of Object.entries(actions)) $(id).addEventListener("click", action);

  $("file").addEventListener("change", (event) => {
    openFile(event.target.files[0]);
    // Lets the same file be opened again.
    event.target.value = "";
  });

  document.addEventListener("selectionchange", () => {
    if (document.activeElement === textarea) showPath();
  });

  function placeMenu() {
    const { left, bottom } = $("more-button").getBoundingClientRect();
    const furthest = document.documentElement.clientWidth - 308;
    $("more").style.left = `${Math.max(8, Math.min(left, furthest))}px`;
    $("more").style.top = `${bottom + 6}px`;
  }

  $("more").addEventListener("beforetoggle", (event) => {
    if (event.newState !== "open") return;
    $("unescape").disabled = unescape(textarea.value) === null;
    $("decode").disabled = readToken(textarea.value) === null;
    placeMenu();
  });
  window.addEventListener("resize", placeMenu);

  const shortcuts = { f: "format", m: "minimise", s: "sort" };
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  for (const [key, id] of Object.entries(shortcuts)) {
    $(id).title = `${isMac ? "Option" : "Alt"}+Shift+${key.toUpperCase()}`;
    $(id).setAttribute("aria-keyshortcuts", `Alt+Shift+${key.toUpperCase()}`);
  }
  if (isMac) {
    for (const kbd of $("shortcuts").querySelectorAll("kbd:first-child"))
      kbd.textContent = "Option";
  }
  document.addEventListener("keydown", (event) => {
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return;
    // On macOS, Option changes the character, so the physical key is used instead.
    const key = /^[a-z]$/i.test(event.key) ? event.key : event.code.replace(/^Key/, "");
    const id = shortcuts[key.toLowerCase()];
    if (!id) return;
    event.preventDefault();
    if (!event.repeat) actions[id]();
  });

  // Start

  loadPreferences();
  applyTheme();
  systemDark.addEventListener("change", applyTheme);
  $("indent").value = preferences.indent;
  $("indent").addEventListener("change", (event) => {
    preferences.indent = event.target.value;
    savePreferences();
  });
  for (const id of ["wrap", "autocopy"]) {
    $(id).checked = preferences[id];
    $(id).addEventListener("change", (event) => {
      preferences[id] = event.target.checked;
      savePreferences();
      if (id === "wrap") {
        editor.setWrap(preferences.wrap);
        showMeasure();
      }
    });
  }
  editor.setWrap(preferences.wrap);
  // A browser can restore the text when the page is reloaded.
  editor.update();
  showMeasure();
  check();
})();
