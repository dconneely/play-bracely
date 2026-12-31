// Draws the coloured copy of the textarea's text, the error underline and the line numbers.
//
// Only the lines in view are coloured. Without wrapping, every line has the same height, so only
// those lines are in the document at all. With wrapping, the height of a line is known only once the
// browser has laid it out, so every line is present, as plain text until it scrolls into view.
(() => {
  "use strict";

  // Longer lines are drawn in one colour, because each token is an element.
  const MAX_COLOURED_LINE = 100_000;
  // Texts with more lines are not wrapped, because each wrapped line is an element.
  const MAX_WRAPPED_LINES = 20_000;
  const MARGIN_ROWS = 4;
  const PROBE_ROWS = 50;

  function element(tag, className, text = "") {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function createEditor({ root, textarea, backdrop, gutter, tokeniseLine }) {
    const rows = element("div", "rows");
    const probe = element("div", "probe", "0\n".repeat(PROBE_ROWS - 1) + "0");
    backdrop.append(rows, probe);
    const padding = parseFloat(getComputedStyle(textarea).paddingTop);

    let text = "";
    let lines = [""];
    let starts = [0];
    let error = null;
    let wrapWanted = true;
    let wrapping = false;
    let rowHeight = 22;
    // Increases when the text or the error changes, which makes the colours of existing rows stale.
    let revision = 0;
    let frame = 0;

    /** The last index in [0, count) for which `isAtOrBefore` is true, or 0. */
    function lastIndex(count, isAtOrBefore) {
      let low = 0;
      let high = count - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (isAtOrBefore(middle)) low = middle;
        else high = middle - 1;
      }
      return low;
    }

    const lineAt = (offset) => lastIndex(lines.length, (i) => starts[i] <= offset);

    function paint(row, index) {
      const start = starts[index];
      const end = start + lines[index].length;
      const pieces = [];
      const add = (from, to, kind, bad) => {
        const value = text.slice(from, to);
        const className = `${kind} ${bad ? "error" : ""}`.trim();
        if (value) pieces.push(className ? element("span", className, value) : value);
      };
      const tokens =
        end - start > MAX_COLOURED_LINE
          ? [{ start, end, kind: "" }]
          : tokeniseLine(text, start, end);
      for (const token of tokens) {
        const kind = token.kind === "space" ? "" : token.kind;
        const from = Math.max(token.start, Math.min(token.end, error?.start ?? token.end));
        const to = Math.max(from, Math.min(token.end, error?.end ?? from));
        add(token.start, from, kind, false);
        add(from, to, kind, true);
        add(to, token.end, kind, false);
      }
      // A newline has no width, so an error on it is drawn as a space at the end of the line.
      if (error && error.start === end && error.end > end) {
        pieces.push(element("span", "error", " "));
      }
      // A zero-width space gives an empty row the height of a line.
      row.replaceChildren(...(pieces.length > 0 ? pieces : ["\u200b"]));
      row.revision = revision;
    }

    function plainRow(line) {
      return element("div", "", line || "\u200b");
    }

    /** Replaces only the rows for lines that differ, which keeps typing fast in long texts. */
    function updateWrappedRows(oldLines) {
      let head = 0;
      const shortest = Math.min(oldLines.length, lines.length);
      while (head < shortest && oldLines[head] === lines[head]) head++;
      let tail = 0;
      while (
        tail < shortest - head &&
        oldLines[oldLines.length - 1 - tail] === lines[lines.length - 1 - tail]
      ) {
        tail++;
      }
      const after = rows.children[oldLines.length - tail] ?? null;
      const stale = Array.from(rows.children).slice(head, oldLines.length - tail);
      for (const row of stale) row.remove();
      const added = document.createDocumentFragment();
      for (const line of lines.slice(head, lines.length - tail)) added.append(plainRow(line));
      rows.insertBefore(added, after);
    }

    function chooseWrapping() {
      const next = wrapWanted && lines.length <= MAX_WRAPPED_LINES;
      if (next === wrapping) return false;
      wrapping = next;
      root.classList.toggle("wrapping", wrapping);
      return true;
    }

    function rebuildRows() {
      rows.replaceChildren(...(wrapping ? lines.map(plainRow) : []));
    }

    function render() {
      cancelAnimationFrame(frame);
      frame = 0;
      const { scrollTop, scrollLeft, clientHeight } = textarea;
      const numbers = [];
      const badLine = error ? lineAt(error.start) : -1;
      const addNumber = (index, top) => {
        const number = element("span", index === badLine ? "bad" : "", String(index + 1));
        number.style.transform = `translateY(${padding + top - scrollTop}px)`;
        numbers.push(number);
      };

      if (wrapping) {
        rows.style.transform = `translateY(${-scrollTop}px)`;
        const { children } = rows;
        const first = lastIndex(lines.length, (i) => children[i].offsetTop <= scrollTop - padding);
        const visible = [];
        for (let i = first; i < lines.length; i++) {
          const top = children[i].offsetTop;
          if (top > scrollTop + clientHeight) break;
          visible.push(i);
          addNumber(i, top);
        }
        for (const i of visible) {
          if (children[i].revision !== revision) paint(children[i], i);
        }
      } else {
        const first = Math.max(0, Math.floor((scrollTop - padding) / rowHeight) - MARGIN_ROWS);
        const count = Math.ceil(clientHeight / rowHeight) + 2 * MARGIN_ROWS;
        const last = Math.min(lines.length, first + count);
        const visible = [];
        for (let i = first; i < last; i++) {
          const row = document.createElement("div");
          paint(row, i);
          visible.push(row);
          addNumber(i, i * rowHeight);
        }
        rows.replaceChildren(...visible);
        rows.style.transform = `translate(${-scrollLeft}px, ${first * rowHeight - scrollTop}px)`;
      }
      gutter.replaceChildren(...numbers);
    }

    function scheduleRender() {
      frame ||= requestAnimationFrame(render);
    }

    /** Takes the current text from the textarea. */
    function update() {
      const oldLines = lines;
      text = textarea.value;
      lines = text.split("\n");
      starts = new Array(lines.length);
      for (let i = 0, start = 0; i < lines.length; i++) {
        starts[i] = start;
        start += lines[i].length + 1;
      }
      error = null;
      revision++;
      gutter.style.setProperty("--digits", Math.max(2, String(lines.length).length));
      if (chooseWrapping()) rebuildRows();
      else if (wrapping) updateWrappedRows(oldLines);
      scheduleRender();
    }

    function setError(next) {
      if (next?.start === error?.start && next?.end === error?.end) return;
      error = next;
      revision++;
      scheduleRender();
    }

    function setWrap(wanted) {
      wrapWanted = wanted;
      if (chooseWrapping()) rebuildRows();
      render();
    }

    /** Puts the caret at the error and scrolls to it. */
    function revealError() {
      if (!error) return;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(error.start, error.start);
      const line = lineAt(error.start);
      const top = wrapping ? rows.children[line].offsetTop : line * rowHeight;
      textarea.scrollTop = top - textarea.clientHeight / 3;
      textarea.scrollLeft = 0;
      render();
      const mark = rows.querySelector(".error");
      if (mark) {
        const area = textarea.getBoundingClientRect();
        const place = mark.getClientRects()[0];
        if (place.left > area.left + textarea.clientWidth - 60) {
          textarea.scrollLeft = place.left - area.left - textarea.clientWidth / 2;
        }
        // The error can be far down a long wrapped line.
        if (place.bottom > area.top + textarea.clientHeight) {
          textarea.scrollTop += place.top - area.top - textarea.clientHeight / 3;
        }
        render();
      }
    }

    textarea.addEventListener("scroll", scheduleRender, { passive: true });
    new ResizeObserver(() => {
      // Browser zoom can change the height of a line by a fraction of a pixel.
      rowHeight = probe.getBoundingClientRect().height / PROBE_ROWS || rowHeight;
      scheduleRender();
    }).observe(textarea);

    chooseWrapping();
    rebuildRows();

    return {
      update,
      setError,
      setWrap,
      revealError,
      get lineCount() {
        return lines.length;
      },
      get wrapRefused() {
        return wrapWanted && !wrapping;
      },
    };
  }

  globalThis.BracelyEditor = { createEditor };
})();
