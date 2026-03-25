import { cfg, state } from '../config.js';
import { twGet, twPostJson } from '../api/teamwork.js';
import { toast } from '../utils.js';

var _interval = null;
var _startMs = 0;
var _running = false;
var _elapsed = 0;

export function timerStart() {
  if (_running) return;
  _running = true;
  _startMs = Date.now() - _elapsed;
  _interval = setInterval(_tick, 1000);
  _tick();
  _setBtn('stop');
}

function _tick() {
  _elapsed = Date.now() - _startMs;
  var secs = Math.floor(_elapsed / 1000);
  var h = Math.floor(secs / 3600);
  var m = Math.floor((secs % 3600) / 60);
  var s = secs % 60;
  var str = String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0');
  var disp = document.getElementById('timer-display');
  if (disp) disp.textContent = str;
}

export function timerStop() {
  if (!_running) return;
  _running = false;
  clearInterval(_interval);
  _interval = null;
  _setBtn('start');
  _openLogModal();
}

export function timerReset() {
  if (_running) { clearInterval(_interval); _interval = null; _running = false; }
  _elapsed = 0;
  _startMs = 0;
  var disp = document.getElementById('timer-display');
  if (disp) disp.textContent = '00:00:00';
  _setBtn('start');
  var modal = document.getElementById('timer-log-modal');
  if (modal) modal.style.display = 'none';
}

function _setBtn(mode) {
  var startBtn = document.getElementById('timer-start-btn');
  var stopBtn = document.getElementById('timer-stop-btn');
  if (!startBtn || !stopBtn) return;
  if (mode === 'stop') {
    startBtn.style.display = 'none';
    stopBtn.style.display = 'block';
  } else {
    startBtn.style.display = 'block';
    stopBtn.style.display = 'none';
  }
}

function _elapsedHM() {
  var secs = Math.floor(_elapsed / 1000);
  return {
    h: Math.floor(secs / 3600),
    m: Math.floor((secs % 3600) / 60)
  };
}

function _openLogModal() {
  var modal = document.getElementById('timer-log-modal');
  if (!modal) return;
  var hm = _elapsedHM();
  var durEl = document.getElementById('timer-log-dur');
  if (durEl) durEl.textContent = hm.h + 'h ' + hm.m + 'm';
  var taskEl = document.getElementById('timer-log-task');
  if (taskEl) taskEl.textContent = (state.currentTask && state.currentTask.content) || '(brak aktywnego zadania)';
  modal.style.display = 'flex';
  var descEl = document.getElementById('timer-log-desc');
  if (descEl) descEl.focus();
}

export function timerLogClose() {
  var modal = document.getElementById('timer-log-modal');
  if (modal) modal.style.display = 'none';
}

export async function timerLogSubmit() {
  var taskId = state.currentTask && state.currentTask.id;
  if (!taskId) {
    toast('Brak aktywnego zadania TW', 'error');
    return;
  }

  var hm = _elapsedHM();
  if (hm.h === 0 && hm.m === 0) {
    toast('Za krótki czas (< 1 min)', 'error');
    return;
  }

  var desc = (document.getElementById('timer-log-desc') || {}).value || '';
  var billable = (document.getElementById('timer-log-billable') || {}).checked !== false;

  var now = new Date();
  var pad = function(n) { return String(n).padStart(2,'0'); };
  var dateStr = now.getFullYear() + '' + pad(now.getMonth()+1) + '' + pad(now.getDate());

  // Calculate start time (now - elapsed)
  var startMs = Date.now() - _elapsed;
  var startDate = new Date(startMs);
  var timeStr = pad(startDate.getHours()) + ':' + pad(startDate.getMinutes());

  var btn = document.getElementById('timer-log-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Zapisywanie...'; }

  try {
    await twPostJson('/tasks/' + taskId + '/time_entries.json', {
      'time-entry': {
        description: desc,
        date: dateStr,
        time: timeStr,
        hours: hm.h,
        minutes: hm.m,
        isbillable: billable ? 1 : 0
      }
    });
    toast('Czas zalogowany: ' + hm.h + 'h ' + hm.m + 'm', 'success');
    timerLogClose();
    timerReset();

    // Refresh time view if open
    if (state.currentView === 'time' && typeof window.loadTimeEntries === 'function') {
      window.loadTimeEntries();
    }
  } catch(e) {
    toast('Błąd logowania czasu: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✓ Zapisz czas'; }
  }
}

export function initTimer() {
  // Nothing needed on init — timer state is module-level
}

// ── Manual time log ───────────────────────────────────────────────────────────

function _updateManualCalc() {
  var startEl = document.getElementById('manual-tl-start');
  var endEl   = document.getElementById('manual-tl-end');
  var calcEl  = document.getElementById('manual-tl-calc');
  if (!startEl || !endEl || !calcEl) return;
  var s = startEl.value, e = endEl.value;
  if (!s || !e) { calcEl.textContent = ''; return; }
  var sp = s.split(':').map(Number), ep = e.split(':').map(Number);
  var totalMins = (ep[0] * 60 + ep[1]) - (sp[0] * 60 + sp[1]);
  if (totalMins <= 0) { calcEl.textContent = '⚠ błędny zakres'; calcEl.style.color = 'var(--red)'; return; }
  var h = Math.floor(totalMins / 60), m = totalMins % 60;
  calcEl.textContent = (h ? h + 'h ' : '') + m + 'm';
  calcEl.style.color = 'var(--orange)';
}

export function initManualTimelog() {
  ['manual-tl-start', 'manual-tl-end'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.addEventListener('input', _updateManualCalc);
  });
}

export async function showLastTimeLog(taskId) {
  var lastEl    = document.getElementById('manual-tl-last');
  var lastValEl = document.getElementById('manual-tl-last-val');
  var startEl   = document.getElementById('manual-tl-start');
  var endEl     = document.getElementById('manual-tl-end');
  if (!lastEl || !lastValEl) return;

  var pad = function(n) { return String(n).padStart(2,'0'); };
  var now = new Date();
  var todayStr = now.getFullYear() + '-' + pad(now.getMonth()+1) + '-' + pad(now.getDate());

  // Reset fields for new task
  if (startEl) startEl.value = '';
  if (endEl) endEl.value = pad(now.getHours()) + ':' + pad(now.getMinutes());
  _updateManualCalc();

  // Show cached value immediately while fetching
  var raw = localStorage.getItem('qa_last_tl_' + taskId);
  if (raw) {
    try {
      var cached = JSON.parse(raw);
      var dateLabel = cached.date === todayStr ? 'dziś' : cached.date;
      lastValEl.textContent = dateLabel + ' do ' + cached.endTime;
      lastEl.style.display = 'block';
      if (startEl && cached.date === todayStr) { startEl.value = cached.endTime; _updateManualCalc(); }
    } catch(e) {}
  }

  // Fetch last time entry for today across ALL tasks (same as Czas view)
  if (!cfg.tw_key || !state.twPersonId) return;
  try {
    var fromDate = now.getFullYear() + '' + pad(now.getMonth()+1) + '' + pad(now.getDate());
    var data = await twGet('/time_entries.json?userId=' + state.twPersonId
      + '&fromDate=' + fromDate + '&toDate=' + fromDate
      + '&sortBy=date&sortOrder=DESC');
    var entries = data.timeEntries || data['time-entries'] || [];
    if (!entries.length) return;

    // Find most recent entry that has a start time — iterate all, pick highest end time
    var bestEndMins = -1;
    var bestEndStr = '';
    var bestDate = '';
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
        bestDate = entryDate;
      }
    }

    if (!bestEndStr) return;

    var dateLabel2 = bestDate === todayStr ? 'dziś' : bestDate;
    lastValEl.textContent = dateLabel2 + ' do ' + bestEndStr;
    lastEl.style.display = 'block';
    if (startEl && bestDate === todayStr) { startEl.value = bestEndStr; _updateManualCalc(); }

    // Update cache
    localStorage.setItem('qa_last_tl_' + taskId, JSON.stringify({ endTime: bestEndStr, date: bestDate }));
  } catch(e) { /* non-critical, keep cached value */ }
}

export async function manualTimelog() {
  var taskId = state.currentTask && state.currentTask.id;
  if (!taskId) { toast('Brak aktywnego zadania TW', 'error'); return; }

  var startEl    = document.getElementById('manual-tl-start');
  var endEl      = document.getElementById('manual-tl-end');
  var descEl     = document.getElementById('manual-tl-desc');
  var billableEl = document.getElementById('manual-tl-billable');

  var startVal = startEl ? startEl.value : '';
  var endVal   = endEl   ? endEl.value   : '';
  if (!startVal || !endVal) { toast('Podaj czas początku i końca', 'error'); return; }

  var sp = startVal.split(':').map(Number);
  var ep = endVal.split(':').map(Number);
  var totalMins = (ep[0] * 60 + ep[1]) - (sp[0] * 60 + sp[1]);
  if (totalMins <= 0) { toast('Czas końca musi być późniejszy niż początku', 'error'); return; }

  var h = Math.floor(totalMins / 60), m = totalMins % 60;
  var now = new Date();
  var pad = function(n) { return String(n).padStart(2,'0'); };
  var dateStr  = now.getFullYear() + '' + pad(now.getMonth()+1) + '' + pad(now.getDate());
  var todayIso = now.getFullYear() + '-' + pad(now.getMonth()+1) + '-' + pad(now.getDate());

  var desc     = descEl     ? descEl.value.trim() : '';
  var billable = billableEl ? billableEl.checked  : true;

  var btn = document.getElementById('manual-tl-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Zapisywanie...'; }

  try {
    await twPostJson('/tasks/' + taskId + '/time_entries.json', {
      'time-entry': {
        description: desc,
        date: dateStr,
        time: startVal,
        hours: h,
        minutes: m,
        isbillable: billable ? 1 : 0
      }
    });

    // Persist last log for this task
    localStorage.setItem('qa_last_tl_' + taskId, JSON.stringify({ endTime: endVal, date: todayIso }));
    showLastTimeLog(taskId);

    // After success: shift start = end, clear end & desc for next entry
    if (startEl) startEl.value = endVal;
    if (endEl)   endEl.value   = '';
    if (descEl)  descEl.value  = '';
    _updateManualCalc();

    toast('⏱ Zalogowano: ' + (h ? h + 'h ' : '') + m + 'm', 'success');

    if (state.currentView === 'time' && typeof window.loadTimeEntries === 'function') {
      window.loadTimeEntries();
    }
  } catch(e) {
    toast('Błąd logowania czasu: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '⏺ Zaloguj czas'; }
  }
}
