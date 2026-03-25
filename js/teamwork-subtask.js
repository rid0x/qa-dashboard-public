import { cfg, state } from './config.js';
import { twGet, twPostJson, twUploadInlineImage } from './api/teamwork.js';
import { ls, saveBugs } from './storage.js';
import { toast } from './utils.js';
import { closeModal } from './modal.js';
import { renderSessionBugs, reloadTwSubtasks, reloadQaseBugs } from './views/session.js';

export function selectTwPrivacy(val) {
  state.twTaskPrivate = val === 'private';
  document.getElementById('tw-privacy-public').classList.toggle('active', val === 'public');
  document.getElementById('tw-privacy-private').classList.toggle('active', val === 'private');
}

export function toggleTwPanel() {
  var panel = document.getElementById('tw-send-panel');
  var isOpen = panel.classList.toggle('open');
  if (isOpen) {
    var env = [...state.modalEnv][0];
    if (env) {
      document.querySelectorAll('[data-tw-tag="DEV"],[data-tw-tag="STAGE"],[data-tw-tag="PREPROD"],[data-tw-tag="PROD"]').forEach(function(el) {
        el.classList.toggle('active', el.dataset.twTag === env);
      });
    }
    var parentLabel = document.getElementById('tw-parent-label');
    if (parentLabel) parentLabel.textContent = state.currentTask ? state.currentTask.content : '—';
    var mainInput = document.getElementById('report-title-input');
    var twInput = document.getElementById('tw-task-title');
    if (twInput && mainInput && mainInput.value.trim()) {
      twInput.value = mainInput.value;
    } else if (twInput && !twInput.value.trim()) {
      suggestTwTitle();
    }
    loadTwStages();
    _loadTwPanelPeople();
  }
}

async function _loadTwPanelPeople() {
  var sel = document.getElementById('tw-assignee-sel');
  if (!sel) return;
  var projectId = state.currentProject && state.currentProject.id;
  if (!projectId) return;
  sel.innerHTML = '<option value="">Ładowanie...</option>';
  try {
    var data = await twGet('/projects/' + projectId + '/people.json');
    var people = data.people || [];
    sel.innerHTML = '<option value="">— brak przypisania —</option>'
      + people.map(function(p) {
          var name = ((p['first-name'] || '') + ' ' + (p['last-name'] || '')).trim();
          return '<option value="' + p.id + '">' + name + '</option>';
        }).join('');
  } catch(e) {
    sel.innerHTML = '<option value="">— błąd ładowania —</option>';
  }
}

async function loadTwStages() {
  if (!state.currentTask) return;
  try {
    var parentId = parseInt(state.currentTask.id);
    var parentV3 = await twGet('/projects/api/v3/tasks/' + parentId + '.json?include=workflows');
    var wfIncluded = (parentV3.included || {}).workflows || {};
    var workflowId = Object.keys(wfIncluded)[0] || null;
    if (!workflowId) return;
    state.selectedTwWorkflowId = workflowId;
    var wfDetail = await twGet('/projects/api/v3/workflows/' + workflowId + '.json?include=stages');
    var incStages = (wfDetail.included || {}).stages || {};
    var entries = Object.entries(incStages);
    if (!entries.length) return;
    var defineEntry = entries.find(function(e) { return e[1].name === 'Define'; });
    state.selectedTwStageId = defineEntry ? defineEntry[1].id : entries[0][1].id;
  } catch(e) { /* ignore */ }
}

export function selectTwStage(el) {
  document.querySelectorAll('#tw-stage-selector .tw-tag').forEach(function(t) { t.classList.remove('active'); });
  el.classList.add('active');
  state.selectedTwStageId = el.dataset.stageId;
}

export function toggleTwEnvTag(el) {
  document.querySelectorAll('[data-tw-tag="DEV"],[data-tw-tag="STAGE"],[data-tw-tag="PREPROD"],[data-tw-tag="PROD"]').forEach(function(t) {
    t.classList.remove('active');
  });
  el.classList.add('active');
}

export function toggleTwTag(el) {
  el.classList.toggle('active');
}

export async function getAiTitle() {
  if (!state.generatedReport) return '';
  var apiKey = cfg.anthropic_key.trim().replace(/[^\x00-\xFF]/g, '');
  if (!apiKey) return '';
  var reportText = state.generatedReport.replace(/\*\*/g, '');
  var lang = [...(state.modalLang || [])][0] || 'PL';
  var prompt = lang === 'EN'
    ? 'Based on this bug report, generate a title in the format: "Area - short bug description". Max 80 characters. Title only, no quotes.\n\n'
    : 'Na podstawie tego raportu błędu wygeneruj tytuł w formacie: "Obszar - krótki opis błędu". Maksymalnie 80 znaków. Tylko tytuł, bez cudzysłowów.\n\n';
  var res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'x-api-key': apiKey,
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 60,
      messages: [{ role: 'user', content: prompt + reportText.substring(0, 500) }]
    })
  });
  var data = await res.json();
  var title = (data.content || []).map(function(b) { return b.text || ''; }).join('').trim();
  // Capitalize first letter after " - " (e.g. "Karta produktu - Nie działa")
  return title.replace(/ - (.)/, function(m, c) { return ' - ' + c.toUpperCase(); });
}

export async function suggestMainTitle() {
  var btn = document.getElementById('btn-suggest-main');
  var input = document.getElementById('report-title-input');
  if (!input) return;
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }
  try {
    var title = await getAiTitle();
    if (title) input.value = title;
  } catch(e) { console.warn('Title suggest:', e.message); }
  finally { if (btn) { btn.disabled = false; btn.textContent = '✨'; } }
}

export async function suggestTwTitle() {
  var mainInput = document.getElementById('report-title-input');
  var twInput = document.getElementById('tw-task-title');
  if (mainInput && mainInput.value.trim()) {
    if (twInput) twInput.value = mainInput.value;
    return;
  }
  var btn = document.getElementById('btn-suggest-title');
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }
  try {
    var title = await getAiTitle();
    if (twInput && title) twInput.value = title;
    if (mainInput && title && !mainInput.value) mainInput.value = title;
  } catch(e) {
    toast('Błąd sugestii tytułu: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Sugestia'; }
  }
}

export async function sendToTeamwork() {
  var title = (document.getElementById('tw-task-title') ? document.getElementById('tw-task-title').value.trim() : '');
  var errEl = document.getElementById('tw-send-error');
  errEl.style.display = 'none';

  if (!title) { errEl.textContent = '⚠ Podaj tytuł zadania'; errEl.style.display = 'block'; return; }
  if (!state.currentTask) { errEl.textContent = '⚠ Brak aktywnego zadania — wróć do sesji testowej'; errEl.style.display = 'block'; return; }
  if (!cfg.tw_key) { errEl.textContent = '⚠ Brak klucza Teamwork API'; errEl.style.display = 'block'; return; }
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }

  var btn = document.getElementById('btn-tw-send');
  btn.disabled = true; btn.textContent = '⟳ Tworzenie...';

  var tags = ['QA'];
  document.querySelectorAll('[data-tw-tag]').forEach(function(el) {
    if (el.classList.contains('active')) tags.push(el.dataset.twTag);
  });

  // TW description supports Markdown — keep ** for bold headers
  var descPlain = state.generatedReport.trim().substring(0, 8000);

  // Upload screenshots as inline images and append to description under Załączniki
  if (state.modalScreenshots && state.modalScreenshots.length) {
    var imgMarkdown = '';
    for (var si = 0; si < state.modalScreenshots.length; si++) {
      var ss = state.modalScreenshots[si];
      try {
        var imgUrl = await twUploadInlineImage(ss.file);
        imgMarkdown += '\n![' + ss.name + '](' + imgUrl + ')';
      } catch(e) {
        errEl.textContent = '⚠ Nie udało się przesłać zdjęcia ' + ss.name + ': ' + e.message;
        errEl.style.display = 'block';
      }
    }
    if (imgMarkdown) {
      if (/\*\*(Za\u0142\u0105czniki|Attachments):\*\*/i.test(descPlain)) {
        descPlain = descPlain.replace(/(\*\*(Za\u0142\u0105czniki|Attachments):\*\*[^\n]*)/i, '$1' + imgMarkdown);
      } else {
        var attachLabel = cfg.lang === 'en' ? 'Attachments' : 'Za\u0142\u0105czniki';
        descPlain += '\n\n**' + attachLabel + ':**' + imgMarkdown;
      }
    }
  }

  try {
    var tagIds = await getOrCreateTwTags(tags);
    var tasklistId = state.currentTask.tasklistId;
    var parentId = parseInt(state.currentTask.id);
    // If tasklistId is missing (e.g. opened from My Tasks), fetch it from task details
    if (!tasklistId) {
      var taskDetail = await twGet('/tasks/' + parentId + '.json');
      var taskItem = taskDetail['todo-item'] || (taskDetail['todo-items'] && taskDetail['todo-items'][0]) || {};
      tasklistId = taskItem['tasklist-id']
        || taskItem['todo-list-id']
        || (taskItem['tasklist'] && taskItem['tasklist']['id'])
        || taskItem.tasklistId;
    }
    if (!tasklistId) throw new Error('Nie udało się pobrać tasklist ID dla zadania');

    var selectedStageId = state.selectedTwStageId ? parseInt(state.selectedTwStageId) : null;

    var assigneeId = document.getElementById('tw-assignee-sel') ? document.getElementById('tw-assignee-sel').value : '';
    var taskItem = { content: title, description: descPlain, 'parentTaskId': parentId, 'tag-ids': tagIds.join(','), 'private': state.twTaskPrivate ? 1 : 0 };
    if (assigneeId) taskItem['responsible-party-id'] = parseInt(assigneeId);
    var taskBody = { 'todo-item': taskItem };
    var res = await twPostJson('/tasklists/' + tasklistId + '/tasks.json', taskBody);
    var newTask = res['todo-item'] || {};
    var newTaskId = newTask.id || res.id || '?';

    if (newTaskId && newTaskId !== '?' && selectedStageId && state.selectedTwWorkflowId) {
      try {
        await twPostJson('/projects/api/v3/workflows/' + state.selectedTwWorkflowId + '/stages/' + selectedStageId + '/tasks.json',
          { taskIds: [parseInt(newTaskId)] }, 'POST');
      } catch(e) {}
    }

    if (state.bugs.length > 0) {
      state.bugs[0].twSubtaskId = newTaskId;
      state.bugs[0].twSubtaskTitle = title;
      saveBugs();
    }

    toast('✓ Podzadanie utworzone w TW: "' + title + '" (ID: ' + newTaskId + ')', 'success');
    document.getElementById('tw-send-panel').classList.remove('open');
    closeModal();
    renderSessionBugs();
    reloadTwSubtasks();
    reloadQaseBugs();

  } catch(e) {
    errEl.textContent = '⚠ Błąd TW: ' + e.message;
    errEl.style.display = 'block';
    toast('Błąd Teamwork: ' + e.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = '🚀 Utwórz podzadanie w TW';
  }
}

export async function getOrCreateTwTags(tagNames) {
  var tagIds = [];
  var existing = [];
  try {
    var data = await twGet('/tags.json');
    existing = data.tags || [];
  } catch(e) {
    console.warn('Could not fetch TW tags:', e.message);
    return [];
  }
  var tagColors = { QA: '#10b981', FE: '#06b6d4', BE: '#8b5cf6', DEV: '#f59e0b', STAGE: '#f59e0b', PREPROD: '#f97316', PROD: '#ef4444' };
  for (var i = 0; i < tagNames.length; i++) {
    var name = tagNames[i];
    var found = null;
    for (var j = 0; j < existing.length; j++) {
      if (existing[j].name && existing[j].name.toLowerCase() === name.toLowerCase()) {
        found = existing[j]; break;
      }
    }
    if (found) {
      tagIds.push(parseInt(found.id));
    } else {
      try {
        var color = tagColors[name] || '#94a3b8';
        var created = await twPostJson('/tags.json', { tag: { name: name, color: color } });
        var newTag = created.tag || (created.tags && created.tags[0]) || null;
        if (newTag && newTag.id) { tagIds.push(parseInt(newTag.id)); existing.push(newTag); }
      } catch(e) {
        console.warn('Could not create TW tag "' + name + '":', e.message);
      }
    }
  }
  return tagIds;
}
