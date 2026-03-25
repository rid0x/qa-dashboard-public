import { cfg, state } from '../config.js';
import { twGet, twPostJson } from '../api/teamwork.js';
import { esc, toast } from '../utils.js';
import { githubGetSecurityPatches, githubSaveSecurityPatches } from '../api/github.js';
import { saveSessionTCs } from '../storage.js';

var STORAGE_KEY = 'qa_security_patches';

var _spSortCol = null;
var _spSortDirs = {};
var _collapsedPatches = JSON.parse(localStorage.getItem('qa_sp_collapsed') || '{}');
var _colWidths = JSON.parse(localStorage.getItem('qa_sp_col_widths') || '{}');

var PROJ_W = 180;
var VERS_W = 90;

function _getW(key) {
  var def = key.startsWith('patch_') ? 400 : 160;
  return _colWidths[key] !== undefined ? _colWidths[key] : def;
}

var STATUS_RANK = {
  'Zaproponowano - zaakceptowano': 0,
  'W trakcie realizacji': 1,
  'Zaproponowano - oczekiwanie na odpowiedź': 2,
  'Ukończono': 3,
  'Zaproponowano - odrzucono': 4,
  'Brak możliwości realizacji': 5,
  'Nie zaproponowano': 6,
  '': 7
};

var TASK_DESC = '**Opis:**\n\nWdrożenie aktualizacji bezpieczeństwa dla sklepu.\n\nZadanie obejmuje instalację najnowszego patcha bezpieczeństwa w celu usunięcia znanych podatności, które mogą narazić sklep na potencjalne ataki lub utratę danych. Aktualizacja zostanie wdrożona zgodnie z wcześniej uzyskaną zgodą.\n\n**Cel biznesowy:**\n\nZapewnienie ciągłości bezawaryjnego działania sklepu oraz zwiększenie bezpieczeństwa, co przekłada się na budowanie zaufania wśród klientów.\n\n**Wpływ:**\n\nWCAG: ❌\n\nSEO: ❌\n\n**Zakres prac:**\n\n- Przeprowadzenie aktualizacji bezpieczeństwa.\n- Testy QA.\n\n**Estymacja:**\n\nŁącznie: 2.70/3.45/4.70 WH\nAnaliza: 0.20/0.20/0.20 WH\nBE: 1.5/2/3 WH\nQA: 1/1.25/1.5 WH';

var DEFAULT_DATA = {
  patches: [
    { id: 'p1', label: '14.10.2025' },
    { id: 'p2', label: '9.01.2026 (zgoda ogólna)' },
    { id: 'p3', label: '11.03.2026' }
  ],
  projects: [
    // Example projects — replace with your own
    { name: 'demo-shop.example.com', version: '2.4.8-p3' },
    { name: 'sample-store.example.com', version: '2.4.7-p8' },
    { name: 'test-project.example.com', version: '2.4.6-p6' }
  ],
  entries: {
    'demo-shop.example.com__p1': { twTaskId: '', status: 'Completed', notes: '' },
    'sample-store.example.com__p1': { twTaskId: '', status: 'In progress', notes: '' },
    'test-project.example.com__p1': { twTaskId: '', status: 'Proposed', notes: '' }
  }
};

// ── Internal state ──────────────────────────────────────────────────────────
var _data = null;
var _createModal = { projectName: null, patchId: null, twProjectId: null, tasklists: [] };

function _load() {
  if (_data) return _data;
  // Start with hardcoded DEFAULT_DATA as immediate fallback
  _data = JSON.parse(JSON.stringify(DEFAULT_DATA));
  // Overlay user status/notes changes from localStorage
  var raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      var saved = JSON.parse(raw);
      if (saved && saved.entries) {
        Object.keys(saved.entries).forEach(function(k) {
          var s = saved.entries[k];
          if (_data.entries[k]) {
            // Keep twTaskId from defaults, only take status/notes from saved
            if (s.status) _data.entries[k].status = s.status;
            if (s.notes) _data.entries[k].notes = s.notes;
          } else {
            _data.entries[k] = s;
          }
        });
      }
    } catch(e) { /* ignore corrupt localStorage */ }
  }
  return _data;
}

function _save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(_data));
  _syncToGitHub();
}

var _ghSaving = false;
function _syncToGitHub() {
  if (_ghSaving) return;
  _ghSaving = true;
  var snapshot = JSON.parse(JSON.stringify(_data));
  githubSaveSecurityPatches(snapshot).then(function(ok) {
    _ghSaving = false;
    var el = document.getElementById('sp-gh-status');
    if (el) { el.textContent = ok ? '\u2713 GitHub' : '\u2014 GitHub'; el.className = 'sp-gh-status' + (ok ? ' sp-gh-ok' : ''); }
  }).catch(function() { _ghSaving = false; });
}

function _entry(projectName, patchId) {
  var key = projectName + '__' + patchId;
  if (!_data.entries[key]) {
    _data.entries[key] = { twTaskId: '', status: '', notes: '' };
  }
  return _data.entries[key];
}

// ── Status helpers ───────────────────────────────────────────────────────────
var STATUS_LIST = [
  'Nie zaproponowano',
  'Zaproponowano - oczekiwanie na odpowiedź',
  'Zaproponowano - odrzucono',
  'Zaproponowano - zaakceptowano',
  'W trakcie realizacji',
  'Ukończono',
  'Brak możliwości realizacji',
  ''
];

function _statusClass(status) {
  if (status === 'Ukończono') return 'sp-status-done';
  if (status === 'Zaproponowano - zaakceptowano') return 'sp-status-accepted';
  if (status === 'Zaproponowano - oczekiwanie na odpowiedź') return 'sp-status-waiting';
  if (status === 'Zaproponowano - odrzucono') return 'sp-status-rejected';
  if (status === 'Brak możliwości realizacji') return 'sp-status-impossible';
  if (status === 'Nie zaproponowano') return 'sp-status-none';
  if (status === 'W trakcie realizacji') return 'sp-status-inprogress';
  return 'sp-status-empty';
}

function _statusGroup(status) {
  if (status === 'Ukończono') return 'done';
  if (status === 'Zaproponowano - zaakceptowano') return 'accepted';
  if (status === 'Zaproponowano - oczekiwanie na odpowiedź') return 'waiting';
  if (status === 'Zaproponowano - odrzucono') return 'rejected';
  if (status === 'Brak możliwości realizacji') return 'impossible';
  if (status === 'Nie zaproponowano') return 'none';
  if (status === 'W trakcie realizacji') return 'inprogress';
  return 'empty';
}

// ── Apply defaults from static JSON ──────────────────────────────────────────
function _applyDefaults(defaults) {
  if (!defaults || !_data) return;
  // Projects and patches always come from defaults JSON
  if (defaults.projects) _data.projects = defaults.projects;
  if (defaults.patches) _data.patches = defaults.patches;
  // Entries: defaults twTaskId/status/notes fill in, user changes preserved
  if (defaults.entries) {
    Object.keys(defaults.entries).forEach(function(k) {
      var d = defaults.entries[k];
      if (!_data.entries[k]) {
        _data.entries[k] = { twTaskId: d.twTaskId || '', status: d.status || '', notes: d.notes || '' };
      } else {
        // twTaskId ALWAYS comes from defaults JSON
        if (d.twTaskId) _data.entries[k].twTaskId = d.twTaskId;
        // Fill empty status/notes from defaults
        if (!_data.entries[k].status && d.status) _data.entries[k].status = d.status;
        if (!_data.entries[k].notes && d.notes) _data.entries[k].notes = d.notes;
      }
    });
  }
}

// ── Render ───────────────────────────────────────────────────────────────────
export function loadSecurityPatches() {
  _load();
  _render();

  var el = document.getElementById('sp-gh-status');

  // 1) Fetch sp-defaults.json (static file deployed with app — source of truth)
  fetch('/sp-defaults.json?' + Date.now())
    .then(function(r) { return r.ok ? r.json() : null; })
    .then(function(defaults) {
      if (defaults) {
        _applyDefaults(defaults);
        _save();
        _render();
      }
    })
    .catch(function() { /* static file fetch failed, use hardcoded DEFAULT_DATA */ });

  // 2) Sync status/notes from GitHub backup
  if (el) { el.textContent = '\u27F3 GitHub'; el.className = 'sp-gh-status'; }
  githubGetSecurityPatches().then(function(remote) {
    if (!remote) {
      if (el) { el.textContent = '\u2014 GitHub'; el.className = 'sp-gh-status'; }
      return;
    }
    // Only take status/notes from GitHub, never twTaskId
    if (remote.entries) {
      Object.keys(remote.entries).forEach(function(k) {
        var re = remote.entries[k];
        if (_data.entries[k]) {
          if (re.status && !_data.entries[k].status) _data.entries[k].status = re.status;
          if (re.notes && !_data.entries[k].notes) _data.entries[k].notes = re.notes;
        }
      });
    }
    _save();
    _render();
    if (el) { el.textContent = '\u2713 GitHub'; el.className = 'sp-gh-status sp-gh-ok'; }
  }).catch(function() {
    if (el) { el.textContent = '\u2014 GitHub'; el.className = 'sp-gh-status'; }
  });
}

function _render() {
  var container = document.getElementById('sp-body');
  if (!container) return;

  var d = _data;
  var patches = d.patches;

  // Default sort: last patch column
  if (!_spSortCol && patches.length) {
    _spSortCol = 'patch_' + patches[patches.length - 1].id;
  }

  // Sort projects
  var _curDir = _spSortDirs[_spSortCol] || 1;
  var projects = d.projects.slice().sort(function(a, b) {
    if (_spSortCol.slice(0, 6) === 'patch_') {
      var pid = _spSortCol.slice(6);
      var ea = d.entries[a.name + '__' + pid];
      var eb = d.entries[b.name + '__' + pid];
      var ra = STATUS_RANK[(ea && ea.status) || ''];
      var rb = STATUS_RANK[(eb && eb.status) || ''];
      if (ra === undefined) ra = 7;
      if (rb === undefined) rb = 7;
      if (ra !== rb) return (ra - rb) * _curDir;
      return (a.name || '').localeCompare(b.name || '');
    }
    var va = _spSortCol === 'version' ? (a.version || '') : (a.name || '');
    var vb = _spSortCol === 'version' ? (b.version || '') : (b.name || '');
    if (va < vb) return -_curDir;
    if (va > vb) return _curDir;
    return 0;
  });

  // Build column counters
  var counters = {};
  patches.forEach(function(p) {
    counters[p.id] = { done: 0, accepted: 0, inprogress: 0, waiting: 0, rejected: 0, impossible: 0, none: 0 };
  });
  projects.forEach(function(proj) {
    patches.forEach(function(p) {
      var e = d.entries[proj.name + '__' + p.id];
      if (!e) return;
      var g = _statusGroup(e.status);
      if (counters[p.id][g] !== undefined) counters[p.id][g]++;
    });
  });

  function sortArrow(col) {
    var dir = _spSortDirs[col] || 1;
    if (_spSortCol !== col) return '<span class="sp-sort-arr sp-sort-none">\u21C5</span>';
    return '<span class="sp-sort-arr">' + (dir === 1 ? '\u2191' : '\u2193') + '</span>';
  }

  container.style.setProperty('--sp-proj-w', PROJ_W + 'px');

  // colgroup — controls actual column widths in table-layout:fixed
  var colgroup = '<colgroup>';
  colgroup += '<col style="width:' + PROJ_W + 'px">';
  colgroup += '<col style="width:' + VERS_W + 'px">';
  patches.forEach(function(p) {
    if (_collapsedPatches[p.id]) {
      colgroup += '<col style="width:38px">';
    } else {
      colgroup += '<col data-col="patch_' + p.id + '" style="width:' + _getW('patch_' + p.id) + 'px">';
    }
  });
  colgroup += '</colgroup>';

  var html = '<div class="sp-table-wrap"><table class="sp-table">' + colgroup + '<thead><tr>';
  html += '<th class="sp-th sp-col-project sp-sortable" onclick="spSortBy(\'project\')">Projekt ' + sortArrow('project') + '</th>';
  html += '<th class="sp-th sp-col-version sp-sortable" onclick="spSortBy(\'version\')">Wersja ' + sortArrow('version') + '</th>';

  patches.forEach(function(p) {
    var c = counters[p.id];
    var collapsed = !!_collapsedPatches[p.id];
    var pSortKey = 'patch_' + p.id;
    if (collapsed) {
      html += '<th class="sp-th sp-patch-col-collapsed" title="' + esc(p.label) + ' — kliknij by rozwinąć">';
      html += '<div class="sp-collapsed-hdr">';
      html += '<button class="sp-collapse-btn" onclick="spTogglePatch(\'' + p.id + '\')" title="Rozwiń">&#9654;</button>';
      html += '<span class="sp-collapsed-date" ondblclick="event.stopPropagation();spEditPatchLabel(\'' + p.id + '\',this)">' + esc(p.label) + '</span>';
      html += '</div></th>';
    } else {
      html += '<th class="sp-th sp-col-patch">';
      html += '<div class="sp-patch-hrow">';
      html += '<div class="sp-patch-label sp-sortable" onclick="spPatchLabelClick(event,\'' + pSortKey + '\',\'' + p.id + '\',this)">' + esc(p.label) + ' ' + sortArrow(pSortKey) + '</div>';
      html += '<button class="sp-collapse-btn" onclick="spTogglePatch(\'' + p.id + '\')" title="Zwiń">&#9664;</button>';
      html += '</div>';
      html += '<div class="sp-patch-counters">';
      html += '<span class="sp-cnt sp-cnt-done" title="Ukończono"><span class="sp-dot" style="background:#10b981"></span>' + c.done + '</span>';
      html += '<span class="sp-cnt sp-cnt-accepted" title="Zaakceptowano"><span class="sp-dot" style="background:#60a5fa"></span>' + c.accepted + '</span>';
      html += '<span class="sp-cnt sp-cnt-inprogress" title="W trakcie realizacji"><span class="sp-dot" style="background:var(--violet)"></span>' + c.inprogress + '</span>';
      html += '<span class="sp-cnt sp-cnt-waiting" title="Oczekiwanie"><span class="sp-dot" style="background:var(--orange)"></span>' + c.waiting + '</span>';
      html += '<span class="sp-cnt sp-cnt-rejected" title="Odrzucono"><span class="sp-dot" style="background:var(--red)"></span>' + c.rejected + '</span>';
      if (c.none) html += '<span class="sp-cnt sp-cnt-none" title="Nie zaproponowano"><span class="sp-dot" style="background:var(--text-dim)"></span>' + c.none + '</span>';
      html += '</div>';
      html += '<div class="sp-resize-handle" data-col="patch_' + p.id + '"></div>';
      html += '</th>';
    }
  });

  html += '</tr></thead><tbody>';

  projects.forEach(function(proj) {
    html += '<tr class="sp-row">';
    html += '<td class="sp-td sp-col-project sp-sticky-1"><span class="sp-project-name">' + esc(proj.name) + '</span></td>';
    html += '<td class="sp-td sp-col-version sp-sticky-2"><span class="sp-version">' + esc(proj.version || '\u2014') + '</span></td>';

    patches.forEach(function(p) {
      var collapsed = !!_collapsedPatches[p.id];
      if (collapsed) {
        html += '<td class="sp-td sp-patch-col-collapsed"></td>';
        return;
      }
      var entry = d.entries[proj.name + '__' + p.id] || { twTaskId: '', status: '', notes: '' };
      var statusCls = _statusClass(entry.status);
      var cellId = 'sp-u-' + (proj.name + '_' + p.id).replace(/[^a-zA-Z0-9]/g, '_');
      html += '<td class="sp-td sp-col-patch">';
      html += '<div class="sp-cell">';

      // Line 1: status
      if (entry.status) {
        html += '<span class="sp-status ' + statusCls + '" onclick="spOpenStatusDrop(this,\'' + esc(proj.name) + '\',\'' + esc(p.id) + '\')">' + esc(entry.status) + '</span>';
      } else {
        html += '<span class="sp-status sp-status-empty" onclick="spOpenStatusDrop(this,\'' + esc(proj.name) + '\',\'' + esc(p.id) + '\')">— ustaw status</span>';
      }

      // Line 2: task link / notes / actions
      html += '<div class="sp-cell-bottom">';
      if (entry.twTaskId) {
        var domain = cfg.tw_domain || '';
        html += '<a class="sp-task-link" href="' + esc(domain) + '/tasks/' + esc(entry.twTaskId) + '" target="_blank" rel="noopener">#' + esc(entry.twTaskId) + '</a>';
      }
      if (entry.notes) {
        html += '<span class="sp-notes">' + esc(entry.notes) + '</span>';
      }
      if (!entry.twTaskId) {
        html += '<button class="sp-url-btn" onclick="var e=document.getElementById(\'' + cellId + '\');e.style.display=\'block\';this.style.display=\'none\'">Ustaw URL</button>';
        html += '<button class="sp-create-btn" onclick="spCreateTask(\'' + esc(proj.name) + '\',\'' + esc(p.id) + '\')">+ Utwórz</button>';
      }
      html += '</div>';

      if (!entry.twTaskId) {
        html += '<div id="' + cellId + '" class="sp-url-inp-wrap" style="display:none">';
        html += '<input class="sp-link-input" type="text" placeholder="Wklej URL lub ID zadania TW..." onblur="spSetTaskLink(\'' + esc(proj.name) + '\',\'' + esc(p.id) + '\',this.value)" autofocus>';
        html += '</div>';
      }

      html += '</div></td>';
    });

    html += '</tr>';
  });

  html += '</tbody></table></div>';
  container.innerHTML = html;
  _initResize();
}

// ── Column resize ─────────────────────────────────────────────────────────────
function _initResize() {
  var spBody = document.getElementById('sp-body');
  if (!spBody) return;
  spBody.querySelectorAll('.sp-resize-handle').forEach(function(handle) {
    var colKey = handle.getAttribute('data-col');
    var colEl = spBody.querySelector('col[data-col="' + colKey + '"]');
    var th = handle.parentElement;
    if (!colEl) return;
    handle.addEventListener('mousedown', function(e) {
      e.preventDefault();
      e.stopPropagation();
      var startX = e.clientX;
      var startW = parseInt(colEl.style.width, 10) || th.offsetWidth;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      function onMove(ev) {
        var newW = Math.max(80, startW + ev.clientX - startX);
        colEl.style.width = newW + 'px';
      }
      function onUp(ev) {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        var finalW = Math.max(80, startW + ev.clientX - startX);
        _colWidths[colKey] = finalW;
        localStorage.setItem('qa_sp_col_widths', JSON.stringify(_colWidths));
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  });
}

// ── Status dropdown ──────────────────────────────────────────────────────────
var _dropEl = null;

export function spOpenStatusDrop(triggerEl, projectName, patchId) {
  // Close existing
  _closeStatusDrop();

  var drop = document.createElement('div');
  drop.className = 'sp-status-drop';

  STATUS_LIST.forEach(function(s) {
    var item = document.createElement('div');
    item.className = 'sp-status-drop-item';
    if (!s) {
      item.textContent = '— brak —';
      item.className += ' sp-status-drop-empty';
    } else {
      item.className += ' ' + _statusClass(s);
      item.textContent = s;
    }
    item.addEventListener('click', function(ev) {
      ev.stopPropagation();
      spUpdateStatus(projectName, patchId, s);
      _closeStatusDrop();
    });
    drop.appendChild(item);
  });

  document.body.appendChild(drop);
  _dropEl = drop;

  // Position below trigger
  var rect = triggerEl.getBoundingClientRect();
  drop.style.top = (rect.bottom + window.scrollY + 4) + 'px';
  drop.style.left = (rect.left + window.scrollX) + 'px';

  setTimeout(function() {
    document.addEventListener('click', _closeStatusDrop, { once: true });
  }, 0);
}

function _closeStatusDrop() {
  if (_dropEl) { _dropEl.remove(); _dropEl = null; }
}

export function spUpdateStatus(projectName, patchId, status) {
  _load();
  var e = _entry(projectName, patchId);
  e.status = status;
  _save();
  _render();
}

export function spUpdateNotes(projectName, patchId, value) {
  _load();
  var e = _entry(projectName, patchId);
  e.notes = value;
  _save();
}

// ── Add patch ────────────────────────────────────────────────────────────────
export function spAddPatch() {
  var label = prompt('Podaj etykietę nowego patcha (np. 15.03.2026):');
  if (!label || !label.trim()) return;
  _load();
  var id = 'p' + Date.now();
  _data.patches.push({ id: id, label: label.trim() });
  _save();
  _render();
  toast('Dodano patch: ' + label.trim(), 'success');
}

var _patchClickTimer = null;
export function spPatchLabelClick(e, sortKey, patchId, el) {
  e.stopPropagation();
  if (_patchClickTimer) {
    clearTimeout(_patchClickTimer);
    _patchClickTimer = null;
    spEditPatchLabel(patchId, el);
  } else {
    _patchClickTimer = setTimeout(function() {
      _patchClickTimer = null;
      spSortBy(sortKey);
    }, 280);
  }
}

export function spEditPatchLabel(patchId, el) {
  var patch = _data.patches.find(function(p) { return p.id === patchId; });
  if (!patch) return;
  var cur = patch.label;
  el.innerHTML = '<input class="tc-edit-input" value="' + esc(cur) + '" style="min-width:80px;font-size:11px"'
    + ' onclick="event.stopPropagation()"'
    + ' onblur="spSavePatchLabel(\'' + patchId + '\',this.value)"'
    + ' onkeydown="if(event.key===\'Enter\')this.blur();if(event.key===\'Escape\'){event.stopPropagation();spSavePatchLabel(\'' + patchId + '\',\'\')}">';
  var inp = el.querySelector('input');
  inp.focus();
  inp.select();
}

export function spSavePatchLabel(patchId, value) {
  value = (value || '').trim();
  var patch = _data.patches.find(function(p) { return p.id === patchId; });
  if (patch && value) {
    patch.label = value;
    _save();
  }
  _render();
}

// ── Create task modal ─────────────────────────────────────────────────────────
export function spCreateTask(projectName, patchId) {
  _load();
  var patch = _data.patches.find(function(p) { return p.id === patchId; });
  if (!patch) return;

  _createModal.projectName = projectName;
  _createModal.patchId = patchId;
  _createModal.twProjectId = null;
  _createModal.tasklists = [];
  _createModal.tasklistId = null;
  _createModal.workflowId = null;
  _createModal.defineStageId = null;

  var taskName = 'Patch bezpiecze\u0144stwa - ' + patch.label;

  var overlay = document.getElementById('sp-create-modal');
  if (!overlay) return;

  document.getElementById('sp-modal-task-name').value = taskName;
  document.getElementById('sp-modal-desc-body').textContent = TASK_DESC;

  // Populate TW project dropdown
  var sel = document.getElementById('sp-modal-tw-project');
  sel.innerHTML = '<option value="">— wybierz projekt TW —</option>';
  var projects = state.projects || [];
  var lcProject = projectName.toLowerCase().replace(/[^a-z0-9]/g, '');
  var bestMatch = null;
  var bestScore = 0;

  projects.forEach(function(p) {
    var opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name || p.title || ('Projekt #' + p.id);
    sel.appendChild(opt);

    // Auto-select best match
    var lcName = (p.name || p.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    var score = 0;
    if (lcName === lcProject) score = 100;
    else if (lcName.includes(lcProject) || lcProject.includes(lcName)) score = 50;
    if (score > bestScore) { bestScore = score; bestMatch = p.id; }
  });

  if (bestMatch) {
    sel.value = bestMatch;
    spSetTwProject(bestMatch);
  }

  document.getElementById('sp-modal-error').style.display = 'none';
  document.getElementById('sp-modal-confirm-btn').disabled = false;
  overlay.style.display = 'flex';
}

export function spCancelCreateTask() {
  var overlay = document.getElementById('sp-create-modal');
  if (overlay) overlay.style.display = 'none';
}

export function spSetTwProject(projectId) {
  _createModal.twProjectId = projectId || null;
  _createModal.tasklists = [];
  _createModal.tasklistId = null;
  _createModal.workflowId = null;
  _createModal.defineStageId = null;
  var info = document.getElementById('sp-modal-tasklist-info');
  if (!projectId) { if (info) info.textContent = ''; return; }
  if (info) info.textContent = 'Ładowanie...';

  Promise.all([
    twGet('/projects/' + projectId + '/tasklists.json'),
    twGet('/projects/' + projectId + '/workflows.json').catch(function() { return null; })
  ]).then(function(results) {
    var tlData = results[0];
    var wfData = results[1];

    _createModal.tasklists = tlData.tasklists || [];
    // Prefer tasklist named "Current", else first
    var current = _createModal.tasklists.find(function(t) { return (t.name || '').toLowerCase() === 'current'; });
    var chosen = current || _createModal.tasklists[0];
    _createModal.tasklistId = chosen ? chosen.id : null;

    // Find "Define" stage
    var workflows = (wfData && (wfData.workflows || wfData['board-columns'])) || [];
    workflows.forEach(function(wf) {
      if (_createModal.workflowId) return;
      var stages = wf.stages || wf['board-columns'] || [];
      stages.forEach(function(s) {
        if ((s.name || '').toLowerCase() === 'define') {
          _createModal.workflowId = wf.id;
          _createModal.defineStageId = s.id;
        }
      });
    });

    if (info) {
      var label = chosen ? (chosen.name || 'pierwsza') : 'brak';
      var stage = _createModal.defineStageId ? ' · stage: Define' : '';
      info.textContent = 'Lista: ' + label + stage;
    }
  }).catch(function() {
    if (info) info.textContent = 'Błąd ładowania';
  });
}

export function spConfirmCreateTask() {
  var taskName = (document.getElementById('sp-modal-task-name').value || '').trim();
  var errEl = document.getElementById('sp-modal-error');

  if (!taskName) { _showModalError('Podaj nazwę zadania.'); return; }
  if (!_createModal.twProjectId) { _showModalError('Wybierz projekt TW.'); return; }

  if (!_createModal.tasklistId && _createModal.tasklists.length === 0) {
    _showModalError('Brak list zadań — poczekaj na załadowanie lub wybierz inny projekt.');
    return;
  }

  var tasklistId = _createModal.tasklistId || _createModal.tasklists[0].id;
  var btn = document.getElementById('sp-modal-confirm-btn');
  btn.disabled = true;
  btn.textContent = 'Tworzę...';
  errEl.style.display = 'none';

  twPostJson('/tasklists/' + tasklistId + '/tasks.json', {
    'todo-item': {
      content: taskName,
      description: TASK_DESC,
      priority: 'high'
    }
  }).then(function(data) {
    var item = data['todo-item'] || (data['todo-items'] && data['todo-items'][0]) || {};
    var newId = String(item.id || item['todo-item-id'] || data.id || '');
    if (!newId) throw new Error('Brak ID zadania w odpowiedzi');

    // Move to Define stage if found
    if (_createModal.workflowId && _createModal.defineStageId) {
      twPostJson('/projects/api/v3/workflows/' + _createModal.workflowId + '/stages/' + _createModal.defineStageId + '/tasks.json',
        { taskIds: [parseInt(newId)] }).catch(function() {});
    }

    _load();
    var e = _entry(_createModal.projectName, _createModal.patchId);
    e.twTaskId = newId;
    if (!e.status) e.status = 'Zaproponowano - oczekiwanie na odpowiedź';
    _save();

    spCancelCreateTask();
    _render();
    toast('Zadanie #' + newId + ' utworzone w TW', 'success');
  }).catch(function(err) {
    btn.disabled = false;
    btn.textContent = 'Utwórz zadanie';
    _showModalError('Błąd tworzenia zadania: ' + (err.message || err));
  });
}

function _showModalError(msg) {
  var errEl = document.getElementById('sp-modal-error');
  if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
}

// ── Sorting ───────────────────────────────────────────────────────────────────
export function spSortBy(col) {
  if (_spSortCol === col) {
    _spSortDirs[col] = -(_spSortDirs[col] || 1);
  } else {
    _spSortCol = col;
    if (!_spSortDirs[col]) _spSortDirs[col] = 1;
  }
  _render();
}

// ── Collapse patch columns ────────────────────────────────────────────────────
export function spTogglePatch(patchId) {
  if (_collapsedPatches[patchId]) {
    delete _collapsedPatches[patchId];
  } else {
    _collapsedPatches[patchId] = true;
  }
  localStorage.setItem('qa_sp_collapsed', JSON.stringify(_collapsedPatches));
  _render();
}

// ── Manual task link ──────────────────────────────────────────────────────────
export function spSetTaskLink(projectName, patchId, value) {
  if (!value || !value.trim()) return;
  var taskId = '';
  var m = value.match(/\/tasks\/(\d+)/);
  if (m) {
    taskId = m[1];
  } else if (/^\d+$/.test(value.trim())) {
    taskId = value.trim();
  } else {
    return;
  }
  _load();
  var e = _entry(projectName, patchId);
  e.twTaskId = taskId;
  _save();
  _render();
  toast('Zadanie #' + taskId + ' przypisano', 'success');
}

// ── Regression test pack ─────────────────────────────────────────────────────
var REGRESSION_TC = [
  { title: '[NAV] Strona główna — poprawne wyświetlanie, działające banery i linki', category: 'happy' },
  { title: '[NAV] Menu nawigacyjne — kategorie, podkategorie, wyszukiwarka', category: 'happy' },
  { title: '[NAV] Stopka — linki, informacje, poprawne wyświetlanie', category: 'happy' },
  { title: '[AUTH] Rejestracja konta — formularz, walidacja danych', category: 'happy' },
  { title: '[AUTH] Logowanie — autoryzacja, obsługa błędnych danych, reset hasła', category: 'happy' },
  { title: '[SHOP] Strona produktu — wyświetlanie opisu, ceny, zdjęć, przycisk „Dodaj do koszyka"', category: 'happy' },
  { title: '[SHOP] Koszyk — edycja ilości, usuwanie produktów, podsumowanie cen, kod rabatowy', category: 'happy' },
  { title: '[SHOP] Checkout — wybór metody dostawy, płatności, finalizacja zamówienia', category: 'happy' },
  { title: '[SHOP] Płatności — integracja z systemami płatniczymi', category: 'happy' },
  { title: '[SHOP] Karta podarunkowa', category: 'edge' },
  { title: '[USER] Panel klienta — historia zamówień, edycja danych, zarządzanie adresami, wylogowanie', category: 'happy' }
];

export function spLoadRegressionTCs() {
  var cases = REGRESSION_TC.map(function(t) { return { title: t.title, category: t.category, result: null }; });
  state.currentSessionTCs = {
    qaseCode: null,
    suiteId: null,
    taskId: state.currentTask ? state.currentTask.id : null,
    cases: cases
  };
  saveSessionTCs();
  if (typeof window.renderSessionTCs === 'function') window.renderSessionTCs();
  toast('Dodano ' + cases.length + ' TC regresji do sesji', 'success');
}
