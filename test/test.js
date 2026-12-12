'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os'); const path = require('path'); const fs = require('fs');
const { createFormGuard, countLinks } = require('../src/formguard.js');
const { createInquiryStore } = require('../src/inquiry-store.js');

const g = createFormGuard({ secret: 'test-secret', log: () => {} });
const now = Date.now();

test('token round trip inside the window', () => {
  const t = g.token(now - 5000);
  assert.equal(g.verify(t, now).ok, true);
  assert.equal(g.check({ _fg: t, message: 'hello' }, { now }).ok, true);
});
test('too fast, stale, missing, forged', () => {
  assert.equal(g.check({ _fg: g.token(now - 1000) }, { now }).reason, 'too-fast');
  const stale = g.check({ _fg: g.token(now - 13 * 3600e3) }, { now });
  assert.equal(stale.reason, 'stale'); assert.equal(stale.status, 400); assert.equal(stale.silent, false);
  assert.equal(g.check({}, { now }).reason, 'no-token');
  assert.equal(g.check({ _fg: `${now - 5000}.forgedforgedforgedfor` }, { now }).reason, 'bad-token');
  const other = createFormGuard({ secret: 'another', log: () => {} });
  assert.equal(g.check({ _fg: other.token(now - 5000) }, { now }).reason, 'bad-token');
});
test('honeypot and links', () => {
  assert.equal(g.check({ _fg: g.token(now - 5000), website: 'x' }, { now }).reason, 'honeypot');
  assert.equal(countLinks('a http://x.y b https://z.q c HTTP://w'), 3);
  assert.equal(g.check({ _fg: g.token(now - 5000), message: 'http://a http://b http://c' }, { now }).reason, 'links');
  assert.equal(g.check({ _fg: g.token(now - 5000), message: 'http://a http://b' }, { now }).ok, true);
});
test('legacy key accepted until the date, then not', () => {
  const keyFn = (ts) => String(ts).length * 3;
  const future = createFormGuard({ secret: 's', log: () => {}, legacy: { tsField: '_ts', keyField: '_k', keyFn, until: new Date(now + 86400e3).toISOString() } });
  assert.equal(future.check({ _ts: String(now - 5000), _k: String(keyFn(now - 5000)) }, { now }).ok, true);
  assert.equal(future.check({ _ts: String(now - 5000), _k: 'nope' }, { now }).reason, 'bad-token');
  const past = createFormGuard({ secret: 's', log: () => {}, legacy: { tsField: '_ts', keyField: '_k', keyFn, until: new Date(now - 1000).toISOString() } });
  assert.equal(past.check({ _ts: String(now - 5000), _k: String(keyFn(now - 5000)) }, { now }).reason, 'no-token');
});
test('legacy single-field token (tokenFn) accepted until the date', () => {
  const tokenFn = (raw) => { const m = String(raw || '').match(new RegExp('^([0-9]+)[.]old$')); return m ? Number(m[1]) : null; };
  const lg = createFormGuard({ secret: 's', log: () => {}, legacy: { tokenFn, until: new Date(now + 86400e3).toISOString() } });
  assert.equal(lg.check({ _fg: `${now - 5000}.old` }, { now }).ok, true);
  assert.equal(lg.check({ _fg: `${now - 5000}.nope` }, { now }).reason, 'bad-token');
  assert.equal(lg.check({ _fg: lg.token(now - 5000) }, { now }).ok, true);
});
test('express middleware drops silently and logs', async () => {
  const lines = []; const gg = createFormGuard({ secret: 's', log: (l) => lines.push(l), name: 'unit' });
  const mw = gg.express();
  const res = { status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; } };
  let nexted = false;
  mw({ body: { email: 'a@b.c' }, ip: '1.2.3.4' }, res, () => { nexted = true; });
  assert.equal(nexted, false); assert.equal(res.code, 200); assert.deepEqual(res.body, { ok: true });
  assert.match(lines[0], /unit: dropped \(no-token\) ip=1.2.3.4 email=a@b.c/);
  const req2 = { body: { _fg: gg.token(Date.now() - 5000) }, ip: '1.2.3.4' };
  mw(req2, res, () => { nexted = true; });
  assert.equal(nexted, true); assert.equal(req2.formguard.ok, true);
});
test('hidden inputs carry a verifiable token', () => {
  const html = g.hiddenInputs();
  const m = html.match(/name="_fg" value="([^"]+)"/);
  assert.equal(g.verify(m[1], Number(m[1].split('.')[0]) + 5000).ok, true);
  assert.match(html, /name="website"/);
});
test('inquiry store: add, events, list, unmailed', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fg-')), 'inq.jsonl');
  const s = createInquiryStore({ file });
  const a = await s.add({ ip: '1.1.1.1', fields: { name: 'A', email: 'a@x.y', message: 'hi' } });
  const b = await s.add({ ip: '2.2.2.2', fields: { name: 'B', email: 'b@x.y', message: 'yo' } });
  await s.event(a.id, 'mailed');
  await s.event(b.id, 'mail-failed', { error: 'paused' });
  const all = await s.list(); assert.equal(all.length, 2);
  const un = await s.list({ unmailed: true }); assert.equal(un.length, 1); assert.equal(un[0].id, b.id); assert.equal(un[0].error, 'paused');
  await s.event(b.id, 'replayed'); assert.equal((await s.list({ unmailed: true })).length, 0);
});
