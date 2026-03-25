import { cfg } from '../config.js';
import { ls } from '../storage.js';
import { esc, toast } from '../utils.js';

var _runs = {};        // projectId -> { runId, grep, pollInterval }
var _lastResults = {}; // projectId -> statusData
var _currentProject = null; // id of open project detail
var _availableTags = {}; // projectId -> array of tag ids (null = not scanned yet)

var TAGS = [
  { id: '@smoke',    label: 'Smoke'    },
  { id: '@e2e',      label: 'E2E'      },
  { id: '@auth',     label: 'Auth'     },
  { id: '@checkout', label: 'Checkout' },
  { id: '@catalog',  label: 'Katalog'  },
  { id: '@cart',     label: 'Koszyk'   },
];

function _getProjects() {
  try { return JSON.parse(ls('qa_autotests_projects') || '[]'); } catch(e) { return []; }
}

function _saveProjects(projects) {
  ls('qa_autotests_projects', JSON.stringify(projects));
}

export function loadAutotests() {
  _currentProject = null;
  _renderGrid();
}

// ── GRID VIEW ────────────────────────────────────────────────────────────────

function _renderGrid() {
  var el = document.getElementById('autotests-body');
  if (!el) return;
  var projects = _getProjects();

  if (!projects.length) {
    el.innerHTML = '<div class="at-empty">' +
      '<div style="font-size:32px;opacity:.3;margin-bottom:12px">🧪</div>' +
      '<div style="color:var(--text-muted);margin-bottom:16px">Brak skonfigurowanych projektów z testami</div>' +
      '<button class="btn-primary" onclick="atAddProject()">+ Dodaj projekt</button>' +
      '</div>';
    return;
  }

  var html = '<div class="at-grid">';
  projects.forEach(function(p) {
    var last = _lastResults[p.id] || null;
    var run  = _runs[p.id] || null;
    var chip = _gridChip(run, last);

    html += '<div class="card at-card-sm" onclick="atOpenProject(\'' + esc(p.id) + '\')">';
    html += '<div class="card-flip-content">';
    // Back face
    html += '<div class="card-face-back"><div class="card-back-name" style="font-size:13px">' + esc(p.name) + '</div></div>';
    // Front face
    html += '<div class="card-face-front">';
    html += '<div class="card-circles"><div class="card-circle"></div><div class="card-circle card-circle--bottom"></div><div class="card-circle card-circle--right"></div></div>';
    html += '<div class="card-front-content">';
    html += '<small class="card-front-badge">' + esc(p.id) + '</small>';
    html += '<div class="card-front-desc">';
    html += '<div class="card-front-domain">' + esc(p.name) + '</div>';
    html += '<div class="card-front-chips">' + chip + '</div>';
    html += '</div>';
    html += '</div></div>';
    html += '</div></div>';
  });
  html += '</div>';
  html += '<div style="margin-top:16px"><button class="btn-secondary" onclick="atAddProject()">+ Dodaj projekt</button></div>';

  el.innerHTML = html;
}

function _gridChip(run, last) {
  if (run) return '<span class="card-chip" style="background:rgba(249,115,22,.15);border:1px solid rgba(249,115,22,.3);color:var(--orange)">⟳ Trwa...</span>';
  if (!last) return '<span class="card-chip" style="background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:rgba(255,255,255,.4)">Brak wyników</span>';
  if (last.status === 'passed') {
    var s = last.results && last.results.stats;
    var label = s ? (s.expected + '/' + (s.expected + (s.unexpected || 0))) : 'OK';
    return '<span class="card-chip" style="background:rgba(16,185,129,.15);border:1px solid rgba(16,185,129,.3);color:#10b981">✓ ' + label + '</span>';
  }
  if (last.status === 'failed') {
    var s2 = last.results && last.results.stats;
    var label2 = s2 ? (s2.unexpected + ' błędów') : 'FAIL';
    return '<span class="card-chip" style="background:rgba(239,68,68,.15);border:1px solid rgba(239,68,68,.3);color:#ef4444">✗ ' + label2 + '</span>';
  }
  return '<span class="card-chip" style="background:rgba(239,68,68,.15);border:1px solid rgba(239,68,68,.3);color:#ef4444">✗ Błąd</span>';
}

// ── DETAIL VIEW ──────────────────────────────────────────────────────────────

export function atOpenProject(id) {
  _currentProject = id;
  _renderDetail();
}

export function atBack() {
  _currentProject = null;
  _renderGrid();
}

function _renderDetail() {
  var el = document.getElementById('autotests-body');
  if (!el) return;
  var projects = _getProjects();
  var p = projects.find(function(x) { return x.id === _currentProject; });
  if (!p) { _renderGrid(); return; }

  var run  = _runs[p.id] || null;
  var last = _lastResults[p.id] || null;
  var testsPath = cfg.tests_path || '';

  var html = '';

  // Header
  html += '<div style="display:flex;align-items:center;gap:12px;margin-bottom:20px">';
  html += '<button class="btn-secondary" onclick="atBack()" style="font-size:12px;padding:5px 12px">← Powrót</button>';
  html += '<div style="font-size:16px;font-weight:700;color:var(--text)">' + esc(p.name) + '</div>';
  if (last) html += _detailBadge(run, last);
  html += '<div style="flex:1"></div>';
  html += '<button class="at-remove-btn" onclick="atRemoveProject(\'' + esc(p.id) + '\')" title="Usuń projekt">✕</button>';
  html += '</div>';

  if (!testsPath) {
    html += '<div class="at-warning">⚠ Ustaw ścieżkę do katalogu qa-tests w <span onclick="showView(\'settings\')" style="cursor:pointer;color:var(--orange);text-decoration:underline">Ustawieniach</span></div>';
  }

  // Tag buttons
  var availTags = _availableTags[p.id]; // null = not scanned, [] = none found, [...] = found
  html += '<div class="at-tags" style="margin-bottom:20px">';
  TAGS.forEach(function(tag) {
    if (availTags && !availTags.includes(tag.id)) return; // hide if scanned and not found
    var busy = run && run.grep === tag.id;
    html += '<button class="at-tag-btn' + (busy ? ' running' : '') + '" ' +
      'onclick="atRun(\'' + esc(p.id) + '\',\'' + tag.id + '\')" ' +
      (run ? 'disabled' : '') + '>' +
      (busy ? '<span class="at-spinner"></span>' : '') +
      tag.label + '</button>';
  });
  var allBusy = run && !run.grep;
  html += '<button class="at-tag-btn at-tag-all' + (allBusy ? ' running' : '') + '" ' +
    'onclick="atRun(\'' + esc(p.id) + '\',null)" ' +
    (run ? 'disabled' : '') + '>' +
    (allBusy ? '<span class="at-spinner"></span>' : '') +
    'Wszystkie</button>';
  html += '<button class="at-tag-btn" style="margin-left:auto;opacity:.7" onclick="atScanTags(\'' + esc(p.id) + '\')" title="Odśwież dostępne testy">↺</button>';
  html += '</div>';

  // Results
  if (last && last.results) {
    html += _buildResultsTable(last);
  } else if (last && last.status === 'error') {
    html += '<div class="at-error-msg">✗ ' + esc(last.error || 'Nieznany błąd') + '</div>';
  } else if (!run) {
    html += '<div style="color:var(--text-dim);font-size:12px;padding:20px 0">Kliknij przycisk żeby uruchomić testy.</div>';
  }

  el.innerHTML = html;
}

function _detailBadge(run, last) {
  if (run) return '<span class="at-badge at-badge--running">⟳ Trwa...</span>';
  if (!last) return '';
  if (last.status === 'passed') {
    var s = last.results && last.results.stats;
    return '<span class="at-badge at-badge--passed">✓ ' + (s ? s.expected + '/' + (s.expected + (s.unexpected||0)) : 'OK') + '</span>';
  }
  if (last.status === 'failed') {
    var s2 = last.results && last.results.stats;
    return '<span class="at-badge at-badge--failed">✗ ' + (s2 ? s2.unexpected + ' błędów' : 'FAIL') + '</span>';
  }
  return '<span class="at-badge at-badge--failed">✗ Błąd</span>';
}

// ── RESULTS TABLE ────────────────────────────────────────────────────────────

function _buildResultsTable(result) {
  var stats = result.results && result.results.stats;
  var suites = (result.results && result.results.suites) || [];
  var html = '<div class="at-results">';

  if (stats) {
    var dur = Math.round(((result.results.stats && result.results.stats.duration) || 0) / 1000);
    html += '<div class="at-results-summary">';
    html += '<span class="at-stat at-stat--pass">' + (stats.expected || 0) + ' passed</span>';
    if (stats.unexpected) html += '<span class="at-stat at-stat--fail">' + stats.unexpected + ' failed</span>';
    if (stats.skipped) html += '<span class="at-stat at-stat--skip">' + stats.skipped + ' skipped</span>';
    html += '<span class="at-stat at-stat--time">' + dur + 's</span>';
    if (result.grep) html += '<span class="at-stat">' + esc(result.grep) + '</span>';
    html += '</div>';
  }

  var tests = _flattenTests(suites);
  if (tests.length) {
    html += '<div class="at-tests-list">';
    tests.forEach(function(t) {
      var cls = t.pass ? 'pass' : t.fail ? 'fail' : 'skip';
      var icon = t.pass ? '✓' : t.fail ? '✗' : '—';
      var dur = t.duration ? Math.round(t.duration / 1000) + 's' : '';
      html += '<div class="at-test-row ' + cls + '">';
      html += '<span class="at-test-icon">' + icon + '</span>';
      html += '<span class="at-test-title">' + esc(t.title) + '</span>';
      if (dur) html += '<span class="at-test-dur">' + dur + '</span>';
      html += '</div>';
      if (t.fail && t.error) {
        html += '<div class="at-test-error">' + esc(t.error) + '</div>';
      }
    });
    html += '</div>';
  }

  html += '</div>';
  return html;
}

function _flattenTests(suites) {
  var out = [];
  (suites || []).forEach(function(s) {
    (s.specs || []).forEach(function(spec) {
      (spec.tests || []).forEach(function(t) {
        var res = (t.results && t.results[0]) || {};
        var status = t.status || res.status || '';
        var fail = status === 'unexpected' || res.status === 'failed';
        var errorMsg = '';
        if (fail && res.error) {
          errorMsg = res.error.message || res.error.value || '';
          errorMsg = errorMsg.replace(/\x1b\[[0-9;]*m/g, '');
          var lines = errorMsg.split('\n').filter(function(l) { return l.trim(); });
          errorMsg = lines.slice(0, 3).join('\n');
        }
        out.push({
          title: spec.title,
          pass: status === 'expected' || res.status === 'passed',
          fail: fail,
          duration: res.duration || 0,
          error: errorMsg,
        });
      });
    });
    if (s.suites) out = out.concat(_flattenTests(s.suites));
  });
  return out;
}

// ── ACTIONS ──────────────────────────────────────────────────────────────────

export async function atScanTags(projectId) {
  var testsPath = cfg.tests_path || '';
  if (!testsPath) {
    toast('Ustaw ścieżkę do qa-tests w Ustawieniach', 'error');
    return;
  }
  var btn = document.querySelector('.at-tags button[onclick*="atScanTags"]');
  if (btn) btn.textContent = '⟳';
  try {
    var res = await fetch('/.netlify/functions/test-runner?action=scan&project=' + encodeURIComponent(projectId) + '&testsPath=' + encodeURIComponent(testsPath));
    var data = await res.json();
    if (res.ok) {
      _availableTags[projectId] = data.tags || [];
      var count = (_availableTags[projectId]).length;
      toast('Znaleziono ' + count + ' zestawów testów', count > 0 ? 'success' : 'info');
      _refresh();
    } else {
      toast('Błąd skanowania: ' + (data.error || res.status), 'error');
      if (btn) btn.textContent = '↺';
    }
  } catch(e) {
    toast('Brak połączenia z test-runner', 'error');
    if (btn) btn.textContent = '↺';
  }
}

export async function atRun(projectId, grep) {
  var testsPath = cfg.tests_path || '';
  if (!testsPath) {
    toast('Ustaw ścieżkę do qa-tests w Ustawieniach', 'error');
    showView('settings');
    return;
  }

  try {
    var res = await fetch('/.netlify/functions/test-runner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: projectId, grep: grep || null, testsPath }),
    });
    var data = await res.json();
    if (!res.ok) { toast('Błąd: ' + (data.error || res.status), 'error'); return; }

    _runs[projectId] = { runId: data.runId, grep: grep || null };
    _refresh();

    var interval = setInterval(async function() {
      try {
        var sr = await fetch('/.netlify/functions/test-runner?runId=' + data.runId);
        var sd = await sr.json();
        if (sd.status !== 'running') {
          clearInterval(interval);
          delete _runs[projectId];
          _lastResults[projectId] = sd;
          _refresh();
          var ok = sd.status === 'passed';
          toast((ok ? '✓ Testy: ' : '✗ Testy: ') + projectId + (grep ? ' ' + grep : ''), ok ? 'success' : 'error');
        }
      } catch(e) {
        clearInterval(interval);
        delete _runs[projectId];
        _refresh();
      }
    }, 3000);

    _runs[projectId].pollInterval = interval;

  } catch(e) {
    toast('Brak połączenia z test-runner (uruchom npx netlify dev)', 'error');
  }
}

function _refresh() {
  if (_currentProject) _renderDetail();
  else _renderGrid();
}

export function atAddProject() {
  var id = prompt('ID projektu — nazwa folderu w projects/ (np. my-shop):');
  if (!id || !id.trim()) return;
  var name = prompt('Nazwa wyświetlana (np. My Shop):') || id.trim();
  var projects = _getProjects();
  if (projects.find(function(p) { return p.id === id.trim(); })) {
    toast('Projekt już istnieje', 'error');
    return;
  }
  projects.push({ id: id.trim(), name: name.trim() });
  _saveProjects(projects);
  _refresh();
}

export function atRemoveProject(id) {
  if (!confirm('Usuń projekt ' + id + ' z listy?')) return;
  _saveProjects(_getProjects().filter(function(p) { return p.id !== id; }));
  if (_runs[id]) { clearInterval(_runs[id].pollInterval); delete _runs[id]; }
  delete _lastResults[id];
  if (_currentProject === id) _currentProject = null;
  _renderGrid();
}
