import { cfg, state } from '../config.js';
import { qaseGet, qasePatch } from '../api/qase.js';
import { ls, saveBugs } from '../storage.js';
import { renderBugItem } from './session.js';
import { updateBugCount, esc, toast } from '../utils.js';

// ── Tabs ──────────────────────────────────────────────────────
var _bugsTab = 'qase'; // 'qase' | 'tw'

export function setBugsTab(tab) {
  _bugsTab = tab;
  ['qase', 'tw'].forEach(function(t) {
    var el = document.getElementById('bugs-tab-' + t);
    if (el) el.classList.toggle('active', t === tab);
  });
  // Show/hide Qase-only controls
  var syncBtn = document.getElementById('btn-sync-qase');
  var selectBtn = document.getElementById('btn-bugs-select');
  var bulkBar = document.getElementById('bugs-bulk-bar');
  if (syncBtn) syncBtn.style.display = tab === 'qase' ? '' : 'none';
  if (selectBtn) selectBtn.style.display = tab === 'qase' ? '' : 'none';
  if (bulkBar) bulkBar.style.display = 'none';
  _selectMode = false;
  _selectedIds.clear();
  applyBugsFilter();
}

// ── Bulk close ────────────────────────────────────────────────
var _selectMode = false;
var _selectedIds = new Set();

export function toggleBugsSelectMode() {
  _selectMode = !_selectMode;
  _selectedIds.clear();
  var btn = document.getElementById('btn-bugs-select');
  var bulkBar = document.getElementById('bugs-bulk-bar');
  if (btn) btn.textContent = _selectMode ? 'Anuluj' : 'Zaznacz';
  if (bulkBar) bulkBar.style.display = _selectMode ? 'flex' : 'none';
  applyBugsFilter(); // re-render with/without checkboxes
}

export function selectAllBugs() {
  if (!_selectMode) return;
  var checkboxes = document.querySelectorAll('.bug-bulk-cb');
  checkboxes.forEach(function(cb) {
    cb.checked = true;
    _selectedIds.add(cb.dataset.bugid);
  });
  _updateBulkCount();
}

export function onBugCheckboxChange(bugId, checked) {
  if (checked) _selectedIds.add(bugId);
  else _selectedIds.delete(bugId);
  _updateBulkCount();
}

function _updateBulkCount() {
  var el = document.getElementById('bulk-close-btn');
  if (el) el.textContent = 'Zamknij zaznaczone (' + _selectedIds.size + ')';
}

export async function bulkCloseBugs() {
  if (!_selectedIds.size) { toast('Nie zaznaczono żadnych bugów', 'error'); return; }
  var btn = document.getElementById('bulk-close-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Zamykanie...'; }

  var allBugs = state.bugs.filter(function(b) {
    return b.qaseId && b.qaseCode && _selectedIds.has(String(b.id));
  });

  if (!allBugs.length) {
    toast('Zaznaczone bugi nie mają ID Qase — nie można zamknąć', 'error');
    if (btn) { btn.disabled = false; _updateBulkCount(); }
    return;
  }

  var failed = 0;
  await Promise.all(allBugs.map(async function(b) {
    try {
      await qasePatch('/defect/' + b.qaseCode + '/status/' + b.qaseId, { status: 'resolved' });
      b.qaseStatus = 'resolved';
    } catch(e) {
      failed++;
    }
  }));

  saveBugs();
  _selectedIds.clear();
  _selectMode = false;
  var bulkBar = document.getElementById('bugs-bulk-bar');
  if (bulkBar) bulkBar.style.display = 'none';
  var selectBtn = document.getElementById('btn-bugs-select');
  if (selectBtn) selectBtn.textContent = 'Zaznacz';
  applyBugsFilter();
  if (failed) toast('Zamknięto częściowo — ' + failed + ' błędów', 'error');
  else toast('Zamknięto ' + allBugs.length + ' bugów', 'success');
  if (btn) { btn.disabled = false; btn.textContent = 'Zamknij zaznaczone (0)'; }
}

export async function loadAllBugsFromQase() {
  var el = document.getElementById('all-bugs-list');
  var sub = document.getElementById('all-bugs-sub');
  var btn = document.getElementById('btn-sync-qase');

  // Load mappings from localStorage first
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }

  // Show local bugs immediately — don't block on Qase
  renderBugsGrouped(state.bugs, el);
  if (sub) sub.textContent = state.bugs.length + ' błąd(ów) lokalnie';

  var mappedCodes = Object.values(state.mappings).filter(Boolean);

  if (!cfg.qase_key || !mappedCodes.length) {
    if (btn) { btn.disabled = false; btn.textContent = '↺ Sync z Qase'; }
    return;
  }

  if (sub) sub.textContent = 'Synchronizacja z Qase...';
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Ładowanie...'; }

  var allRemote = [];

  for (var i = 0; i < mappedCodes.length; i++) {
    var code = mappedCodes[i];
    try {
      var data = await qaseGet('/defect/' + code + '?limit=100');
      var defects = (data.result && data.result.entities) ? data.result.entities : [];
      defects.forEach(function(d) {
        allRemote.push({ d: d, code: code });
      });
    } catch(e) {
      console.warn('Failed to fetch defects for', code, e.message);
    }
  }

  var localQaseIds = {};
  state.bugs.forEach(function(b) {
    if (b.qaseId) localQaseIds[b.qaseId + '_' + b.qaseCode] = b;
  });

  var addedCount = 0;
  allRemote.forEach(function(item) {
    var d = item.d;
    var code = item.code;
    var key = d.id + '_' + code;
    var existing = localQaseIds[key];
    if (existing) {
      existing.qaseStatus = d.status || 'open';
      existing.title = d.title || existing.title;
    } else {
      var severityMap = { blocker: 1, critical: 2, major: 3, minor: 4, trivial: 5 };
      state.bugs.unshift({
        id: 'qase-' + d.id + '-' + code,
        title: d.title || 'Defect #' + d.id,
        report: d.actual_result || '',
        env: extractEnvFromTags(d.tags),
        severity: severityMap[(d.severity || '').toLowerCase()] || 3,
        twTaskId: extractTwTaskId(d.tags),
        twProjectId: getTwProjectIdByCode(code),
        twProjectName: getProjectNameByCode(code),
        qaseId: d.id,
        qaseCode: code,
        qaseStatus: d.status || 'open',
        createdAt: d.created_at || new Date().toISOString(),
        sentToQase: true,
        fromQase: true
      });
      addedCount++;
    }
  });

  saveBugs();
  renderAllBugsList(allRemote.length);
  if (sub) sub.textContent = allRemote.length + ' defekt(ów) w Qase · ' + state.bugs.length + ' łącznie';
  if (btn) { btn.disabled = false; btn.textContent = '↺ Sync z Qase'; }
  if (addedCount > 0) updateBugCount();
}

export function extractEnvFromTags(tags) {
  if (!tags) return '—';
  var envs = ['PROD', 'PREPROD', 'STAGE', 'DEV'];
  for (var i = 0; i < envs.length; i++) {
    if (tags.some && tags.some(function(t) { return (t.title || t).toUpperCase() === envs[i]; })) return envs[i];
  }
  return '—';
}

export function extractTwTaskId(tags) {
  if (!tags) return null;
  for (var i = 0; i < tags.length; i++) {
    var t = tags[i].title || tags[i];
    var m = String(t).match(/^tw-task-(\d+)$/);
    if (m) return parseInt(m[1]);
  }
  return null;
}

export function getTwProjectIdByCode(qaseCode) {
  for (var id in state.mappings) {
    if (state.mappings[id] === qaseCode) return id;
  }
  return null;
}

export function getProjectNameByCode(qaseCode) {
  var twId = getTwProjectIdByCode(qaseCode);
  if (!twId) return qaseCode;
  var p = state.projects.find(function(p) { return String(p.id) === String(twId); });
  return p ? p.name : qaseCode;
}

var _sortCol = 'task';
var _sortDir = 1;

export function setBugsSort(col) {
  if (_sortCol === col) _sortDir = -_sortDir;
  else { _sortCol = col; _sortDir = 1; }
  applyBugsFilter();
}

function _sortBugs(bugs) {
  var statusOrder = { open: 0, in_progress: 1, resolved: 2, closed: 2, invalid: 3 };
  return bugs.slice().sort(function(a, b) {
    var v = 0;
    if (_sortCol === 'task')          v = (a.twTaskId || 0) - (b.twTaskId || 0);
    else if (_sortCol === 'title')    v = (a.title || '').localeCompare(b.title || '');
    else if (_sortCol === 'severity') v = (a.severity || 3) - (b.severity || 3);
    else if (_sortCol === 'status') {
      v = (statusOrder[a.qaseStatus] !== undefined ? statusOrder[a.qaseStatus] : 0)
        - (statusOrder[b.qaseStatus] !== undefined ? statusOrder[b.qaseStatus] : 0);
    } else if (_sortCol === 'date')   v = new Date(a.createdAt) - new Date(b.createdAt);
    return v * _sortDir;
  });
}

function _th(label, col) {
  var active = _sortCol === col;
  return '<th class="bt-th' + (active ? ' bt-th-active' : '') + '" onclick="setBugsSort(\'' + col + '\')">'
    + label + (active ? (_sortDir === 1 ? ' ↑' : ' ↓') : '') + '</th>';
}

function renderBugsGrouped(bugs, el) {
  if (!bugs.length) {
    var emptyMsg = _bugsTab === 'tw'
      ? '<div class="empty"><div class="empty-icon">🔵</div><div class="empty-text">Brak bugów powiązanych z Teamwork</div><div class="empty-sub">Bugi pojawiają się tutaj gdy zostaną wysłane do TW w sesji testowej</div></div>'
      : '<div class="empty"><div class="empty-icon">🐛</div><div class="empty-text">Brak zgłoszonych błędów</div><div class="empty-sub">Bugi pojawiają się tutaj po zgłoszeniu w sesji testowej</div></div>';
    el.innerHTML = emptyMsg;
    return;
  }

  var severityLabels = {1:'Blocker',2:'Critical',3:'Major',4:'Minor',5:'Trivial'};
  var severityColors = {1:'var(--red)',2:'rgba(239,68,68,.7)',3:'var(--amber)',4:'rgba(16,185,129,.8)',5:'var(--text-dim)'};
  var statusMap = {open:'Otwarte',in_progress:'W toku',resolved:'Zamknięte',closed:'Zamknięte',invalid:'Invalid'};
  var statusColor = {open:'var(--red)',in_progress:'var(--amber)',resolved:'var(--green)',closed:'var(--green)',invalid:'var(--text-dim)'};

  // Group by project preserving order
  var byProject = {};
  var projectOrder = [];
  bugs.forEach(function(b) {
    var proj = b.twProjectName || (b.twProjectId ? 'Projekt #' + b.twProjectId : 'Bez projektu');
    if (!byProject[proj]) { byProject[proj] = []; projectOrder.push(proj); }
    byProject[proj].push(b);
  });
  projectOrder.sort(function(a, b) { return a.localeCompare(b); });

  var hasCb = _selectMode && _bugsTab === 'qase';
  var html = '';
  projectOrder.forEach(function(proj) {
    var projBugs = _sortBugs(byProject[proj]);
    html += '<div class="bt-project-block">'
      + '<div class="bugs-project-header">' + esc(proj)
      + ' <span style="font-weight:400;color:var(--text-dim);font-size:10px;text-transform:none;letter-spacing:0">(' + projBugs.length + ')</span></div>'
      + '<div class="bt-wrap"><table class="bt"><colgroup>'
      + '<col style="width:200px"><col><col style="width:90px"><col style="width:90px"><col style="width:100px"><col style="width:90px">'
      + (hasCb ? '<col style="width:36px">' : '')
      + '</colgroup><thead><tr>'
      + _th('Task TW', 'task')
      + _th('Tytuł buga', 'title')
      + _th('Severity', 'severity')
      + _th('Status', 'status')
      + '<th class="bt-th">Qase</th>'
      + _th('Data', 'date')
      + (hasCb ? '<th class="bt-th"></th>' : '')
      + '</tr></thead><tbody>';

    projBugs.forEach(function(b) {
      var isClosed = b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid';
      var jsName = (b.twTaskName || '').replace(/\\/g,'\\\\').replace(/'/g,"\\'");
      var jsProjName = (b.twProjectName || '').replace(/\\/g,'\\\\').replace(/'/g,"\\'");
      var rowClick = b.twTaskId
        ? ' onclick="if(!event.target.closest(\'a,button,input\'))navigateToBugTask(' + b.twTaskId + ',\'' + jsName + '\',' + (b.twProjectId||'null') + ',\'' + jsProjName + '\')"'
        : '';

      var taskCell = b.twTaskId
        ? '<a href="' + (cfg.tw_domain||'') + '/tasks/' + b.twTaskId + '" target="_blank" rel="noopener" class="bt-link">#' + b.twTaskId
          + (b.twTaskName ? '<br><span class="bt-task-name">' + esc(b.twTaskName) + '</span>' : '') + '</a>'
        : '<span style="color:var(--text-dim)">—</span>';

      var st = b.qaseStatus || (b.qaseId ? 'open' : null);
      var statusCell = st
        ? '<span style="color:' + (statusColor[st]||'var(--text-dim)') + ';font-size:10px;white-space:nowrap">' + (statusMap[st]||st) + '</span>'
        : '<span style="color:var(--text-dim);font-size:10px">lokalny</span>';

      var qaseCell = b.qaseId
        ? '<a href="https://app.qase.io/defect/' + esc(b.qaseCode) + '?id=' + b.qaseId + '" target="_blank" rel="noopener" class="bt-link">' + esc(b.qaseCode) + ' #' + b.qaseId + '</a>'
        : '<span style="color:var(--text-dim)">—</span>';

      var date = '—';
      try { date = new Date(b.createdAt).toLocaleDateString('pl-PL'); } catch(e) {}

      var sev = b.severity || 3;
      var sevCell = '<span style="color:' + (severityColors[sev]||'var(--amber)') + ';font-size:10px;font-weight:600">' + (severityLabels[sev]||'Major') + '</span>';

      var cbCell = '';
      if (hasCb) {
        var bugKey = String(b.id);
        cbCell = b.qaseId
          ? '<td class="bt-td"><input type="checkbox" class="bug-bulk-cb" data-bugid="' + esc(bugKey) + '" onchange="onBugCheckboxChange(\'' + esc(bugKey) + '\',this.checked)" style="accent-color:var(--orange)"></td>'
          : '<td class="bt-td"></td>';
      }

      html += '<tr class="bt-row' + (isClosed ? ' bt-row-closed' : '') + '"' + (b.twTaskId ? ' style="cursor:pointer"' : '') + rowClick + '>'
        + '<td class="bt-td">' + taskCell + '</td>'
        + '<td class="bt-td bt-title">' + esc(b.title || 'Bug #' + b.id) + '</td>'
        + '<td class="bt-td" style="white-space:nowrap">' + sevCell + '</td>'
        + '<td class="bt-td">' + statusCell + '</td>'
        + '<td class="bt-td">' + qaseCell + '</td>'
        + '<td class="bt-td bt-date">' + date + '</td>'
        + cbCell
        + '</tr>';
    });
    html += '</tbody></table></div></div>';
  });
  el.innerHTML = html;
}

function getFilteredBugs() {
  var search = ((document.getElementById('bugs-search') || {}).value || '').toLowerCase();
  var status = (document.getElementById('bugs-filter-status') || {}).value || '';
  var severity = (document.getElementById('bugs-filter-severity') || {}).value || '';
  return state.bugs.filter(function(b) {
    // Tab filter
    if (_bugsTab === 'qase' && !b.qaseId) return false;
    if (_bugsTab === 'tw' && !b.twTaskId) return false;
    if (search && !(b.title || '').toLowerCase().includes(search)) return false;
    if (status) {
      var s = b.qaseStatus || 'open';
      if (s !== status) return false;
    }
    if (severity && String(b.severity) !== severity) return false;
    return true;
  });
}

export function applyBugsFilter() {
  var el = document.getElementById('all-bugs-list');
  if (!el) return;
  renderBugsGrouped(getFilteredBugs(), el);
}

export function renderAllBugsLocal() {
  var el = document.getElementById('all-bugs-list');
  var sub = document.getElementById('all-bugs-sub');
  if (sub) sub.textContent = state.bugs.length + ' błąd(ów) lokalnie · kliknij "Sync z Qase" aby załadować z Qase';
  applyBugsFilter();
}

export function renderAllBugsList(qaseTotal) {
  applyBugsFilter();
}

export function renderAllBugs() { loadAllBugsFromQase(); }
export function syncAllBugsFromQase() { loadAllBugsFromQase(); }
