import { state } from './config.js';

export function esc(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

export function showError(el, msg) {
  el.textContent = '⚠ ' + msg;
  el.style.display = 'block';
}

export function toBase64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

export function toast(msg, type = 'info') {
  const container = document.getElementById('toast');
  const el = document.createElement('div');
  el.className = `toast-item ${type}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

export function updateBadge(id, ok, label) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'topbar-badge ' + (ok ? 'connected' : 'disconnected');
  el.textContent = ok ? `✓ ${label}` : `✗ ${label}`;
}

export function updateBugCount() {
  document.getElementById('total-bugs-count').textContent = state.bugs.length;
}

// Light sanitizer — strips executable tags, keeps formatting HTML
export function sanitizeHtml(html) {
  return (html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/<embed[^>]*>/gi, '');
}

// Markdown → HTML converter (TW task descriptions are markdown)
export function mdToHtml(md) {
  var emojiMap = {
    ':heavy_check_mark:': '✅', ':white_check_mark:': '✅', ':x:': '❌',
    ':warning:': '⚠️', ':information_source:': 'ℹ️', ':bulb:': '💡',
    ':fire:': '🔥', ':bug:': '🐛', ':rocket:': '🚀', ':eyes:': '👀',
    ':tada:': '🎉', ':star:': '⭐', ':thumbsup:': '👍', ':thumbsdown:': '👎'
  };
  var lines = md.split('\n');
  var out = [];
  var inList = null;

  function closeList() {
    if (inList) { out.push('</' + inList + '>'); inList = null; }
  }

  function inlineFormat(s) {
    s = s.replace(/:[a-z_]+:/g, function(m) { return emojiMap[m] || m; });
    s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;border-radius:4px;margin:4px 0">');
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--orange)">$1</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/`([^`]+)`/g, '<code style="background:var(--surface3);padding:1px 4px;border-radius:3px;font-size:0.9em">$1</code>');
    return s;
  }

  lines.forEach(function(line) {
    var t = line.trimEnd();
    var olMatch = t.match(/^(\s*)\d+\.\s+(.*)/);
    if (olMatch) {
      if (inList !== 'ol') { closeList(); out.push('<ol style="padding-left:18px;margin:4px 0">'); inList = 'ol'; }
      out.push('<li>' + inlineFormat(olMatch[2]) + '</li>');
      return;
    }
    var ulMatch = t.match(/^(\s*)[-*]\s+(.*)/);
    if (ulMatch) {
      if (inList !== 'ul') { closeList(); out.push('<ul style="padding-left:18px;margin:4px 0">'); inList = 'ul'; }
      out.push('<li>' + inlineFormat(ulMatch[2]) + '</li>');
      return;
    }
    closeList();
    var hMatch = t.match(/^(#{1,3})\s+(.*)/);
    if (hMatch) {
      var lvl = hMatch[1].length + 2;
      out.push('<h' + lvl + ' style="margin:8px 0 4px;font-size:' + (15 - lvl) + 'px">' + inlineFormat(hMatch[2]) + '</h' + lvl + '>');
      return;
    }
    if (/^---+$/.test(t)) { out.push('<hr style="border-color:var(--border2);margin:6px 0">'); return; }
    if (!t.trim()) { out.push('<div style="height:6px"></div>'); return; }
    out.push('<div>' + inlineFormat(t) + '</div>');
  });
  closeList();
  return out.join('');
}

export async function loadTwUser() {
  const { cfg } = await import('./config.js');
  if (!cfg.tw_key || !cfg.tw_domain) return;
  try {
    const { twGet } = await import('./api/teamwork.js');
    const data = await twGet('/me.json');
    const person = data.person || {};
    const firstName = person['first-name'] || person.firstName || '';
    const lastName = person['last-name'] || person.lastName || '';
    const name = (firstName + ' ' + lastName).trim();
    const avatar = person['avatar-url'] || person.avatarUrl || person.avatar || '';
    const personId = person.id || '';
    const wrap = document.getElementById('tw-user-info');
    const nameEl = document.getElementById('tw-user-name');
    const avatarEl = document.getElementById('tw-user-avatar');
    if (!wrap || !nameEl) return;
    if (name) nameEl.textContent = name;
    if (avatar && avatarEl) {
      avatarEl.src = avatar;
      avatarEl.style.display = 'block';
    }
    wrap.style.display = 'flex';

    if (!personId) return;
    state.twPersonId = personId;
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const taskEl = document.getElementById('tw-task-count');
    const timeEl = document.getElementById('tw-time-today');
    const sep1 = document.getElementById('tw-stats-sep');
    const sep2 = document.getElementById('tw-time-sep');

    // Tasks — niezależnie od czasu
    twGet('/tasks.json?responsible-party-ids=' + personId)
      .then(function(r) {
        const count = (r['todo-items'] || []).length;
        if (taskEl) {
          taskEl.textContent = count + ' zadań';
          taskEl.href = cfg.tw_domain + '/app/people/' + personId + '/tasks';
          taskEl.style.display = 'inline';
        }
        if (sep1) sep1.style.display = 'inline-block';
      }).catch(function(e) { console.warn('TW tasks error:', e.message); });

    // Czas dziś — niezależnie od zadań
    twGet('/time_entries.json?userId=' + personId + '&fromDate=' + today + '&toDate=' + today)
      .then(function(r) {
        const entries = r['time-entries'] || [];
        const totalMins = entries.reduce(function(sum, e) {
          return sum + (parseInt(e.hours || 0) * 60 + parseInt(e.minutes || 0));
        }, 0);
        const h = (totalMins / 60).toFixed(1);
        if (timeEl) {
          timeEl.textContent = h + 'H / 8H';
          timeEl.href = cfg.tw_domain + '/app/time/all';
          timeEl.style.display = 'inline';
        }
        if (sep2) sep2.style.display = 'inline-block';
      }).catch(function(e) { console.warn('TW time stat:', e.message); });
  } catch(e) { /* silent — user info is decorative */ }
}
