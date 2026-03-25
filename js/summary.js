import { cfg, state } from './config.js';
import { twPostJson } from './api/teamwork.js';
import { toast } from './utils.js';

const SUMMARY_PROMPT = `Jesteś QA Engineer. Na podstawie danych sesji testowej napisz krótkie podsumowanie (3-5 zdań) w języku polskim, w pierwszej osobie ("Przetestowałem..."). Podsumowanie ma być gotowe do wklejenia jako komentarz w Teamwork — konkretne, bez lania wody. Nie używaj markdown ani gwiazdek. Odpowiedz TYLKO treścią komentarza, bez żadnego wstępu.`;

export function openSummaryModal() {
  const task = state.currentTask;
  if (!task) { toast('Brak aktywnego zadania', 'error'); return; }
  document.getElementById('summary-modal-overlay').classList.add('open');
  document.getElementById('summary-content').textContent = '';
  document.getElementById('summary-actions').style.display = 'none';
  document.getElementById('summary-error').style.display = 'none';
  document.getElementById('summary-placeholder').style.display = 'block';
  state.generatedSummary = '';
}

export function closeSummaryModal() {
  document.getElementById('summary-modal-overlay').classList.remove('open');
}

export async function generateSummary() {
  const task = state.currentTask;
  if (!task) return;

  if (!cfg.anthropic_key) {
    document.getElementById('summary-error').textContent = 'Brak klucza Anthropic API';
    document.getElementById('summary-error').style.display = 'block';
    return;
  }

  const btn = document.getElementById('summary-gen-btn');
  btn.disabled = true;
  btn.textContent = '⟳ GENEROWANIE...';
  document.getElementById('summary-placeholder').style.display = 'none';
  document.getElementById('summary-error').style.display = 'none';
  document.getElementById('summary-actions').style.display = 'none';

  const taskBugs = state.bugs.filter(function(b) { return b.twTaskId == task.id; });
  const openBugs = taskBugs.filter(function(b) { return !b.qaseStatus || b.qaseStatus === 'open' || b.qaseStatus === 'in_progress'; });
  const closedBugs = taskBugs.filter(function(b) { return b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid'; });
  const severityMap = {1:'blocker',2:'critical',3:'major',4:'minor',5:'trivial'};
  const severitySummary = taskBugs.reduce(function(acc, b) {
    var s = severityMap[b.severity] || 'major';
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, {});

  const tcs = state.currentSessionTCs;
  const tcInfo = tcs ? tcs.cases.length + ' przypadków testowych wygenerowanych' : 'brak przypadków testowych';

  const dataText = `Zadanie: "${task.content}"
Zgłoszone błędy: ${taskBugs.length} łącznie (${openBugs.length} otwartych, ${closedBugs.length} zamkniętych)
Rozkład severity: ${Object.entries(severitySummary).map(function(e) { return e[1] + 'x ' + e[0]; }).join(', ') || 'brak'}
Przypadki testowe: ${tcInfo}`;

  try {
    const apiKey = cfg.anthropic_key.trim().replace(/[^\x00-\xFF]/g, '');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
        'x-api-key': apiKey,
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 400,
        system: SUMMARY_PROMPT,
        messages: [{ role: 'user', content: dataText }]
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `API ${res.status}`);
    const text = data.content?.[0]?.text?.trim() || '';
    if (!text) throw new Error('Pusta odpowiedź');

    state.generatedSummary = text;
    document.getElementById('summary-content').textContent = text;
    document.getElementById('summary-actions').style.display = 'flex';

  } catch(e) {
    document.getElementById('summary-error').textContent = 'Błąd: ' + e.message;
    document.getElementById('summary-error').style.display = 'block';
    document.getElementById('summary-placeholder').style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = '▶ GENERUJ PODSUMOWANIE';
  }
}

export function copySummary() {
  if (!state.generatedSummary) return;
  navigator.clipboard.writeText(state.generatedSummary);
  toast('Skopiowano podsumowanie', 'info');
}

export async function sendSummaryToTW() {
  if (!state.generatedSummary || !state.currentTask) return;
  const btn = document.getElementById('summary-tw-btn');
  btn.disabled = true;
  btn.textContent = '⟳ Wysyłanie...';
  try {
    await twPostJson('/tasks/' + state.currentTask.id + '/comments.json', {
      comment: { body: state.generatedSummary, notify: [] }
    });
    toast('✓ Komentarz dodany do zadania w Teamwork', 'success');
    closeSummaryModal();
  } catch(e) {
    toast('Błąd TW: ' + e.message, 'error');
    btn.disabled = false;
    btn.textContent = '💬 Wyślij do TW';
  }
}
