// Reads JSON Web Tokens. It never checks a signature, so nothing here shows that a token is genuine.
// No DOM access, so that it can be tested in Node.
(() => {
  "use strict";

  const { validate } = globalThis.BracelyJson;

  // Three base64url parts, optionally in quotes or after "Bearer", as copied from a request.
  const TOKEN = /^\s*"?(?:authorization:\s*)?(?:bearer\s+)?([\w-]+)\.([\w-]+)\.([\w-]*)"?\s*$/i;

  const UNITS = [
    ["year", 31_557_600],
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];

  /** Decodes a part that holds a JSON object to its exact text and its value, or returns null. */
  function decodePart(part) {
    try {
      const binary = atob(part.replaceAll("-", "+").replaceAll("_", "/"));
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!text.trimStart().startsWith("{") || validate(text)) return null;
      return { text, value: JSON.parse(text) };
    } catch {
      return null;
    }
  }

  /**
   * Returns `{json, claims}` if `text` is a JSON Web Token, and null otherwise. `json` holds the
   * header and payload with their literals unchanged.
   */
  function readToken(text) {
    const match = TOKEN.exec(text);
    if (!match) return null;
    const header = decodePart(match[1]);
    if (typeof header?.value.alg !== "string") return null;
    const payload = decodePart(match[2]);
    if (!payload) return null;
    const json = `{"header":${header.text},"payload":${payload.text}}`;
    return validate(json) ? null : { json, claims: payload.value };
  }

  function relativeTime(seconds) {
    const size = Math.abs(seconds);
    const [unit, length] = UNITS.find(([, each]) => size >= each) ?? UNITS.at(-1);
    const count = Math.trunc(size / length);
    const format = new Intl.RelativeTimeFormat("en-GB", { numeric: "always" });
    return format.format(seconds > 0 ? count : -count, unit);
  }

  /** Describes when the token applies. `now` is in seconds, as the claims are. */
  function describeTimes({ exp, nbf }, now = Date.now() / 1000) {
    if (exp !== undefined && !Number.isFinite(exp)) return "The expiry time is not a number.";
    if (exp <= now) return `Expired ${relativeTime(exp - now)}.`;
    if (Number.isFinite(nbf) && nbf > now) return `Starts ${relativeTime(nbf - now)}.`;
    return exp === undefined ? "No expiry time." : `Expires ${relativeTime(exp - now)}.`;
  }

  globalThis.BracelyToken = { readToken, describeTimes };
})();
