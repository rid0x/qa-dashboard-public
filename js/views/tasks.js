import { cfg, state } from '../config.js';
import { twGet } from '../api/teamwork.js';
import { qaseGet } from '../api/qase.js';
import { showView } from '../navigation.js';
import { esc, toast } from '../utils.js';
import { ls, saveBugs } from '../storage.js';
import { renderSessionTask, renderSessionBugs, renderSessionTCs, renderTestRunHistory, fetchQaseRunsForTask, loadTaskContext, renderEnvLinks, renderSessionCommentBox, syncBugsStatusFromTW, startTwSyncInterval } from './session.js';
import { showLastTimeLog } from './timer.js';

var _tasksViewMode = ls('qa_tasks_view') || 'list';

function _taskBugsHtml(taskId) {
  var taskBugs = state.bugs.filter(function(b) { return b.twTaskId == taskId; });
  var open = taskBugs.filter(function(b) { return !b.qaseStatus || b.qaseStatus === 'open' || b.qaseStatus === 'in_progress'; }).length;
  var closed = taskBugs.filter(function(b) { return b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid'; }).length;
  var total = taskBugs.length;
  if (!total) return { html: '—', total: 0 };
  var html = (open ? '<span style="color:var(--red)">' + open + ' otw</span>' : '')
    + (open && closed ? ' · ' : '')
    + (closed ? '<span style="color:var(--green)">' + closed + ' zam</span>' : '');
  return { html: html, total: total };
}

function _updateToggleButtons() {
  var listBtn = document.getElementById('tvbtn-list');
  var kanbanBtn = document.getElementById('tvbtn-kanban');
  if (listBtn) listBtn.classList.toggle('active', _tasksViewMode === 'list');
  if (kanbanBtn) kanbanBtn.classList.toggle('active', _tasksViewMode === 'kanban');
}

// Stage order: SLA first, Backlog last
var STAGE_ORDER = ['SLA', 'Define', 'Planned', 'To do next', 'In progress', 'Code Review', 'Test', 'Client Review', 'On hold / blocked', 'On hold', 'Done', 'Backlog (3m)', 'Backlog (6m)'];

// Normalize stage name for comparison (strips " (Filtered)" suffix, lowercases)
function _stageNorm(name) {
  return (name || '').toLowerCase().replace(/\s*\(filtered\)\s*/i, '').trim();
}
function _stageOrderIdx(name) {
  var idx = STAGE_ORDER.indexOf(name);
  if (idx !== -1) return idx;
  var norm = _stageNorm(name);
  idx = STAGE_ORDER.findIndex(function(s) { return _stageNorm(s) === norm; });
  return idx !== -1 ? idx : 99;
}

// Cache per project
var _stageCache = null;
var _stageCacheProjectId = null;

async function _ensureStageData(projectId) {
  if (_stageCache && _stageCacheProjectId === projectId) return _stageCache;

  var results = await Promise.all([
    twGet('/projects/api/v3/projects/' + projectId + '/workflows.json?include=stages'),
    twGet('/projects/' + projectId + '/tasklists.json')
  ]);
  var wfData = results[0], tlData = results[1];

  var wf = (wfData.workflows || []).find(function(w) { return w.projectSpecific; }) || (wfData.workflows || [])[0];
  var stagesMap = wf ? ((wfData.included || {}).stages || {}) : {};
  var stages = Object.values(stagesMap).sort(function(a, b) {
    return _stageOrderIdx(a.name) - _stageOrderIdx(b.name);
  });

  // Tasklist name → stage lookup (fallback for tasks without workflow stage)
  var tlNameToStage = {};
  stages.forEach(function(s) { tlNameToStage[_stageNorm(s.name)] = s; });
  var tasklistIdToName = {};
  (tlData.tasklists || []).forEach(function(tl) { tasklistIdToName[String(tl.id)] = tl.name || ''; });

  // Fetch all tasks paginated; v3 included.users has {firstName, lastName} natively
  var allTasks = [], userMap = {}, page = 1;
  while (true) {
    var td = await twGet('/projects/api/v3/tasks.json?projectIds=' + projectId + '&completedFilter=active&pageSize=250&page=' + page + '&include=assignees');
    var batch = td.tasks || [];
    allTasks = allTasks.concat(batch);
    Object.assign(userMap, (td.included || {}).users || {});
    if (batch.length < 250) break;
    page++;
  }
  // Supplement userMap with v1 people for any gaps (tasks using responsible-party not in assignees)
  try {
    var pd = await twGet('/projects/' + projectId + '/people.json');
    (pd.people || []).forEach(function(p) {
      var uid = String(p.id);
      if (!userMap[uid]) userMap[uid] = { firstName: p['first-name'] || '', lastName: p['last-name'] || '' };
    });
  } catch(e) {}

  // Group by stageId, with tasklist-name fallback
  var byStage = {};
  stages.forEach(function(s) { byStage[String(s.id)] = []; });
  var noStage = [];
  allTasks.forEach(function(t) {
    var ws = t.workflowStages && t.workflowStages[0];
    var sid = ws ? String(ws.stageId) : null;
    if (sid && sid !== '0' && byStage[sid] !== undefined) {
      byStage[sid].push(t);
    } else {
      var tlName = tasklistIdToName[String(t.taskListId)];
      var matchedStage = tlName && tlNameToStage[tlName];
      if (matchedStage) byStage[String(matchedStage.id)].push(t);
      else noStage.push(t);
    }
  });

  _stageCache = { stages: stages, byStage: byStage, noStage: noStage, userMap: userMap };
  _stageCacheProjectId = projectId;
  return _stageCache;
}

function _assigneeName(t, userMap) {
  function _fromUser(u) {
    if (!u) return '';
    var fn = u.firstName || u['first-name'] || '';
    var ln = u.lastName || u['last-name'] || '';
    return (fn + (ln ? ' ' + ln.charAt(0) + '.' : '')).trim();
  }
  function _fromId(id) { return _fromUser(userMap[String(id)]); }
  var r;
  // A: assignees.userIds → userMap
  var ids = (t.assignees && t.assignees.userIds) || [];
  if (ids.length && (r = _fromId(ids[0]))) return r;
  // B: assignees.users (embedded array)
  var eu = t.assignees && t.assignees.users;
  if (Array.isArray(eu) && eu.length && (r = _fromUser(eu[0]))) return r;
  // C: assignees as direct array of user objects
  if (Array.isArray(t.assignees) && t.assignees.length && (r = _fromUser(t.assignees[0]))) return r;
  // D: responsible.userId → userMap
  if (t.responsible && t.responsible.userId && (r = _fromId(t.responsible.userId))) return r;
  // E: responsible embedded with name fields
  if (t.responsible && (r = _fromUser(t.responsible))) return r;
  // F: responsiblePartyId / responsiblePartyIds (TW v3 direct field)
  var rpId = t.responsiblePartyId || (t.responsiblePartyIds && t.responsiblePartyIds[0]);
  if (rpId && (r = _fromId(rpId))) return r;
  return '';
}

function _stageColList(data) {
  var all = data.stages.map(function(s) { return { name: s.name, tasks: data.byStage[String(s.id)] || [] }; });
  if (data.noStage.length) all.push({ name: 'Backlog', tasks: data.noStage });
  return all;
}

export function toggleTasksView(mode) {
  _tasksViewMode = mode;
  ls('qa_tasks_view', mode);
  _updateToggleButtons();
  _loadAndRender();
}

async function _loadAndRender() {
  var container = document.getElementById('tasklists-container');
  container.innerHTML = '<div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';
  var projectId = state.currentProject && state.currentProject.id;
  if (!projectId) return;
  try {
    var data = await _ensureStageData(projectId);
    if (_tasksViewMode === 'kanban') _renderKanban(data);
    else _renderList(data);
  } catch(e) {
    container.innerHTML = '<div class="empty"><div class="empty-icon">⚠</div><div class="empty-text">Błąd: ' + e.message + '</div></div>';
  }
}

function _renderList(data) {
  var container = document.getElementById('tasklists-container');
  container.innerHTML = '';
  _stageColList(data).filter(function(col) { return col.tasks.length > 0; }).forEach(function(col) {
    var sec = document.createElement('div');
    sec.style.marginBottom = '20px';
    var items = col.tasks.map(function(t) {
      var name = t.name || t.content || '';
      var tlId = t.taskListId || 0;
      var bugs = _taskBugsHtml(t.id);
      var assignee = _assigneeName(t, data.userMap);
      return '<div class="task-item" onclick="openTask(' + t.id + ', \'' + esc(name) + '\', ' + tlId + ')">'
        + '<div class="task-status-dot open"></div>'
        + '<div class="task-info"><div class="task-name">' + esc(name) + '</div>'
        + '<div class="task-meta">TW #' + t.id + (assignee ? ' · <span style="color:var(--orange)">' + esc(assignee) + '</span>' : '') + '</div></div>'
        + '<div class="task-bugs' + (bugs.total === 0 ? ' zero' : '') + '">' + bugs.html + '</div>'
        + '</div>';
    }).join('');
    sec.innerHTML = '<div class="section-title">' + esc(col.name) + '</div>'
      + '<div class="task-list">' + (items || '') + '</div>';
    container.appendChild(sec);
  });
}

function _renderKanban(data) {
  var container = document.getElementById('tasklists-container');
  var cols = _stageColList(data).filter(function(col) { return col.tasks.length > 0; }).map(function(col) {
    var cards = col.tasks.map(function(t) {
      var name = t.name || t.content || '';
      var tlId = t.taskListId || 0;
      var assignee = _assigneeName(t, data.userMap);
      var bugs = _taskBugsHtml(t.id);
      return '<div class="kanban-card" onclick="openTask(' + t.id + ', \'' + esc(name) + '\', ' + tlId + ')">'
        + '<div class="kc-circles"><div class="kc-circle"></div><div class="kc-circle kc-circle--b"></div><div class="kc-circle kc-circle--r"></div></div>'
        + (assignee ? '<div class="kanban-card-who">' + esc(assignee) + '</div>' : '')
        + '<div class="kanban-card-name">' + esc(name) + '</div>'
        + '<div class="kanban-card-meta">'
        + '<span class="kanban-card-id">TW #' + t.id + '</span>'
        + (bugs.total ? '<span class="kanban-card-bugs">' + bugs.html + '</span>' : '')
        + '</div></div>';
    }).join('');
    var collapsed = _getCollapsed().indexOf(col.name) !== -1;
    var collapseIcon = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>';
    return '<div class="kanban-col' + (collapsed ? ' collapsed' : '') + '" data-col-name="' + esc(col.name) + '">'
      + '<div class="kanban-col-header">'
      + '<span class="kch-name">' + esc(col.name) + '</span>'
      + '<div style="display:flex;align-items:center;gap:5px;flex-shrink:0">'
      + '<span class="kanban-col-count">' + col.tasks.length + '</span>'
      + '<button class="kch-collapse-btn" onclick="event.stopPropagation();toggleKanbanCol(this)" title="Zwiń etap">' + collapseIcon + '</button>'
      + '</div></div>'
      + '<div class="kanban-col-label" onclick="toggleKanbanCol(this)"><span class="kanban-col-count">' + col.tasks.length + '</span><span class="kcl-name">' + esc(col.name) + '</span></div>'
      + '<div class="kanban-col-body">' + cards + '</div>'
      + '</div>';
  }).join('');
  container.innerHTML = '<div class="kanban-wrap"><div class="kanban-board">' + cols + '</div></div>';
}

function _getCollapsed() {
  try { return JSON.parse(localStorage.getItem('qa_kanban_collapsed') || '[]'); } catch(e) { return []; }
}

export function toggleKanbanCol(el) {
  var col = el.closest('.kanban-col');
  if (!col) return;
  var name = col.dataset.colName;
  col.classList.toggle('collapsed');
  var collapsed = _getCollapsed();
  var idx = collapsed.indexOf(name);
  if (col.classList.contains('collapsed')) { if (idx === -1) collapsed.push(name); }
  else { if (idx !== -1) collapsed.splice(idx, 1); }
  localStorage.setItem('qa_kanban_collapsed', JSON.stringify(collapsed));
}

export async function loadTasklists(projectId) {
  _stageCache = null;
  _stageCacheProjectId = null;
  _updateToggleButtons();
  await _loadAndRender();
}

// Keep for backwards compatibility (syncTasksBugsFromQase still uses it)
export async function loadTasks() {}

export async function syncTasksBugsFromQase() {
  const btn = document.getElementById('btn-tasks-sync-qase');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Sync...'; }
  try {
    const project = state.currentProject;
    if (!project) { toast('Brak aktywnego projektu', 'error'); return; }
    try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) {}
    const qaseCode = state.mappings[project.id] || state.mappings[String(project.id)];
    if (!cfg.qase_key) { toast('Brak klucza Qase API — skonfiguruj w Ustawieniach', 'error'); return; }
    if (!qaseCode) { toast('Brak mapowania projektu TW → Qase — skonfiguruj w Ustawieniach', 'error'); return; }
    const data = await qaseGet('/defect/' + qaseCode + '?limit=100');
    const defects = (data.result && data.result.entities) ? data.result.entities : [];
    defects.forEach(function(d) {
      const bug = state.bugs.find(function(b) { return b.qaseId == d.id && b.qaseCode === qaseCode; });
      if (bug) bug.qaseStatus = d.status || 'open';
    });
    saveBugs();
    _renderTasksView();
    toast('Zsynchronizowano ' + defects.length + ' defektów z Qase', 'success');
  } catch(e) {
    toast('Błąd sync Qase: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↺ Sync z Qase'; }
  }
}

export async function openTask(id, name, tasklistId) {
  state.currentTask = { id, content: name, tasklistId };
  state.sessionFrom = 'tasks';
  if (state.currentSessionTCs && state.currentSessionTCs.taskId != null && state.currentSessionTCs.taskId != id) {
    state.currentSessionTCs = null;
    if (typeof window.saveSessionTCs === 'function') window.saveSessionTCs();
  }
  state.qaseDefectsCache = state.qaseDefectsCache || {};
  delete state.qaseDefectsCache[id];
  showView('session');
  renderSessionTask();
  renderEnvLinks();
  renderSessionCommentBox();
  renderSessionBugs();
  renderSessionTCs();
  renderTestRunHistory();
  fetchQaseRunsForTask();
  loadTaskContext(id);
  showLastTimeLog(id);
  syncBugsStatusFromTW(true);
  startTwSyncInterval();
}
