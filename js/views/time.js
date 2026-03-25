import { cfg, state } from '../config.js';
import { twGet, twPostJson, twPutJson } from '../api/teamwork.js';
import { esc, toast } from '../utils.js';

var _range = 'today';

// ── Log modal state ───────────────────────────────────────────
var _logQueue = []; // array of { projectId, projectName, date, startTime, endTime, hours, minutes, desc, billable }

var _TIME_SUGGESTIONS = [
  'Komunikacja - spotkanie statusowe zespołu',
  'Komunikacja - weryfikacja tablicy projektu, statusu trwających zadań i porządkowanie TW.',
  'Communication – verification of the project board, status of ongoing tasks, and organizing TeamWork.'
];

export function setTimeRange(r) {
  _range = r;
  document.querySelectorAll('.time-range-btn').forEach(function(b) {
    b.classList.toggle('active', b.dataset.range === r);
  });
  loadTimeEntries();
}

function _dateRange() {
  var now = new Date();
  var pad = function(n) { return String(n).padStart(2, '0'); };
  var fmt = function(d) { return d.getFullYear() + '' + pad(d.getMonth()+1) + '' + pad(d.getDate()); };
  var from, to;
  to = new Date(now);
  if (_range === 'today') {
    from = new Date(now);
  } else if (_range === 'week') {
    var day = now.getDay() || 7;
    from = new Date(now);
    from.setDate(now.getDate() - (day - 1));
    to = new Date(from);
    to.setDate(from.getDate() + 6);
  } else if (_range === 'lastweek') {
    var day2 = now.getDay() || 7;
    var thisMonday = new Date(now);
    thisMonday.setDate(now.getDate() - (day2 - 1));
    from = new Date(thisMonday);
    from.setDate(thisMonday.getDate() - 7);
    to = new Date(from);
    to.setDate(from.getDate() + 6);
  } else if (_range === 'month') {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
    to = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  }
  return { from: fmt(from), to: fmt(to) };
}

export async function loadTimeEntries() {
  var el = document.getElementById('time-entries-body');
  var summaryEl = document.getElementById('time-summary');
  if (!el) return;

  if (!state.twPersonId) {
    el.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--text-dim)">Brak zalogowanego użytkownika TW — odśwież stronę</td></tr>';
    return;
  }

  el.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:32px"><div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div></td></tr>';
  if (summaryEl) summaryEl.style.display = 'none';

  var dates = _dateRange();
  try {
    var data = await twGet('/time_entries.json?userId=' + state.twPersonId
      + '&fromDate=' + dates.from + '&toDate=' + dates.to
      + '&sortBy=date&sortOrder=DESC');
    var entries = data.timeEntries || data['time-entries'] || [];

    state.timeEntries = entries;
    _renderTimeEntries(entries);
  } catch(e) {
    el.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:32px;color:var(--red)">Błąd: ' + esc(e.message) + '</td></tr>';
  }
}

function _minsToStr(mins) {
  var h = Math.floor(mins / 60);
  var m = mins % 60;
  if (h && m) return h + 'h ' + m + 'm';
  if (h) return h + 'h';
  return m + 'm';
}

function _formatDayHeader(dateStr) {
  var clean = dateStr.replace(/-/g, '');
  var y = parseInt(clean.substring(0,4));
  var mo = parseInt(clean.substring(4,6)) - 1;
  var d = parseInt(clean.substring(6,8));
  var dt = new Date(y, mo, d);
  var days = ['Niedziela','Poniedziałek','Wtorek','Środa','Czwartek','Piątek','Sobota'];
  var months = ['stycznia','lutego','marca','kwietnia','maja','czerwca','lipca','sierpnia','września','października','listopada','grudnia'];
  return days[dt.getDay()] + ', ' + d + ' ' + months[mo];
}

function _isBillable(e) {
  if (e.isbillable !== undefined) return e.isbillable == 1;
  if (e.isBillable !== undefined) return e.isBillable === true || e.isBillable == 1;
  return e.billable === true || e.billable == 1 || e.billable === 'true';
}

function _entryTimes(e, mins) {
  var rawDate, startStr = '—', endStr = '—';
  var dp = e.dateUserPerspective || '';
  if (dp && dp.indexOf('T') !== -1) {
    rawDate = dp.substring(0, 10).replace(/-/g, '');
    var hasStart = e['has-start-time'] == 1 || e.hasStartTime === true || e.hasStartTime == 1;
    if (hasStart) {
      startStr = dp.substring(11, 16);
      var startMins = parseInt(startStr.split(':')[0]) * 60 + parseInt(startStr.split(':')[1]);
      var endMins = startMins + mins;
      endStr = String(Math.floor(endMins / 60) % 24).padStart(2, '0') + ':' + String(endMins % 60).padStart(2, '0');
    }
  } else {
    rawDate = (e.date || '').replace(/-/g, '');
    var rawStart = e['time-started'] || '';
    if (rawStart && rawStart !== '00:00' && rawStart !== '00:00:00') {
      startStr = rawStart.substring(0, 5);
      var startMins2 = parseInt(startStr.split(':')[0]) * 60 + parseInt(startStr.split(':')[1]);
      var endMins2 = startMins2 + mins;
      endStr = String(Math.floor(endMins2 / 60) % 24).padStart(2, '0') + ':' + String(endMins2 % 60).padStart(2, '0');
    }
  }
  return { rawDate: rawDate, startStr: startStr, endStr: endStr };
}

function _renderTimeEntries(entries) {
  var el = document.getElementById('time-entries-body');
  var summaryEl = document.getElementById('time-summary');
  if (!el) return;

  var totalMins = 0, billMins = 0, unbillMins = 0;
  entries.forEach(function(e) {
    var m = parseInt(e.hours || 0) * 60 + parseInt(e.minutes || 0);
    totalMins += m;
    if (_isBillable(e)) billMins += m; else unbillMins += m;
  });

  if (summaryEl) {
    summaryEl.style.display = '';
    document.getElementById('time-sum-total').textContent = _minsToStr(totalMins);
    document.getElementById('time-sum-bill').textContent = _minsToStr(billMins);
    document.getElementById('time-sum-unbill').textContent = _minsToStr(unbillMins);
    document.getElementById('time-sum-count').textContent = entries.length + ' wpisów';
  }

  if (!entries.length) {
    el.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:40px;color:var(--text-dim)">Brak wpisów czasu w wybranym zakresie</td></tr>';
    return;
  }

  var html = '';
  var currentDay = null;

  entries.forEach(function(e) {
    var mins = parseInt(e.hours || 0) * 60 + parseInt(e.minutes || 0);
    var times = _entryTimes(e, mins);
    var rawDate = times.rawDate;

    if (rawDate !== currentDay) {
      currentDay = rawDate;
      html += '<tr class="time-day-header"><td colspan="7">' + esc(_formatDayHeader(rawDate)) + '</td></tr>';
    }

    var taskName = e.taskName || e['todo-item-name'] || '—';
    var taskId = e.taskId || e['todo-item-id'] || '';
    var projectName = e.projectName || e['project-name'] || '—';
    var desc = e.description || e.body || '';
    if (desc === '-') desc = '';
    var descShort = desc.length > 70 ? desc.slice(0, 70) + '…' : desc;
    var billable = _isBillable(e);

    var taskHtml = taskId
      ? '<a class="time-task-link" href="' + esc(cfg.tw_domain || 'https://your-domain.teamwork.com') + '/app/tasks/' + taskId + '" target="_blank" rel="noopener" title="' + esc(taskName) + '">' + esc(taskName) + '</a>'
      : esc(taskName || '—');

    var entryId = e.id || '';
    html += '<tr class="time-entry-row">'
      + '<td class="time-col-project" title="' + esc(projectName) + '">' + esc(projectName) + '</td>'
      + '<td class="time-col-task">' + taskHtml + '</td>'
      + '<td class="time-col-desc" title="' + esc(desc) + '">' + esc(descShort || '—') + '</td>'
      + '<td class="time-col-start">' + esc(times.startStr) + '</td>'
      + '<td class="time-col-end">' + esc(times.endStr) + '</td>'
      + '<td class="time-col-dur">' + esc(_minsToStr(mins)) + '</td>'
      + '<td class="time-col-bill">' + (billable ? '<span class="time-bill-yes">✓</span>' : '<span class="time-bill-no">—</span>') + '</td>'
      + '<td class="time-col-actions"><button class="time-edit-btn" title="Edytuj" onclick="openTimeEditModal(\'' + entryId + '\')">✏</button></td>'
      + '</tr>';
  });

  el.innerHTML = html;
}

// ── Log time modal ────────────────────────────────────────────

export function openTimeLogModal() {
  var modal = document.getElementById('time-log-modal');
  if (!modal) return;
  _logQueue = [];

  // Populate project dropdown
  var sel = document.getElementById('tlm-project');
  if (sel) {
    sel.innerHTML = '<option value="">— wybierz projekt —</option>';
    (state.projects || []).forEach(function(p) {
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      sel.appendChild(opt);
    });
  }

  // Set default date to today
  var now = new Date();
  var pad = function(n) { return String(n).padStart(2, '0'); };
  var today = now.getFullYear() + '-' + pad(now.getMonth()+1) + '-' + pad(now.getDate());
  var dateEl = document.getElementById('tlm-date');
  if (dateEl) dateEl.value = today;

  // Default: end = now, start = now (will be overwritten by last log fetch)
  var h = now.getHours(), m = now.getMinutes();
  var startEl = document.getElementById('tlm-start');
  var endEl = document.getElementById('tlm-end');
  if (startEl) startEl.value = pad(h) + ':' + pad(m);
  if (endEl)   endEl.value   = pad(h) + ':' + pad(m);

  var lastEl    = document.getElementById('tlm-last');
  var lastValEl = document.getElementById('tlm-last-val');
  if (lastEl) lastEl.style.display = 'none';

  var descEl = document.getElementById('tlm-desc');
  if (descEl) descEl.value = '';

  var billEl = document.getElementById('tlm-billable');
  if (billEl) billEl.checked = true;

  _renderLogQueue();
  modal.style.display = 'flex';

  // Async: fetch last logged time and pre-fill Od
  if (cfg.tw_key && state.twPersonId) {
    _loadLastLogIntoModal(pad, now);
  }
}

async function _loadLastLogIntoModal(pad, now) {
  try {
    var todayStr = now.getFullYear() + '-' + pad(now.getMonth()+1) + '-' + pad(now.getDate());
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
      var startStr = '', entryDate = '';
      var dp = e.dateUserPerspective || '';
      if (dp && dp.indexOf('T') !== -1) {
        entryDate = dp.substring(0, 10);
        var hasStart = e['has-start-time'] == 1 || e.hasStartTime === true || e.hasStartTime == 1;
        if (hasStart) startStr = dp.substring(11, 16);
      } else {
        var d = e.date || '';
        entryDate = d.length === 8 ? (d.substring(0,4) + '-' + d.substring(4,6) + '-' + d.substring(6,8)) : d.substring(0,10);
        var rs = e['time-started'] || '';
        if (rs && rs !== '00:00' && rs !== '00:00:00') startStr = rs.substring(0, 5);
      }
      if (!startStr || !entryDate) continue;
      var sp = startStr.split(':').map(Number);
      var endMins = (sp[0] * 60 + sp[1]) + mins;
      if (endMins > bestEndMins) {
        bestEndMins = endMins;
        bestEndStr = pad(Math.floor(endMins / 60) % 24) + ':' + pad(endMins % 60);
      }
    }
    if (!bestEndStr) return;

    // Pre-fill start = last log end; end = current time
    var startEl = document.getElementById('tlm-start');
    if (startEl) startEl.value = bestEndStr;

    var lastEl    = document.getElementById('tlm-last');
    var lastValEl = document.getElementById('tlm-last-val');
    if (lastEl && lastValEl) {
      lastValEl.textContent = 'dziś do ' + bestEndStr;
      lastEl.style.display = 'block';
    }
  } catch(e) { /* non-critical */ }
}

export function closeTimeLogModal() {
  var modal = document.getElementById('time-log-modal');
  if (modal) modal.style.display = 'none';
  _logQueue = [];
}

export function timeLogApplySuggestion(text) {
  var el = document.getElementById('tlm-desc');
  if (el) { el.value = text; el.focus(); }
}

export function timeLogAddEntry() {
  var projectId = (document.getElementById('tlm-project') || {}).value || '';
  var projectName = '';
  var sel = document.getElementById('tlm-project');
  if (sel && sel.selectedIndex >= 0) projectName = sel.options[sel.selectedIndex].text;

  if (!projectId) { toast('Wybierz projekt', 'error'); return; }

  var date = (document.getElementById('tlm-date') || {}).value || '';
  var startTime = (document.getElementById('tlm-start') || {}).value || '';
  var endTime = (document.getElementById('tlm-end') || {}).value || '';
  var desc = (document.getElementById('tlm-desc') || {}).value || '';
  var billable = (document.getElementById('tlm-billable') || {}).checked !== false;

  if (!date || !startTime || !endTime) { toast('Uzupełnij datę i godziny', 'error'); return; }

  var startParts = startTime.split(':');
  var endParts = endTime.split(':');
  var startMins = parseInt(startParts[0]) * 60 + parseInt(startParts[1]);
  var endMins = parseInt(endParts[0]) * 60 + parseInt(endParts[1]);
  var diffMins = endMins - startMins;
  if (diffMins <= 0) { toast('Koniec musi być po początku', 'error'); return; }

  _logQueue.push({
    projectId: projectId,
    projectName: projectName,
    date: date.replace(/-/g, ''),
    startTime: startTime,
    hours: Math.floor(diffMins / 60),
    minutes: diffMins % 60,
    desc: desc,
    billable: billable
  });

  // Advance start to previous end for next entry
  var startEl = document.getElementById('tlm-start');
  var endEl = document.getElementById('tlm-end');
  var pad = function(n) { return String(n).padStart(2, '0'); };
  if (startEl) startEl.value = endTime;
  if (endEl) {
    var newEnd = endMins + 60;
    endEl.value = pad(Math.floor(newEnd / 60) % 24) + ':' + pad(newEnd % 60);
  }

  var descEl = document.getElementById('tlm-desc');
  if (descEl) descEl.value = '';

  _renderLogQueue();
}

export function timeLogRemoveEntry(idx) {
  _logQueue.splice(idx, 1);
  _renderLogQueue();
}

function _renderLogQueue() {
  var el = document.getElementById('tlm-queue');
  var totalEl = document.getElementById('tlm-total');
  var submitBtn = document.getElementById('tlm-submit-btn');
  if (!el) return;

  if (!_logQueue.length) {
    el.innerHTML = '<div style="color:var(--text-dim);font-size:11px;padding:8px 0">Brak wpisów w kolejce — dodaj powyżej</div>';
    if (totalEl) totalEl.textContent = '';
    if (submitBtn) submitBtn.disabled = true;
    return;
  }

  var totalMins = 0;
  var html = '';
  _logQueue.forEach(function(entry, idx) {
    var dur = entry.hours * 60 + entry.minutes;
    totalMins += dur;
    var pad = function(n) { return String(n).padStart(2, '0'); };
    var endMins = parseInt(entry.startTime.split(':')[0]) * 60 + parseInt(entry.startTime.split(':')[1]) + dur;
    var endStr = pad(Math.floor(endMins / 60) % 24) + ':' + pad(endMins % 60);
    html += '<div class="tlm-queue-row">'
      + '<span class="tlm-q-project">' + esc(entry.projectName) + '</span>'
      + '<span class="tlm-q-time">' + esc(entry.startTime) + ' – ' + esc(endStr) + '</span>'
      + '<span class="tlm-q-dur">' + _minsToStr(dur) + '</span>'
      + '<span class="tlm-q-bill">' + (entry.billable ? '✓' : '—') + '</span>'
      + '<span class="tlm-q-desc">' + esc(entry.desc || '—') + '</span>'
      + '<button class="tlm-q-remove" onclick="timeLogRemoveEntry(' + idx + ')">✕</button>'
      + '</div>';
  });

  el.innerHTML = html;
  if (totalEl) totalEl.textContent = _minsToStr(totalMins) + ' łącznie';
  if (submitBtn) submitBtn.disabled = false;
}

export async function timeLogSubmitAll() {
  if (!_logQueue.length) return;
  var btn = document.getElementById('tlm-submit-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Zapisywanie...'; }

  var failed = 0;
  await Promise.all(_logQueue.map(async function(entry) {
    try {
      await twPostJson('/projects/' + entry.projectId + '/time_entries.json', {
        'time-entry': {
          description: entry.desc,
          date: entry.date,
          time: entry.startTime,
          hours: entry.hours,
          minutes: entry.minutes,
          isbillable: entry.billable ? 1 : 0
        }
      });
    } catch(e) {
      failed++;
      console.error('Time entry failed:', e.message);
    }
  }));

  if (btn) { btn.disabled = false; btn.textContent = 'Zapisz wszystkie'; }

  if (failed) {
    toast('Zapisano częściowo — ' + failed + ' błędów', 'error');
  } else {
    toast('Zapisano ' + _logQueue.length + ' wpis(ów)', 'success');
    closeTimeLogModal();
    loadTimeEntries();
  }
}

// ── Edit time entry modal ──────────────────────────────────────

var _editEntryId = null;

export function openTimeEditModal(entryId) {
  var entry = (state.timeEntries || []).find(function(e) { return String(e.id) === String(entryId); });
  if (!entry) { toast('Nie znaleziono wpisu', 'error'); return; }

  _editEntryId = entryId;

  var modal = document.getElementById('time-edit-modal');
  var errEl = document.getElementById('tem-error');
  if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }

  // Task label
  var taskName = entry.taskName || entry['todo-item-name'] || '';
  var projectName = entry.projectName || entry['project-name'] || '';
  var labelEl = document.getElementById('tem-task-label');
  if (labelEl) labelEl.textContent = (projectName ? projectName + ' / ' : '') + (taskName || '');

  // Date
  var mins = parseInt(entry.hours || 0) * 60 + parseInt(entry.minutes || 0);
  var times = _entryTimes(entry, mins);
  var rawDate = times.rawDate || '';
  var dateEl = document.getElementById('tem-date');
  if (dateEl && rawDate.length === 8) {
    dateEl.value = rawDate.substring(0,4) + '-' + rawDate.substring(4,6) + '-' + rawDate.substring(6,8);
  } else if (dateEl) {
    var d = entry.date || entry.dateUserPerspective || '';
    dateEl.value = d.substring(0, 10);
  }

  // Start / end times
  var startEl = document.getElementById('tem-start');
  var endEl = document.getElementById('tem-end');
  if (startEl) startEl.value = (times.startStr !== '—' ? times.startStr : '');
  if (endEl) endEl.value = (times.endStr !== '—' ? times.endStr : '');

  // Desc + billable
  var descEl = document.getElementById('tem-desc');
  if (descEl) descEl.value = entry.description || entry.body || '';
  var billEl = document.getElementById('tem-billable');
  if (billEl) billEl.checked = _isBillable(entry);

  if (modal) modal.style.display = 'flex';
}

export function closeTimeEditModal() {
  var modal = document.getElementById('time-edit-modal');
  if (modal) modal.style.display = 'none';
  _editEntryId = null;
}

export async function saveTimeEdit() {
  if (!_editEntryId) return;
  var errEl = document.getElementById('tem-error');
  errEl.style.display = 'none';

  var date = (document.getElementById('tem-date') || {}).value || '';
  var startTime = (document.getElementById('tem-start') || {}).value || '';
  var endTime = (document.getElementById('tem-end') || {}).value || '';
  var desc = (document.getElementById('tem-desc') || {}).value || '';
  var billable = (document.getElementById('tem-billable') || {}).checked !== false;

  if (!date) { errEl.textContent = '⚠ Uzupełnij datę'; errEl.style.display = 'block'; return; }

  var hours, minutes;
  if (startTime && endTime) {
    var sp = startTime.split(':'), ep = endTime.split(':');
    var diff = (parseInt(ep[0]) * 60 + parseInt(ep[1])) - (parseInt(sp[0]) * 60 + parseInt(sp[1]));
    if (diff <= 0) { errEl.textContent = '⚠ Koniec musi być po początku'; errEl.style.display = 'block'; return; }
    hours = Math.floor(diff / 60);
    minutes = diff % 60;
  } else {
    // Keep existing duration
    var existing = (state.timeEntries || []).find(function(e) { return String(e.id) === String(_editEntryId); });
    hours = parseInt((existing || {}).hours || 0);
    minutes = parseInt((existing || {}).minutes || 0);
  }

  var btn = document.getElementById('tem-save-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }

  try {
    await twPutJson('/time_entries/' + _editEntryId + '.json', {
      'time-entry': {
        description: desc,
        date: date.replace(/-/g, ''),
        time: startTime || '00:00',
        hours: hours,
        minutes: minutes,
        isbillable: billable ? 1 : 0
      }
    });
    toast('Wpis zaktualizowany', 'success');
    closeTimeEditModal();
    loadTimeEntries();
  } catch(e) {
    errEl.textContent = '⚠ ' + e.message;
    errEl.style.display = 'block';
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Zapisz'; }
  }
}

export async function deleteTimeEntry() {
  if (!_editEntryId) return;
  var btn = document.getElementById('tem-delete-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳'; }
  try {
    await twPutJson('/time_entries/' + _editEntryId + '.json', null, 'DELETE');
    toast('Wpis usunięty', 'success');
    closeTimeEditModal();
    loadTimeEntries();
  } catch(e) {
    toast('Błąd usuwania: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Usuń'; }
  }
}
