import { cfg, state } from './config.js';
import { ls, saveSessionTCs } from './storage.js';
import { qasePost } from './api/qase.js';
import { twGet, twPostJson } from './api/teamwork.js';
import { toast, esc } from './utils.js';

const TC_PROMPT = `Jesteś doświadczonym testerem QA specjalizującym się w sklepach Magento 2 w agencji e-commerce.

Użytkownik wklei całą treść zadania z systemu Teamwork — może zawierać opis, cel biznesowy, zakres prac, estymacje i inne sekcje. Samodzielnie wyciągnij z tej treści wszystkie istotne informacje (co jest zmieniane, jaki jest cel, zakres prac dewelopera) i na tej podstawie wygeneruj przypadki testowe.

WAŻNE ZASADY:
1. Każdy przypadek testowy musi zaczynać się od "Sprawdzenie czy..." lub "Weryfikacja czy..."
2. Przypadki mają być FUNKCJONALNE — tester sprawdza je przez przeglądarkę (frontend sklepu) lub panel administracyjny Magento (backend/admin panel). NIE pisz przypadków wymagających dostępu do kodu, bazy danych, logów serwera ani środowiska lokalnego.
3. Podziel przypadki na 3 kategorie:
   - HAPPY PATH: normalne, pozytywne scenariusze działania
   - EDGE CASES: przypadki graniczne, niestandardowe dane, skrajne wartości
   - NEGATIVE: błędne dane, brakujące elementy, nieprawidłowe zachowania
4. Każdy przypadek to 1 zdanie, konkretne i jasne.
5. Generuj realną liczbę przypadków — tyle ile wynika z zakresu, nie na siłę.

Odpowiedz WYŁĄCZNIE w formacie JSON (bez żadnego tekstu przed ani po):
{
  "happyPath": ["Sprawdzenie czy...", "Weryfikacja czy..."],
  "edgeCases": ["Sprawdzenie czy...", "Weryfikacja czy..."],
  "negative": ["Sprawdzenie czy...", "Weryfikacja czy..."]
}`;

export async function openTestCaseModal() {
  const task = state.currentTask;
  const input = document.getElementById('tc-task-input');
  const infoEl = document.getElementById('tc-load-info');
  document.getElementById('tc-modal-overlay').classList.add('open');
  document.getElementById('tc-results').style.display = 'none';
  document.getElementById('tc-actions').style.display = 'none';
  document.getElementById('tc-error').style.display = 'none';
  state.generatedTestCases = null;

  if (!task) {
    if (input) input.value = '';
    if (infoEl) infoEl.textContent = '';
    return;
  }

  // Show loading state
  if (input) { input.value = ''; input.placeholder = '⟳ Ładowanie opisu i komentarzy z TW...'; }
  if (infoEl) infoEl.textContent = '';

  try {
    const results = await Promise.all([
      twGet('/tasks/' + task.id + '.json'),
      twGet('/tasks/' + task.id + '/comments.json?pageSize=500')
    ]);
    const taskItem = results[0]['todo-item'] || {};
    const comments = results[1].comments || [];

    function stripHtml(html) {
      return (html || '')
        .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<\/li>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/\n{3,}/g, '\n\n').trim();
    }

    const lines = ['ZADANIE: ' + task.content];
    const desc = stripHtml(taskItem['description'] || '');
    if (desc) lines.push('\nOPIS:\n' + desc);
    if (comments.length) {
      lines.push('\nKOMENTARZE:');
      comments.forEach(function(c) {
        const author = ((c['author-firstname'] || '') + ' ' + (c['author-lastname'] || '')).trim();
        const body = stripHtml(c['html-body'] || c.body || '');
        if (body) lines.push((author ? author + ': ' : '') + body);
      });
    }

    if (input) {
      input.value = lines.join('\n');
      input.placeholder = 'Wklej opis zadania z Teamwork lub uzupełnij kontekst...';
    }
    if (infoEl) infoEl.textContent = 'Załadowano: opis' + (comments.length ? ' + ' + comments.length + ' komentarzy' : '') + ' z TW';

  } catch(e) {
    if (input) {
      input.value = task.content || '';
      input.placeholder = 'Wklej opis zadania z Teamwork lub uzupełnij kontekst...';
    }
    if (infoEl) infoEl.textContent = 'Nie udało się pobrać z TW — wklejono tylko tytuł';
  }
}

export function closeTestCaseModal() {
  document.getElementById('tc-modal-overlay').classList.remove('open');
}

export async function generateTestCases() {
  const input = document.getElementById('tc-task-input').value.trim();
  const errEl = document.getElementById('tc-error');

  errEl.style.display = 'none';
  if (!cfg.anthropic_key) { showTcError('Brak klucza Anthropic API — skonfiguruj w Ustawieniach'); return; }
  if (!input) { showTcError('Podaj opis zadania'); return; }

  const btn = document.getElementById('tc-generate-btn');
  btn.disabled = true;
  btn.textContent = '⟳ GENEROWANIE...';
  document.getElementById('tc-results').style.display = 'none';
  document.getElementById('tc-actions').style.display = 'none';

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
        max_tokens: 2000,
        system: TC_PROMPT,
        messages: [{ role: 'user', content: input }]
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `API ${res.status}`);
    const raw = data.content?.[0]?.text?.trim() || '';
    if (!raw) throw new Error('Pusta odpowiedź');

    let parsed;
    try {
      parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
    } catch(e) {
      throw new Error('Nieprawidłowy format odpowiedzi — spróbuj ponownie');
    }

    state.generatedTestCases = parsed;
    renderTcResults(parsed);

  } catch(e) {
    showTcError('Błąd: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = '▶ GENERUJ PRZYPADKI TESTOWE';
  }
}

function renderTcResults(data) {
  const happy = data.happyPath || [];
  const edge = data.edgeCases || [];
  const neg = data.negative || [];
  const total = happy.length + edge.length + neg.length;

  const resultsEl = document.getElementById('tc-results');

  const cats = [
    { key: 'happyPath', label: '✅ Happy Path', items: happy, color: 'var(--green)', bg: 'rgba(16,185,129,.08)' },
    { key: 'edgeCases', label: '⚠ Edge Cases', items: edge, color: 'var(--amber)', bg: 'rgba(245,158,11,.08)' },
    { key: 'negative',  label: '❌ Negative',   items: neg,   color: 'var(--red)',   bg: 'rgba(239,68,68,.08)' },
  ];

  let html = '<div class="tc-stats">'
    + '<span class="tc-stat"><b style="color:var(--violet)">' + total + '</b> łącznie</span>'
    + '<span class="tc-stat"><b style="color:var(--green)">' + happy.length + '</b> happy</span>'
    + '<span class="tc-stat"><b style="color:var(--amber)">' + edge.length + '</b> edge</span>'
    + '<span class="tc-stat"><b style="color:var(--red)">' + neg.length + '</b> negative</span>'
    + '</div>';

  cats.forEach(function(cat) {
    html += '<div class="tc-category" style="border-left:3px solid ' + cat.color + ';background:' + cat.bg + '">'
      + '<div class="tc-cat-header" style="color:' + cat.color + '">' + cat.label + ' <span style="opacity:.6;font-size:10px">(' + cat.items.length + ')</span></div>';
    cat.items.forEach(function(item, i) {
      html += '<div class="tc-item">'
        + '<span class="tc-num">' + String(i+1).padStart(2,'0') + '.</span>'
        + '<span id="tc-edit-' + cat.key + '-' + i + '" class="tc-title-span">' + esc(item) + '</span>'
        + '<div class="tc-item-btns">'
        + '<button class="tc-item-btn" onclick="tcStartEdit(\'' + cat.key + '\',' + i + ')" title="Edytuj">✎</button>'
        + '<button class="tc-item-btn tc-item-del" onclick="tcDeleteItem(\'' + cat.key + '\',' + i + ')" title="Usuń">✕</button>'
        + '</div></div>';
    });
    html += '<button class="tc-add-btn" onclick="tcAddCustom(\'' + cat.key + '\')">+ Dodaj własny</button>'
      + '</div>';
  });

  resultsEl.innerHTML = html;
  resultsEl.style.display = 'block';

  var moreSection = document.getElementById('tc-more-section');
  if (moreSection) moreSection.style.display = 'block';

  const actionsEl = document.getElementById('tc-actions');
  actionsEl.style.display = 'flex';
  document.getElementById('tc-send-btn').textContent = 'Dodaj do sesji (' + total + ' TC)';
}

export function tcStartEdit(catKey, idx) {
  var el = document.getElementById('tc-edit-' + catKey + '-' + idx);
  if (!el) return;
  var cur = (state.generatedTestCases[catKey] || [])[idx] || '';
  el.innerHTML = '<input class="tc-edit-input" value="' + esc(cur) + '"'
    + ' onblur="tcSaveEdit(\'' + catKey + '\',' + idx + ',this.value)"'
    + ' onkeydown="if(event.key===\'Enter\')this.blur();if(event.key===\'Escape\')renderTcResultsCurrent()">';
  var inp = el.querySelector('input');
  inp.focus();
  inp.select();
}

export function tcSaveEdit(catKey, idx, value) {
  if (!state.generatedTestCases) return;
  value = (value || '').trim();
  if (value) state.generatedTestCases[catKey][idx] = value;
  renderTcResults(state.generatedTestCases);
}

export function tcDeleteItem(catKey, idx) {
  if (!state.generatedTestCases) return;
  state.generatedTestCases[catKey].splice(idx, 1);
  renderTcResults(state.generatedTestCases);
}

export function tcAddCustom(catKey) {
  if (!state.generatedTestCases) return;
  if (!state.generatedTestCases[catKey]) state.generatedTestCases[catKey] = [];
  state.generatedTestCases[catKey].push('Sprawdzenie czy...');
  renderTcResults(state.generatedTestCases);
  var newIdx = state.generatedTestCases[catKey].length - 1;
  setTimeout(function() { tcStartEdit(catKey, newIdx); }, 30);
}

export function renderTcResultsCurrent() {
  if (state.generatedTestCases) renderTcResults(state.generatedTestCases);
}

export async function generateMoreTestCases() {
  if (!state.generatedTestCases) { showTcError('Najpierw wygeneruj przypadki testowe'); return; }
  if (!cfg.anthropic_key) { showTcError('Brak klucza Anthropic API'); return; }

  var input = document.getElementById('tc-task-input').value.trim();
  var moreInput = (document.getElementById('tc-more-input').value || '').trim();
  var existing = state.generatedTestCases;
  var existingList = []
    .concat((existing.happyPath || []).map(function(t) { return 'HP: ' + t; }))
    .concat((existing.edgeCases || []).map(function(t) { return 'EDGE: ' + t; }))
    .concat((existing.negative || []).map(function(t) { return 'NEG: ' + t; }))
    .join('\n');

  var userMsg = 'KONTEKST ZADANIA:\n' + input + '\n\nJUŻ WYGENEROWANE (nie powtarzaj tych):\n' + existingList;
  if (moreInput) userMsg += '\n\nCO DODAĆ / CO POMINIĘTO:\n' + moreInput;
  else userMsg += '\n\nSprawdź czy czegoś nie pominięto i dodaj brakujące przypadki testowe.';

  var btn = document.getElementById('tc-more-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Generuję...'; }
  document.getElementById('tc-error').style.display = 'none';

  try {
    var apiKey = cfg.anthropic_key.trim().replace(/[^\x00-\xFF]/g, '');
    var res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': apiKey, 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: 'claude-sonnet-4-20250514', max_tokens: 1500, system: TC_PROMPT, messages: [{ role: 'user', content: userMsg }] })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || 'API ' + res.status);
    var raw = (data.content?.[0]?.text || '').trim();
    var parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
    if (parsed.happyPath && parsed.happyPath.length) existing.happyPath = (existing.happyPath || []).concat(parsed.happyPath);
    if (parsed.edgeCases && parsed.edgeCases.length) existing.edgeCases = (existing.edgeCases || []).concat(parsed.edgeCases);
    if (parsed.negative && parsed.negative.length) existing.negative = (existing.negative || []).concat(parsed.negative);
    renderTcResults(existing);
    var moreInputEl = document.getElementById('tc-more-input');
    if (moreInputEl) moreInputEl.value = '';
  } catch(e) {
    showTcError('Błąd: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '+ Dogeneruj brakujące'; }
  }
}

export function saveTCsToSession() {
  if (!state.generatedTestCases) return;
  const { happyPath = [], edgeCases = [], negative = [] } = state.generatedTestCases;
  const cases = [
    ...happyPath.map(function(t) { return { title: t, category: 'happy', result: null }; }),
    ...edgeCases.map(function(t) { return { title: t, category: 'edge', result: null }; }),
    ...negative.map(function(t) { return { title: t, category: 'negative', result: null }; }),
  ];
  state.currentSessionTCs = {
    qaseCode: null,
    suiteId: null,
    taskId: state.currentTask ? state.currentTask.id : null,
    cases: cases
  };
  saveSessionTCs();
  if (typeof window.renderSessionTCs === 'function') window.renderSessionTCs();
  closeTestCaseModal();
  toast('Dodano ' + cases.length + ' TC do sesji — zaznacz wyniki i wyślij', 'success');
}

export async function sendTestCasesToQase() {
  if (!state.generatedTestCases) { showTcError('Dane TC utracone — wygeneruj ponownie'); return; }

  const p = state.currentProject;
  const task = state.currentTask;
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }
  const qaseCode = p ? (state.mappings[p.id] || state.mappings[String(p.id)]) : null;

  if (!p) { showTcError('Brak aktywnego projektu — otwórz task z projektu'); return; }
  if (!qaseCode) { showTcError('Brak mapowania projektu "' + (p.name || p.id) + '" do Qase — skonfiguruj w Ustawieniach'); return; }
  if (!cfg.qase_key) { showTcError('Brak klucza Qase API — skonfiguruj w Ustawieniach'); return; }

  const btn = document.getElementById('tc-send-btn');
  btn.disabled = true;
  btn.textContent = '⟳ Wysyłanie...';

  try {
    const suiteTitle = task
      ? `TW #${task.id}: ${task.content}`
      : `Zadanie — ${new Date().toLocaleDateString('pl-PL')}`;

    const suiteRes = await qasePost(`/suite/${qaseCode}`, { title: suiteTitle });
    const suiteId = suiteRes.result?.id;
    if (!suiteId) throw new Error('Nie udało się utworzyć suite w Qase');

    const { happyPath = [], edgeCases = [], negative = [] } = state.generatedTestCases;
    const allCases = [
      ...happyPath.map(function(t) { return { title: t, behavior: 1, category: 'happy' }; }),
      ...edgeCases.map(function(t) { return { title: t, behavior: 1, category: 'edge' }; }),
      ...negative.map(function(t) { return { title: t, behavior: 2, category: 'negative' }; }),
    ];

    var createdCases = [];
    for (var i = 0; i < allCases.length; i++) {
      try {
        var caseRes = await qasePost(`/case/${qaseCode}`, {
          title: allCases[i].title,
          suite_id: suiteId,
          behavior: allCases[i].behavior,
          type: 1
        });
        var caseId = caseRes.result?.id;
        if (caseId) createdCases.push({ id: caseId, title: allCases[i].title, category: allCases[i].category, result: null });
      } catch(e) {
        console.warn('Failed to create TC:', allCases[i].title, e.message);
      }
    }

    state.currentSessionTCs = createdCases.length ? { qaseCode, suiteId, taskId: task ? task.id : null, cases: createdCases } : null;
    saveSessionTCs();
    if (state.currentSessionTCs && typeof window.renderSessionTCs === 'function') window.renderSessionTCs();

    toast(`✓ Wysłano ${createdCases.length} przypadków testowych do Qase (suite: ${suiteTitle})`, 'success');
    closeTestCaseModal();

  } catch(e) {
    showTcError('Błąd Qase: ' + e.message);
    btn.disabled = false;
    btn.textContent = `📤 Wyślij do Qase`;
  }
}

export async function sendTestCasesToTW() {
  if (!state.generatedTestCases) { showTcError('Dane TC utracone — wygeneruj ponownie'); return; }
  if (!state.currentTask) { showTcError('Brak aktywnego zadania'); return; }
  if (!cfg.tw_key) { showTcError('Brak klucza Teamwork API'); return; }

  const btn = document.getElementById('tc-send-tw-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Wysyłanie...'; }

  const { happyPath = [], edgeCases = [], negative = [] } = state.generatedTestCases;
  const total = happyPath.length + edgeCases.length + negative.length;

  let body = '## TESTY QA\n' + '---\n\n';
  if (happyPath.length) {
    body += '✅ **HAPPY PATH**\n';
    happyPath.forEach(function(c, i) { body += (i + 1) + '. ' + c + '\n'; });
    body += '\n';
  }
  if (edgeCases.length) {
    body += '⚠️ **EDGE CASES**\n';
    edgeCases.forEach(function(c, i) { body += (i + 1) + '. ' + c + '\n'; });
    body += '\n';
  }
  if (negative.length) {
    body += '❌ **NEGATIVE**\n';
    negative.forEach(function(c, i) { body += (i + 1) + '. ' + c + '\n'; });
    body += '\n';
  }
  body += '---\nŁącznie: ' + total + ' przypadków testowych';

  try {
    await twPostJson('/tasks/' + state.currentTask.id + '/comments.json', { comment: { body: body, notify: [] } });
    toast('✓ Wysłano ' + total + ' TC do TW jako komentarz', 'success');
    closeTestCaseModal();
  } catch(e) {
    showTcError('Błąd TW: ' + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↑ Wyślij do TW'; }
  }
}

function showTcError(msg) {
  const el = document.getElementById('tc-error');
  el.textContent = msg;
  el.style.display = 'block';
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
