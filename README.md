# formguard

A small, dependency-free bot gate and store-first inquiry log for contact forms, shared by nine
Node applications I run (Express, Fastify and plain static sites). One module, copied into each app by
`sync.sh`, with `check.sh` to prove every copy still matches the source.

Why it exists: in December 2026 a wave of form spam got an Amazon SES account paused. The audit found the
same hand-written timing check living in four handlers, and nine sites that auto-replied to whatever
address a bot typed. The fix had to be written once and proven everywhere, so it became this module.

## Usage

```js
const { createFormGuard } = require('./lib/formguard');
const guard = createFormGuard({ secret: process.env.FORMGUARD_SECRET });

app.get('/contact/token', guard.tokenRoute());   // static pages fetch a token
app.post('/contact', guard.express(), handler);  // drops never reach the handler
```

Server-rendered pages call `guard.hiddenInputs()` inside the form instead of fetching a token. Static
pages include `formguard.browser.js` and call `FormGuard.arm(form, { url: '/contact' })`.

## Files

- `src/formguard.js` — server side. `createFormGuard({ secret, … })` → `token()`, `verify()`, `check(body)`,
  `express()` middleware, `tokenRoute()` (GET handler for static sites), `hiddenInputs()` (server-rendered forms).
  Token = `<millis>.<HMAC-SHA256(secret, millis)>`. Drops are logged and answered as success; a stale token
  (page open > 12 h) gets a 400 with a "please reload" message. Optional `legacy` block accepts the previous
  key scheme until a date, so cached pages keep working across a deploy.
- `src/inquiry-store.js` — append-only JSONL: `add()` before mailing, `event(id, 'mailed' | 'mail-failed')`
  after, `list({ unmailed: true })` for a replay script. For handlers without a database.
- `src/formguard.browser.js` — for static pages: `FormGuard.arm(form, { url: '/contact' })` fetches a token
  from the handler's GET route and fills the hidden `_fg` input.
- `test/test.js` — `npm test` (node:test, no dependencies).

## Rules the module enforces, and the one it cannot

1. A form mails its **owner**. It never mails the address the visitor typed unless the app's env turns an
   auto-reply on explicitly, and then only a fixed sentence — never the visitor's text.
2. Every post needs a server-issued token that is 3 s – 12 h old, an empty honeypot, at most two links.
3. Every drop is logged with its reason; nothing is mailed for a drop.
4. Store first, mail second: a handler without a database writes the enquiry to its JSONL store before
   calling the mailer, and records the outcome.
5. Per-IP rate limits stay in each handler (express-rate-limit or the app's own budget).

This is not a CAPTCHA. A bot that renders the page and runs its script gets a token like a person does; the
rate limits then bound it. If that happens, add Cloudflare Turnstile in front of the token (free).

## Secret

`FORMGUARD_SECRET` in the app's env. Apps that already have a per-app secret fall back to it
(`SESSION_SECRET`). With no secret the module makes one at boot and says so in the log: tokens then die at
each restart, and visitors holding a page rendered before the restart see the "reload" message once.

## Updating

Edit `src/`, bump `FORMGUARD_VERSION` (and the version comment in the browser file), `npm test`,
`bash sync.sh`, commit each app, deploy as that app deploys (webhook push, or the Mark-run install script).
