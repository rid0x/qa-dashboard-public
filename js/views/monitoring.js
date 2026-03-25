import { cfg, state } from '../config.js';
import { twGet, twGetBot, twPostJson } from '../api/teamwork.js';
import { esc, toast, mdToHtml, sanitizeHtml } from '../utils.js';

// ── @mention support ──────────────────────────────────────────────────────────
var _peopleCache = {};  // projectId → [{id, name}]
var _teamsCache  = {};  // projectId → [{id, name, memberIds}]
var _notifyMap      = {};  // taskId → [personId, ...]
var _mentionPersonMap = {};  // taskId → { handle → personId }
var _privateState = {}; // taskId   → { enabled, selectedPeople: Set, selectedTeams: Set, tab: 'people'|'teams' }

async function _fetchProjectPeople(projectId) {
  if (_peopleCache[projectId]) return _peopleCache[projectId];
  try {
    var data = await twGetBot('/projects/' + projectId + '/people.json');
    var people = (data.people || []).map(function(p) {
      var first  = p['first-name'] || p.firstName || '';
      var last   = p['last-name']  || p.lastName  || '';
      // Construct TW handle like "PiotrD" (firstName + lastName[0])
      // p['user-name'] often returns email-style login, not the @handle
      var handle = first + (last ? last.charAt(0) : '');
      return { id: p.id, name: (first + ' ' + last).trim(), handle: handle };
    }).filter(function(p) { return p.name; });
    _peopleCache[projectId] = people;
    return people;
  } catch(e) { return []; }
}

async function _fetchProjectTeams(projectId) {
  if (_teamsCache[projectId]) return _teamsCache[projectId];
  try {
    var data = await twGetBot('/projects/' + projectId + '/people/groups.json');
    var groups = data['people-groups'] || data.groups || [];
    var teams = groups.map(function(g) {
      return { id: g.id, name: g.name || g.groupName || ('Zespół ' + g.id) };
    }).filter(function(t) { return t.name; });
    _teamsCache[projectId] = teams;
    return teams;
  } catch(e) { _teamsCache[projectId] = []; return []; }
}

function _getPrivate(taskId) {
  if (!_privateState[taskId]) {
    _privateState[taskId] = { enabled: false, selectedPeople: new Set(), selectedTeams: new Set(), selectedCompany: null, tab: 'people' };
  }
  return _privateState[taskId];
}

function _getProjectCompany(projectId) {
  var proj = (state.projects || []).find(function(p) { return String(p.id) === String(projectId); });
  if (!proj) return null;
  var c = proj.company;
  if (!c || !c.id) return null;
  return { id: c.id, name: c.name || 'Company' };
}

export function prefetchMonitoringPeople(projectId) { _fetchProjectPeople(projectId); }

export function monitoringTogglePrivate(taskId, projectId) {
  var ps = _getPrivate(taskId);
  ps.enabled = !ps.enabled;
  _renderPrivacyPanel(taskId, projectId);
}

export function monitoringPrivacyTab(taskId, projectId, tab) {
  _getPrivate(taskId).tab = tab;
  _renderPrivacyPanel(taskId, projectId);
}

export function monitoringPrivacySearch(taskId, projectId) {
  _renderPrivacyPeople(taskId, projectId);
}

export function monitoringPrivacyTogglePerson(taskId, personId, checked) {
  var ps = _getPrivate(taskId);
  if (checked) ps.selectedPeople.add(personId);
  else ps.selectedPeople.delete(personId);
  _updatePrivacyAllChk(taskId, personId, checked);
}

export function monitoringPrivacyToggleTeam(taskId, teamId, checked) {
  var ps = _getPrivate(taskId);
  if (checked) ps.selectedTeams.add(teamId);
  else ps.selectedTeams.delete(teamId);
}

export function monitoringPrivacyToggleCompany(taskId, companyId, checked) {
  var ps = _getPrivate(taskId);
  ps.selectedCompany = checked ? String(companyId) : null;
  _updatePrivacyAllChk(taskId, null, checked);
}

export function monitoringPrivacySelectAll(taskId, projectId, checked) {
  var ps = _getPrivate(taskId);
  var people = _peopleCache[projectId] || [];
  if (checked) {
    people.forEach(function(p) { ps.selectedPeople.add(p.id); });
    var company = _getProjectCompany(projectId);
    if (company) ps.selectedCompany = String(company.id);
  } else {
    ps.selectedPeople.clear();
    ps.selectedCompany = null;
  }
  _renderPrivacyPeople(taskId, projectId);
}

function _updatePrivacyAllChk(taskId, personId, checked) {
  var allChk = document.getElementById('mon-priv-all-' + taskId);
  if (!allChk) return;
  var ps = _getPrivate(taskId);
  var container = allChk.closest('.mon-private-panel');
  if (!container) return;
  var boxes = container.querySelectorAll('.mon-priv-person');
  var total = boxes.length;
  var checkedCount = ps.selectedPeople.size;
  var companyChk = document.getElementById('mon-priv-company-' + taskId);
  var companyChecked = companyChk ? companyChk.checked : !!ps.selectedCompany;
  allChk.checked = companyChecked && total > 0 && checkedCount >= total;
  allChk.indeterminate = !allChk.checked && (checkedCount > 0 || companyChecked);
}

function _renderPrivacyPeople(taskId, projectId) {
  var container = document.getElementById('mon-priv-list-' + taskId);
  if (!container) return;
  var ps = _getPrivate(taskId);
  var search = document.getElementById('mon-priv-search-' + taskId);
  var query = search ? search.value.toLowerCase() : '';
  var people = (_peopleCache[projectId] || []).filter(function(p) {
    return !query || p.name.toLowerCase().includes(query);
  });
  var allChk = document.getElementById('mon-priv-all-' + taskId);
  if (allChk) {
    var company = _getProjectCompany(projectId);
    var companyOk = !company || !!ps.selectedCompany;
    allChk.checked = companyOk && people.length > 0 && people.every(function(p) { return ps.selectedPeople.has(p.id); });
    allChk.indeterminate = !allChk.checked && (ps.selectedPeople.size > 0 || !!ps.selectedCompany);
  }

  var company2 = _getProjectCompany(projectId);
  var companyRow = '';
  if (company2 && (!query || company2.name.toLowerCase().includes(query))) {
    companyRow = '<label class="mon-priv-row" style="border-bottom:1px solid var(--border);margin-bottom:4px;padding-bottom:4px">'
      + '<input type="checkbox" id="mon-priv-company-' + taskId + '" ' + (ps.selectedCompany ? 'checked' : '')
      + ' onchange="monitoringPrivacyToggleCompany(' + taskId + ',\'' + company2.id + '\',this.checked)" style="accent-color:var(--orange)">'
      + '<span style="font-weight:600">' + esc(company2.name) + ' <span style="font-size:10px;color:var(--text-dim)">(cała firma)</span></span>'
      + '</label>';
  }

  container.innerHTML = companyRow + (people.map(function(p) {
    return '<label class="mon-priv-row">'
      + '<input type="checkbox" class="mon-priv-person" ' + (ps.selectedPeople.has(p.id) ? 'checked' : '')
      + ' onchange="monitoringPrivacyTogglePerson(' + taskId + ',' + p.id + ',this.checked)" style="accent-color:var(--orange)">'
      + '<span>' + esc(p.name) + '</span>'
      + '</label>';
  }).join('') || '<div style="font-size:11px;color:var(--text-dim);padding:6px 0">Brak wyników</div>');
}

function _renderPrivacyTeams(taskId, projectId) {
  var container = document.getElementById('mon-priv-list-' + taskId);
  if (!container) return;
  var ps = _getPrivate(taskId);
  var teams = _teamsCache[projectId] || [];
  if (!teams.length) {
    container.innerHTML = '<div style="font-size:11px;color:var(--text-dim);padding:6px 0">Brak zespołów w projekcie</div>';
    return;
  }
  container.innerHTML = teams.map(function(t) {
    return '<label class="mon-priv-row">'
      + '<input type="checkbox" ' + (ps.selectedTeams.has(t.id) ? 'checked' : '')
      + ' onchange="monitoringPrivacyToggleTeam(' + taskId + ',' + t.id + ',this.checked)" style="accent-color:var(--orange)">'
      + '<span>' + esc(t.name) + '</span>'
      + '</label>';
  }).join('');
}

function _renderPrivacyPanel(taskId, projectId) {
  var btn  = document.getElementById('mon-priv-btn-' + taskId);
  var wrap = document.getElementById('mon-priv-wrap-' + taskId);
  if (!btn || !wrap) return;
  var ps = _getPrivate(taskId);
  btn.classList.toggle('active', ps.enabled);
  btn.textContent = ps.enabled ? '🔒 Prywatny' : '🔓 Publiczny';
  wrap.style.display = ps.enabled ? 'block' : 'none';
  if (!ps.enabled) return;

  // Render tabs
  var tabPeople = document.getElementById('mon-priv-tab-people-' + taskId);
  var tabTeams  = document.getElementById('mon-priv-tab-teams-' + taskId);
  if (tabPeople) tabPeople.classList.toggle('active', ps.tab === 'people');
  if (tabTeams)  tabTeams.classList.toggle('active', ps.tab === 'teams');

  if (ps.tab === 'people') {
    _renderPrivacyPeople(taskId, projectId);
    // Load teams in background
    _fetchProjectTeams(projectId);
  } else {
    _renderPrivacyTeams(taskId, projectId);
  }
}

// field types match GAS projectOrderVerifyCriterion logic:
//   'created'  → task.createdAt (Define, SLA)
//   'comment'  → newest comment date desc (To do next, In progress, Test, Backlog 3m)
//   'stage'    → stageIDs audit change date (Code Review, Client Review, On hold, Backlog 6m)
var STAGE_CRITERIA = {
  'Define':            { field: 'created',  days: 14  },
  'To do next':        { field: 'comment',  days: 14  },
  'In progress':       { field: 'comment',  days: 7   },
  'Code Review':       { field: 'stage',    days: 3   },
  'Test':              { field: 'comment',  days: 7   },
  'Client Review':     { field: 'stage',    days: 14  },
  'On hold / blocked': { field: 'stage',    days: 30  },
  'Backlog (3m)':      { field: 'comment',  days: 90  },
  'Backlog (6m)':      { field: 'stage',    days: 180 },
};

// SLA is a TAG on tasks (any stage), not a board column
var SLA_TAG = 'SLA';
var SLA_DAYS = 7;

// Debug: limit monitoring to single project name substring (null = all projects)
var _DEBUG_PROJECT_FILTER = null;

// Case-insensitive lookup + fuzzy aliases (different TW projects use different stage names)
function _getStageCriteria(stageName) {
  if (STAGE_CRITERIA[stageName]) return { key: stageName, criteria: STAGE_CRITERIA[stageName] };
  var lower = (stageName || '').toLowerCase().trim();
  // Exact case-insensitive match
  var match = Object.keys(STAGE_CRITERIA).find(function(k) { return k.toLowerCase() === lower; });
  if (match) return { key: match, criteria: STAGE_CRITERIA[match] };
  // Fuzzy: "On hold", "On hold / blocked", "Wstrzymane", "Blocked" → same criteria
  if (lower.startsWith('on hold') || lower.startsWith('wstrzyman') || lower === 'blocked')
    return { key: 'On hold / blocked', criteria: STAGE_CRITERIA['On hold / blocked'] };
  if (lower.startsWith('to do') || lower.startsWith('todo'))
    return { key: 'To do next', criteria: STAGE_CRITERIA['To do next'] };
  if (lower.startsWith('in progress') || lower === 'w toku' || lower === 'w realizacji')
    return { key: 'In progress', criteria: STAGE_CRITERIA['In progress'] };
  if (lower.startsWith('code review') || lower === 'review')
    return { key: 'Code Review', criteria: STAGE_CRITERIA['Code Review'] };
  if (lower.startsWith('client review'))
    return { key: 'Client Review', criteria: STAGE_CRITERIA['Client Review'] };
  return null;
}

var STAGE_ORDER = ['SLA','Define','To do next','In progress','Code Review','Test','Client Review','On hold / blocked','Backlog (3m)','Backlog (6m)'];

var STAGE_COLORS = {
  'SLA':               '#ef4444',
  'Define':            '#a78bfa',
  'To do next':        '#60a5fa',
  'In progress':       '#f97316',
  'Code Review':       '#facc15',
  'Test':              '#34d399',
  'Client Review':     '#818cf8',
  'On hold / blocked': '#94a3b8',
  'Backlog (3m)':      '#64748b',
  'Backlog (6m)':      '#78716c',
};

var PERSONS = [
  { key: 'lukasz',     label: 'Łukasz' },
  { key: 'bartlomiej', label: 'Bartłomiej' },
];

// current filter: null = all, 'lukasz', 'bartlomiej', 'unassigned'
var _currentFilter = null;

// ── Default assignees (by partial lowercase project name) ─────────────────────

var _DEFAULT_ASSIGNEES = {
  // Example: map project domain to person key
  // 'shop-a.example.com': 'person1',
  // 'shop-b.example.com': 'person2',
};

function _applyDefaultAssignees(projects) {
  var saved = _getAssignees();
  var changed = false;
  projects.forEach(function(p) {
    var key = String(p.id);
    if (saved[key]) return; // already assigned manually
    var nameLower = (p.name || '').toLowerCase();
    var found = null;
    Object.keys(_DEFAULT_ASSIGNEES).forEach(function(fragment) {
      if (!found && nameLower.includes(fragment)) found = _DEFAULT_ASSIGNEES[fragment];
    });
    if (found) { saved[key] = found; changed = true; }
  });
  if (changed) localStorage.setItem('qa_monitoring_assignees', JSON.stringify(saved));
}

// ── Cache ─────────────────────────────────────────────────────────────────────

var _CACHE_KEY    = 'qa_monitoring_cache';
var _CACHE_TS_KEY = 'qa_monitoring_cache_ts';
var _CACHE_TTL    = 24 * 3600 * 1000; // 24h

function _isCacheFresh() {
  var ts = parseInt(localStorage.getItem(_CACHE_TS_KEY) || '0');
  return ts && (Date.now() - ts) < _CACHE_TTL;
}

function _loadMonitoringCache() {
  try {
    var raw = localStorage.getItem(_CACHE_KEY);
    if (!raw) return false;
    var cached = JSON.parse(raw);
    Object.keys(cached).forEach(function(k) {
      if (!state.monitoringData[k]) state.monitoringData[k] = cached[k];
    });
    updateMonitoringViolationsCount();
    return true;
  } catch(e) { return false; }
}

function _saveMonitoringCache() {
  try {
    localStorage.setItem(_CACHE_KEY, JSON.stringify(state.monitoringData));
    localStorage.setItem(_CACHE_TS_KEY, String(Date.now()));
  } catch(e) {} // silently ignore quota errors
  updateMonitoringViolationsCount();
}

export function updateMonitoringViolationsCount() {
  var el = document.getElementById('monitoring-violations-count');
  if (!el) return;
  var excluded = _getExcluded();
  var total = 0;
  Object.keys(state.monitoringData || {}).forEach(function(id) {
    if (excluded.indexOf(String(id)) !== -1) return;
    var d = state.monitoringData[id];
    if (!d || !d.violations) return;
    total += Object.values(d.violations).reduce(function(s, arr) { return s + arr.length; }, 0);
  });
  if (total > 0) {
    el.textContent = total;
    el.style.display = '';
  } else {
    el.style.display = 'none';
  }
}

// ── Background refresh ────────────────────────────────────────────────────────

var _bgRunning  = false;
var _bgProgress = { current: 0, total: 0 };

export function getMonitoringBgStatus() {
  return { running: _bgRunning, current: _bgProgress.current, total: _bgProgress.total };
}

export async function startMonitoringBgRefresh() {
  if (_bgRunning) return;
  if (!(cfg.tw_bot_key || cfg.tw_key)) return;

  // Load cache first (populates state.monitoringData with already-fetched projects)
  if (_isCacheFresh()) _loadMonitoringCache();

  _bgRunning = true;
  _bgProgress = { current: 0, total: 0 };

  try {
    // Ensure project list is loaded
    var projects = state.projects || [];
    if (!projects.length) {
      try {
        var pd = await twGetBot('/projects.json');
        projects = pd.projects || [];
        state.projects = projects;
        _applyDefaultAssignees(projects);
      } catch(e) { _bgRunning = false; return; }
    }

    var excluded = _getExcluded();
    // Only load projects NOT yet in state (cache covered the rest)
    var toLoad = projects.filter(function(p) {
      return excluded.indexOf(String(p.id)) === -1 && !state.monitoringData[p.id];
    });

    // If everything is already loaded from a fresh cache, just render
    if (!toLoad.length) {
      _bgRunning = false;
      _bgProgress = { current: 0, total: 0 };
      _renderCardsIfVisible();
      return;
    }

    _bgProgress.total = toLoad.length;
    _renderCardsIfVisible();

    for (var i = 0; i < toLoad.length; i++) {
      var proj = toLoad[i];
      _bgProgress.current = i + 1;

      // Skip if already loaded in this session
      if (state.monitoringData[proj.id]) {
        _renderBgIndicator();
        continue;
      }

      try {
        var result = await _fetchProjectData(proj.id, null);
        state.monitoringData[proj.id] = { project: proj, violations: result.violations, tasklistMap: result.tasklistMap, stageIdToTasklistId: result.stageIdToTasklistId || {}, workflowId: result.workflowId || null };
      } catch(e) {
        state.monitoringData[proj.id] = { project: proj, violations: {}, tasklistMap: {}, error: e.message };
      }

      // Persist incrementally
      _saveMonitoringCache();

      // Update view if monitoring is open
      _renderCardsIfVisible();

      // Delay between projects to avoid hammering the API
      if (i < toLoad.length - 1) {
        await new Promise(function(r) { setTimeout(r, 1500); });
      }
    }

    _saveMonitoringCache();
  } finally {
    _bgRunning = false;
    _bgProgress = { current: 0, total: 0 };
    _renderCardsIfVisible();
  }
}

function _renderCardsIfVisible() {
  var view = document.getElementById('view-monitoring');
  if (!view || !view.classList.contains('active')) return;
  if (state.monitoringCurrentProject) {
    _renderBgIndicator();
  } else {
    _renderCards();
  }
}

function _renderBgIndicator() {
  var el = document.getElementById('mon-bg-indicator');
  if (!el) return;
  if (_bgRunning && _bgProgress.total > 0) {
    el.style.display = 'block';
    el.textContent = 'Aktualizacja w tle (' + _bgProgress.current + '/' + _bgProgress.total + ')...';
  } else {
    el.style.display = 'none';
  }
}

// ── Excluded projects ─────────────────────────────────────────────────────────

function _getExcluded() {
  try { return JSON.parse(localStorage.getItem('qa_monitoring_excluded') || '[]'); } catch(e) { return []; }
}
function _setExcluded(arr) {
  localStorage.setItem('qa_monitoring_excluded', JSON.stringify(arr));
}

// ── Assignees ─────────────────────────────────────────────────────────────────

function _getAssignees() {
  try { return JSON.parse(localStorage.getItem('qa_monitoring_assignees') || '{}'); } catch(e) { return {}; }
}
function _setAssignee(projectId, personKey) {
  var a = _getAssignees();
  if (personKey) a[String(projectId)] = personKey;
  else delete a[String(projectId)];
  localStorage.setItem('qa_monitoring_assignees', JSON.stringify(a));
}

export function monitoringSetAssignee(projectId, personKey) {
  _setAssignee(projectId, personKey || null);
  // re-render just this card's assignee badge
  var sel = document.getElementById('mon-assignee-' + projectId);
  if (sel) sel.value = personKey || '';
}

export function monitoringSetFilter(filter) {
  _currentFilter = filter || null;
  _renderCards();
}

// ── Fetch data for one project ────────────────────────────────────────────────

// Sync check: SLA (any stage) + 'created' field stages (Define)
// 'comment' and 'stage' field stages require async fetches — handled separately
function _processTaskSync(t, stageName, stageId, now, violations) {
  var content = t.name || t.content || '(brak tytułu)';

  // SLA tag check (any stage, uses createdAt — same as GAS CRITERION.SLA_TIME)
  var tags = t.tags || [];
  var hasSlaTag = Array.isArray(tags) && tags.some(function(tag) { return (tag.name || tag) === SLA_TAG; });
  if (hasSlaTag) {
    var slaAge = (now - new Date(t.createdAt || t['created-on'] || 0).getTime()) / 86400000;
    if (!isNaN(slaAge) && slaAge > SLA_DAYS) {
      if (!violations['SLA']) violations['SLA'] = [];
      violations['SLA'].push({ id: t.id, content: content, ageDays: Math.floor(slaAge), stageName: stageName, stageKey: 'SLA', stageId: stageId, updatedAt: t.updatedAt || t['last-changed-on'] || '' });
    }
  }

  if (stageName.toLowerCase() === 'backlog') return;

  var stageMatch = _getStageCriteria(stageName);
  if (!stageMatch) return;
  if (stageMatch.criteria.field !== 'created') return; // async — handled by _processCommentTasks/_processAuditTasks

  var dateStr = t.createdAt || t['created-on'] || '';
  if (!dateStr) return;
  var ageDays = (now - new Date(dateStr).getTime()) / 86400000;
  if (isNaN(ageDays) || ageDays <= stageMatch.criteria.days) return;

  if (!violations[stageMatch.key]) violations[stageMatch.key] = [];
  violations[stageMatch.key].push({ id: t.id, content: content, ageDays: Math.floor(ageDays), stageName: stageName, stageKey: stageMatch.key, stageId: stageId, updatedAt: t.updatedAt || t['last-changed-on'] || '' });
}

// Async: newest comment (desc) check — matches GAS IN_PROGRESS_TIME / TO_DO_NEXT_TIME / TEST_TIME
async function _processCommentTasks(commentTasks, now, violations) {
  if (!commentTasks.length) return;
  var BATCH = 3;
  for (var i = 0; i < commentTasks.length; i += BATCH) {
    if (i > 0) await new Promise(function(r) { setTimeout(r, 400); });
    var batch = commentTasks.slice(i, i + BATCH);
    await Promise.all(batch.map(async function(item) {
      var t = item.task, stageName = item.stageName, stageId = item.stageId;
      var stageMatch = _getStageCriteria(stageName);
      if (!stageMatch) return;
      var limit = new Date(now);
      limit.setDate(limit.getDate() - stageMatch.criteria.days);
      try {
        // GAS: teamworkGetCommentsFromTask(id, 'desc') → comments[0] = newest
        var commData = await twGetBot('/tasks/' + t.id + '/comments.json?sortOrder=desc');
        var comments = commData.comments || [];
        if (!comments.length) return; // no comments → skip (GAS: if (!comments[0]) continue)
        var newest = comments[0];
        if (new Date(newest.datetime) > limit) return; // recent enough → ok
        var ageDays = Math.floor((now - new Date(newest.datetime).getTime()) / 86400000);
        var content = t.name || t.content || '(brak tytułu)';
        if (!violations[stageMatch.key]) violations[stageMatch.key] = [];
        violations[stageMatch.key].push({ id: t.id, content: content, ageDays: ageDays, stageName: stageName, stageKey: stageMatch.key, stageId: stageId, updatedAt: t.updatedAt || t['last-changed-on'] || '', lastCommentAt: newest.datetime || '' });
      } catch(e) {}
    }));
  }
}

// Async: stageIDs audit check — matches GAS CLIENT_REVIEW_AMOUNT / ON_HOLD_TIME / CODE_REVIEW_TIME
// TW v3 audit uses 'workflowStageId' or 'stageId', v1 uses 'stageIDs' — check all variants
var _STAGE_AUDIT_FIELDS = ['stageIDs', 'workflowStageId', 'stageId', 'workflow_stage_id', 'workflowStages'];

async function _processAuditTasks(auditTasks, now, violations) {
  if (!auditTasks.length) return;
  var BATCH = 3;
  for (var i = 0; i < auditTasks.length; i += BATCH) {
    if (i > 0) await new Promise(function(r) { setTimeout(r, 400); });
    var batch = auditTasks.slice(i, i + BATCH);
    await Promise.all(batch.map(async function(item) {
      var t = item.task, stageName = item.stageName, stageId = item.stageId;
      var stageMatch = _getStageCriteria(stageName);
      if (!stageMatch) return;
      var limit = new Date(now);
      limit.setDate(limit.getDate() - stageMatch.criteria.days);
      // Fallback: use updatedAt (last modification) if audit unavailable
      var onStageSince = t.updatedAt || t.createdAt || t['last-changed-on'] || t['created-on'] || '';
      try {
        var auditData = await twGetBot('/projects/api/v3/tasks/' + t.id + '/audits.json?orderMode=desc&page[size]=250');
        var logs = auditData.audits || auditData.audit || [];
        var found = false;
        for (var li = 0; li < logs.length; li++) {
          var changes = logs[li].changes || [];
          for (var ci = 0; ci < changes.length; ci++) {
            if (_STAGE_AUDIT_FIELDS.indexOf(changes[ci].field) !== -1) {
              onStageSince = logs[li].date || logs[li].datetime || logs[li].createdAt || onStageSince;
              found = true; break;
            }
          }
          if (found) break;
        }
      } catch(e) {}
      if (!onStageSince || new Date(onStageSince) > limit) return; // recent → ok
      var ageDays = Math.floor((now - new Date(onStageSince).getTime()) / 86400000);
      var content = t.name || t.content || '(brak tytułu)';
      if (!violations[stageMatch.key]) violations[stageMatch.key] = [];
      violations[stageMatch.key].push({ id: t.id, content: content, ageDays: ageDays, stageName: stageName, stageKey: stageMatch.key, stageId: stageId, updatedAt: t.updatedAt || t['last-changed-on'] || '' });
    }));
  }
}

// Accurate backlog checks matching GAS logic:
// Backlog (3m) → last comment older than 3 months (no comments = skip)
// Backlog (6m) → entered backlog stage (stageIDs change) more than 6 months ago
async function _processBacklogTasks(backlogTasks, now, violations) {
  if (!backlogTasks.length) return;

  var limit3m = new Date(now);
  limit3m.setMonth(limit3m.getMonth() - 3);
  var limit6m = new Date(now);
  limit6m.setMonth(limit6m.getMonth() - 6);

  var BATCH = 2;
  for (var i = 0; i < backlogTasks.length; i += BATCH) {
    if (i > 0) await new Promise(function(r) { setTimeout(r, 600); });
    var batch = backlogTasks.slice(i, i + BATCH);
    await Promise.all(batch.map(async function(t) {
      var content = t.name || t.content || '(brak tytułu)';
      var stageId = t._backlogStageId;

      // Backlog (3m): LAST comment date (API returns ascending = oldest first, so use [last])
      // No comments → skip (matches GAS BACKLOG_COMMENT logic)
      try {
        var commData = await twGetBot('/tasks/' + t.id + '/comments.json');
        var comments = commData.comments || [];
        if (comments.length > 0) {
          var lastComment = comments[comments.length - 1];
          if (new Date(lastComment.datetime) <= limit3m) {
            var ageDays3 = Math.floor((now - new Date(lastComment.datetime).getTime()) / 86400000);
            if (!violations['Backlog (3m)']) violations['Backlog (3m)'] = [];
            violations['Backlog (3m)'].push({ id: t.id, content: content, ageDays: ageDays3, stageName: 'Backlog', stageKey: 'Backlog (3m)', stageId: stageId, updatedAt: t.updatedAt || t['last-changed-on'] || '', lastCommentAt: lastComment.datetime || '' });
          }
        }
      } catch(e) {}

      // Backlog (6m): when task entered backlog stage (stageIDs change in v1 audit), fallback to createdAt
      // Check is outside try-catch so fallback always runs even if audit API fails
      var onColumnSince = t.createdAt || t['created-on'] || '';
      try {
        // v3 audits descending (newest first): break on first stageIDs change = most recent stage change
        var auditData = await twGetBot('/projects/api/v3/tasks/' + t.id + '/audits.json?orderMode=desc&page[size]=250');
        var logs = auditData.audits || auditData.audit || [];
        var stageFound = false;
        for (var li = 0; li < logs.length; li++) {
          var changes = logs[li].changes || [];
          for (var ci = 0; ci < changes.length; ci++) {
            if (changes[ci].field === 'stageIDs') {
              onColumnSince = logs[li].date || logs[li].datetime || onColumnSince;
              stageFound = true;
              break;
            }
          }
          if (stageFound) break;
        }
      } catch(e) { console.warn('[MON BL6m] audit failed for', t.id, ':', e.message); }
      if (onColumnSince && new Date(onColumnSince) <= limit6m) {
        var ageDays6 = Math.floor((now - new Date(onColumnSince).getTime()) / 86400000);
        if (!violations['Backlog (6m)']) violations['Backlog (6m)'] = [];
        violations['Backlog (6m)'].push({ id: t.id, content: content, ageDays: ageDays6, stageName: 'Backlog', stageKey: 'Backlog (6m)', stageId: stageId, updatedAt: t.updatedAt || t['last-changed-on'] || '' });
      }
    }));
  }
}

async function _fetchProjectData(projectId, debugName) {
  var now = Date.now();
  var violations = {};
  var tasklistMap = {};

  // ── Step 1: Get workflow stage names (for stageId → name mapping + move UI) ──
  var stageIdToName = {};
  var stageIdToTasklistId = {};
  var workflowId = null;
  try {
    var wfData = await twGetBot('/projects/api/v3/projects/' + projectId + '/workflows.json?include=stages');
    var wf = (wfData.workflows || []).find(function(w) { return w.projectSpecific; }) || (wfData.workflows || [])[0];
    if (wf) {
      workflowId = wf.id;
      var stagesMap = (wfData.included || {}).stages || {};
      Object.values(stagesMap).forEach(function(stage) {
        stageIdToName[stage.id] = stage.name;
        var sc = _getStageCriteria(stage.name);
        if (sc) tasklistMap[sc.key] = stage.id;
        if (stage.name.toLowerCase() === 'backlog') {
          tasklistMap['Backlog (3m)'] = stage.id;
          tasklistMap['Backlog (6m)'] = stage.id;
        }
      });
    }
  } catch(e) { if (debugName) console.warn('[MON DEBUG] workflow fetch failed:', e.message); }

  // ── Step 1b: Fetch v1 tasklists to build stageId → tasklistId (v3 stages lack tasklistId) ──
  try {
    var tlData = await twGetBot('/projects/' + projectId + '/tasklists.json');
    var tasklists = tlData.tasklists || [];
    // Build name (lowercase) → tasklistId
    var tlNameToId = {};
    tasklists.forEach(function(tl) { tlNameToId[(tl.name || '').toLowerCase().trim()] = tl.id; });
    // Match each stageId by its name
    Object.keys(stageIdToName).forEach(function(sid) {
      var sname = (stageIdToName[sid] || '').toLowerCase().trim();
      if (tlNameToId[sname]) stageIdToTasklistId[sid] = tlNameToId[sname];
    });
  } catch(e) {}

  // ── Step 2: Fetch ALL active tasks for the project (mirrors GAS teamworkGetAllTasksV3) ──
  // Each v3 task includes workflowStages[].stageId — same approach as GAS
  var allTasks = [];
  var page = 1;
  while (true) {
    var td = await twGetBot('/projects/api/v3/tasks.json?projectIds=' + projectId + '&completedFilter=active&pageSize=250&page=' + page + '&include=tags');
    var batch = td.tasks || [];
    allTasks = allTasks.concat(batch);
    if (batch.length < 250) break;
    page++;
    await new Promise(function(r) { setTimeout(r, 200); });
  }

  if (debugName) console.log('[MON DEBUG] total active tasks:', allTasks.length);

  // ── Step 3: Categorize by stage using workflowStages[0].stageId ──────────
  var backlogTasks = [];
  var commentTasks = []; // 'comment' field: To do next, In progress, Test
  var auditTasks   = []; // 'stage' field:   Code Review, Client Review, On hold

  allTasks.forEach(function(t) {
    var ws = t.workflowStages && t.workflowStages[0];
    if (!ws || !ws.workflowId) return; // GAS: if (!workflowId) return null

    var stageId = ws.stageId;
    var isBacklog = stageId === 0 || stageId === '0';
    var stageName = isBacklog ? 'Backlog' : (stageIdToName[stageId] || null);
    if (!stageName) return;

    // SLA + 'created' field check (sync, no extra API calls)
    _processTaskSync(t, stageName, stageId, now, violations);

    if (isBacklog) {
      t._backlogStageId = stageId;
      backlogTasks.push(t);
      if (!tasklistMap['Backlog (3m)']) { tasklistMap['Backlog (3m)'] = stageId; tasklistMap['Backlog (6m)'] = stageId; }
      return;
    }

    var stageMatch = _getStageCriteria(stageName);
    if (!stageMatch) return;

    if (stageMatch.criteria.field === 'comment') {
      commentTasks.push({ task: t, stageName: stageName, stageId: stageId });
    } else if (stageMatch.criteria.field === 'stage') {
      auditTasks.push({ task: t, stageName: stageName, stageId: stageId });
    }
  });

  await _processCommentTasks(commentTasks, now, violations);
  await _processAuditTasks(auditTasks, now, violations);
  await _processBacklogTasks(backlogTasks, now, violations);

  // Fill in any missing stageIdToTasklistId from task data (covers stages not in workflow response)
  allTasks.forEach(function(t) {
    var ws = t.workflowStages && t.workflowStages[0];
    if (ws && ws.stageId && t.tasklist && t.tasklist.id && !stageIdToTasklistId[ws.stageId]) {
      stageIdToTasklistId[ws.stageId] = t.tasklist.id;
    }
  });

  if (debugName) {
    console.log('[MON DEBUG] violations:', JSON.stringify(Object.fromEntries(Object.entries(violations).map(function(e) { return [e[0], e[1].map(function(v) { return v.id + ':' + v.content.substring(0,30) + '(' + v.ageDays + 'd)'; })]; }))));
  }

  return { violations: violations, tasklistMap: tasklistMap, stageIdToTasklistId: stageIdToTasklistId, workflowId: workflowId };
}

// ── Main load ─────────────────────────────────────────────────────────────────

export async function loadMonitoring() {
  var container = document.getElementById('monitoring-container');
  if (!container) return;

  if (!cfg.tw_bot_key && !cfg.tw_key) {
    container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">🔌</div><div class="empty-text">Brak klucza TW API</div><div class="empty-sub" style="margin-top:6px">Skonfiguruj połączenie w Ustawieniach.</div></div>';
    return;
  }

  // If projects already fetched, just re-render
  if (state.projects && state.projects.length) {
    if (state.monitoringCurrentProject) {
      _renderProject(state.monitoringCurrentProject);
    } else {
      _renderCards();
    }
    return;
  }

  // Try loading from cache first (shows data instantly)
  _loadMonitoringCache();

  // Load projects list (needed for the cards grid)
  try {
    var pd = await twGetBot('/projects.json');
    state.projects = pd.projects || [];
    _applyDefaultAssignees(state.projects);
  } catch(e) {
    container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">⚠</div><div class="empty-text">Błąd pobierania projektów: ' + esc(e.message) + '</div></div>';
    return;
  }

  _renderCards();

  // Start background refresh if cache is stale
  if (!_bgRunning && !_isCacheFresh()) {
    startMonitoringBgRefresh();
  }
}

export async function refreshMonitoring() {
  var container = document.getElementById('monitoring-container');
  if (!container) return;

  // Clear cache and state, stop any running bg refresh
  state.monitoringData = {};
  state.monitoringCurrentProject = null;
  _bgRunning = false;
  localStorage.removeItem(_CACHE_TS_KEY);
  localStorage.removeItem(_CACHE_KEY);

  container.innerHTML = '<div style="text-align:center;padding:48px 20px;color:var(--text-dim);font-size:11px">Ładowanie listy projektów...</div>';

  var projects = state.projects || [];
  if (!projects.length) {
    try {
      var pd = await twGetBot('/projects.json');
      projects = pd.projects || [];
      state.projects = projects;
    } catch(e) {
      container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">⚠</div><div class="empty-text">Błąd pobierania projektów: ' + esc(e.message) + '</div></div>';
      return;
    }
  }

  _applyDefaultAssignees(projects);
  _renderCards();

  // Start fresh background refresh
  startMonitoringBgRefresh();
}

export async function loadMonitoringProjectCard(projectId) {
  // Show loading state on the card
  var card = document.getElementById('mon-card-' + projectId);
  if (card) {
    card.style.opacity = '0.6';
    var btn = card.querySelector('.mon-card-load-btn');
    if (btn) { btn.disabled = true; btn.textContent = 'Ładowanie...'; }
  }

  var proj = (state.projects || []).find(function(p) { return String(p.id) === String(projectId); });
  var isDebug = _DEBUG_PROJECT_FILTER && proj && (proj.name || '').toLowerCase().includes(_DEBUG_PROJECT_FILTER.toLowerCase());
  try {
    var result = await _fetchProjectData(projectId, isDebug ? proj.name : null);
    state.monitoringData[projectId] = { project: proj, violations: result.violations, tasklistMap: result.tasklistMap, stageIdToTasklistId: result.stageIdToTasklistId || {}, workflowId: result.workflowId || null };
  } catch(e) {
    state.monitoringData[projectId] = { project: proj, violations: {}, tasklistMap: {}, error: e.message };
  }
  _saveMonitoringCache();
  _renderCards();
}

export async function monitoringRerunProject(projectId) {
  var wasInDetail = (state.monitoringCurrentProject == projectId);
  delete state.monitoringData[projectId];

  if (wasInDetail) {
    // Show loading spinner inside detail view (don't navigate away)
    var container = document.getElementById('monitoring-container');
    if (container) {
      var proj = (state.projects || []).find(function(p) { return p.id == projectId; });
      var name = proj ? (proj.name || proj.company || 'Projekt') : 'Projekt';
      container.innerHTML = '<div style="padding:32px 0;text-align:center;color:var(--text-muted)">'
        + '<div style="font-size:14px;font-weight:600;margin-bottom:8px">' + esc(name) + '</div>'
        + '<div style="font-size:12px">⟳ Przeładowywanie danych projektu…</div></div>';
    }
    await loadMonitoringProjectCard(projectId);
    state.monitoringCurrentProject = projectId;
    _renderProject(projectId);
  } else {
    await loadMonitoringProjectCard(projectId);
  }
}

// ── Render cards ──────────────────────────────────────────────────────────────

var _MONTHS = ['sty','lut','mar','kwi','maj','cze','lip','sie','wrz','paź','lis','gru'];
function _fmtDate(dateStr) {
  if (!dateStr) return '';
  var d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  var now = new Date();
  var diffDays = Math.floor((now - d) / 86400000);
  if (diffDays === 0) return 'dziś';
  if (diffDays === 1) return 'wczoraj';
  var s = d.getDate() + ' ' + _MONTHS[d.getMonth()];
  if (d.getFullYear() !== now.getFullYear()) s += ' ' + d.getFullYear();
  return s;
}

function _renderCards() {
  var container = document.getElementById('monitoring-container');
  if (!container) return;

  var excluded = _getExcluded();
  var assignees = _getAssignees();

  // Base list from state.projects (not from monitoringData)
  var projects = (state.projects || []).filter(function(p) {
    if (excluded.indexOf(String(p.id)) !== -1) return false;
    if (_DEBUG_PROJECT_FILTER) return (p.name || '').toLowerCase().includes(_DEBUG_PROJECT_FILTER.toLowerCase());
    return true;
  });

  // Apply person filter
  var filtered = projects;
  if (_currentFilter === 'unassigned') {
    filtered = projects.filter(function(p) { return !assignees[String(p.id)]; });
  } else if (_currentFilter) {
    filtered = projects.filter(function(p) { return assignees[String(p.id)] === _currentFilter; });
  }

  // Sort: loaded projects by violation count (desc), then unloaded alphabetically
  filtered.sort(function(a, b) {
    var da = state.monitoringData[a.id];
    var db = state.monitoringData[b.id];
    var ta = da ? Object.values(da.violations || {}).reduce(function(s, arr) { return s + arr.length; }, 0) : -1;
    var tb = db ? Object.values(db.violations || {}).reduce(function(s, arr) { return s + arr.length; }, 0) : -1;
    if (ta !== tb) return tb - ta;
    return (a.name || '').localeCompare(b.name || '');
  });

  // Filter pills
  var filters = [
    { key: null,          label: 'Wszyscy' },
    { key: 'lukasz',      label: 'Łukasz' },
    { key: 'bartlomiej',  label: 'Bartłomiej' },
    { key: 'unassigned',  label: 'Nieprzypisane' },
  ];
  var pillsHtml = '<div class="mon-filters">';
  filters.forEach(function(f) {
    var active = _currentFilter === f.key;
    var arg = f.key === null ? 'null' : "'" + f.key + "'";
    pillsHtml += '<button class="mon-filter-pill' + (active ? ' active' : '') + '" onclick="monitoringSetFilter(' + arg + ')">' + f.label + '</button>';
  });
  pillsHtml += '</div>';

  // Background status bar
  var ts = parseInt(localStorage.getItem(_CACHE_TS_KEY) || '0');
  var ageMin = ts ? Math.floor((Date.now() - ts) / 60000) : null;
  var ageLabel = ageMin === null ? '' : ageMin < 60 ? ageMin + ' min temu' : Math.floor(ageMin / 60) + ' h temu';
  var bgBar = '<div id="mon-bg-bar" style="display:flex;align-items:center;gap:10px;margin-bottom:10px;font-size:10px;color:var(--text-dim)">'
    + (ageLabel ? '<span>Ostatnia aktualizacja: ' + ageLabel + '</span>' : '')
    + '<span id="mon-bg-indicator" style="display:' + (_bgRunning ? 'block' : 'none') + ';color:var(--orange)">'
    + (_bgRunning && _bgProgress.total > 0 ? 'Aktualizacja w tle (' + _bgProgress.current + '/' + _bgProgress.total + ')...' : '')
    + '</span>'
    + '</div>';

  if (!filtered.length) {
    container.innerHTML = pillsHtml + bgBar + '<div class="empty" style="margin-top:32px"><div class="empty-icon" style="font-size:22px;opacity:.3">📊</div><div class="empty-text">Brak projektów do monitorowania</div></div>';
    return;
  }

  var personOptions = '<option value="">— brak —</option>'
    + PERSONS.map(function(p) { return '<option value="' + p.key + '">' + p.label + '</option>'; }).join('');

  var html = pillsHtml + bgBar + '<div class="mon-grid">';
  filtered.forEach(function(p) {
    var d = state.monitoringData[p.id];
    var assigneeKey = assignees[String(p.id)] || '';
    var assigneeHtml = '<div class="mon-card-footer" onclick="event.stopPropagation()">'
      + '<select id="mon-assignee-' + p.id + '" class="mon-assignee-sel" onchange="monitoringSetAssignee(' + p.id + ',this.value)">'
      + personOptions
      + '</select>'
      + '</div>';

    if (!d) {
      // Not loaded yet — simple card (no flip)
      html += '<div class="mon-card mon-card--simple" id="mon-card-' + p.id + '">'
        + '<div class="mon-card-header">'
        + '<div class="mon-card-name">' + esc(p.name) + '</div>'
        + '</div>'
        + '<div style="margin-top:8px">'
        + '<button class="btn-secondary mon-card-load-btn" style="font-size:10px;padding:4px 12px" onclick="loadMonitoringProjectCard(' + p.id + ')">Załaduj dane</button>'
        + '</div>'
        + assigneeHtml
        + '</div>';
    } else {
      // Loaded — show violations
      var total = Object.values(d.violations || {}).reduce(function(s, a) { return s + a.length; }, 0);
      var badgeClass = total === 0 ? 'mon-badge-ok' : (total <= 3 ? 'mon-badge-warn' : 'mon-badge-alert');
      var stageBadges = STAGE_ORDER
        .filter(function(s) { return d.violations[s] && d.violations[s].length; })
        .map(function(s) { var label = s === 'On hold / blocked' ? 'On hold' : s; return '<span class="mon-stage-badge">' + esc(label) + ': <span class="mon-badge-num">' + d.violations[s].length + '</span></span>'; })
        .join('');
      if (!stageBadges) stageBadges = '<span class="mon-ok-label">brak naruszeń</span>';

      html += '<div class="mon-card" id="mon-card-' + p.id + '" onclick="showMonitoringProject(' + p.id + ')">'
        + '<div class="mon-card-border-spin"></div>'
        + '<div class="mon-card-flip">'
        // Back face — name + big badge
        + '<div class="mon-card-back">'
        + '<div class="mon-card-back-inner">'
        + '<div class="mon-card-back-name">' + esc(p.name) + '</div>'
        + '<div class="mon-badge mon-badge-lg ' + badgeClass + '">' + total + '</div>'
        + '</div>'
        + '</div>'
        // Front face — circles + details panel like project cards
        + '<div class="mon-card-front">'
        + '<div class="card-circles"><div class="card-circle"></div><div class="card-circle card-circle--bottom"></div><div class="card-circle card-circle--right"></div></div>'
        + '<div class="card-front-content">'
        + '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:4px">'
        + '<small class="card-front-badge">' + esc(p.name) + '</small>'
        + '<div style="display:flex;gap:4px;flex-shrink:0;position:relative;z-index:2" onclick="event.stopPropagation()">'
        + '<div class="mon-person-btn" title="Przypisz osobę">'
        + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>'
        + '<select id="mon-assignee-' + p.id + '" class="mon-assignee-overlay" onchange="monitoringSetAssignee(' + p.id + ',this.value)">' + personOptions + '</select>'
        + '</div>'
        + '<button class="mon-rerun-btn" title="Przeładuj dane" onclick="monitoringRerunProject(' + p.id + ')">↺</button>'
        + '</div>'
        + '</div>'
        + '<div class="card-front-desc">'
        + '<div class="mon-stage-badges" style="margin-bottom:0">' + stageBadges + '</div>'
        + (d.error ? '<div class="mon-error" style="font-size:9px;margin-top:4px">⚠ ' + esc(d.error) + '</div>' : '')
        + '</div>'
        + '</div>'
        + '</div>'
        + '</div>'
        + '</div>';
    }
  });
  html += '</div>';
  container.innerHTML = html;

  // Restore select values after render
  filtered.forEach(function(p) {
    var sel = document.getElementById('mon-assignee-' + p.id);
    if (sel && assignees[String(p.id)]) sel.value = assignees[String(p.id)];
  });
}

// ── Project detail ────────────────────────────────────────────────────────────

export function showMonitoringProject(projectId) {
  var container = document.getElementById('monitoring-container');
  if (!container) return;

  var d = state.monitoringData[projectId];
  if (!d) { toast('Brak danych projektu', 'error'); return; }

  state.monitoringCurrentProject = projectId;
  _renderProject(projectId);
}

function _renderProject(projectId) {
  var container = document.getElementById('monitoring-container');
  var d = state.monitoringData[projectId];
  if (!container || !d) return;

  var p = d.project;
  var totalViolations = Object.values(d.violations || {}).reduce(function(s, a) { return s + a.length; }, 0);
  var badgeClass = totalViolations === 0 ? 'mon-badge-ok' : (totalViolations <= 3 ? 'mon-badge-warn' : 'mon-badge-alert');

  var html = '<div class="mon-detail-header">'
    + '<button class="btn-secondary" style="font-size:11px" onclick="monitoringBack()">← Powrót</button>'
    + '<div class="mon-detail-title">' + esc(p.name) + '</div>'
    + '<div style="display:flex;align-items:center;gap:6px;margin-left:auto">'
    + '<button class="btn-secondary" style="font-size:11px" title="Przeładuj dane projektu" onclick="monitoringRerunProject(' + projectId + ')">↺ Przeładuj</button>'
    + '<button class="btn-secondary" style="font-size:11px" onclick="monitoringOpenLogTime(' + projectId + ')">Zaloguj czas</button>'
    + '<div class="mon-badge ' + badgeClass + '" style="font-size:11px;padding:4px 10px">' + totalViolations + ' alarmów</div>'
    + '</div>'
    + '</div>';

  var stages = STAGE_ORDER.filter(function(s) { return d.violations[s] && d.violations[s].length; });

  if (!stages.length) {
    html += '<div class="empty" style="margin-top:40px"><div class="empty-icon" style="font-size:22px;opacity:.3">✓</div><div class="empty-text">Brak naruszeń w tym projekcie</div></div>';
  } else {
    stages.forEach(function(stageName) {
      var tasks = d.violations[stageName];
      var color = STAGE_COLORS[stageName] || 'var(--border2)';
      var criteria = STAGE_CRITERIA[stageName];
      var isOnHold = (stageName === 'On hold / blocked');
      var label = stageName === 'SLA'
        ? ('tag SLA · starsze niż ' + SLA_DAYS + ' dni')
        : stageName === 'Backlog (3m)'
        ? 'ostatni komentarz > 3 miesiące'
        : stageName === 'Backlog (6m)'
        ? 'na etapie > 6 miesięcy'
        : criteria.field === 'created'
        ? ('starsze niż ' + criteria.days + ' dni')
        : criteria.field === 'comment'
        ? ('brak komentarza > ' + criteria.days + ' dni')
        : ('na etapie > ' + criteria.days + ' dni');

      html += '<div class="mon-stage-section" style="border-left:3px solid ' + color + '">'
        + '<div class="mon-stage-hdr">'
        + '<span class="mon-stage-hdr-name" style="color:' + color + '">' + esc(stageName) + '</span>'
        + '<span class="mon-stage-hdr-meta">' + label + '</span>'
        + '<span class="mon-stage-hdr-cnt" style="background:' + color + '22;color:' + color + '">' + tasks.length + '</span>'
        + '</div>'
        + '<div class="mon-tasks">';

      tasks.forEach(function(t) {
        var ageClass = t.ageDays >= 30 ? 'mon-age-red' : 'mon-age-amber';
        var ageLabel = t.ageDays + (t.ageDays === 1 ? ' dzień' : ' dni');
        var twLink = (cfg.tw_domain || 'https://your-domain.teamwork.com') + '/app/tasks/' + t.id;
        html += '<div class="mon-task-item" id="mon-task-' + t.id + '">'
          + '<div class="mon-task-row" onclick="monitoringOpenTask(' + t.id + ',' + projectId + ')">'
          + '<div class="mon-task-main">'
          + '<span class="mon-task-name">' + esc(t.content) + '</span>'
          + (function() {
              var parts = [];
              if (t.updatedAt) parts.push('zaktualizowano ' + _fmtDate(t.updatedAt));
              if (t.lastCommentAt) parts.push('kom. ' + _fmtDate(t.lastCommentAt));
              return parts.length ? '<div class="mon-task-meta">' + parts.join(' · ') + '</div>' : '';
            })()
          + '</div>'
          + '<div class="mon-task-right">'
          + (isOnHold ? '<button class="mon-reroll-btn" onclick="event.stopPropagation();monitoringReroll(' + t.id + ',' + projectId + ')" title="Reroll: przenieś na Backlog i z powrotem na On Hold">Reroll</button>' : '')
          + '<span class="mon-task-age ' + ageClass + '">' + ageLabel + '</span>'
          + '<a href="' + twLink + '" target="_blank" onclick="event.stopPropagation()" class="mon-task-link">TW #' + t.id + '</a>'
          + '<span class="mon-task-chev" id="mon-chev-' + t.id + '">›</span>'
          + '</div>'
          + '</div>'
          + '<div class="mon-task-panel" id="mon-panel-' + t.id + '" style="display:none"></div>'
          + '</div>';
      });

      html += '</div></div>';
    });
  }

  container.innerHTML = html;
}

export function monitoringBack() {
  state.monitoringCurrentProject = null;
  _renderCards();
}

// ── Task panel (inline detail) ────────────────────────────────────────────────

export async function monitoringOpenTask(taskId, projectId) {
  var panel = document.getElementById('mon-panel-' + taskId);
  var chev  = document.getElementById('mon-chev-' + taskId);
  if (!panel) return;

  // Toggle close
  if (panel.style.display !== 'none') {
    panel.style.display = 'none';
    if (chev) chev.style.transform = '';
    return;
  }

  // Open + loading
  panel.style.display = 'block';
  if (chev) chev.style.transform = 'rotate(90deg)';
  panel.innerHTML = '<div class="mon-panel-loading">Ładowanie...</div>';

  var d = state.monitoringData[projectId];
  var tasklistMap = d ? d.tasklistMap : {};

  // Pre-fetch people (cached after first call)
  _fetchProjectPeople(projectId);

  try {
    var results = await Promise.all([
      twGetBot('/tasks/' + taskId + '.json'),
      twGetBot('/tasks/' + taskId + '/comments.json')
    ]);
    var task     = results[0]['todo-item'] || results[0];
    var comments = results[1].comments || [];

    // Description — markdown → HTML (TW stores descriptions as markdown)
    var rawDesc = (task.description || '').trim();
    var descHtml = rawDesc
      ? '<div class="mon-panel-desc mon-tw-html">' + sanitizeHtml(mdToHtml(rawDesc)) + '</div>'
      : '<div class="mon-panel-desc mon-panel-desc-empty">brak opisu</div>';

    // Comments — use html-body (TW pre-renders comment HTML), fallback to body
    var commHtml = '';
    if (comments.length) {
      commHtml = comments.slice().reverse().map(function(c) {
        var author = (c['author-firstname'] || c.authorFirstName || '') + ' ' + (c['author-lastname'] || c.authorLastName || '');
        var dt = c.datetime ? new Date(c.datetime).toLocaleString('pl-PL', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
        var body = sanitizeHtml(c['html-body'] || c.body || '');
        return '<div class="mon-comment-item">'
          + '<div class="mon-comment-meta">' + esc(author.trim()) + (dt ? ' · ' + dt : '') + '</div>'
          + '<div class="mon-comment-body mon-tw-html">' + body + '</div>'
          + '</div>';
      }).join('');
    } else {
      commHtml = '<div class="mon-panel-desc-empty">brak komentarzy</div>';
    }

    // Determine current stage of this task (to pre-select in move dropdown)
    var allViolTasks = Object.values(d ? d.violations || {} : {}).reduce(function(acc, arr) { return acc.concat(arr); }, []);
    var tv = allViolTasks.find(function(v) { return String(v.id) === String(taskId); });
    var currentMoveVal = '';
    if (tv) {
      var isBacklogTask = (tv.stageId === 0 || tv.stageId === '0');
      currentMoveVal = isBacklogTask ? 'backlog' : 'stage_' + tv.stageId;
    }

    // Move options — stage_{id} for workflow stages, 'backlog' for backlog, 'done' to complete
    var moveOptions = '<option value="">— wybierz —</option>'
      + STAGE_ORDER
          .filter(function(s) { return tasklistMap[s] && s !== 'Backlog (3m)' && s !== 'Backlog (6m)'; })
          .map(function(s) { return '<option value="stage_' + tasklistMap[s] + '">' + esc(s) + '</option>'; })
          .join('')
      + '<option value="backlog">Backlog</option>'
      + '<option value="done">✓ Gotowe (zamknij zadanie)</option>';

    panel.innerHTML = '<div class="mon-panel-inner">'
      // Move stage (TOP)
      + '<div class="mon-panel-section">'
      + '<div class="mon-panel-label">Przenieś / zmień status</div>'
      + '<div style="display:flex;gap:8px;align-items:center">'
      + '<select id="mon-move-sel-' + taskId + '" class="mon-move-select" style="flex:1">' + moveOptions + '</select>'
      + '<button onclick="monitoringConfirmMove(' + taskId + ',' + projectId + ')" id="mon-move-btn-' + taskId + '" class="btn-primary" style="font-size:11px;padding:5px 14px">Zastosuj</button>'
      + '</div>'
      + '</div>'
      // Add comment (TOP)
      + '<div class="mon-panel-section">'
      + '<div class="mon-panel-label">Dodaj komentarz <span style="color:var(--text-dim);font-weight:400;text-transform:none;letter-spacing:0"> — wpisz @ żeby oznaczyć osobę</span></div>'
      + '<div style="position:relative">'
      + '<textarea id="mon-comment-ta-' + taskId + '" class="mon-comment-ta" placeholder="Napisz komentarz..." rows="3"'
      + ' oninput="monitoringCommentInput(' + taskId + ',' + projectId + ')"'
      + ' onkeydown="monitoringCommentKeydown(event,' + taskId + ')"'
      + '></textarea>'
      + '<div id="mon-people-drop-' + taskId + '" class="mon-people-drop" style="display:none"></div>'
      + '</div>'
      // Privacy toggle
      + '<div style="margin-top:8px">'
      + '<button id="mon-priv-btn-' + taskId + '" class="mon-priv-toggle" onclick="monitoringTogglePrivate(' + taskId + ',' + projectId + ')">🔓 Publiczny</button>'
      + '</div>'
      // Privacy picker panel
      + '<div id="mon-priv-wrap-' + taskId + '" class="mon-priv-wrap" style="display:none">'
      + '<div class="mon-priv-tabs">'
      + '<button id="mon-priv-tab-people-' + taskId + '" class="mon-priv-tab active" onclick="monitoringPrivacyTab(' + taskId + ',' + projectId + ',\'people\')">Ludzie</button>'
      + '<button id="mon-priv-tab-teams-' + taskId + '" class="mon-priv-tab" onclick="monitoringPrivacyTab(' + taskId + ',' + projectId + ',\'teams\')">Zespoły</button>'
      + '</div>'
      + '<input type="text" id="mon-priv-search-' + taskId + '" class="mon-priv-search" placeholder="Szukaj..." oninput="monitoringPrivacySearch(' + taskId + ',' + projectId + ')">'
      + '<label class="mon-priv-row mon-priv-all-row">'
      + '<input type="checkbox" id="mon-priv-all-' + taskId + '" style="accent-color:var(--orange)" onchange="monitoringPrivacySelectAll(' + taskId + ',' + projectId + ',this.checked)">'
      + '<span style="font-weight:600">Wszyscy w tym projekcie</span>'
      + '</label>'
      + '<div id="mon-priv-list-' + taskId + '" class="mon-priv-list"></div>'
      + '</div>'
      + '<div style="display:flex;justify-content:flex-end;margin-top:8px">'
      + '<button onclick="monitoringSubmitComment(' + taskId + ',' + projectId + ')" id="mon-comment-btn-' + taskId + '" class="btn-primary" style="font-size:11px;padding:5px 14px">Wyślij komentarz</button>'
      + '</div>'
      + '</div>'
      // Comments list (newest first)
      + '<div class="mon-panel-section">'
      + '<div class="mon-panel-label">Komentarze (' + comments.length + ')</div>'
      + '<div class="mon-comments-list">' + commHtml + '</div>'
      + '</div>'
      // Description (BOTTOM)
      + '<div class="mon-panel-section">'
      + '<div class="mon-panel-label">Opis</div>'
      + descHtml
      + '</div>'
      + '</div>';

    // Pre-select current stage in move dropdown
    var moveSel = document.getElementById('mon-move-sel-' + taskId);
    if (moveSel && currentMoveVal) moveSel.value = currentMoveVal;

    // Initialize privacy panel with current state (restore if toggled before re-render)
    _renderPrivacyPanel(taskId, projectId);
    // Pre-populate people list so it's ready when user opens privacy
    _fetchProjectPeople(projectId).then(function() {
      var ps = _privateState[taskId];
      if (ps && ps.enabled) _renderPrivacyPeople(taskId, projectId);
    });

  } catch(e) {
    panel.innerHTML = '<div class="mon-panel-loading" style="color:#ef4444">Błąd: ' + esc(e.message) + '</div>';
  }
}

// ── @mention autocomplete ─────────────────────────────────────────────────────

export function monitoringCommentInput(taskId, projectId) {
  var ta   = document.getElementById('mon-comment-ta-' + taskId);
  var drop = document.getElementById('mon-people-drop-' + taskId);
  if (!ta || !drop) return;

  var before = ta.value.substring(0, ta.selectionStart);
  var match  = before.match(/@([^@\s]*)$/);
  if (!match) { drop.style.display = 'none'; return; }

  // If people not yet fetched, trigger fetch and retry when done
  if (!_peopleCache[projectId]) {
    _fetchProjectPeople(projectId).then(function() { monitoringCommentInput(taskId, projectId); });
    return;
  }

  var query  = match[1].toLowerCase();
  var people = _peopleCache[projectId] || [];
  var hits   = people.filter(function(p) {
    return p.name.toLowerCase().replace(' ', '').includes(query) ||
           p.name.toLowerCase().includes(query) ||
           (p.handle && p.handle.toLowerCase().includes(query));
  }).slice(0, 7);

  if (!hits.length) { drop.style.display = 'none'; return; }

  drop.innerHTML = hits.map(function(p, i) {
    var handle = p.handle || '';
    var label  = esc(p.name) + (handle ? ' <span style="color:var(--text-dim);font-size:10px">@' + esc(handle) + '</span>' : '');
    var safeHandle = handle.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
    var safeName   = p.name.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
    return '<div class="mon-people-item" data-idx="' + i + '"'
      + ' onmousedown="event.preventDefault();monitoringSelectPerson(' + taskId + ',' + p.id + ',\'' + safeHandle + '\',\'' + safeName + '\')">'
      + label
      + '</div>';
  }).join('');
  drop.style.display = 'block';
}

export function monitoringCommentKeydown(e, taskId) {
  var drop = document.getElementById('mon-people-drop-' + taskId);
  if (!drop || drop.style.display === 'none') return;
  if (e.key === 'Escape') { drop.style.display = 'none'; }
  if (e.key === 'Tab' || e.key === 'Enter') {
    var first = drop.querySelector('.mon-people-item');
    if (first) { e.preventDefault(); first.dispatchEvent(new MouseEvent('mousedown')); }
  }
}

export function monitoringSelectPerson(taskId, personId, personHandle, personName) {
  var ta   = document.getElementById('mon-comment-ta-' + taskId);
  var drop = document.getElementById('mon-people-drop-' + taskId);
  if (!ta) return;

  // Use TW handle (@KrzysztofP) if available, fallback to full name
  var mention = personHandle || personName || '';
  var pos    = ta.selectionStart;
  var before = ta.value.substring(0, pos);
  var after  = ta.value.substring(pos);
  var newBefore = before.replace(/@([^@\s]*)$/, '@' + mention + ' ');
  ta.value = newBefore + after;
  ta.selectionStart = ta.selectionEnd = newBefore.length;
  ta.focus();

  if (!_notifyMap[taskId]) _notifyMap[taskId] = [];
  if (_notifyMap[taskId].indexOf(personId) === -1) _notifyMap[taskId].push(personId);
  if (!_mentionPersonMap[taskId]) _mentionPersonMap[taskId] = {};
  if (mention) _mentionPersonMap[taskId][mention] = personId;
  if (drop) drop.style.display = 'none';
}

export async function monitoringSubmitComment(taskId, projectId) {
  var ta  = document.getElementById('mon-comment-ta-' + taskId);
  var btn = document.getElementById('mon-comment-btn-' + taskId);
  var text = ta ? ta.value.trim() : '';
  if (!text) { toast('Wpisz treść komentarza', 'error'); return; }

  var mentionNotify = _notifyMap[taskId] || [];
  var ps = _privateState[taskId];
  var isPrivate = !!(ps && ps.enabled);

  // Merge @mention IDs with privacy-selected people IDs
  var privacyIds = isPrivate ? Array.from(ps.selectedPeople) : [];
  var allNotify = mentionNotify.slice();
  privacyIds.forEach(function(id) { if (allNotify.indexOf(id) === -1) allNotify.push(id); });

  // Convert plain text to HTML, turning @handle into TW mention tags
  var handleMap = _mentionPersonMap[taskId] || {};
  var htmlBody = text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/@([\wĄąĆćĘęŁłŃńÓóŚśŹźŻż]+)/g, function(match, handle) {
      var pid = handleMap[handle];
      if (!pid) return match;
      return '<a href="/app/people/' + pid + '" target="_blank" rel="noopener noreferrer nofollow" data-mention="true" contenteditable="false">@' + handle + '</a>';
    })
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

  // Build comment body
  var commentBody = { body: '<p>' + htmlBody.replace(/\n/g, '</p><p>') + '</p>', 'content-type': 'HTML', notify: allNotify };
  if (isPrivate) {
    commentBody.isPrivate = 1;
    if (privacyIds.length) commentBody['privacy-user-ids'] = privacyIds.join(',');
    if (ps.selectedTeams.size > 0) commentBody['privacy-team-ids'] = Array.from(ps.selectedTeams).join(',');
    if (ps.selectedCompany) commentBody['privacy-company-ids'] = ps.selectedCompany;
  }

  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }
  try {
    await twPostJson('/tasks/' + taskId + '/comments.json', { comment: commentBody });
    delete _notifyMap[taskId];
    delete _mentionPersonMap[taskId];
    var label = isPrivate ? '✓ Komentarz prywatny wysłany' : '✓ Komentarz dodany';
    if (allNotify.length) label += ' (powiadomiono ' + allNotify.length + ' ' + (allNotify.length === 1 ? 'osobę' : 'osób') + ')';
    toast(label, 'success');
    // Force-close panel then reopen to refresh comments
    var panel = document.getElementById('mon-panel-' + taskId);
    if (panel) panel.style.display = 'none';
    var chev = document.getElementById('mon-chev-' + taskId);
    if (chev) chev.style.transform = '';
    await monitoringOpenTask(taskId, projectId);
  } catch(e) {
    toast('Błąd: ' + e.message, 'error');
    if (btn) { btn.disabled = false; btn.textContent = 'Wyślij komentarz'; }
  }
}

// ── Helpers for session.js comment submission ─────────────────────────────────
export function getCommentNotifyIds(taskId) {
  return (_notifyMap[taskId] || []).slice();
}
export function getCommentPrivateState(taskId) {
  var ps = _privateState[taskId];
  if (!ps || !ps.enabled) return null;
  return {
    enabled: true,
    userIds: Array.from(ps.selectedPeople),
    teamIds: Array.from(ps.selectedTeams),
    companyId: ps.selectedCompany || null
  };
}
export function buildCommentHtmlBody(taskId, text) {
  var handleMap = _mentionPersonMap[taskId] || {};
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/@([\wĄąĆćĘęŁłŃńÓóŚśŹźŻż]+)/g, function(match, handle) {
      var pid = handleMap[handle];
      if (!pid) return match;
      return '<a href="/app/people/' + pid + '" target="_blank" rel="noopener noreferrer nofollow" data-mention="true" contenteditable="false">@' + handle + '</a>';
    })
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}
export function clearCommentState(taskId) {
  delete _notifyMap[taskId];
  delete _mentionPersonMap[taskId];
  delete _privateState[taskId];
}

export async function monitoringConfirmMove(taskId, projectId) {
  var sel = document.getElementById('mon-move-sel-' + taskId);
  var btn = document.getElementById('mon-move-btn-' + taskId);
  if (!sel || !sel.value) return;

  var val = sel.value;
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }
  try {
    if (val === 'done') {
      await twPostJson('/tasks/' + taskId + '/complete.json', {}, 'PUT');
      toast('✓ Zadanie zamknięte', 'success');
    } else if (val === 'backlog' || val.startsWith('stage_')) {
      var stageId = val === 'backlog' ? 0 : parseInt(val.replace('stage_', ''));
      var d2 = state.monitoringData[projectId];
      var wfId = d2 && d2.workflowId;
      if (!wfId) {
        var wfResp = await twGetBot('/projects/api/v3/projects/' + projectId + '/workflows.json');
        var wfList = wfResp.workflows || [];
        var wf0 = wfList.find(function(w) { return w.projectSpecific; }) || wfList[0];
        wfId = wf0 && wf0.id;
        if (d2 && wfId) d2.workflowId = wfId;
      }
      if (!wfId) throw new Error('Nie znaleziono workflow dla projektu');
      await twPostJson('/projects/api/v3/tasks/' + taskId + '/workflows/' + wfId + '.json',
        { workflowId: wfId, stageId: stageId, positionAfterTask: 0 }, 'PATCH');
      toast(val === 'backlog' ? '✓ Przeniesiono na Backlog' : '✓ Zadanie przeniesione', 'success');
    } else {
      return;
    }

    // Keep select at the moved-to value so user sees current stage; re-enable button
    if (btn) { btn.disabled = false; btn.textContent = 'Zastosuj'; }
  } catch(e) {
    toast('Błąd: ' + e.message, 'error');
    if (btn) { btn.disabled = false; btn.textContent = 'Zastosuj'; }
  }
}

// ── Settings ──────────────────────────────────────────────────────────────────

export function openMonitoringSettings() {
  var modal = document.getElementById('mon-settings-modal');
  if (!modal) return;

  var excluded = _getExcluded();
  var projects = state.projects || [];

  var html = '';
  projects.forEach(function(p) {
    var checked = excluded.indexOf(String(p.id)) === -1;
    html += '<label class="mon-settings-row">'
      + '<input type="checkbox" ' + (checked ? 'checked' : '') + ' onchange="toggleMonitoringProject(\'' + p.id + '\')" style="accent-color:var(--orange)">'
      + '<span>' + esc(p.name) + '</span>'
      + '</label>';
  });

  document.getElementById('mon-settings-list').innerHTML = html;
  modal.style.display = 'flex';
}

export function closeMonitoringSettings() {
  var modal = document.getElementById('mon-settings-modal');
  if (modal) modal.style.display = 'none';
  updateMonitoringViolationsCount();
  _renderCards();
}

export function toggleMonitoringProject(projectId) {
  var excluded = _getExcluded();
  var idx = excluded.indexOf(String(projectId));
  if (idx === -1) excluded.push(String(projectId));
  else excluded.splice(idx, 1);
  _setExcluded(excluded);
  updateMonitoringViolationsCount();
}

// ── Reroll (On Hold → Backlog → On Hold) ──────────────────────────────────────

function _showRerollAnim(msg) {
  var existing = document.getElementById('mon-reroll-anim');
  if (existing) existing.remove();
  var el = document.createElement('div');
  el.id = 'mon-reroll-anim';
  el.className = 'mon-reroll-anim';
  el.innerHTML = msg;
  document.body.appendChild(el);
  return el;
}

export async function monitoringReroll(taskId, projectId) {
  var anim = _showRerollAnim('↺ Reroll — przenoszę na Backlog...');

  var d = state.monitoringData[projectId];
  var wfId = d && d.workflowId;
  var onHoldStageId = d && d.tasklistMap && d.tasklistMap['On hold / blocked'];

  try {
    if (!wfId) {
      anim.innerHTML = '↺ Reroll — pobieranie workflow...';
      var wfResp = await twGetBot('/projects/api/v3/projects/' + projectId + '/workflows.json');
      var wfList = wfResp.workflows || [];
      var wf0 = wfList.find(function(w) { return w.projectSpecific; }) || wfList[0];
      wfId = wf0 && wf0.id;
      if (d && wfId) d.workflowId = wfId;
    }
    if (!wfId) throw new Error('Nie znaleziono workflow');
    if (!onHoldStageId) throw new Error('Nie znaleziono stage On Hold');

    await twPostJson('/projects/api/v3/tasks/' + taskId + '/workflows/' + wfId + '.json',
      { workflowId: wfId, stageId: 0, positionAfterTask: 0 }, 'PATCH');

    anim.innerHTML = '↺ Reroll — przenoszę na On Hold...';
    await twPostJson('/projects/api/v3/tasks/' + taskId + '/workflows/' + wfId + '.json',
      { workflowId: wfId, stageId: onHoldStageId, positionAfterTask: 0 }, 'PATCH');

    anim.innerHTML = '✓ Reroll gotowy — licznik dni zresetowany';
    anim.classList.add('mon-reroll-success');
    setTimeout(function() { if (anim.parentNode) anim.remove(); }, 3500);
  } catch(e) {
    anim.innerHTML = '✗ Błąd: ' + esc(e.message);
    anim.classList.add('mon-reroll-error');
    setTimeout(function() { if (anim.parentNode) anim.remove(); }, 4000);
  }
}

// ── Log time (project-level) ──────────────────────────────────────────────────

var _monLogTimeProjectId = null;

export function monitoringOpenLogTime(projectId) {
  _monLogTimeProjectId = projectId;
  var modal = document.getElementById('mon-time-modal');
  if (!modal) return;
  var now = new Date();
  var pad = function(n) { return String(n).padStart(2, '0'); };
  var today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  var dateEl = document.getElementById('mon-log-date');
  if (dateEl) dateEl.value = today;
  var descEl = document.getElementById('mon-log-desc');
  if (descEl) descEl.value = '';
  var timeEl = document.getElementById('mon-log-time-start');
  if (timeEl) timeEl.value = '';
  var timeEndEl = document.getElementById('mon-log-time-end');
  if (timeEndEl) timeEndEl.value = pad(now.getHours()) + ':' + pad(now.getMinutes());
  var errEl = document.getElementById('mon-log-error');
  if (errEl) errEl.style.display = 'none';
  var btn = document.getElementById('mon-log-submit-btn');
  if (btn) { btn.disabled = false; btn.textContent = 'Zaloguj'; }
  var lastEl = document.getElementById('mon-log-last');
  if (lastEl) lastEl.style.display = 'none';
  modal.style.display = 'flex';

  // Async: fetch last time entry today and pre-fill start time
  if (cfg.tw_key && state.twPersonId) {
    (async function() {
      try {
        var fromDate = now.getFullYear() + '' + pad(now.getMonth()+1) + '' + pad(now.getDate());
        var data = await twGet('/time_entries.json?userId=' + state.twPersonId
          + '&fromDate=' + fromDate + '&toDate=' + fromDate
          + '&sortBy=date&sortOrder=DESC');
        var entries = data.timeEntries || data['time-entries'] || [];
        if (!entries.length) return;
        var bestEndMins = -1, bestEndStr = '';
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          var mins = parseInt(e.hours || 0) * 60 + parseInt(e.minutes || 0);
          var startStr = '';
          var dp = e.dateUserPerspective || '';
          if (dp && dp.indexOf('T') !== -1) {
            var hasStart = e['has-start-time'] == 1 || e.hasStartTime === true || e.hasStartTime == 1;
            if (hasStart) startStr = dp.substring(11, 16);
          } else {
            var rs = e['time-started'] || '';
            if (rs && rs !== '00:00' && rs !== '00:00:00') startStr = rs.substring(0, 5);
          }
          if (!startStr) continue;
          var sp = startStr.split(':').map(Number);
          var endMins = (sp[0] * 60 + sp[1]) + mins;
          if (endMins > bestEndMins) {
            bestEndMins = endMins;
            bestEndStr = pad(Math.floor(endMins / 60) % 24) + ':' + pad(endMins % 60);
          }
        }
        if (!bestEndStr) return;
        var timeEl2 = document.getElementById('mon-log-time-start');
        if (timeEl2) timeEl2.value = bestEndStr;
        var lastEl2 = document.getElementById('mon-log-last');
        var lastValEl = document.getElementById('mon-log-last-val');
        if (lastEl2 && lastValEl) {
          lastValEl.textContent = 'dziś do ' + bestEndStr;
          lastEl2.style.display = 'block';
        }
      } catch(e) { /* non-critical */ }
    })();
  }
}

export function monitoringCloseLogTime() {
  var modal = document.getElementById('mon-time-modal');
  if (modal) modal.style.display = 'none';
}

export function monitoringSetPreset(text) {
  var el = document.getElementById('mon-log-desc');
  if (el) { el.value = text; el.focus(); }
}

export async function monitoringSubmitLogTime() {
  var projectId = _monLogTimeProjectId;
  if (!projectId) return;
  var desc    = (document.getElementById('mon-log-desc') || {}).value || '';
  var date    = (document.getElementById('mon-log-date') || {}).value || '';
  var timeSt  = (document.getElementById('mon-log-time-start') || {}).value || '';
  var timeEnd = (document.getElementById('mon-log-time-end') || {}).value || '';
  var billable = !!(document.getElementById('mon-log-billable') || {}).checked;

  var errEl = document.getElementById('mon-log-error');
  var btn   = document.getElementById('mon-log-submit-btn');

  if (!desc.trim()) {
    if (errEl) { errEl.textContent = 'Wpisz opis.'; errEl.style.display = 'block'; }
    return;
  }
  if (!date) {
    if (errEl) { errEl.textContent = 'Wybierz datę.'; errEl.style.display = 'block'; }
    return;
  }
  if (!timeSt || !timeEnd) {
    if (errEl) { errEl.textContent = 'Podaj godziny OD i DO.'; errEl.style.display = 'block'; }
    return;
  }
  var sp = timeSt.split(':').map(Number), ep = timeEnd.split(':').map(Number);
  var diffMins = (ep[0] * 60 + ep[1]) - (sp[0] * 60 + sp[1]);
  if (diffMins <= 0) {
    if (errEl) { errEl.textContent = 'Czas DO musi być późniejszy niż OD.'; errEl.style.display = 'block'; }
    return;
  }
  var hours = Math.floor(diffMins / 60);
  var minutes = diffMins % 60;

  if (errEl) errEl.style.display = 'none';
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }

  var entry = { description: desc.trim(), date: date.replace(/-/g, ''), hours: hours, minutes: minutes, isBillable: billable, time: timeSt };

  try {
    await twPostJson('/projects/' + projectId + '/time_entries.json', { 'time-entry': entry });
    toast('✓ Czas zalogowany', 'success');
    monitoringCloseLogTime();
  } catch(e) {
    if (errEl) { errEl.textContent = 'Błąd: ' + e.message; errEl.style.display = 'block'; }
    if (btn) { btn.disabled = false; btn.textContent = 'Zaloguj'; }
  }
}
