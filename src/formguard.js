'use strict';
/**
 * formguard — one bot gate for every contact form we run (pb-digital-dev). Vendored copy: do not edit here,
 * edit C:/Users/Mark/Repos/formguard/src/formguard.js and run sync.sh. FORMGUARD_VERSION below is the check.
 *
 * How it works: the server hands the page a token = `<millis>.<hmac(secret, millis)>` (rendered into a hidden
 * field, or fetched by the page's script from a GET route). A post is accepted only when the token verifies,
 * is between minAgeMs and maxAgeMs old, the honeypot field is empty and the text carries at most maxLinks
 * links. Everything else is DROPPED: logged with its reason and answered as if it had succeeded, so a bot
 * learns nothing. The one visible refusal is a stale token (a page left open for hours) — the visitor is
 * told to reload, because their message is real.
 *
 * A token cannot be produced without the secret, so a script that never loaded the page cannot post; one
 * that does load the page is bound to the per-IP rate limit each handler keeps. This is a gate against
 * scripted abuse, not a CAPTCHA — Cloudflare Turnstile is the next step if a bot starts rendering pages.
 *
 * The mail rule that goes with it (the Dec 2026 SES incident): a form may mail its OWNER; it never mails
 * the address the visitor typed unless the app's env explicitly turns an auto-reply on, and then only a
 * fixed sentence, never the visitor's own text.
 */
const crypto = require('crypto');

const FORMGUARD_VERSION = '1.0.0';
const STALE_MESSAGE = 'This page has been open a long time. Please reload it and send again.';

function countLinks(text) {
  return (String(text == null ? '' : text).match(new RegExp('https?://', 'gi')) || []).length;
}

function createFormGuard(opts) {
  const o = Object.assign({
    secret: '',                 // FORMGUARD_SECRET (or an existing per-app secret); random per boot when empty
    minAgeMs: 3000,             // nobody fills name, email and a message in under three seconds
    maxAgeMs: 12 * 60 * 60 * 1000,
    maxLinks: 2,
    field: '_fg',               // the token field
    honeypot: 'website',        // the hidden field only a bot fills
    textFields: ['message'],    // where links are counted
    emailField: 'email',        // only used in the log line
    name: 'formguard',          // log prefix
    log: (line) => console.log(line),
    legacy: null,               // { tsField, keyField, keyFn, until } — accept the previous key scheme until a date
  }, opts || {});
  if (!o.secret) {
    o.secret = crypto.randomBytes(32).toString('hex');
    o.log(`${o.name}: no secret configured — tokens only live until the next restart (set FORMGUARD_SECRET)`);
  }

  const sign = (millis) => crypto.createHmac('sha256', String(o.secret)).update(String(millis)).digest('base64url').slice(0, 22);
  const safeEqual = (a, b) => {
    const x = Buffer.from(String(a)), y = Buffer.from(String(b));
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };

  function token(now) {
    const t = Number.isFinite(now) ? now : Date.now();
    return `${t}.${sign(t)}`;
  }

  /** verify(tokenString) -> { ok, reason, age } ; reasons: no-token | bad-token | too-fast | stale */
  function verify(tok, now) {
    const at = Number.isFinite(now) ? now : Date.now();
    const s = String(tok == null ? '' : tok);
    if (!s) return { ok: false, reason: 'no-token' };
    const dot = s.indexOf('.');
    const millis = Number(s.slice(0, dot));
    if (dot < 1 || !Number.isFinite(millis) || !safeEqual(s.slice(dot + 1), sign(millis))) return { ok: false, reason: 'bad-token' };
    const age = at - millis;
    if (age < o.minAgeMs) return { ok: false, reason: 'too-fast', age };
    if (age > o.maxAgeMs) return { ok: false, reason: 'stale', age };
    return { ok: true, age };
  }

  // Previous schemes, accepted until `legacy.until` so pages cached before a deploy keep working:
  //   { tsField, keyField, keyFn }  — a stamp field plus a key the old page script derived from it
  //   { tokenFn }                   — a single old-format token in the main field; tokenFn(raw) -> millis or null
  function verifyLegacy(body, at) {
    const L = o.legacy;
    if (!L || !(new Date(L.until).getTime() > at)) return null;
    let ts;
    if (L.tokenFn) {
      ts = L.tokenFn(body[o.field]);
      if (!ts) return null;
    } else {
      ts = Number(body[L.tsField || '_ts']) || 0;
      const key = String(body[L.keyField || '_k'] == null ? '' : body[L.keyField || '_k']);
      if (!ts || !key) return null;
      if (!safeEqual(key, String(L.keyFn(ts)))) return { ok: false, reason: 'bad-token' };
    }
    const age = at - ts;
    if (age < o.minAgeMs) return { ok: false, reason: 'too-fast', age };
    if (age > o.maxAgeMs) return { ok: false, reason: 'stale', age };
    return { ok: true, age, legacy: true };
  }

  /**
   * check(body) -> { ok: true, age } or { ok: false, reason, status, message, silent }
   * silent = answer as success (bot); otherwise show `message` with `status` (only the stale case).
   */
  function check(body, extra) {
    const b = body || {};
    const at = extra && Number.isFinite(extra.now) ? extra.now : Date.now();
    const fail = (reason, age) => reason === 'stale'
      ? { ok: false, reason, age, status: 400, message: STALE_MESSAGE, silent: false }
      : { ok: false, reason, age, status: 200, silent: true };
    if (String(b[o.honeypot] == null ? '' : b[o.honeypot]).trim()) return fail('honeypot');
    let v = b[o.field] != null && b[o.field] !== '' ? verify(b[o.field], at) : { ok: false, reason: 'no-token' };
    if (!v.ok && (v.reason === 'no-token' || v.reason === 'bad-token')) v = verifyLegacy(b, at) || v;
    if (!v.ok) return fail(v.reason, v.age);
    let links = 0;
    for (const f of o.textFields) links += countLinks(b[f]);
    if (links > o.maxLinks) return fail('links', v.age);
    return { ok: true, age: v.age, legacy: !!v.legacy };
  }

  function describe(req, result) {
    const b = (req && req.body) || {};
    const email = String(b[o.emailField] == null ? '' : b[o.emailField]).trim().slice(0, 120) || '-';
    const ip = (req && (req.ip || (req.socket && req.socket.remoteAddress))) || '-';
    return `${o.name}: dropped (${result.reason}) ip=${ip} email=${email}`;
  }

  /** Express/Connect middleware: drops answer {ok:true} (or 400 + message when stale); good posts continue. */
  function express(mw) {
    const m = Object.assign({ respond: null }, mw || {});
    return (req, res, next) => {
      const r = check(req.body);
      if (r.ok) { req.formguard = r; return next(); }
      o.log(describe(req, r));
      if (m.respond) return m.respond(req, res, r);
      if (r.silent) return res.status(200).json({ ok: true });
      return res.status(r.status).json({ ok: false, error: r.message });
    };
  }

  /** Express GET handler that hands the page's script a fresh token (static sites). Browsers that are not
   *  asking for JSON (someone typing the URL) are sent to `fallback` instead of seeing the token. */
  function tokenRoute(opts2) {
    const t = Object.assign({ fallback: '/' }, opts2 || {});
    return (req, res) => {
      const accept = String((req.get && req.get('accept')) || '');
      if (!accept.includes('application/json')) return res.redirect(302, t.fallback);
      res.set('Cache-Control', 'no-store');
      res.json({ token: token() });
    };
  }

  /** The hidden inputs for a server-rendered form (token + honeypot). Escape-safe: the token is [0-9A-Za-z._-]. */
  function hiddenInputs() {
    return `<input type="hidden" name="${o.field}" value="${token()}">` +
      `<div style="position:absolute;left:-9999px;top:-9999px;height:0;overflow:hidden" aria-hidden="true">` +
      `<label>Website<input type="text" name="${o.honeypot}" tabindex="-1" autocomplete="off"></label></div>`;
  }

  return { token, verify, check, express, tokenRoute, hiddenInputs, describe, countLinks, options: o, STALE_MESSAGE, version: FORMGUARD_VERSION };
}

module.exports = { createFormGuard, countLinks, FORMGUARD_VERSION, STALE_MESSAGE };
