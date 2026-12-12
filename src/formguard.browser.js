/* formguard.browser.js — vendored from C:/Users/Mark/Repos/formguard (run sync.sh to update; v1.0.0).
 * For static sites: fetch a fresh token from the form handler and put it in the hidden _fg field, so a post
 * carries proof that this page's script ran. Server side: formguard.js tokenRoute() + express(). */
(function (global) {
  'use strict';
  function ensure(form, name) {
    var el = form.querySelector('input[name="' + name + '"]');
    if (!el) { el = document.createElement('input'); el.type = 'hidden'; el.name = name; form.appendChild(el); }
    return el;
  }
  /** arm(form, { url: '/contact' }) -> Promise<token|null>; sets form._fg (and keeps a copy on form.dataset.fg). */
  function arm(form, opts) {
    var o = opts || {};
    var url = o.url || form.getAttribute('action') || '/contact';
    var field = o.field || '_fg';
    var input = ensure(form, field);
    if (!global.fetch) return Promise.resolve(null);
    return fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var t = j && j.token ? String(j.token) : ''; input.value = t; form.setAttribute('data-fg', t); return t || null; })
      .catch(function () { return null; });
  }
  function armAll(selector, opts) {
    var forms = document.querySelectorAll(selector || 'form[action="/contact"]');
    var out = [];
    for (var i = 0; i < forms.length; i++) out.push(arm(forms[i], opts));
    return Promise.all(out);
  }
  global.FormGuard = { arm: arm, armAll: armAll, version: '1.0.0' };
})(typeof window !== 'undefined' ? window : this);
