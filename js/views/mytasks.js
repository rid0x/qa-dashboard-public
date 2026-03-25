import { cfg, state } from '../config.js';
import { twGet } from '../api/teamwork.js';
import { esc, toast } from '../utils.js';
import { openTask } from './tasks.js';

export async function loadMyTasks() {
  const container = document.getElementById('mytasks-container');
  container.innerHTML = '<div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';

  if (!state.twPersonId) {
    if (cfg.tw_key) {
      // TW key configured but personId not yet loaded — poll until ready
      var attempts = 0;
      var poll = setInterval(function() {
        attempts++;
        if (state.twPersonId) {
          clearInterval(poll);
          loadMyTasks();
        } else if (attempts >= 15) {
          clearInterval(poll);
          container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">👤</div><div class="empty-text">Brak danych użytkownika TW</div><div class="empty-sub" style="margin-top:6px">Sprawdź połączenie w Ustawieniach i kliknij Testuj połączenia.</div></div>';
        }
      }, 300);
      return;
    }
    container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">👤</div><div class="empty-text">Brak danych użytkownika TW</div><div class="empty-sub" style="margin-top:6px">Sprawdź połączenie w Ustawieniach i kliknij Testuj połączenia.</div></div>';
    return;
  }

  try {
    const data = await twGet('/tasks.json?responsible-party-ids=' + state.twPersonId);
    const tasks = (data['todo-items'] || []).filter(function(t) { return !t.completed; });

    if (!tasks.length) {
      container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">✓</div><div class="empty-text">Brak aktywnych zadań</div></div>';
      return;
    }

    // Group by project
    var byProject = {};
    tasks.forEach(function(t) {
      var projId = t['project-id'];
      var projName = t['project-name'] || ('Projekt ' + projId);
      if (!byProject[projId]) byProject[projId] = { id: projId, name: projName, tasks: [] };
      byProject[projId].tasks.push(t);
    });

    container.innerHTML = '';
    Object.values(byProject).forEach(function(proj) {
      var sec = document.createElement('div');
      sec.style.marginBottom = '24px';
      var tasksHtml = proj.tasks.map(function(t) {
        var taskBugs = state.bugs.filter(function(b) { return b.twTaskId == t.id; });
        var openBugsCount = taskBugs.filter(function(b) { return !b.qaseStatus || b.qaseStatus === 'open' || b.qaseStatus === 'in_progress'; }).length;
        var closedBugsCount = taskBugs.filter(function(b) { return b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid'; }).length;
        var totalBugsCount = taskBugs.length;
        var tlistName = t['tasklist-name'] ? ' · ' + esc(t['tasklist-name']) : '';
        var dueDate = t['due-date'] ? ' · Due: ' + t['due-date'] : '';
        var bugsHtml = totalBugsCount === 0 ? '—'
          : (openBugsCount ? '<span style="color:var(--red)">' + openBugsCount + ' otw</span>' : '')
            + (openBugsCount && closedBugsCount ? ' · ' : '')
            + (closedBugsCount ? '<span style="color:var(--green)">' + closedBugsCount + ' zam</span>' : '');
        return '<div class="task-item" onclick="openMyTask(' + t.id + ',\'' + esc(t.content).replace(/'/g,'\\\'') + '\',' + proj.id + ',\'' + esc(proj.name).replace(/'/g,'\\\'') + '\',' + (t['tasklist-id'] || 0) + ')">'
          + '<div class="task-status-dot open"></div>'
          + '<div class="task-info">'
          + '<div class="task-name">' + esc(t.content) + '</div>'
          + '<div class="task-meta">TW #' + t.id + tlistName + dueDate + '</div>'
          + '</div>'
          + '<div class="task-bugs' + (totalBugsCount === 0 ? ' zero' : '') + '">' + bugsHtml + '</div>'
          + '</div>';
      }).join('');
      sec.innerHTML = '<div class="section-title">' + esc(proj.name) + '</div>'
        + '<div class="task-list">' + tasksHtml + '</div>';
      container.appendChild(sec);
    });

  } catch(e) {
    container.innerHTML = '<div class="empty"><div class="empty-icon" style="font-size:22px;opacity:.3">⚠</div><div class="empty-text">Błąd: ' + esc(e.message) + '</div></div>';
  }
}

export function openMyTask(taskId, taskName, projectId, projectName, tasklistId) {
  state.currentProject = { id: projectId, name: projectName };
  openTask(taskId, taskName, tasklistId);
  state.sessionFrom = 'mytasks';
}
