'use strict';
/**
 * inquiry-store — store first, mail second. Vendored copy: edit C:/Users/Mark/Repos/formguard/src/inquiry-store.js
 * and run sync.sh. Append-only JSONL so a form handler without a database never loses an enquiry when mail
 * fails (an SES pause, a relay outage). One line per enquiry, then one line per event (mailed / mail-failed);
 * list() folds them. A replay script re-sends what is still unmailed.
 */
const fs = require('fs');
const path = require('path');

function createInquiryStore(opts) {
  const o = Object.assign({ file: null, maxFieldLength: 8000 }, opts || {});
  if (!o.file) throw new Error('inquiry-store: file is required');
  // The directory is created when possible; when it is not writable, add() fails and the handler logs it and
  // still mails — storing must never stop a real enquiry from reaching the owner.
  try { fs.mkdirSync(path.dirname(o.file), { recursive: true }); } catch (e) { /* reported by the first add() */ }

  const trim = (v) => String(v == null ? '' : v).slice(0, o.maxFieldLength);
  const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const append = (obj) => fs.promises.appendFile(o.file, JSON.stringify(obj) + '\n', { mode: 0o640 });

  /** add({ ip, ua, fields }) -> { id, at } ; fields = { name, email, ... } (strings only) */
  async function add(rec) {
    const fields = {};
    for (const [k, v] of Object.entries((rec && rec.fields) || {})) fields[k] = trim(v);
    const row = { id: newId(), at: new Date().toISOString(), ip: (rec && rec.ip) || null, ua: trim((rec && rec.ua) || '').slice(0, 300), fields };
    await append(row);
    return { id: row.id, at: row.at };
  }

  /** event(id, 'mailed' | 'mail-failed' | 'replayed', { error }) */
  async function event(id, type, data) {
    await append(Object.assign({ id, at: new Date().toISOString(), event: type }, data || {}));
  }

  /** list({ unmailed: true }) -> [{ id, at, ip, ua, fields, mailed, error, events }] oldest first */
  async function list(filter) {
    const f = Object.assign({ unmailed: false }, filter || {});
    let text = '';
    try { text = await fs.promises.readFile(o.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const byId = new Map();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let obj; try { obj = JSON.parse(line); } catch (e) { continue; }
      if (!obj.event) { byId.set(obj.id, Object.assign({ mailed: false, error: null, events: [] }, obj)); continue; }
      const rec = byId.get(obj.id); if (!rec) continue;
      rec.events.push(obj);
      if (obj.event === 'mailed' || obj.event === 'replayed') { rec.mailed = true; rec.error = null; }
      if (obj.event === 'mail-failed') rec.error = obj.error || 'failed';
    }
    const all = [...byId.values()];
    return f.unmailed ? all.filter((r) => !r.mailed) : all;
  }

  return { add, event, list, file: o.file };
}

module.exports = { createInquiryStore };
