import { cfg } from '../config.js';

export async function twGetBot(path, _attempt) {
  _attempt = _attempt || 0;
  var MAX_RETRIES = 5;
  var RETRY_DELAY = 5000;
  const key = cfg.tw_bot_key || cfg.tw_key;
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = base + path;
  const proxy = '/.netlify/functions/proxy?url=' + encodeURIComponent(url);
  const auth = 'Basic ' + btoa(key + ':X');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(proxy, {
      signal: ctrl.signal,
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
    });
    clearTimeout(timer);
    // Retry on rate limit or server error
    if ((res.status === 429 || res.status >= 500) && _attempt < MAX_RETRIES) {
      await new Promise(r => setTimeout(r, RETRY_DELAY));
      return twGetBot(path, _attempt + 1);
    }
    if (!res.ok) throw new Error(`TW ${res.status}`);
    return res.json();
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') {
      if (_attempt < MAX_RETRIES) {
        await new Promise(r => setTimeout(r, RETRY_DELAY));
        return twGetBot(path, _attempt + 1);
      }
      throw new Error('Timeout — sprawdź klucz API i domenę');
    }
    // Retry only on network-level errors (not TW API errors like 401/403/404)
    if (_attempt < MAX_RETRIES && !e.message.startsWith('TW ')) {
      await new Promise(r => setTimeout(r, RETRY_DELAY));
      return twGetBot(path, _attempt + 1);
    }
    throw e;
  }
}

export async function twGet(path) {
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = `${base}${path}`;
  const proxy = `/.netlify/functions/proxy?url=${encodeURIComponent(url)}`;
  const auth = 'Basic ' + btoa(cfg.tw_key + ':X');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(proxy, {
      signal: ctrl.signal,
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`TW ${res.status}`);
    return res.json();
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout — sprawdź klucz API i domenę');
    throw e;
  }
}

export async function twPost(path, body) {
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = base + path;
  const proxy = '/.netlify/functions/proxy?url=' + encodeURIComponent(url);
  const auth = 'Basic ' + btoa(cfg.tw_key + ':X');
  const ctrl = new AbortController();
  const timer = setTimeout(function() { ctrl.abort(); }, 15000);
  try {
    const res = await fetch(proxy, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
    });
    clearTimeout(timer);
    const data = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error('TW ' + res.status + ': ' + (data.message || JSON.stringify(data)));
    return data;
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout Teamwork');
    throw e;
  }
}

// Upload file to TW pending files, returns pendingFileRef string
export async function twUploadPendingFile(file) {
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = `${base}/pendingfiles.json`;
  const proxy = `/.netlify/functions/proxy?url=${encodeURIComponent(url)}`;
  const auth = 'Basic ' + btoa(cfg.tw_key + ':X');
  const form = new FormData();
  form.append('file', file, file.name || 'screenshot.png');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(proxy, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Authorization': auth },
      body: form
    });
    clearTimeout(timer);
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch(e) {}
    if (!res.ok) throw new Error('TW pending upload ' + res.status + ': ' + (data.message || text.substring(0, 200)));
    return data.pendingFileRef || null;
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout uploading file to TW');
    throw e;
  }
}

// PUT / DELETE request to TW
export async function twPutJson(path, body, method) {
  method = method || 'PUT';
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = base + path;
  const proxy = '/.netlify/functions/proxy?url=' + encodeURIComponent(url);
  const auth = 'Basic ' + btoa(cfg.tw_key + ':X');
  const ctrl = new AbortController();
  const timer = setTimeout(function() { ctrl.abort(); }, 15000);
  try {
    const fetchOpts = {
      method: method,
      signal: ctrl.signal,
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' }
    };
    if (body) fetchOpts.body = JSON.stringify(body);
    const res = await fetch(proxy, fetchOpts);
    clearTimeout(timer);
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch(e) {}
    if (!res.ok) {
      var msg = data.message || (data.content && data.content.message) || text.substring(0, 200);
      throw new Error('TW ' + res.status + ': ' + msg);
    }
    return data;
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout Teamwork');
    throw e;
  }
}

// Upload file as inline image to TW, returns S3 location URL
export async function twUploadInlineImage(file) {
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = `${base}/inlineImages/upload.json`;
  const proxy = `/.netlify/functions/proxy?url=${encodeURIComponent(url)}`;
  const auth = 'Basic ' + btoa(cfg.tw_key + ':X');
  const form = new FormData();
  form.append('file', file, file.name || 'screenshot.png');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(proxy, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Authorization': auth },
      body: form
    });
    clearTimeout(timer);
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch(e) {}
    if (!res.ok) throw new Error('TW inline image upload ' + res.status + ': ' + (data.message || text.substring(0, 200)));
    if (!data.location) throw new Error('Brak location w odpowiedzi: ' + text.substring(0, 200));
    return data.location;
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout uploading inline image to TW');
    throw e;
  }
}

export async function twPostJson(path, body, method) {
  method = method || 'POST';
  const base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  const url = base + path;
  const proxy = '/.netlify/functions/proxy?url=' + encodeURIComponent(url);
  const auth = 'Basic ' + btoa(cfg.tw_key + ':X');
  const ctrl = new AbortController();
  const timer = setTimeout(function() { ctrl.abort(); }, 15000);
  try {
    const res = await fetch(proxy, {
      method: method,
      signal: ctrl.signal,
      headers: { 'Authorization': auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    clearTimeout(timer);
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch(e) {}
    if (!res.ok) {
      var msg = data.message || (data.content && data.content.message) || text.substring(0, 200);
      throw new Error('TW ' + res.status + ': ' + msg);
    }
    return data;
  } catch(e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new Error('Timeout Teamwork');
    throw e;
  }
}
