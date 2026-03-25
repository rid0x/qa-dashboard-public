import { cfg, state } from '../config.js';
import { getCommentNotifyIds, getCommentPrivateState, buildCommentHtmlBody, clearCommentState } from './monitoring.js';
import { githubSaveEnvLinks } from '../api/github.js';
import { ENV_LINKS } from '../envlinks.js';
import { qaseGet, qasePatch, qasePost, qaseDelete } from '../api/qase.js';
import { twGet, twPostJson, twPutJson, twUploadInlineImage } from '../api/teamwork.js';
import { ls, saveBugs, saveTestRuns, saveSessionTCs } from '../storage.js';
import { esc, toast, mdToHtml, sanitizeHtml } from '../utils.js';

function _happyEmptyHtml(msg) {
  return '<div class="qa-happy-empty">'
    + '<span class="qa-star s1">✦</span><span class="qa-star s2">✦</span>'
    + '<span class="qa-star s3">★</span><span class="qa-star s4">✦</span><span class="qa-star s5">✦</span>'
    + '<div class="qa-happy-char">ヽ(^o^)ノ</div>'
    + '<div class="qa-happy-title">Czysto!</div>'
    + '<div class="qa-happy-sub">' + msg + '</div>'
    + '</div>';
}

export function renderSessionTask() {
  const t = state.currentTask;
  const p = state.currentProject;
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }
  const qaseCode = p ? state.mappings[p.id] : null;
  document.getElementById('session-task-card').innerHTML = `
    <div class="stc-circles"><div class="stc-circle"></div><div class="stc-circle stc-circle--b"></div><div class="stc-circle stc-circle--r"></div><div class="stc-circle stc-circle--v2"></div><div class="stc-circle stc-circle--b2"></div><div class="stc-circle stc-circle--r2"></div></div>
    <div class="session-task-title">${esc(t.content)}</div>
    <div class="session-task-meta" style="margin-top:8px">
      <span class="meta-badge">${esc(p?.name || '')}</span>
      <a class="meta-badge tw" href="${cfg.tw_domain}/tasks/${t.id}" target="_blank" rel="noopener" style="text-decoration:none">TW #${t.id}</a>
      ${qaseCode ? `<a class="meta-badge qase" href="https://app.qase.io/project/${qaseCode}" target="_blank" rel="noopener">QASE #${qaseCode}</a>` : `<span class="meta-badge" style="color:var(--amber)">Brak mapowania Qase</span>`}
    </div>`;
}

export function renderSessionCommentBox() {
  var el = document.getElementById('session-comment-box');
  if (!el) return;
  var task = state.currentTask;
  var project = state.currentProject;
  if (!task || !project) { el.innerHTML = ''; return; }
  var tid = task.id;
  var pid = project.id;
  _commentFiles = [];
  el.innerHTML =
    '<div style="padding:10px 14px 12px">'
    + '<div style="position:relative">'
    + '<textarea id="mon-comment-ta-' + tid + '" class="mon-comment-ta" placeholder="Napisz komentarz... (@ żeby oznaczyć osobę)" rows="3"'
    + ' oninput="monitoringCommentInput(' + tid + ',' + pid + ')"'
    + ' onkeydown="monitoringCommentKeydown(event,' + tid + ')"></textarea>'
    + '<div id="mon-people-drop-' + tid + '" class="mon-people-drop" style="display:none"></div>'
    + '</div>'
    + '<div id="session-comment-ss-strip" class="ss-strip" style="display:none;margin-top:6px;flex-wrap:wrap;gap:6px"></div>'
    + '<div style="margin-top:8px;display:flex;gap:6px;align-items:center">'
    + '<label for="session-comment-file-input" class="tc-ss-label" style="flex:0 0 auto;cursor:pointer;font-size:11px;color:var(--text-dim);background:var(--surface2);border:1px solid var(--border);border-radius:4px;padding:4px 10px" title="Dodaj screenshot (możesz też wkleić Ctrl+V)">📎 Screenshot</label>'
    + '<input id="session-comment-file-input" type="file" accept="image/*" multiple style="display:none" onchange="sessionCommentFileChange(this)">'
    + '<button id="mon-priv-btn-' + tid + '" class="mon-priv-toggle" onclick="monitoringTogglePrivate(' + tid + ',' + pid + ')">Publiczny</button>'
    + '</div>'
    + '<div id="mon-priv-wrap-' + tid + '" class="mon-priv-wrap" style="display:none">'
    + '<div class="mon-priv-tabs">'
    + '<button id="mon-priv-tab-people-' + tid + '" class="mon-priv-tab active" onclick="monitoringPrivacyTab(' + tid + ',' + pid + ',\'people\')">Ludzie</button>'
    + '<button id="mon-priv-tab-teams-' + tid + '" class="mon-priv-tab" onclick="monitoringPrivacyTab(' + tid + ',' + pid + ',\'teams\')">Zespoły</button>'
    + '</div>'
    + '<input type="text" id="mon-priv-search-' + tid + '" class="mon-priv-search" placeholder="Szukaj..." oninput="monitoringPrivacySearch(' + tid + ',' + pid + ')">'
    + '<label class="mon-priv-row mon-priv-all-row">'
    + '<input type="checkbox" id="mon-priv-all-' + tid + '" style="accent-color:var(--orange)" onchange="monitoringPrivacySelectAll(' + tid + ',' + pid + ',this.checked)">'
    + '<span style="font-weight:600">Wszyscy w tym projekcie</span></label>'
    + '<div id="mon-priv-list-' + tid + '" class="mon-priv-list"></div>'
    + '</div>'
    + '<div style="display:flex;justify-content:flex-end;margin-top:8px">'
    + '<button onclick="sessionSubmitComment(' + tid + ',' + pid + ')" id="mon-comment-btn-' + tid + '" class="btn-primary" style="font-size:11px;padding:5px 14px">Wyślij komentarz</button>'
    + '</div></div>';

  // Paste screenshots into comment box
  var ta = el.querySelector('textarea');
  if (ta) {
    ta.addEventListener('paste', function(e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      var added = false;
      for (var i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          var file = items[i].getAsFile();
          if (file) { _commentFiles.push(file); added = true; }
        }
      }
      if (added) { e.preventDefault(); _renderCommentScreenshots(); }
    });
  }

  if (typeof window.prefetchMonitoringPeople === 'function') window.prefetchMonitoringPeople(pid);
}

var _commentFiles = [];

function _renderCommentScreenshots() {
  var strip = document.getElementById('session-comment-ss-strip');
  if (!strip) return;
  if (!_commentFiles.length) { strip.style.display = 'none'; strip.innerHTML = ''; return; }
  strip.style.display = 'flex';
  strip.innerHTML = _commentFiles.map(function(f, i) {
    var url = URL.createObjectURL(f);
    return '<div class="ss-thumb" style="position:relative">'
      + '<img src="' + url + '" class="ss-img" style="height:56px;width:auto;border-radius:4px;border:1px solid var(--border)">'
      + '<button class="ss-remove" onclick="sessionCommentRemoveFile(' + i + ')" style="position:absolute;top:-4px;right:-4px;background:var(--surface3);border:none;cursor:pointer;border-radius:50%;width:16px;height:16px;font-size:9px;line-height:16px;text-align:center;color:var(--red)">✕</button>'
      + '</div>';
  }).join('');
}

export function sessionCommentFileChange(input) {
  if (!input.files) return;
  for (var i = 0; i < input.files.length; i++) _commentFiles.push(input.files[i]);
  input.value = '';
  _renderCommentScreenshots();
}

export function sessionCommentRemoveFile(idx) {
  _commentFiles.splice(idx, 1);
  _renderCommentScreenshots();
}

export async function sessionSubmitComment(taskId, projectId) {
  var ta  = document.getElementById('mon-comment-ta-' + taskId);
  var btn = document.getElementById('mon-comment-btn-' + taskId);
  var text = ta ? ta.value.trim() : '';
  if (!text && !_commentFiles.length) { toast('Wpisz treść komentarza lub dodaj screenshot', 'error'); return; }
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }

  try {
    // Upload screenshots as inline images
    var imgHtml = '';
    if (_commentFiles.length) {
      for (var i = 0; i < _commentFiles.length; i++) {
        try {
          var loc = await twUploadInlineImage(_commentFiles[i]);
          imgHtml += '<br><img src="' + esc(loc) + '" style="max-width:100%">';
        } catch(e) {
          console.warn('Screenshot upload failed:', e.message);
        }
      }
    }

    // Convert text to HTML with @mention links
    var htmlBody = buildCommentHtmlBody(taskId, text || '').replace(/\n/g, '</p><p>');
    var body = '<p>' + (htmlBody || '&nbsp;') + '</p>' + imgHtml;
    var notifyIds = getCommentNotifyIds(taskId);
    var priv = getCommentPrivateState(taskId);

    var commentPayload = { body: body, 'content-type': 'HTML', notify: notifyIds };
    if (priv) {
      commentPayload.isPrivate = 1;
      if (priv.userIds.length) commentPayload['privacy-user-ids'] = priv.userIds.join(',');
      if (priv.teamIds.length) commentPayload['privacy-team-ids'] = priv.teamIds.join(',');
      if (priv.companyId) commentPayload['privacy-company-ids'] = priv.companyId;
    }

    await twPostJson('/tasks/' + taskId + '/comments.json', {
      comment: commentPayload
    });
    clearCommentState(taskId);

    // Clear input + screenshots
    if (ta) ta.value = '';
    _commentFiles = [];
    _renderCommentScreenshots();
    var label = priv ? '✓ Komentarz prywatny dodany' : '✓ Komentarz dodany';
    if (notifyIds.length) label += ' (powiadomiono ' + notifyIds.length + ' ' + (notifyIds.length === 1 ? 'osobę' : 'osób') + ')';
    toast(label, 'success');

    // Refresh comments section
    await _reloadComments(taskId);

  } catch(e) {
    toast('Błąd: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Wyślij komentarz'; }
  }
}

async function _reloadComments(taskId) {
  var commBody = document.getElementById('ctx-comments-body');
  var countEl  = document.getElementById('ctx-comments-count');
  if (!commBody) return;
  commBody.innerHTML = '<div class="ldots" style="padding:6px 0"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';
  try {
    var result = await twGet('/tasks/' + taskId + '/comments.json?pageSize=500');
    var comments = result.comments || [];
    if (countEl) countEl.textContent = comments.length || '';
    if (!comments.length) { commBody.innerHTML = '<div class="ctx-no-desc">Brak komentarzy.</div>'; return; }
    var html = '';
    comments.slice().reverse().forEach(function(c) {
      var author = ((c['author-firstname'] || '') + ' ' + (c['author-lastname'] || '')).trim() || 'Anonim';
      var dt = c.datetime ? new Date(c.datetime).toLocaleString('pl-PL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      var bodyHtml = sanitizeHtml(c['html-body'] || c.body || '');
      html += '<div class="ctx-comment">'
        + '<div class="ctx-comment-meta"><span class="ctx-comment-author">' + esc(author) + '</span>'
        + (dt ? '<span class="ctx-comment-date">' + esc(dt) + '</span>' : '') + '</div>'
        + '<div class="ctx-comment-body ctx-html">' + bodyHtml + '</div>'
        + '</div>';
    });
    commBody.innerHTML = html;
  } catch(e) {
    commBody.innerHTML = '<div class="ctx-error">Błąd odświeżania: ' + esc(e.message) + '</div>';
  }
}

var ENV_LABELS = ['PROD','PROD PA','DEV','DEV PA','PREPROD','PREPROD PA','B2B PROD','B2B PROD PA','B2B DEV','B2B DEV PA'];
var _settingsIcon = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

export function renderEnvLinks() {
  var panel = document.getElementById('ctx-env-panel');
  if (!panel) return;
  var projectName = state.currentProject && state.currentProject.name;
  var links = projectName ? (state.envLinks[projectName] || []) : [];
  var editBtn = '<button class="env-edit-btn" onclick="openEnvEdit()" title="Edytuj środowiska">' + _settingsIcon + '</button>';
  function _cls(label) {
    var u = label.toUpperCase();
    if (u.indexOf('B2B') !== -1) return 'env-link--b2b';
    if (u.indexOf('PREPROD') !== -1) return 'env-link--preprod';
    if (u.indexOf('DEV') !== -1) return 'env-link--dev';
    return 'env-link--prod';
  }
  var linksHtml = links.length
    ? links.map(function(l) {
        var u = l.url || '';
        if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
        return '<a class="env-link ' + _cls(l.label) + '" href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(l.label) + '</a>';
      }).join('')
    : '';
  panel.innerHTML = '<div class="env-panel"><div class="env-panel-title">Środowiska' + editBtn + '</div>' + (linksHtml ? '<div class="env-links-grid">' + linksHtml + '</div>' : '') + '</div>';
  panel.style.display = 'block';
}

export function openEnvEdit() {
  var projectName = state.currentProject && state.currentProject.name;
  if (!projectName) return;
  var links = state.envLinks[projectName] || [];
  var map = {};
  links.forEach(function(l) { map[l.label] = l.url; });
  // Auto-suggest PROD from domain if empty
  if (!map['PROD'] && projectName && !projectName.startsWith('[')) {
    var domain = projectName.toLowerCase();
    map['PROD'] = 'https://' + domain;
    map['PROD PA'] = map['PROD PA'] || ('https://' + domain + '/admin');
  }
  document.getElementById('env-edit-title').textContent = 'Środowiska — ' + projectName;
  var body = document.getElementById('env-edit-body');
  body.innerHTML = ENV_LABELS.map(function(lbl) {
    var val = map[lbl] || '';
    var type = lbl.indexOf('B2B') !== -1 ? 'b2b' : lbl.indexOf('PREPROD') !== -1 ? 'preprod' : lbl.indexOf('DEV') !== -1 ? 'dev' : 'prod';
    return '<div class="env-edit-row"><span class="env-edit-lbl env-edit-lbl--' + type + '">' + lbl + '</span>'
      + '<input class="env-edit-input" data-label="' + lbl + '" type="url" placeholder="https://..." value="' + esc(val) + '"></div>';
  }).join('');
  document.getElementById('env-edit-overlay').style.display = 'flex';
}

export function closeEnvEdit() {
  document.getElementById('env-edit-overlay').style.display = 'none';
}

export async function saveEnvLinks() {
  var projectName = state.currentProject && state.currentProject.name;
  if (!projectName) return;
  var inputs = document.querySelectorAll('#env-edit-body .env-edit-input');
  var links = [];
  inputs.forEach(function(inp) {
    var url = inp.value.trim();
    if (url) links.push({ label: inp.dataset.label, url: url });
  });
  if (!state.envLinks) state.envLinks = {};
  if (links.length) state.envLinks[projectName] = links;
  else delete state.envLinks[projectName];
  var btn = document.querySelector('#env-edit-overlay .btn-primary');
  if (btn) { btn.textContent = 'Zapisuję...'; btn.disabled = true; }
  var ok = await githubSaveEnvLinks(state.envLinks);
  if (btn) { btn.textContent = 'Zapisz w repo'; btn.disabled = false; }
  closeEnvEdit();
  renderEnvLinks();
  toast(ok ? 'Środowiska zapisane w repozytorium' : 'Zapisano lokalnie (błąd GitHub)', ok ? 'success' : 'warn');
}

export async function autoPopulateEnvLinks() {
  if (!state.projects || !state.projects.length) return;
  var changed = false;
  state.projects.forEach(function(p) {
    var name = p.name;
    if (name.startsWith('[AC]') || name.startsWith('[Moduł]') || name.startsWith('[Modul]')) return;
    // Fix previously auto-generated wrong PROD PA entries
    if (state.envLinks[name]) {
      var before = state.envLinks[name].length;
      state.envLinks[name] = state.envLinks[name].filter(function(l) {
        return !(l.label === 'PROD PA' && l.url === 'https://' + name.toLowerCase() + '/admin');
      });
      if (state.envLinks[name].length !== before) changed = true;
    }
    if (state.envLinks[name] && state.envLinks[name].length) return;
    var links = ENV_LINKS[name] || [{ label: 'PROD', url: 'https://' + name.toLowerCase() }];
    state.envLinks[name] = links;
    changed = true;
  });
  if (changed) await githubSaveEnvLinks(state.envLinks);
}

function _updateBugsCount(countEl, allBugs) {
  var openCount = allBugs.filter(function(b) {
    return !b.qaseStatus || b.qaseStatus === 'open' || b.qaseStatus === 'in_progress';
  }).length;
  var closedCount = allBugs.filter(function(b) {
    return b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid';
  }).length;
  var total = allBugs.length;
  countEl.style.color = '';
  countEl.innerHTML =
    '<span style="color:var(--red)">' + openCount + ' otwarte</span>' +
    (closedCount ? ' · <span style="color:var(--green)">' + closedCount + ' zamknięte</span>' : '') +
    ' · <span style="color:var(--text-dim)">' + total + ' łącznie</span>';
}

function _sortBugs(bugs) {
  var open = bugs.filter(function(b) {
    return b.qaseStatus !== 'resolved' && b.qaseStatus !== 'closed' && b.qaseStatus !== 'invalid';
  }).sort(function(a, b) { return (a.severity || 3) - (b.severity || 3); });
  var closed = bugs.filter(function(b) {
    return b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid';
  }).sort(function(a, b) { return (a.severity || 3) - (b.severity || 3); });
  return { open: open, closed: closed };
}

function _renderBugList(el, allBugs) {
  var sorted = _sortBugs(allBugs);
  var html = sorted.open.map(function(b) { return renderBugItem(b); }).join('');
  if (sorted.closed.length) {
    html += '<div style="font-size:10px;color:var(--text-dim);padding:10px 0 4px;letter-spacing:.08em;text-transform:uppercase;border-top:1px solid var(--border);margin-top:6px">Zamknięte</div>';
    html += sorted.closed.map(function(b) { return renderBugItem(b); }).join('');
  }
  el.innerHTML = html;
}

export async function reloadQaseBugs() {
  var btn = document.getElementById('qase-reload-btn');
  try {
    var taskId = state.currentTask ? state.currentTask.id : null;
    if (!taskId) { toast('Brak aktywnego zadania', 'error'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    var project = state.currentProject;
    try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) {}
    var currentQaseCode = project ? (state.mappings[project.id] || state.mappings[String(project.id)]) : null;
    if (!cfg.qase_key) { toast('Brak klucza Qase API — skonfiguruj w Ustawieniach', 'error'); return; }
    if (!currentQaseCode) { toast('Brak mapowania projektu TW → Qase', 'error'); return; }

    var data = await qaseGet('/defect/' + currentQaseCode + '?limit=100');
    var allDefects = (data.result && data.result.entities) ? data.result.entities : [];
    var qaseIds = new Set(allDefects.map(function(d) { return d.id; }));

    var before = state.bugs.length;
    state.bugs = state.bugs.filter(function(b) {
      if (!b.qaseId || String(b.twTaskId) !== String(taskId)) return true;
      return qaseIds.has(b.qaseId);
    });
    allDefects.forEach(function(d) {
      var localBug = state.bugs.find(function(b) { return b.qaseId == d.id; });
      if (localBug) localBug.qaseStatus = d.status || 'open';
    });
    saveBugs();
    var removed = before - state.bugs.length;
    toast('Zsynchronizowano z Qase' + (removed > 0 ? ' · usunięto ' + removed + ' bugów' : ''), 'success');
    _qaseLoaded = false;
    renderSessionBugs();
  } catch(e) {
    toast('Błąd sync Qase: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↺'; }
  }
}

var _twSyncInterval = null;

export async function syncBugsStatusFromTW(silent) {
  var bugsWithTW = state.bugs.filter(function(b) {
    return b.twSubtaskId && b.qaseStatus !== 'resolved' && b.qaseStatus !== 'closed' && b.qaseStatus !== 'invalid';
  });
  if (!bugsWithTW.length) return;

  var changed = 0;
  await Promise.all(bugsWithTW.map(async function(bug) {
    try {
      var data = await twGet('/tasks/' + bug.twSubtaskId + '.json');
      var item = data['todo-item'] || data;
      if (item.completed === true || item.completed === 'true') {
        bug.qaseStatus = 'resolved';
        changed++;
      }
    } catch(e) { /* ignore individual failures */ }
  }));

  if (changed) {
    saveBugs();
    renderSessionBugs();
    if (!silent) toast('↺ Zsynchronizowano z TW — ' + changed + ' bug' + (changed === 1 ? '' : 'i') + ' zamknięte', 'success');
  } else if (!silent) {
    toast('↺ Sync z TW — brak zmian', 'success');
  }
}

export function startTwSyncInterval() {
  stopTwSyncInterval();
  _twSyncInterval = setInterval(function() { syncBugsStatusFromTW(true); }, 60 * 60 * 1000);
}

export function stopTwSyncInterval() {
  if (_twSyncInterval) { clearInterval(_twSyncInterval); _twSyncInterval = null; }
}

export function renderSessionBugs() {
  _qaseLoaded = true;
  var taskId = state.currentTask ? state.currentTask.id : null;
  var localBugs = state.bugs.filter(function(b) { return b.twTaskId == taskId; });
  var el = document.getElementById('session-bugs-list');
  var countEl = document.getElementById('session-bugs-count');

  if (!localBugs.length) {
    el.innerHTML = _happyEmptyHtml('Brak zgłoszonych błędów w Qase');
  } else {
    _updateBugsCount(countEl, localBugs);
    _renderBugList(el, localBugs);
  }

  if (cfg.qase_key && taskId) {
    var project = state.currentProject;
    try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) {}
    var qaseCode = project ? (state.mappings[project.id] || state.mappings[String(project.id)]) : null;
    if (qaseCode) {
      fetchQaseDefectsForTask(taskId, qaseCode, localBugs, el, countEl);
    }
  }
}

export async function fetchQaseDefectsForTask(taskId, qaseCode, localBugs, el, countEl) {
  try {
    var data = await qaseGet('/defect/' + qaseCode + '?limit=50');
    var allDefects = (data.result && data.result.entities) ? data.result.entities : [];

    var qaseDefects = allDefects.filter(function(d) {
      if (!d.tags || !d.tags.length) return false;
      return d.tags.some(function(t) {
        return (t.title || t) === 'tw-task-' + taskId;
      });
    });

    var localQaseIds = new Set(localBugs.map(function(b) { return b.qaseId; }).filter(Boolean));

    // Update status of existing local bugs from fresh Qase data
    qaseDefects.forEach(function(d) {
      var localBug = state.bugs.find(function(b) { return b.qaseId == d.id; });
      if (localBug && localBug.qaseStatus !== d.status) {
        localBug.qaseStatus = d.status || 'open';
      }
    });
    saveBugs();

    var remoteOnly = qaseDefects.filter(function(d) { return !localQaseIds.has(d.id); });

    var remoteBugs = remoteOnly.map(function(d) {
      var severityMap = {blocker:1, critical:2, major:3, minor:4, trivial:5};
      return {
        id: 'qase-' + d.id,
        title: d.title,
        report: d.actual_result || '',
        env: '—',
        severity: severityMap[d.severity] || 3,
        twTaskId: taskId,
        twProjectId: state.currentProject ? state.currentProject.id : null,
        qaseId: d.id,
        qaseCode: qaseCode,
        createdAt: d.created_at || new Date().toISOString(),
        sentToQase: true,
        fromQase: true,
        qaseStatus: d.status || 'open'
      };
    });

    // Refresh localBugs reference after status updates
    localBugs = state.bugs.filter(function(b) { return b.twTaskId == taskId; });
    var allBugs = localBugs.concat(remoteBugs);
    _updateBugsCount(countEl, allBugs);

    if (!allBugs.length) {
      el.innerHTML = _happyEmptyHtml('Brak zgłoszonych błędów w Qase');
      return;
    }

    _renderBugList(el, allBugs);
  } catch(e) {
    var localEl = document.getElementById('session-bugs-list');
    if (localBugs.length) {
      countEl.textContent = localBugs.length;
      localEl.innerHTML = localBugs.map(function(b) { return renderBugItem(b); }).join('');
    } else {
      localEl.innerHTML = '<div class="empty" style="padding:24px"><div class="empty-text">Brak zgłoszonych błędów w Qase</div><div class="empty-sub" style="color:var(--red);margin-top:4px">Nie udało się załadować z Qase: ' + e.message + '</div></div>';
    }
  }
}

export function renderBugItem(b) {
  var severityLabels = {1:'Blocker',2:'Critical',3:'Major',4:'Minor',5:'Trivial'};
  var isOpen = !b.qaseId || b.qaseStatus === 'open' || b.qaseStatus === 'in_progress' || b.qaseStatus === undefined;
  var isClosed = b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid';
  var statusBadge = '';
  if (b.qaseId) {
    if (isOpen && !isClosed) {
      statusBadge = '<span class="bug-status-badge" style="font-size:9px;padding:1px 6px;border-radius:2px;background:rgba(239,68,68,.12);color:#ef4444;border:1px solid rgba(239,68,68,.25)">● otwarte</span>';
    } else if (isClosed) {
      statusBadge = '<span class="bug-status-badge" style="font-size:9px;padding:1px 6px;border-radius:2px;background:var(--green-dim);color:var(--green);border:1px solid rgba(16,185,129,.25)">✓ zamknięte</span>';
    } else {
      statusBadge = '<span class="bug-status-badge" style="font-size:9px;padding:1px 6px;border-radius:2px;background:var(--amber-dim);color:var(--amber);border:1px solid rgba(245,158,11,.25)">◌ ' + b.qaseStatus + '</span>';
    }
  }
  var closeBtn = (b.qaseId && !isClosed)
    ? '<button class="bug-close-btn" onclick="updateBugStatus(\'' + esc(b.qaseCode) + '\',' + b.qaseId + ',\'resolved\',this)" style="font-size:9px;padding:1px 8px;border-radius:2px;background:rgba(16,185,129,.1);color:var(--green);border:1px solid rgba(16,185,129,.25);cursor:pointer;margin-left:4px">✓ Zamknij</button>'
    : '';
  var fromQaseBadge = b.fromQase ? '<span style="font-size:9px;padding:1px 5px;border-radius:2px;background:var(--violet-dim);color:var(--violet);border:1px solid rgba(168,85,247,.2)">z Qase</span>' : '';
  var qaseLink = b.qaseId
    ? '<a class="bug-qase-link" href="https://app.qase.io/defect/' + esc(b.qaseCode) + '?id=' + b.qaseId + '" target="_blank">🟣 Qase #' + b.qaseId + '</a>'
    : '<span style="color:var(--amber)">⏳ Nie wysłano do Qase</span>';
  var date = '—';
  try { date = new Date(b.createdAt).toLocaleString('pl-PL'); } catch(e) {}
  var dataAttrs = b.qaseId ? ' data-qi="' + b.qaseId + '" data-qc="' + esc(b.qaseCode) + '"' : '';
  var jsName = (b.twTaskName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  var jsProjName = (b.twProjectName || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  var navAttr = b.twTaskId ? ' onclick="if(!event.target.closest(\'button,a\'))navigateToBugTask(' + b.twTaskId + ',\'' + jsName + '\',' + (b.twProjectId || 'null') + ',\'' + jsProjName + '\')"' : '';
  var navStyle = b.twTaskId ? 'cursor:pointer;' : '';
  var closedStyle = isClosed ? ' style="opacity:0.45;' + navStyle + '"' : (navStyle ? ' style="' + navStyle + '"' : '');
  return '<div class="bug-item ' + (b.qaseId ? 'sent' : '') + '"' + dataAttrs + navAttr + closedStyle + '>'
    + '<div class="bug-title">' + esc(b.title || 'Bug #' + b.id) + ' ' + statusBadge + ' ' + fromQaseBadge + closeBtn + '</div>'
    + '<div class="bug-meta">'
    + (b.env && b.env !== '—' ? '<span>' + esc(b.env) + '</span>' : '')
    + '<span>' + (severityLabels[b.severity] || 'Major') + '</span>'
    + '<span>' + date + '</span>'
    + qaseLink
    + '</div>'
    + '</div>';
}

export async function updateBugStatus(qaseCode, qaseId, newStatus, btnEl) {
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⟳'; }
  try {
    await qasePatch('/defect/' + qaseCode + '/status/' + qaseId, { status: newStatus });
    // Update local state if bug exists in state.bugs
    var bug = state.bugs.find(function(b) { return b.qaseId == qaseId && b.qaseCode === qaseCode; });
    if (bug) { bug.qaseStatus = newStatus; saveBugs(); }
    toast('Status zaktualizowany', 'success');
    // Update DOM in-place — avoids race condition where Qase hasn't propagated yet
    var items = document.querySelectorAll('[data-qi="' + qaseId + '"][data-qc="' + qaseCode + '"]');
    items.forEach(function(el) {
      var badge = el.querySelector('.bug-status-badge');
      if (badge) {
        badge.style.cssText = 'font-size:9px;padding:1px 6px;border-radius:2px;background:var(--green-dim);color:var(--green);border:1px solid rgba(16,185,129,.25)';
        badge.textContent = '✓ zamknięte';
      }
      var closeBtn = el.querySelector('.bug-close-btn');
      if (closeBtn) closeBtn.remove();
      el.style.opacity = '0.45';
    });
    // Update count display in session view
    var countEl = document.getElementById('session-bugs-count');
    if (countEl && state.currentView === 'session') {
      var allItems = document.querySelectorAll('#session-bugs-list .bug-item');
      var openCount = 0, closedCount = 0;
      allItems.forEach(function(el) {
        if (parseFloat(el.style.opacity) < 1 || el.style.opacity === '0.45') closedCount++;
        else openCount++;
      });
      var total = openCount + closedCount;
      countEl.style.color = '';
      countEl.innerHTML =
        '<span style="color:var(--red)">' + openCount + ' otwarte</span>' +
        (closedCount ? ' · <span style="color:var(--green)">' + closedCount + ' zamknięte</span>' : '') +
        ' · <span style="color:var(--text-dim)">' + total + ' łącznie</span>';
    }
  } catch(e) {
    toast('Błąd aktualizacji: ' + e.message, 'error');
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = '✓ Zamknij'; }
  }
}

export function renderSessionTCs() {
  var tcs = state.currentSessionTCs;
  var taskId = state.currentTask ? state.currentTask.id : null;
  var section = document.getElementById('session-tc-section');
  if (!section) return;
  if (!tcs || !tcs.cases.length || (tcs.taskId && tcs.taskId != taskId)) { section.style.display = 'none'; return; }

  section.style.display = 'block';
  document.getElementById('session-tc-count').textContent = tcs.cases.length;

  var catColors = { happy: 'var(--green)', edge: 'var(--amber)', negative: 'var(--red)' };
  var html = tcs.cases.map(function(c, i) {
    var color = catColors[c.category] || 'var(--text-dim)';
    var bugBtn = c.result === 'failed'
      ? '<button class="tc-bug-btn" onclick="openBugFromTC(' + i + ')" title="Zgłoś błąd">Zgłoś błąd</button>'
      : '';
    return '<div class="tc-run-item">'
      + '<span class="tc-run-num" style="color:' + color + '">' + String(i + 1).padStart(2, '0') + '.</span>'
      + '<span id="tc-title-' + i + '" class="tc-run-title">' + esc(c.title) + '</span>'
      + '<div class="tc-run-btns">'
      + bugBtn
      + '<button class="tc-run-edit-btn" onclick="editTc(' + i + ')" title="Edytuj">✎</button>'
      + '<button class="tc-run-btn' + (c.result === 'passed' ? ' tc-pass' : '') + '" onclick="toggleTcResult(' + i + ',\'passed\')" title="Zaliczone">✅</button>'
      + '<button class="tc-run-btn' + (c.result === 'failed' ? ' tc-fail' : '') + '" onclick="toggleTcResult(' + i + ',\'failed\')" title="Niezaliczone">❌</button>'
      + '<button class="tc-run-btn' + (c.result === 'blocked' ? ' tc-block' : '') + '" onclick="toggleTcResult(' + i + ',\'blocked\')" title="Zablokowane">⏸</button>'
      + '<button class="tc-run-btn tc-delete-btn" onclick="deleteTc(' + i + ')" title="Usuń TC" style="color:var(--red);opacity:.6;font-size:10px">✕</button>'
      + '</div>'
      + '</div>';
  }).join('');
  html += '<button class="tc-add-btn" style="margin-top:8px" onclick="addCustomTc()">+ Dodaj własny TC</button>';
  document.getElementById('session-tc-list').innerHTML = html;
  _renderTcScreenshots();

  var done = tcs.cases.filter(function(c) { return c.result; }).length;
  var runBtn = document.getElementById('btn-submit-run');
  if (runBtn) {
    runBtn.disabled = false;
    runBtn.textContent = 'Wyślij do Qase (' + done + '/' + tcs.cases.length + ')';
  }
  var twBtn = document.getElementById('btn-send-tc-tw');
  if (twBtn) {
    twBtn.disabled = false;
    twBtn.textContent = 'Wyślij do TW (' + done + '/' + tcs.cases.length + ')';
  }

  // Show "Aktualizuj run" button if a run already exists for this task
  var taskRuns = (state.testRunHistory || []).filter(function(r) { return r.taskId == taskId; });
  var lastRun = taskRuns.length ? taskRuns[taskRuns.length - 1] : null;
  var lastRunNum = taskRuns.length; // sequential label (Run #1, #2...)
  var hasResults = tcs.cases.some(function(c) { return c.result && c.id; });
  var updateBtn = document.getElementById('btn-update-run');
  if (updateBtn) {
    if (lastRun) {
      updateBtn.style.display = '';
      updateBtn.disabled = !hasResults;
      updateBtn.title = hasResults ? '' : 'Zaznacz wyniki TC przed aktualizacją';
      updateBtn.textContent = '↺ Aktualizuj run #' + lastRunNum;
    } else {
      updateBtn.style.display = 'none';
    }
  }
}

export function toggleTcResult(idx, result) {
  if (!state.currentSessionTCs) return;
  var c = state.currentSessionTCs.cases[idx];
  c.result = c.result === result ? null : result;
  saveSessionTCs();
  renderSessionTCs();
}

export function deleteTc(idx) {
  if (!state.currentSessionTCs) return;
  state.currentSessionTCs.cases.splice(idx, 1);
  saveSessionTCs();
  renderSessionTCs();
}

export function editTc(idx) {
  var el = document.getElementById('tc-title-' + idx);
  if (!el || !state.currentSessionTCs) return;
  var cur = state.currentSessionTCs.cases[idx].title;
  el.innerHTML = '<input class="tc-edit-input" value="' + esc(cur) + '"'
    + ' onblur="saveTcEdit(' + idx + ',this.value)"'
    + ' onkeydown="if(event.key===\'Enter\')this.blur();if(event.key===\'Escape\')renderSessionTCs()">';
  var inp = el.querySelector('input');
  inp.focus();
  inp.select();
}

export function saveTcEdit(idx, value) {
  if (!state.currentSessionTCs) return;
  value = (value || '').trim();
  if (value) state.currentSessionTCs.cases[idx].title = value;
  saveSessionTCs();
  renderSessionTCs();
}

export function addCustomTc() {
  if (!state.currentSessionTCs) {
    state.currentSessionTCs = { qaseCode: null, suiteId: null, taskId: state.currentTask ? state.currentTask.id : null, cases: [] };
  }
  state.currentSessionTCs.cases.push({ title: 'Sprawdzenie czy...', category: 'happy', result: null });
  saveSessionTCs();
  renderSessionTCs();
  var newIdx = state.currentSessionTCs.cases.length - 1;
  setTimeout(function() { editTc(newIdx); }, 30);
}

// ── TC Screenshots ────────────────────────────────────────────────────────────

function _renderTcScreenshots() {
  var list = document.getElementById('tc-ss-list');
  if (!list) return;
  list.innerHTML = '';
  state.sessionTCScreenshots.forEach(function(ss, i) {
    var div = document.createElement('div');
    div.className = 'ss-thumb';
    var url = URL.createObjectURL(ss.file);
    var img = document.createElement('img');
    img.src = url;
    img.title = ss.name;
    var btn = document.createElement('button');
    btn.className = 'ss-thumb-remove';
    btn.textContent = '✕';
    btn.onclick = function(e) { e.stopPropagation(); tcSsRemove(i); };
    div.appendChild(img);
    div.appendChild(btn);
    list.appendChild(div);
  });
  var label = document.getElementById('tc-ss-label');
  if (label) {
    var n = state.sessionTCScreenshots.length;
    label.textContent = n ? '✅ ' + n + (n === 1 ? ' screenshot' : ' screenshoty') : '📎 Screenshoty do komentarza (kliknij lub wklej)';
  }
}

export function tcSsRemove(idx) {
  state.sessionTCScreenshots.splice(idx, 1);
  _renderTcScreenshots();
}

export function tcSsFileChange(e) {
  Array.from(e.target.files).forEach(function(f) {
    if (f.type.startsWith('image/')) {
      state.sessionTCScreenshots.push({ file: f, name: f.name || 'screenshot.png' });
    }
  });
  e.target.value = '';
  _renderTcScreenshots();
}

// Paste handler for TC screenshots (only when TC section is visible)
document.addEventListener('paste', function(e) {
  var section = document.getElementById('session-tc-section');
  if (!section || section.style.display === 'none') return;
  // Don't capture if bug modal is open
  if (document.getElementById('modal-overlay').classList.contains('open')) return;
  var items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (var i = 0; i < items.length; i++) {
    if (items[i].type.indexOf('image') !== -1) {
      var file = items[i].getAsFile();
      if (file) {
        state.sessionTCScreenshots.push({ file: file, name: 'screenshot.png' });
        _renderTcScreenshots();
      }
    }
  }
});

export async function updateLastTestRun() {
  var tcs = state.currentSessionTCs;
  if (!tcs || !tcs.cases.length) return;
  var taskId = state.currentTask ? state.currentTask.id : null;
  var lastRun = (state.testRunHistory || []).slice().reverse().find(function(r) { return r.taskId == taskId; });
  if (!lastRun) { toast('Brak poprzedniego Test Runu dla tego zadania', 'error'); return; }

  var btn = document.getElementById('btn-update-run');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Aktualizowanie...'; }

  try {
    var results = tcs.cases.filter(function(c) { return c.result && c.id; }).map(function(c) {
      return { case_id: c.id, status: c.result };
    });
    if (!results.length) throw new Error('Brak wyników do zaktualizowania (najpierw wyślij TC do Qase)');

    // Update run's case list to remove deleted TCs
    var remainingCaseIds = tcs.cases.filter(function(c) { return c.id; }).map(function(c) { return c.id; });
    await qasePatch('/run/' + lastRun.qaseCode + '/' + lastRun.runId, { cases: remainingCaseIds });

    await qasePost('/result/' + lastRun.qaseCode + '/' + lastRun.runId + '/bulk', { results: results });

    // Update stored cases in history entry
    var histIdx = -1;
    for (var i = state.testRunHistory.length - 1; i >= 0; i--) {
      if (state.testRunHistory[i].taskId == taskId) { histIdx = i; break; }
    }
    if (histIdx >= 0) state.testRunHistory[histIdx].cases = tcs.cases.slice();
    saveTestRuns();

    toast('✓ Test Run zaktualizowany (' + results.length + ' wyników)', 'success');
    renderTestRunHistory();
  } catch(e) {
    toast('Błąd Qase: ' + e.message, 'error');
  } finally {
    renderSessionTCs(); // re-renders button with correct state
  }
}

export function renderTestRunHistory() {
  var el = document.getElementById('session-run-result');
  if (!el) return;
  var taskId = state.currentTask ? state.currentTask.id : null;
  var runs = (state.testRunHistory || []).filter(function(r) { return r.taskId == taskId; });
  if (!runs.length) { el.style.display = 'none'; return; }

  el.style.display = 'block';
  var html = '<div class="section-title" style="margin-bottom:10px">Historia Test Runów'
    + ' <span style="color:var(--text-dim);font-weight:400;font-size:11px">(' + runs.length + ')</span></div>';

  runs.slice().reverse().forEach(function(run, revIdx) {
    var globalIdx = state.testRunHistory.indexOf(run);
    var runNum = runs.length - revIdx;
    var dateStr = '—';
    try { dateStr = new Date(run.date).toLocaleString('pl-PL'); } catch(e) {}

    var passed, failed, blocked, skipped, total;
    if (run.cases) {
      passed  = run.cases.filter(function(c) { return c.result === 'passed'; }).length;
      failed  = run.cases.filter(function(c) { return c.result === 'failed'; }).length;
      blocked = run.cases.filter(function(c) { return c.result === 'blocked'; }).length;
      skipped = run.cases.filter(function(c) { return !c.result; }).length;
      total   = run.cases.length;
    } else {
      var s = run.stats || {};
      passed  = s.passed  || 0;
      failed  = s.failed  || 0;
      blocked = s.blocked || 0;
      total   = s.total   || 0;
      skipped = total - passed - failed - blocked;
    }
    var passedPct  = total ? Math.round(passed  / total * 100) : 0;
    var failedPct  = total ? Math.round(failed  / total * 100) : 0;
    var blockedPct = total ? Math.round(blocked / total * 100) : 0;
    var skippedPct = 100 - passedPct - failedPct - blockedPct;

    var qaseUrl = run.publicLink || ('https://app.qase.io/run/' + esc(run.qaseCode) + '/dashboard/' + run.runId);
    var canRerun = run.cases && run.cases.length > 0;

    html += '<div class="run-history-card">'
      + '<div class="run-history-header">'
      + '<div><span class="run-history-label">Run #' + runNum + '</span><span class="run-history-date">' + dateStr + '</span></div>'
      + '<div style="display:flex;align-items:center;gap:6px">'
      + (canRerun ? '<button onclick="rerunFromHistory(' + globalIdx + ')" style="background:none;border:1px solid var(--border2);color:var(--orange);cursor:pointer;font-size:10px;padding:2px 7px;border-radius:4px;line-height:1.6;font-family:var(--font)">Rerun</button>' : '')
      + '<a href="' + qaseUrl + '" target="_blank" onclick="event.stopPropagation()" style="background:none;border:1px solid var(--border2);color:var(--text-muted);text-decoration:none;font-size:10px;padding:2px 7px;border-radius:4px;line-height:1.6">Qase</a>'
      + '<button onclick="event.stopPropagation();deleteTestRun(' + globalIdx + ')" title="Usuń run" style="background:none;border:none;color:var(--red);cursor:pointer;font-size:12px;opacity:.6;padding:2px 4px;line-height:1" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=.6">✕</button>'
      + '</div>'
      + '</div>'
      + '<div class="run-result-bar">'
      + (passedPct  ? '<div class="run-result-bar-seg passed"  style="width:' + passedPct  + '%"></div>' : '')
      + (failedPct  ? '<div class="run-result-bar-seg failed"  style="width:' + failedPct  + '%"></div>' : '')
      + (blockedPct ? '<div class="run-result-bar-seg blocked" style="width:' + blockedPct + '%"></div>' : '')
      + (skippedPct ? '<div class="run-result-bar-seg skipped" style="width:' + skippedPct + '%"></div>' : '')
      + '</div>'
      + '<div class="run-result-summary">'
      + '<span class="run-stat-pill passed">PASS ' + passed + '</span>'
      + (failed  ? '<span class="run-stat-pill failed">FAIL ' + failed  + '</span>'  : '')
      + (blocked ? '<span class="run-stat-pill blocked">BLOCK ' + blocked + '</span>' : '')
      + (skipped ? '<span class="run-stat-pill skipped">SKIP ' + skipped + '</span>'   : '')
      + '</div>'
      + '</div>';
  });

  el.innerHTML = html;
}

export async function deleteTestRun(globalIdx) {
  var run = (state.testRunHistory || [])[globalIdx];
  if (!run) return;
  if (!confirm('Usunąć Test Run #' + run.runId + ' z dashboardu i Qase?')) return;
  if (run.runId && run.qaseCode && cfg.qase_key) {
    try {
      await qaseDelete('/run/' + run.qaseCode + '/' + run.runId);
    } catch(e) {
      toast('⚠ Błąd usuwania z Qase: ' + e.message, 'error');
      return;
    }
  }
  state.testRunHistory.splice(globalIdx, 1);
  saveTestRuns();
  renderTestRunHistory();
  renderSessionTCs();
  toast('✓ Test Run usunięty', 'success');
}

export async function fetchQaseRunsForTask() {
  var task = state.currentTask;
  var project = state.currentProject;
  if (!task || !project || !cfg.qase_key) return;

  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) {}
  var qaseCode = state.mappings[project.id] || state.mappings[String(project.id)];
  if (!qaseCode) return;

  try {
    var data = await qaseGet('/run/' + qaseCode + '?limit=100');
    var allRuns = (data.result && data.result.entities) ? data.result.entities : [];

    var prefix = 'TW #' + task.id + ':';
    var qaseRuns = allRuns.filter(function(r) { return r.title && r.title.startsWith(prefix); });

    // Zbiór ID runów aktualnie istniejących w Qase dla tego taska
    var qaseRunIds = new Set(qaseRuns.map(function(r) { return r.id; }));

    // Usuń z lokalnej historii runy tego taska, których już nie ma w Qase
    var before = (state.testRunHistory || []).length;
    state.testRunHistory = (state.testRunHistory || []).filter(function(r) {
      if (String(r.taskId) !== String(task.id)) return true; // inny task — zostawiamy
      if (!r.runId) return true;                             // lokalny bez Qase ID — zostawiamy
      return qaseRunIds.has(r.runId);                        // zachowaj tylko jeśli istnieje w Qase
    });
    var removed = before - state.testRunHistory.length;

    // Dodaj nowe runy z Qase, których nie ma lokalnie
    var localIds = new Set((state.testRunHistory || []).map(function(r) { return r.runId; }));
    var added = 0;
    qaseRuns.forEach(function(r) {
      if (localIds.has(r.id)) return;
      var s = r.stats || {};
      state.testRunHistory.push({
        qaseCode: qaseCode,
        runId: r.id,
        taskId: task.id,
        taskName: task.content,
        date: r.created_at || new Date().toISOString(),
        fromQase: true,
        stats: { total: s.total || 0, passed: s.passed || 0, failed: s.failed || 0, blocked: s.blocked || 0 }
      });
      added++;
    });

    if (added || removed) { saveTestRuns(); renderTestRunHistory(); }
  } catch(e) { /* silent — Qase może być nieskonfigurowane */ }
}

export async function sendRunToTW(globalIdx, btnEl) {
  var run = (state.testRunHistory || [])[globalIdx];
  if (!run || !state.currentTask) return;
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⟳ Wysyłanie...'; }

  var dateStr = '—';
  try { dateStr = new Date(run.date).toLocaleString('pl-PL'); } catch(e) {}

  var passed  = run.cases.filter(function(c) { return c.result === 'passed'; }).length;
  var failed  = run.cases.filter(function(c) { return c.result === 'failed'; }).length;
  var blocked = run.cases.filter(function(c) { return c.result === 'blocked'; }).length;
  var total   = run.cases.length;

  var lines = run.cases.map(function(c, i) {
    var icon = { passed: '✅', failed: '❌', blocked: '⏸' }[c.result || ''] || '—';
    return String(i + 1).padStart(2, '0') + '. ' + icon + ' ' + c.title;
  }).join('\n');

  var body = 'Test Run #' + run.runId + ' [' + run.qaseCode + ']\n'
    + 'Data: ' + dateStr + '\n'
    + 'Wyniki: ' + passed + ' ✅ / ' + failed + ' ❌ / ' + blocked + ' ⏸  (z ' + total + ' TC)\n\n'
    + lines;

  try {
    await twPostJson('/tasks/' + state.currentTask.id + '/comments.json', {
      comment: { body: body, notify: [] }
    });
    toast('✓ Wyniki wysłane do TW', 'success');
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = '✓ Wysłano'; }
  } catch(e) {
    toast('Błąd TW: ' + e.message, 'error');
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = '💬 Wyślij do TW'; }
  }
}

var _runModalIdx = null;

async function _fetchAndMergeRunCases(run, globalIdx) {
  // 1. Fetch per-case results for this run
  var resData = await qaseGet('/result/' + run.qaseCode + '/' + run.runId + '?limit=200');
  var results = (resData.result && resData.result.entities) ? resData.result.entities : [];
  if (!results.length) return;

  // 2. Fetch all cases in the project (one call) to get titles
  var caseData = await qaseGet('/case/' + run.qaseCode + '?limit=500');
  var allCases = (caseData.result && caseData.result.entities) ? caseData.result.entities : [];
  var titleMap = {};
  allCases.forEach(function(c) { titleMap[c.id] = c.title; });

  var statusMap = { passed: 'passed', failed: 'failed', blocked: 'blocked' };
  var cases = results.map(function(r) {
    return {
      id: r.case_id,
      title: titleMap[r.case_id] || 'TC #' + r.case_id,
      result: statusMap[r.status] || null
    };
  });

  state.testRunHistory[globalIdx].cases = cases;
  saveTestRuns();
}

function _renderRunModal(run, globalIdx) {
  var dateStr = '—';
  try { dateStr = new Date(run.date).toLocaleString('pl-PL'); } catch(e) {}

  var passed, failed, blocked, skipped, total;
  if (run.cases) {
    passed  = run.cases.filter(function(c) { return c.result === 'passed'; }).length;
    failed  = run.cases.filter(function(c) { return c.result === 'failed'; }).length;
    blocked = run.cases.filter(function(c) { return c.result === 'blocked'; }).length;
    skipped = run.cases.filter(function(c) { return !c.result; }).length;
    total   = run.cases.length;
  } else {
    var s = run.stats || {};
    passed  = s.passed  || 0;
    failed  = s.failed  || 0;
    blocked = s.blocked || 0;
    total   = s.total   || 0;
    skipped = total - passed - failed - blocked;
  }
  var passedPct  = total ? Math.round(passed  / total * 100) : 0;
  var failedPct  = total ? Math.round(failed  / total * 100) : 0;
  var blockedPct = total ? Math.round(blocked / total * 100) : 0;
  var skippedPct = 100 - passedPct - failedPct - blockedPct;

  var taskRuns = (state.testRunHistory || []).filter(function(r) { return r.taskId == run.taskId; });
  var runNum = taskRuns.indexOf(run) + 1;
  document.getElementById('run-modal-title').textContent = 'Test Run #' + run.runId + ' — Run nr ' + runNum;
  document.getElementById('run-modal-sub').textContent = dateStr + ' · ' + esc(run.qaseCode || '') + (run.taskName ? ' · TW #' + run.taskId : '');

  var bar = document.getElementById('run-modal-bar');
  bar.innerHTML =
    (passedPct  ? '<div style="width:' + passedPct  + '%;background:var(--green)"></div>' : '') +
    (failedPct  ? '<div style="width:' + failedPct  + '%;background:var(--red)"></div>'   : '') +
    (blockedPct ? '<div style="width:' + blockedPct + '%;background:var(--amber)"></div>' : '') +
    (skippedPct ? '<div style="width:' + skippedPct + '%;background:var(--border)"></div>' : '');

  document.getElementById('run-modal-stats').innerHTML =
    '<span style="color:var(--green)">✅ ' + passed + ' zaliczone</span>' +
    (failed  ? '<span style="color:var(--red)">❌ ' + failed  + ' niezaliczone</span>' : '') +
    (blocked ? '<span style="color:var(--amber)">⏸ ' + blocked + ' zablokowane</span>' : '') +
    (skipped ? '<span style="color:var(--text-dim)">— ' + skipped + ' pominięte</span>' : '') +
    '<span style="color:var(--text-dim);margin-left:auto">Razem: ' + total + ' TC</span>';

  var tableEl = document.getElementById('run-modal-table');
  if (run.cases && run.cases.length) {
    var rows = run.cases.map(function(c, i) {
      var res   = c.result || '';
      var icon  = { passed: '✅', failed: '❌', blocked: '⏸' }[res] || '—';
      var color = { passed: 'var(--green)', failed: 'var(--red)', blocked: 'var(--amber)' }[res] || 'var(--text-dim)';
      var catLabel = { happy: 'happy', edge: 'edge', negative: 'neg' }[c.category] || '';
      var catColor = { happy: 'var(--green)', edge: 'var(--amber)', negative: 'var(--red)' }[c.category] || 'var(--text-dim)';
      return '<tr class="run-result-row">' +
        '<td class="run-result-num">' + String(i + 1).padStart(2, '0') + '</td>' +
        '<td class="run-result-status" style="color:' + color + '">' + icon + '</td>' +
        '<td class="run-result-title">' + esc(c.title) +
          (catLabel ? ' <span style="font-size:9px;color:' + catColor + ';opacity:.6">[' + catLabel + ']</span>' : '') +
        '</td></tr>';
    }).join('');
    tableEl.innerHTML = '<div class="run-modal-section-label">Przypadki testowe</div>' +
      '<table class="run-result-table"><tbody>' + rows + '</tbody></table>';
  } else {
    tableEl.innerHTML = '<div style="font-size:11px;color:var(--text-dim);padding:8px 0">Nie udało się pobrać szczegółów — otwórz run w Qase ↗</div>';
  }

  // Auto-fill TW comment
  var lines = [];
  lines.push('Test Run #' + run.runId + ' [' + (run.qaseCode || '—') + ']');
  lines.push('Data: ' + dateStr);
  if (run.taskName) lines.push('Zadanie: TW #' + run.taskId + ' ' + run.taskName);
  lines.push('Wyniki: ' + passed + ' ✅ / ' + failed + ' ❌ / ' + blocked + ' ⏸ / ' + skipped + ' pominięto  (razem: ' + total + ' TC)');
  if (run.cases && run.cases.length) {
    lines.push('');
    lines.push('Szczegóły:');
    run.cases.forEach(function(c, i) {
      var icon = { passed: '✅', failed: '❌', blocked: '⏸' }[c.result || ''] || '—';
      lines.push(String(i + 1).padStart(2, '0') + '. ' + icon + ' ' + c.title);
    });
  }
  document.getElementById('run-modal-comment').value = lines.join('\n');
  document.getElementById('run-modal-qase-link').href =
    run.publicLink || ('https://app.qase.io/run/' + esc(run.qaseCode) + '/dashboard/' + run.runId);

  // Show/hide Rerun button
  var rerunBtn = document.getElementById('run-modal-rerun-btn');
  if (rerunBtn) rerunBtn.style.display = (run.cases && run.cases.length) ? '' : 'none';
}

export async function openRunModal(globalIdx) {
  var run = (state.testRunHistory || [])[globalIdx];
  if (!run) return;
  _runModalIdx = globalIdx;

  document.getElementById('run-modal-overlay').classList.add('open');

  // For Qase-only runs (no case details), auto-fetch from Qase
  if (!run.cases && run.fromQase) {
    document.getElementById('run-modal-title').textContent = 'Test Run #' + run.runId;
    document.getElementById('run-modal-sub').textContent = 'Pobieranie danych z Qase...';
    document.getElementById('run-modal-bar').innerHTML = '';
    document.getElementById('run-modal-stats').innerHTML = '';
    document.getElementById('run-modal-comment').value = '';
    document.getElementById('run-modal-table').innerHTML =
      '<div style="color:var(--text-dim);font-size:11px;padding:8px 0">⟳ Pobieranie przypadków testowych z Qase...</div>';
    var rerunBtn = document.getElementById('run-modal-rerun-btn');
    if (rerunBtn) rerunBtn.style.display = 'none';

    try {
      await _fetchAndMergeRunCases(run, globalIdx);
    } catch(e) { /* show stats-only below */ }

    run = state.testRunHistory[globalIdx]; // re-read — may now have .cases
  }

  _renderRunModal(run, globalIdx);
}

export function closeRunModal() {
  document.getElementById('run-modal-overlay').classList.remove('open');
  _runModalIdx = null;
}

export function rerunFromHistory(idx) {
  var index = (idx != null) ? idx : _runModalIdx;
  var run = index != null ? (state.testRunHistory || [])[index] : null;
  if (!run || !run.cases || !run.cases.length) return;

  state.currentSessionTCs = {
    qaseCode: run.qaseCode,
    taskId: run.taskId,
    cases: run.cases.map(function(c) {
      return { id: c.id, title: c.title, category: c.category || 'happy', result: null };
    })
  };
  saveSessionTCs();
  closeRunModal();
  renderSessionTCs();
  toast('Przypadki załadowane — możesz uruchomić nowy Test Run', 'success');
}

export async function sendRunModalToTW() {
  var comment = (document.getElementById('run-modal-comment').value || '').trim();
  if (!comment) { toast('Treść komentarza jest pusta', 'error'); return; }
  if (!state.currentTask) { toast('Brak aktywnego zadania', 'error'); return; }

  var btn = document.getElementById('run-modal-send-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Wysyłanie...'; }

  try {
    await twPostJson('/tasks/' + state.currentTask.id + '/comments.json', {
      comment: { body: comment, notify: [] }
    });
    toast('✓ Wyniki wysłane do TW', 'success');
    if (btn) { btn.disabled = false; btn.textContent = '✓ Wysłano'; }
    setTimeout(function() { if (btn) btn.textContent = '💬 Wyślij do TW'; }, 3000);
  } catch(e) {
    toast('Błąd TW: ' + e.message, 'error');
    if (btn) { btn.disabled = false; btn.textContent = '💬 Wyślij do TW'; }
  }
}

export async function sendTCResultsToTW() {
  var tcs = state.currentSessionTCs;
  if (!tcs || !tcs.cases.length) { toast('Brak przypadków testowych', 'error'); return; }
  if (!state.currentTask) { toast('Brak aktywnego zadania', 'error'); return; }
  if (!cfg.tw_key) { toast('Brak klucza Teamwork API', 'error'); return; }

  var btn = document.getElementById('btn-send-tc-tw');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Wysyłanie...'; }

  var cases = tcs.cases;
  var catIcons = { happy: '✅', edge: '⚠️', negative: '❌' };
  var resultIcons = { passed: '✅', failed: '❌', blocked: '⏸', null: '⬜' };

  var body = '## Wyniki testów QA\n---\n\n';
  var passed = 0, failed = 0, blocked = 0, skipped = 0;
  cases.forEach(function(c) {
    var icon = resultIcons[c.result] || '⬜';
    body += icon + ' ' + c.title + '\n';
    if (c.result === 'passed') passed++;
    else if (c.result === 'failed') failed++;
    else if (c.result === 'blocked') blocked++;
    else skipped++;
  });
  body += '\n---\n✅ ' + passed + '  ❌ ' + failed + '  ⏸ ' + blocked + '  ⬜ ' + skipped + '  z ' + cases.length + ' przypadków';

  try {
    await twPostJson('/tasks/' + state.currentTask.id + '/comments.json', { comment: { body: body, notify: [] } });
    toast('✓ Wyniki TC wysłane do TW jako komentarz', 'success');
  } catch(e) {
    toast('Błąd TW: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Wyślij do TW (' + cases.filter(function(c){return c.result;}).length + '/' + cases.length + ')'; }
  }
}

// ── @mention support for TC preview ──────────────────────────────────────────
var _tcPeopleCache = null;  // [{id, name, handle}] for current project
var _tcNotifyList  = [];    // personIds to notify
var _tcMentionMap  = {};    // handle → personId

async function _fetchTCPeople() {
  if (_tcPeopleCache) return _tcPeopleCache;
  var projectId = state.currentProject && state.currentProject.id;
  if (!projectId || !cfg.tw_key) return [];
  try {
    var data = await twGet('/projects/' + projectId + '/people.json');
    _tcPeopleCache = (data.people || []).map(function(p) {
      var first = p['first-name'] || p.firstName || '';
      var last  = p['last-name']  || p.lastName  || '';
      var handle = first + (last ? last.charAt(0) : '');
      return { id: p.id, name: (first + ' ' + last).trim(), handle: handle };
    }).filter(function(p) { return p.name; });
    return _tcPeopleCache;
  } catch(e) { return []; }
}

export function tcPreviewInput() {
  var ta   = document.getElementById('tc-preview-body');
  var drop = document.getElementById('tc-preview-drop');
  if (!ta || !drop) return;

  var before = ta.value.substring(0, ta.selectionStart);
  var match  = before.match(/@([^@\s]*)$/);
  if (!match) { drop.style.display = 'none'; return; }

  // If people not yet fetched, trigger fetch and retry when done
  if (!_tcPeopleCache) {
    _fetchTCPeople().then(function() { tcPreviewInput(); });
    return;
  }

  var query  = match[1].toLowerCase();
  var people = _tcPeopleCache || [];
  var hits   = people.filter(function(p) {
    return p.name.toLowerCase().replace(' ', '').includes(query) ||
           p.name.toLowerCase().includes(query) ||
           (p.handle && p.handle.toLowerCase().includes(query));
  }).slice(0, 7);

  if (!hits.length) { drop.style.display = 'none'; return; }

  drop.innerHTML = hits.map(function(p) {
    var handle = p.handle || '';
    var label  = esc(p.name) + (handle ? ' <span style="color:var(--text-dim);font-size:10px">@' + esc(handle) + '</span>' : '');
    var safeHandle = handle.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
    var safeName   = p.name.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
    return '<div class="mon-people-item"'
      + ' onmousedown="event.preventDefault();tcPreviewSelectPerson(' + p.id + ',\'' + safeHandle + '\',\'' + safeName + '\')">'
      + label + '</div>';
  }).join('');
  drop.style.display = 'block';
}

export function tcPreviewKeydown(e) {
  var drop = document.getElementById('tc-preview-drop');
  if (!drop || drop.style.display === 'none') return;
  if (e.key === 'Escape') { drop.style.display = 'none'; }
  if (e.key === 'Tab' || e.key === 'Enter') {
    var first = drop.querySelector('.mon-people-item');
    if (first) { e.preventDefault(); first.dispatchEvent(new MouseEvent('mousedown')); }
  }
}

export function tcPreviewSelectPerson(personId, personHandle, personName) {
  var ta   = document.getElementById('tc-preview-body');
  var drop = document.getElementById('tc-preview-drop');
  if (!ta) return;

  var mention = personHandle || personName || '';
  var pos     = ta.selectionStart;
  var before  = ta.value.substring(0, pos);
  var after   = ta.value.substring(pos);
  var newBefore = before.replace(/@([^@\s]*)$/, '@' + mention + ' ');
  ta.value = newBefore + after;
  ta.selectionStart = ta.selectionEnd = newBefore.length;
  ta.focus();

  if (_tcNotifyList.indexOf(personId) === -1) _tcNotifyList.push(personId);
  if (mention) _tcMentionMap[mention] = personId;
  if (drop) drop.style.display = 'none';
}

export function previewTCResultsForTW() {
  var tcs = state.currentSessionTCs;
  if (!tcs || !tcs.cases.length) { toast('Brak przypadków testowych', 'error'); return; }
  if (!state.currentTask) { toast('Brak aktywnego zadania', 'error'); return; }

  var cases = tcs.cases;
  var activeCases = cases.filter(function(c) { return c.result === 'passed' || c.result === 'failed' || c.result === 'blocked'; });

  var taskId = state.currentTask ? state.currentTask.id : null;
  var lastRun = (state.testRunHistory || []).slice().reverse().find(function(r) { return r.taskId == taskId; });
  var qaseRunLine = '';
  if (lastRun) {
    qaseRunLine = lastRun.publicLink || ('https://app.qase.io/run/' + lastRun.qaseCode + '/dashboard/' + lastRun.runId);
  }

  var lines = ['@PM', 'Zweryfikowałem zmiany na środowisku **X**'];
  if (qaseRunLine) {
    lines.push('');
    lines.push('**Raport Qase:**');
    lines.push(qaseRunLine);
  }
  lines.push('');
  lines.push('Wykonałem następujące przypadki testowe:');
  activeCases.forEach(function(c, i) {
    var icon = { passed: '✅', failed: '❌', blocked: '⏸' }[c.result];
    lines.push((i + 1) + '. ' + icon + ' ' + c.title);
  });

  var passed = activeCases.filter(function(c) { return c.result === 'passed'; }).length;
  var failed = activeCases.filter(function(c) { return c.result === 'failed'; }).length;
  var blocked = activeCases.filter(function(c) { return c.result === 'blocked'; }).length;
  // (summary shown as table footer row when sent to TW)

  // Append TW subtasks (podzadania loaded from TW API for this task)
  if (_twSubtasks.length) {
    lines.push('');
    lines.push('**Zgłoszone błędy (' + _twSubtasks.length + '):**');
    _twSubtasks.forEach(function(s, i) {
      lines.push((i + 1) + '. ' + s.content + ' — ' + cfg.tw_domain + '/tasks/' + s.id);
    });
  }

  // Reset @mention state for fresh modal open
  _tcNotifyList.length = 0;
  _tcMentionMap = {};
  _tcPeopleCache = null;
  _fetchTCPeople(); // pre-fetch in background

  var textarea = document.getElementById('tc-preview-body');
  if (textarea) textarea.value = lines.join('\n');
  document.getElementById('tc-preview-overlay').classList.add('open');
}

export function closeTCPreview() {
  document.getElementById('tc-preview-overlay').classList.remove('open');
}

export async function confirmSendTCResultsToTW() {
  if (!cfg.tw_key) { toast('Brak klucza Teamwork API', 'error'); return; }
  var body = (document.getElementById('tc-preview-body').value || '').trim();
  if (!body) { toast('Treść komentarza jest pusta', 'error'); return; }

  var btn = document.getElementById('tc-preview-send-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Wysyłanie...'; }

  try {
    // Convert plain text with inline formatting to HTML
    var htmlBody = body
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/@([\wĄąĆćĘęŁłŃńÓóŚśŹźŻż]+)/g, function(match, handle) {
        var pid = _tcMentionMap[handle];
        if (!pid) return match;
        return '<a href="/app/people/' + pid + '" target="_blank" rel="noopener noreferrer nofollow" data-mention="true" contenteditable="false">@' + handle + '</a>';
      })
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(środowisku\s+)(?!<)(\S+)/g, '$1<strong>$2</strong>');

    // Process line-by-line: consecutive TC lines (N. ✅/❌/⏸ Title) → HTML table
    var tcIconColor = { '✅': '#edfdf3', '❌': '#fdf2f2', '⏸': '#fef9ed' };
    var tcIconLabel = { '✅': 'Passed', '❌': 'Failed', '⏸': 'Blocked' };
    var rawLines = htmlBody.split('\n');
    var htmlParts = [];
    var i = 0;
    while (i < rawLines.length) {
      var tcMatch = rawLines[i].match(/^(\d+)\.\s+(✅|❌|⏸)\s+(.+)$/);
      if (tcMatch) {
        var rows = [];
        while (i < rawLines.length && (tcMatch = rawLines[i].match(/^(\d+)\.\s+(✅|❌|⏸)\s+(.+)$/))) {
          rows.push({ n: tcMatch[1], icon: tcMatch[2], title: tcMatch[3] });
          i++;
        }
        var tbl = '<table style="border-collapse:collapse;width:100%;margin:6px 0;font-size:13px">'
          + '<thead><tr style="background:#f0f0f0">'
          + '<th style="text-align:center;padding:5px 8px;border:1px solid #ddd;width:36px;font-weight:600">Nr</th>'
          + '<th style="text-align:left;padding:5px 12px;border:1px solid #ddd;font-weight:600">Przypadek testowy</th>'
          + '<th style="text-align:center;padding:5px 8px;border:1px solid #ddd;width:80px;font-weight:600">Wynik</th>'
          + '</tr></thead><tbody>';
        var passed = 0, failed = 0, blocked = 0;
        rows.forEach(function(r) {
          if (r.icon === '✅') passed++;
          else if (r.icon === '❌') failed++;
          else if (r.icon === '⏸') blocked++;
          tbl += '<tr style="background:' + (tcIconColor[r.icon] || '#fff') + '">'
            + '<td style="text-align:center;padding:5px 8px;border:1px solid #ddd;color:#888;font-size:11px">' + r.n + '</td>'
            + '<td style="padding:5px 12px;border:1px solid #ddd">' + r.title + '</td>'
            + '<td style="text-align:center;padding:5px 8px;border:1px solid #ddd;font-size:11px;font-weight:600;color:#555">' + r.icon + ' ' + (tcIconLabel[r.icon] || '') + '</td>'
            + '</tr>';
        });
        // Summary row
        tbl += '<tr style="background:#f0f0f0;font-weight:600">'
          + '<td style="padding:5px 8px;border:1px solid #ddd" colspan="2" style="text-align:right;padding:5px 12px;border:1px solid #ddd;font-size:12px">Razem: ' + rows.length + ' TC</td>'
          + '<td style="text-align:center;padding:5px 8px;border:1px solid #ddd;font-size:12px">✅ ' + passed + '&nbsp;&nbsp;❌ ' + failed + (blocked ? '&nbsp;&nbsp;⏸ ' + blocked : '') + '</td>'
          + '</tr>';
        tbl += '</tbody></table>';
        htmlParts.push(tbl);
      } else {
        htmlParts.push('<p>' + rawLines[i] + '</p>');
        i++;
      }
    }
    var htmlBodyWrapped = htmlParts.join('');

    // Upload screenshots and append as HTML <img> tags (not markdown — body is HTML)
    if (state.sessionTCScreenshots && state.sessionTCScreenshots.length) {
      for (var si = 0; si < state.sessionTCScreenshots.length; si++) {
        try {
          var imgUrl = await twUploadInlineImage(state.sessionTCScreenshots[si].file);
          htmlBodyWrapped += '<p><img src="' + imgUrl + '" alt="' + esc(state.sessionTCScreenshots[si].name) + '"></p>';
        } catch(e) { /* skip failed uploads */ }
      }
    }

    var notifyIds = _tcNotifyList.slice();

    await twPostJson('/tasks/' + state.currentTask.id + '/comments.json', { comment: { body: htmlBodyWrapped, 'content-type': 'HTML', notify: notifyIds } });
    state.sessionTCScreenshots = [];
    _renderTcScreenshots();
    toast('✓ Wyniki TC wysłane do TW jako komentarz', 'success');
    closeTCPreview();
    _reloadComments(state.currentTask.id);

    // Close the Qase test run
    var taskId = state.currentTask ? state.currentTask.id : null;
    var lastRun = (state.testRunHistory || []).slice().reverse().find(function(r) { return r.taskId == taskId; });
    if (lastRun && cfg.qase_key) {
      try {
        await qasePost('/run/' + lastRun.qaseCode + '/' + lastRun.runId + '/complete', {});
        toast('✓ Test Run #' + lastRun.runId + ' zamknięty w Qase', 'success');
        renderTestRunHistory();
      } catch(e) {
        console.warn('Qase run close failed:', e.message);
      }
    }
  } catch(e) {
    toast('Błąd TW: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Wyślij do TW'; }
  }
}

export async function submitTestRun() {
  var tcs = state.currentSessionTCs;
  if (!tcs || !tcs.cases.length) return;

  var btn = document.getElementById('btn-submit-run');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Tworzenie...'; }

  try {
    var runTitle = state.currentTask
      ? 'TW #' + state.currentTask.id + ': ' + state.currentTask.content
      : 'Test Run ' + new Date().toLocaleDateString('pl-PL');

    // If TCs weren't sent to Qase yet — create suite + cases first
    if (!tcs.qaseCode) {
      try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }
      var p = state.currentProject;
      var qaseCode = p ? (state.mappings[p.id] || state.mappings[String(p.id)]) : null;
      if (!qaseCode) throw new Error('Brak mapowania projektu do Qase — skonfiguruj w Ustawieniach');
      if (!cfg.qase_key) throw new Error('Brak klucza Qase API');

      var suiteRes = await qasePost('/suite/' + qaseCode, { title: runTitle });
      var suiteId = suiteRes.result?.id;
      if (!suiteId) throw new Error('Nie udało się utworzyć suite w Qase');

      var createdIds = [];
      for (var ci = 0; ci < tcs.cases.length; ci++) {
        try {
          var cr = await qasePost('/case/' + qaseCode, {
            title: tcs.cases[ci].title,
            suite_id: suiteId,
            behavior: tcs.cases[ci].category === 'negative' ? 2 : 1,
            type: 1
          });
          var cid = cr.result?.id;
          if (cid) { tcs.cases[ci].id = cid; createdIds.push(cid); }
        } catch(e) {}
      }
      tcs.qaseCode = qaseCode;
      tcs.suiteId = suiteId;
      saveSessionTCs();
    }

    var runRes = await qasePost('/run/' + tcs.qaseCode, {
      title: runTitle,
      cases: tcs.cases.filter(function(c) { return c.id; }).map(function(c) { return c.id; })
    });
    var runId = runRes.result?.id;
    if (!runId) throw new Error('Nie udało się utworzyć Test Run w Qase');

    var results = tcs.cases.filter(function(c) { return c.result && c.id; }).map(function(c) {
      return { case_id: c.id, status: c.result };
    });

    if (results.length) {
      await qasePost('/result/' + tcs.qaseCode + '/' + runId + '/bulk', { results: results });
    }

    // Fetch public_link if available (only populated when user enables Share Report in Qase UI)
    var publicLink = null;
    try {
      var runDetails = await qaseGet('/run/' + tcs.qaseCode + '/' + runId);
      var runResult = runDetails.result || {};
      publicLink = runResult.public_link || runResult.publicLink || null;
    } catch(e) { /* non-critical */ }

    toast('✓ Test Run utworzony w Qase (' + results.length + ' wyników)', 'success');
    if (btn) { btn.disabled = false; btn.textContent = 'Wyślij do Qase'; }
    state.testRunHistory = state.testRunHistory || [];
    state.testRunHistory.push({
      qaseCode: tcs.qaseCode,
      runId: runId,
      publicLink: publicLink,
      taskId: state.currentTask ? state.currentTask.id : null,
      taskName: state.currentTask ? state.currentTask.content : '',
      date: new Date().toISOString(),
      cases: tcs.cases.slice()
    });
    saveTestRuns();
    saveSessionTCs();
    renderSessionTCs();
    renderTestRunHistory();

  } catch(e) {
    toast('Błąd Qase: ' + e.message, 'error');
    if (btn) { btn.disabled = false; btn.textContent = '🚀 Utwórz Test Run w Qase'; }
  }
}

// ── Bug tab system (TEAMWORK | QASE) ─────────────────────────────────────────

var _activeTab = 'tw';
var _twSubtasks = [];
var _twSubtasksLoaded = false;
var _twTagFilter = 'all';
var _qaseLoaded = false;

export function switchBugTab(tab) {
  _activeTab = tab;
  document.querySelectorAll('.bug-tab-btn').forEach(function(b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  var twPane  = document.getElementById('bug-pane-tw');
  var qPane   = document.getElementById('bug-pane-qase');
  var twCount = document.getElementById('tw-subtasks-count');
  var qCount  = document.getElementById('session-bugs-count');
  if (twPane)  twPane.style.display  = tab === 'tw'   ? '' : 'none';
  if (qPane)   qPane.style.display   = tab === 'qase' ? '' : 'none';
  if (twCount) twCount.style.display = tab === 'tw'   ? '' : 'none';
  if (qCount)  qCount.style.display  = tab === 'qase' ? '' : 'none';
  if (tab === 'tw' && !_twSubtasksLoaded && state.currentTask) {
    _loadTwSubtasks(state.currentTask.id);
  }
  if (tab === 'qase' && !_qaseLoaded && state.currentTask) {
    renderSessionBugs();
  }
  var reloadBtn = document.getElementById('tw-reload-btn');
  if (reloadBtn) reloadBtn.style.display = tab === 'tw' ? '' : 'none';
  var qaseReloadBtn = document.getElementById('qase-reload-btn');
  if (qaseReloadBtn) qaseReloadBtn.style.display = tab === 'qase' ? '' : 'none';
}

export async function reloadTwSubtasks(showToast) {
  if (!state.currentTask) return;
  _twSubtasksLoaded = false;
  await _loadTwSubtasks(state.currentTask.id);
  if (showToast) toast('Zsynchronizowano z Teamwork', 'success');
}

async function _loadTwSubtasks(taskId) {
  var el = document.getElementById('tw-subtasks-list');
  if (!el) return;
  el.innerHTML = '<div style="padding:28px;text-align:center"><div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div></div>';
  try {
    var data = await twGet('/tasks/' + taskId + '/subtasks.json');
    var items = data['todo-items'] || [];
    // Only show subtasks tagged "QA" — dev subtasks without QA tag are irrelevant here
    _twSubtasks = items.filter(function(item) {
      return _getItemTags(item).some(function(t) { return t.name === 'QA'; });
    });
    _twSubtasksLoaded = true;
    _buildTwTagPills();
    _renderTwSubtasks();
    _updateTwCount();
  } catch(e) {
    el.innerHTML = '<div class="empty" style="padding:20px"><div class="empty-text">Nie udało się załadować podzadań</div>'
      + '<div class="empty-sub" style="color:var(--red);margin-top:4px">' + esc(e.message) + '</div></div>';
  }
}

function _updateTwCount() {
  var el = document.getElementById('tw-subtasks-count');
  if (!el) return;
  var open   = _twSubtasks.filter(function(i) { return !i.completed; }).length;
  var closed = _twSubtasks.filter(function(i) { return i.completed; }).length;
  el.innerHTML =
    '<span style="color:var(--orange)">' + open + ' otwarte</span>' +
    (closed ? ' · <span style="color:var(--green)">' + closed + ' ukończone</span>' : '') +
    ' · <span style="color:var(--text-dim)">' + _twSubtasks.length + ' łącznie</span>';
}

function _getItemTags(item) {
  return (item.tags || []).map(function(t) {
    return { name: t.name || String(t), color: t.color || '#888888' };
  });
}

function _buildTwTagPills() {
  var el = document.getElementById('tw-tag-filters');
  if (!el) return;
  var tagMap = {};
  _twSubtasks.forEach(function(item) {
    _getItemTags(item).forEach(function(t) {
      if (!tagMap[t.name]) tagMap[t.name] = t.color;
    });
  });
  var tags = Object.keys(tagMap);
  if (!tags.length) { el.innerHTML = ''; el.style.display = 'none'; return; }
  el.style.display = '';
  var html = '<button class="tw-filter-pill active" data-filter="all" onclick="filterTwSubtasks(\'all\')">Wszystkie</button>';
  tags.forEach(function(name) {
    var color = tagMap[name];
    html += '<button class="tw-filter-pill" data-filter="' + esc(name) + '" onclick="filterTwSubtasks(\'' + esc(name) + '\')" style="--tc:' + esc(color) + '">' + esc(name) + '</button>';
  });
  el.innerHTML = html;
  _twTagFilter = 'all';
}

export function filterTwSubtasks(filter) {
  _twTagFilter = filter;
  document.querySelectorAll('#tw-tag-filters .tw-filter-pill').forEach(function(b) {
    b.classList.toggle('active', b.dataset.filter === filter);
  });
  _renderTwSubtasks();
}

function _renderTwSubtasks() {
  var el = document.getElementById('tw-subtasks-list');
  if (!el) return;

  var filtered = _twSubtasks.filter(function(item) {
    if (_twTagFilter === 'all') return true;
    return _getItemTags(item).some(function(t) { return t.name === _twTagFilter; });
  });
  var open   = filtered.filter(function(i) { return !i.completed; });
  var closed = filtered.filter(function(i) { return i.completed; });

  if (!filtered.length) {
    if (_twSubtasks.length) {
      el.innerHTML = '<div class="empty" style="padding:24px"><div class="empty-text">Brak podzadań z tagiem <strong>' + esc(_twTagFilter) + '</strong></div></div>';
    } else {
      el.innerHTML = _happyEmptyHtml('Brak zgłoszonych błędów w Teamwork');
    }
    return;
  }

  var html = open.map(_renderTwSubItem).join('');
  if (closed.length) {
    html += '<div class="tw-sub-sep">Ukończone (' + closed.length + ')</div>';
    html += closed.map(_renderTwSubItem).join('');
  }
  el.innerHTML = html;
}

function _renderTwSubItem(item) {
  var isCompleted = item.completed === true || item.completed === 'true' || item.completed === 1;
  var tags  = _getItemTags(item);
  var title = item.content || 'Podzadanie #' + item.id;
  var twUrl = (cfg.tw_domain || 'https://your-domain.teamwork.com') + '/app/tasks/' + item.id;

  var date = '';
  try {
    var raw = item['created-on'] || item.createdAt || item['last-changed-on'] || '';
    if (raw) date = new Date(raw).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch(e2) {}

  var tagHtml = tags.map(function(t) {
    return '<span class="tw-sub-tag" style="color:' + esc(t.color) + ';background:' + esc(t.color) + '18;border-color:' + esc(t.color) + '44">' + esc(t.name) + '</span>';
  }).join('');

  var dotCls   = isCompleted ? 'tw-sub-dot done'  : 'tw-sub-dot open';
  var itemCls  = 'tw-sub-item' + (isCompleted ? ' tw-sub-done' : '');
  var assignee = item['responsible-party-names']
    ? '<span class="tw-sub-assignee">👤 ' + esc(item['responsible-party-names']) + '</span>'
    : '';

  return '<div class="' + itemCls + '">'
    + '<span class="' + dotCls + '"></span>'
    + '<div class="tw-sub-body">'
    + '<div class="tw-sub-title-row">'
    + '<a class="tw-sub-link" href="' + esc(twUrl) + '" target="_blank" rel="noopener">' + esc(title) + '</a>'
    + (tagHtml ? '<div class="tw-sub-tags">' + tagHtml + '</div>' : '')
    + '</div>'
    + '<div class="tw-sub-meta">'
    + (date ? '<span>' + esc(date) + '</span>' : '')
    + assignee
    + '<a class="tw-sub-tw-link" href="' + esc(twUrl) + '" target="_blank" rel="noopener">↗ TW #' + item.id + '</a>'
    + '</div>'
    + '</div>'
    + '</div>';
}

// ── Task context panel (description + comments from TW) ──────────────────────

export async function loadTaskContext(taskId) {
  // Reset tab state for new task
  _twSubtasks = [];
  _twSubtasksLoaded = false;
  _twTagFilter = 'all';
  _qaseLoaded = false;
  state.sessionTCScreenshots = [];
  _renderTcScreenshots();
  switchBugTab('tw');
  _loadTwSubtasks(taskId);

  var movePanel    = document.getElementById('ctx-move-panel');
  var descPanel    = document.getElementById('ctx-desc-panel');
  var descBody     = document.getElementById('ctx-desc-body');
  var commPanel    = document.getElementById('ctx-comments-panel');
  var commBody     = document.getElementById('ctx-comments-body');
  var countEl      = document.getElementById('ctx-comments-count');
  if (!descPanel || !commPanel) return;

  // Show move panel and async-load workflow stages
  if (movePanel) {
    movePanel.style.display = 'block';
    var moveSel = document.getElementById('ctx-move-sel');
    var moveErr = document.getElementById('ctx-move-error');
    if (moveSel) moveSel.innerHTML = '<option value="">Ładowanie...</option>';
    if (moveErr) moveErr.style.display = 'none';
    var projectId = state.currentProject && state.currentProject.id;
    var assigneeSel = document.getElementById('ctx-assignee-sel');
    if (assigneeSel) assigneeSel.innerHTML = '<option value="">Ładowanie...</option>';
    if (projectId) {
      (async function() {
        try {
          var results2 = await Promise.all([
            twGet('/projects/api/v3/projects/' + projectId + '/workflows.json?include=stages'),
            twGet('/projects/api/v3/tasks/' + taskId + '.json'),
            twGet('/projects/' + projectId + '/people.json'),
            twGet('/tasks/' + taskId + '.json')
          ]);
          var wfData = results2[0];
          var taskV3 = results2[1].task || results2[1];
          var people = results2[2].people || [];
          var taskV1 = results2[3]['todo-item'] || {};

          // Stages
          var wf = (wfData.workflows || []).find(function(w) { return w.projectSpecific; }) || (wfData.workflows || [])[0];
          state._sessionWorkflowId = wf ? wf.id : null;
          var stagesMap = wf ? ((wfData.included || {}).stages || {}) : {};
          var stageOrder = ['Define','To do next','In progress','Code Review','Test','Client Review','On hold / blocked'];
          var stages = Object.values(stagesMap).sort(function(a, b) {
            var ai = stageOrder.indexOf(a.name), bi = stageOrder.indexOf(b.name);
            if (ai === -1) ai = 99; if (bi === -1) bi = 99;
            return ai - bi;
          });
          var ws = taskV3.workflowStages && taskV3.workflowStages[0];
          var currentStageId = ws ? ws.stageId : null;
          var currentVal = (currentStageId === 0 || currentStageId === '0') ? 'backlog' : (currentStageId ? 'stage_' + currentStageId : '');
          var opts = '<option value="">— wybierz etap —</option>'
            + stages.map(function(s) { return '<option value="stage_' + s.id + '">' + esc(s.name) + '</option>'; }).join('')
            + '<option value="backlog">Backlog</option>'
            + '<option value="done">✓ Gotowe (zamknij zadanie)</option>';
          if (moveSel) {
            moveSel.innerHTML = opts;
            if (currentVal) moveSel.value = currentVal;
          }

          // Assignees — use v1 responsible-party-id (reliable)
          var currentAssigneeId = String(taskV1['responsible-party-id'] || taskV1['responsible-party-ids'] || '').split(',')[0].trim();
          if (assigneeSel) {
            assigneeSel.innerHTML = '<option value="">— brak przypisania —</option>'
              + people.map(function(p) {
                  var name = ((p['first-name'] || '') + ' ' + (p['last-name'] || '')).trim();
                  return '<option value="' + p.id + '">' + esc(name) + '</option>';
                }).join('');
            if (currentAssigneeId) assigneeSel.value = currentAssigneeId;
          }
        } catch(e) {
          if (moveSel) moveSel.innerHTML = '<option value="">Błąd ładowania</option>';
          if (assigneeSel) assigneeSel.innerHTML = '<option value="">Błąd ładowania</option>';
        }
      })();
    }
  }

  var loader = '<div class="ldots" style="padding:10px 0"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';
  descBody.innerHTML = loader;
  commBody.innerHTML = loader;
  if (countEl) countEl.textContent = '';

  // Markdown → HTML converter (TW subset)
  var sanitize = sanitizeHtml;

  try {
    var results = await Promise.all([
      twGet('/tasks/' + taskId + '.json'),
      twGet('/tasks/' + taskId + '/comments.json?pageSize=500')
    ]);
    var taskItem = results[0]['todo-item'] || {};
    var comments = results[1].comments || [];


    // ── Description panel ──
    var rawDesc = (taskItem['description'] || '').trim();
    var descHtml = rawDesc ? sanitize(mdToHtml(rawDesc)) : '';
    descBody.innerHTML = descHtml
      ? '<div class="ctx-desc ctx-html">' + descHtml + '</div>'
      : '<div class="ctx-no-desc">Brak opisu zadania.</div>';

    // ── Comments panel ──
    if (countEl && comments.length) countEl.textContent = comments.length;

    if (!comments.length) {
      commBody.innerHTML = '<div class="ctx-no-desc">Brak komentarzy.</div>';
    } else {
      var html = '';
      comments.slice().reverse().forEach(function(c) {
        var author  = ((c['author-firstname'] || '') + ' ' + (c['author-lastname'] || '')).trim() || 'Anonim';
        var dt      = c.datetime ? new Date(c.datetime).toLocaleString('pl-PL', {
          day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
        }) : '';
        var bodyHtml = sanitize(c['html-body'] || c.body || '');

        html += '<div class="ctx-comment">';
        html += '<div class="ctx-comment-meta"><span class="ctx-comment-author">' + esc(author) + '</span>';
        if (dt) html += '<span class="ctx-comment-date">' + esc(dt) + '</span>';
        html += '</div>';
        html += '<div class="ctx-comment-body ctx-html">' + bodyHtml + '</div>';
        html += '</div>';
      });
      commBody.innerHTML = html;
    }

  } catch(e) {
    var err = '<div class="ctx-error">Nie udało się załadować: ' + esc(e.message) + '</div>';
    descBody.innerHTML = err;
    commBody.innerHTML = err;
  }

  loadTaskNotes(taskId);
}

// ── Per-task notes ────────────────────────────────────────────
var _noteDebounce = null;

export function loadTaskNotes(taskId) {
  var panel = document.getElementById('ctx-notes-panel');
  var textarea = document.getElementById('ctx-notes-textarea');
  if (!panel || !textarea) return;
  var key = 'qa_notes_' + taskId;
  textarea.value = ls(key) || '';
  textarea.oninput = function() {
    clearTimeout(_noteDebounce);
    _noteDebounce = setTimeout(function() {
      ls(key, textarea.value);
    }, 500);
  };
}

// ── Move task to workflow stage ───────────────────────────────────────────────

export async function sessionMoveTask() {
  var sel    = document.getElementById('ctx-move-sel');
  var btn    = document.getElementById('ctx-move-btn');
  var errEl  = document.getElementById('ctx-move-error');
  if (!sel || !sel.value) return;

  var val = sel.value;
  var taskId = state.currentTask && state.currentTask.id;
  var projectId = state.currentProject && state.currentProject.id;
  if (!taskId) return;

  if (errEl) errEl.style.display = 'none';
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }

  try {
    if (val === 'done') {
      await twPostJson('/tasks/' + taskId + '/complete.json', {}, 'PUT');
      toast('✓ Zadanie zamknięte', 'success');
    } else if (val === 'backlog' || val.startsWith('stage_')) {
      var stageId = val === 'backlog' ? 0 : parseInt(val.replace('stage_', ''));
      var wfId = state._sessionWorkflowId;
      if (!wfId) {
        var wfResp = await twGet('/projects/api/v3/projects/' + projectId + '/workflows.json');
        var wf0 = (wfResp.workflows || []).find(function(w) { return w.projectSpecific; }) || (wfResp.workflows || [])[0];
        wfId = wf0 && wf0.id;
        state._sessionWorkflowId = wfId;
      }
      if (!wfId) throw new Error('Nie znaleziono workflow dla projektu');
      await twPostJson('/projects/api/v3/tasks/' + taskId + '/workflows/' + wfId + '.json',
        { workflowId: wfId, stageId: stageId, positionAfterTask: 0 }, 'PATCH');
      toast(val === 'backlog' ? '✓ Przeniesiono na Backlog' : '✓ Zadanie przeniesione', 'success');
    }
    if (btn) { btn.disabled = false; btn.textContent = 'Zastosuj'; }
  } catch(e) {
    if (errEl) { errEl.textContent = 'Błąd: ' + e.message; errEl.style.display = 'block'; }
    if (btn) { btn.disabled = false; btn.textContent = 'Zastosuj'; }
  }
}

// ── Change task assignee ───────────────────────────────────────────────────────

export async function sessionChangeAssignee() {
  var sel = document.getElementById('ctx-assignee-sel');
  var btn = document.getElementById('ctx-assignee-btn');
  var errEl = document.getElementById('ctx-assignee-error');
  var taskId = state.currentTask && state.currentTask.id;
  if (!taskId || !sel) return;
  if (errEl) errEl.style.display = 'none';
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }
  try {
    await twPutJson('/tasks/' + taskId + '.json', { 'todo-item': { 'responsible-party-id': sel.value } });
    toast('✓ Przypisanie zaktualizowane', 'success');
  } catch(e) {
    if (errEl) { errEl.textContent = 'Błąd: ' + e.message; errEl.style.display = 'block'; }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '→'; }
  }
}
