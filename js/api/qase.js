import { cfg } from '../config.js';
import { updateBadge } from '../utils.js';

export async function qaseFetch(method, path, body, attempt) {
  attempt = attempt || 1;
  var url = 'https://api.qase.io/v1' + path;
  var proxy = '/.netlify/functions/proxy?url=' + encodeURIComponent(url);
  var ctrl = new AbortController();
  var timer = setTimeout(function() { ctrl.abort(); }, 12000);
  try {
    var opts = {
      method: method,
      signal: ctrl.signal,
      headers: { 'Token': cfg.qase_key, 'Content-Type': 'application/json' }
    };
    if (body) opts.body = JSON.stringify(body);
    var res = await fetch(proxy, opts);
    clearTimeout(timer);
    if ((res.status === 429 || res.status >= 502) && attempt < 3) {
      var wait = attempt * 1200;
      await new Promise(function(r) { setTimeout(r, wait); });
      return qaseFetch(method, path, body, attempt + 1);
    }
    var data = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error(data.message || ('Qase ' + res.status));
    updateBadge('qase-badge', true, 'QASE');
    return data;
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') {
      if (attempt < 3) {
        await new Promise(function(r) { setTimeout(r, attempt * 800); });
        return qaseFetch(method, path, body, attempt + 1);
      }
      updateBadge('qase-badge', false, 'QASE');
      throw new Error('Qase timeout po ' + attempt + ' próbach');
    }
    if (attempt < 3 && e.message !== 'Failed to fetch') {
      await new Promise(function(r) { setTimeout(r, attempt * 800); });
      return qaseFetch(method, path, body, attempt + 1);
    }
    updateBadge('qase-badge', false, 'QASE');
    throw e;
  }
}

export async function qaseGet(path) { return qaseFetch('GET', path, null, 1); }
export async function qasePost(path, body) { return qaseFetch('POST', path, body, 1); }
export async function qasePatch(path, body) { return qaseFetch('PATCH', path, body, 1); }
export async function qaseDelete(path) { return qaseFetch('DELETE', path, null, 1); }

export async function qaseUploadAttachment(projectCode, file) {
  const url = `https://api.qase.io/v1/attachment/${projectCode}`;
  const proxy = '/.netlify/functions/proxy?url=' + encodeURIComponent(url);
  const form = new FormData();
  form.append('file', file, file.name || 'screenshot.png');
  const ctrl = new AbortController();
  const timer = setTimeout(function() { ctrl.abort(); }, 30000);
  try {
    const res = await fetch(proxy, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Token': cfg.qase_key },
      body: form
    });
    clearTimeout(timer);
    const data = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error('Qase upload ' + res.status + ': ' + (data.message || ''));
    // result is array of { hash, url, ... }
    return (data.result || []).map(function(a) { return a.hash; }).filter(Boolean);
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout uploading to Qase');
    throw e;
  }
}
