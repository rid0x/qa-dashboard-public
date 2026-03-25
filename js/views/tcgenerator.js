import { cfg, state } from '../config.js';
import { toast } from '../utils.js';
import { twGet } from '../api/teamwork.js';

var _tcgLang = 'pl';
var _tcgAllCases = null;

var TCG_T = {
  pl: {
    placeholder: 'Wklej całą treść zadania z Teamwork — opis, cel biznesowy, zakres prac, wszystko razem. Sam wyciągnę co potrzebne.',
    genBtn: '▶ Generuj przypadki testowe',
    loading: 'Generowanie przypadków testowych...',
    resultsTitle: 'Przypadki testowe',
    copyAll: '⧉ Kopiuj wszystkie',
    copied: 'Skopiowano!',
    copyTw: '⧉ Kopiuj do Teamwork',
    errNoKey: 'Brak klucza Anthropic API — skonfiguruj go w Ustawieniach.',
    errNoTask: 'Wklej treść zadania z Teamwork.',
    errFormat: 'Model zwrócił nieprawidłowy format. Spróbuj ponownie.',
    statsAll: 'wszystkich', statsHappy: 'happy path', statsEdge: 'edge cases', statsNeg: 'negative',
    happyLabel: 'Happy Path', edgeLabel: 'Edge Cases', negLabel: 'Negative',
    casesCount: function(n) { return '(' + n + ' przypadków)'; },
    twHeader: 'TESTY QA', twTotal: function(n) { return 'Łącznie: ' + n + ' przypadków testowych'; }
  },
  en: {
    placeholder: 'Paste the full Teamwork task — description, business goal, scope of work, everything together. I will extract what is needed.',
    genBtn: '▶ Generate test cases',
    loading: 'Generating test cases...',
    resultsTitle: 'Test Cases',
    copyAll: '⧉ Copy all',
    copied: 'Copied!',
    copyTw: '⧉ Copy to Teamwork',
    errNoKey: 'Anthropic API key missing — configure it in Settings.',
    errNoTask: 'Paste the task content from Teamwork.',
    errFormat: 'Model returned invalid format. Please try again.',
    statsAll: 'total', statsHappy: 'happy path', statsEdge: 'edge cases', statsNeg: 'negative',
    happyLabel: 'Happy Path', edgeLabel: 'Edge Cases', negLabel: 'Negative',
    casesCount: function(n) { return '(' + n + ' cases)'; },
    twHeader: 'QA TEST CASES', twTotal: function(n) { return 'Total: ' + n + ' test cases'; }
  }
};

var TCG_PROMPTS = {
  pl: `Jesteś doświadczonym testerem QA specjalizującym się w sklepach Magento 2 w agencji e-commerce.

Użytkownik wklei całą treść zadania z systemu Teamwork. Samodzielnie wyciągnij istotne informacje i wygeneruj przypadki testowe.

ZASADY:
1. Każdy przypadek zaczyna się od "Sprawdzenie czy..." lub "Weryfikacja czy..." i kończy się: ✅/❌
2. Przypadki tylko FUNKCJONALNE — przez przeglądarkę lub panel admina Magento. BEZ kodu, bazy danych, logów.
3. Kategorie: HAPPY PATH, EDGE CASES, NEGATIVE.
4. Każdy przypadek = 1 krótkie zdanie.
5. Tyle przypadków ile wynika z zakresu.

Odpowiedz TYLKO w JSON:
{"happyPath":["Sprawdzenie czy... ✅/❌"],"edgeCases":["Sprawdzenie czy... ✅/❌"],"negative":["Weryfikacja czy... ✅/❌"]}`,

  en: `You are an experienced QA tester specializing in Magento 2 stores at an e-commerce agency.

The user will paste the full Teamwork task content. Extract relevant information and generate test cases.

RULES:
1. Every test case starts with "Check whether..." or "Verify whether..." and ends with: ✅/❌
2. FUNCTIONAL cases only — testable via browser or Magento admin panel. NO code, database, or server logs.
3. Categories: HAPPY PATH, EDGE CASES, NEGATIVE.
4. Each case = 1 concise sentence.
5. Generate as many cases as the scope warrants.

Respond ONLY in JSON:
{"happyPath":["Check whether... ✅/❌"],"edgeCases":["Check whether... ✅/❌"],"negative":["Verify whether... ✅/❌"]}`
};

export function setTCLang(lang) {
  _tcgLang = lang;
  document.getElementById('tcg-btn-pl').classList.toggle('active', lang === 'pl');
  document.getElementById('tcg-btn-en').classList.toggle('active', lang === 'en');
  var input = document.getElementById('tcg-task-input');
  if (input) input.placeholder = TCG_T[lang].placeholder;
  var genBtn = document.getElementById('tcg-generate-btn');
  if (genBtn) genBtn.textContent = TCG_T[lang].genBtn;
}

export async function tcgGenerate() {
  var t = TCG_T[_tcgLang];
  var apiKey = cfg.anthropic_key;
  var taskRaw = (document.getElementById('tcg-task-input').value || '').trim();
  var errEl = document.getElementById('tcg-error');

  errEl.style.display = 'none';
  if (!apiKey) { errEl.textContent = '⚠ ' + t.errNoKey; errEl.style.display = 'block'; return; }
  if (!taskRaw) { errEl.textContent = '⚠ ' + t.errNoTask; errEl.style.display = 'block'; return; }

  var btn = document.getElementById('tcg-generate-btn');
  var loadEl = document.getElementById('tcg-loading');
  var resultsEl = document.getElementById('tcg-results');
  btn.disabled = true;
  btn.textContent = '⟳ ' + t.loading;
  if (loadEl) loadEl.style.display = 'block';
  if (resultsEl) resultsEl.style.display = 'none';

  try {
    var response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 2000,
        system: TCG_PROMPTS[_tcgLang],
        messages: [{ role: 'user', content: taskRaw }]
      })
    });

    if (!response.ok) {
      var err = await response.json();
      throw new Error(err.error?.message || 'HTTP ' + response.status);
    }

    var data = await response.json();
    var raw = data.content[0].text.trim();
    var parsed;
    try {
      var clean = raw.replace(/```json|```/g, '').trim();
      if (!clean.startsWith('{')) {
        var match = clean.match(/\{[\s\S]*\}/);
        if (match) clean = match[0];
      }
      parsed = JSON.parse(clean);
    } catch(e) {
      throw new Error(t.errFormat + ' | raw: ' + raw.substring(0, 150));
    }

    _tcgRenderResults(parsed);

  } catch(e) {
    errEl.textContent = '⚠ ' + e.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = TCG_T[_tcgLang].genBtn;
    if (loadEl) loadEl.style.display = 'none';
  }
}

function _tcgRenderResults(data) {
  var t = TCG_T[_tcgLang];
  var happy    = data.happyPath || [];
  var edge     = data.edgeCases || [];
  var negative = data.negative  || [];
  var total    = happy.length + edge.length + negative.length;

  document.getElementById('tcg-stats-bar').innerHTML =
    '<div class="tcg-stat"><span class="tcg-stat-num" style="color:var(--orange)">' + total    + '</span><span class="tcg-stat-label">' + t.statsAll   + '</span></div>' +
    '<div class="tcg-stat"><span class="tcg-stat-num" style="color:var(--green)">'  + happy.length    + '</span><span class="tcg-stat-label">' + t.statsHappy + '</span></div>' +
    '<div class="tcg-stat"><span class="tcg-stat-num" style="color:var(--amber)">'  + edge.length     + '</span><span class="tcg-stat-label">' + t.statsEdge  + '</span></div>' +
    '<div class="tcg-stat"><span class="tcg-stat-num" style="color:var(--red)">'    + negative.length + '</span><span class="tcg-stat-label">' + t.statsNeg   + '</span></div>';

  var container = document.getElementById('tcg-categories');
  container.innerHTML = '';

  [
    { label: '✅ ' + t.happyLabel, items: happy,    cls: 'happy',    color: 'var(--green)' },
    { label: '⚠️ ' + t.edgeLabel,  items: edge,     cls: 'edge',     color: 'var(--amber)' },
    { label: '❌ ' + t.negLabel,   items: negative, cls: 'negative', color: 'var(--red)'   }
  ].forEach(function(cat) {
    if (!cat.items.length) return;
    var div = document.createElement('div');
    div.className = 'tcg-category';
    div.innerHTML = '<div class="tcg-category-header tcg-' + cat.cls + '">'
      + cat.label + ' <span class="tcg-category-count">' + t.casesCount(cat.items.length) + '</span>'
      + '</div>'
      + '<div class="tcg-cases">'
      + cat.items.map(function(item, i) {
          return '<div class="tcg-case">'
            + '<span class="tcg-case-num">' + String(i + 1).padStart(2, '0') + '.</span>'
            + '<span>' + item + '</span>'
            + '</div>';
        }).join('')
      + '</div>';
    container.appendChild(div);
  });

  var tw = t.twHeader + '\n' + '─'.repeat(40) + '\n\n';
  if (happy.length)    { tw += '✅ ' + t.happyLabel.toUpperCase() + '\n'; happy.forEach(function(c,i)    { tw += '  ' + (i+1) + '. ' + c + '\n'; }); tw += '\n'; }
  if (edge.length)     { tw += '⚠️ ' + t.edgeLabel.toUpperCase()  + '\n'; edge.forEach(function(c,i)     { tw += '  ' + (i+1) + '. ' + c + '\n'; }); tw += '\n'; }
  if (negative.length) { tw += '❌ ' + t.negLabel.toUpperCase()   + '\n'; negative.forEach(function(c,i) { tw += '  ' + (i+1) + '. ' + c + '\n'; }); tw += '\n'; }
  tw += '─'.repeat(40) + '\n' + t.twTotal(total);

  document.getElementById('tcg-tw-content').textContent = tw;
  _tcgAllCases = { happy: happy, edge: edge, negative: negative, tw: tw, t: t };

  var resultsEl = document.getElementById('tcg-results');
  resultsEl.style.display = 'block';
  resultsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function tcgCopyAll() {
  if (!_tcgAllCases) return;
  var t = _tcgAllCases.t;
  var happy = _tcgAllCases.happy, edge = _tcgAllCases.edge, negative = _tcgAllCases.negative;
  var text = '';
  if (happy.length)    text += t.happyLabel.toUpperCase() + '\n' + happy.map(function(c,i)    { return (i+1) + '. ' + c; }).join('\n') + '\n\n';
  if (edge.length)     text += t.edgeLabel.toUpperCase()  + '\n' + edge.map(function(c,i)     { return (i+1) + '. ' + c; }).join('\n') + '\n\n';
  if (negative.length) text += t.negLabel.toUpperCase()   + '\n' + negative.map(function(c,i) { return (i+1) + '. ' + c; }).join('\n');
  navigator.clipboard.writeText(text.trim()).then(function() { toast('Skopiowano!', 'success'); });
}

export function tcgCopyTW() {
  if (!_tcgAllCases) return;
  navigator.clipboard.writeText(_tcgAllCases.tw).then(function() { toast('Skopiowano do Teamwork!', 'success'); });
}

export function tcgCopyScope() {
  if (!_tcgAllCases) return;
  var t = _tcgAllCases.t;
  var happy = _tcgAllCases.happy, edge = _tcgAllCases.edge, negative = _tcgAllCases.negative;

  function stripMarkers(s) { return s.replace(/\s*[✅❌⚠️\/]+\s*$/, '').trim(); }

  var lines = ['QA'];
  if (happy.length) {
    lines.push('\t• ' + t.happyLabel.toUpperCase());
    happy.forEach(function(c) { lines.push('\t\t• ' + stripMarkers(c)); });
  }
  if (edge.length) {
    lines.push('\t• ' + t.edgeLabel.toUpperCase());
    edge.forEach(function(c) { lines.push('\t\t• ' + stripMarkers(c)); });
  }
  if (negative.length) {
    lines.push('\t• ' + t.negLabel.toUpperCase());
    negative.forEach(function(c) { lines.push('\t\t• ' + stripMarkers(c)); });
  }
  navigator.clipboard.writeText(lines.join('\n')).then(function() { toast('Skopiowano zakres prac!', 'success'); });
}

export async function tcgToggleTaskPicker() {
  var picker = document.getElementById('tcg-task-picker');
  if (!picker) return;
  var open = picker.style.display !== 'none';
  picker.style.display = open ? 'none' : 'block';
  if (!open) _tcgLoadProjects();
}

async function _tcgLoadProjects() {
  var sel = document.getElementById('tcg-picker-project');
  if (!sel) return;
  sel.innerHTML = '<option value="">⟳ Ładowanie...</option>';
  sel.disabled = true;
  try {
    var data = await twGet('/projects.json?status=active&orderby=name');
    var projects = data.projects || [];
    sel.innerHTML = '<option value="">— wybierz projekt —</option>';
    projects.forEach(function(p) {
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      sel.appendChild(opt);
    });
    sel.disabled = false;
  } catch(e) {
    sel.innerHTML = '<option value="">Błąd: ' + e.message + '</option>';
  }
}

export async function tcgPickerLoadTasks() {
  var projectId = (document.getElementById('tcg-picker-project') || {}).value;
  var taskSel = document.getElementById('tcg-picker-task');
  var errEl = document.getElementById('tcg-picker-error');
  if (!taskSel) return;
  if (!projectId) { taskSel.innerHTML = '<option value="">— najpierw wybierz projekt —</option>'; taskSel.disabled = true; return; }
  taskSel.innerHTML = '<option value="">⟳ Ładowanie...</option>';
  taskSel.disabled = true;
  if (errEl) errEl.style.display = 'none';
  try {
    var data = await twGet('/projects/' + projectId + '/tasks.json?pageSize=250&includeCompletedTasks=false');
    var tasks = data['todo-items'] || data.tasks || [];
    taskSel.innerHTML = '<option value="">— wybierz zadanie —</option>';
    tasks.forEach(function(t) {
      var opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = (t.content || t.name || '(bez tytułu)').substring(0, 80);
      taskSel.appendChild(opt);
    });
    taskSel.disabled = false;
    if (!tasks.length) { taskSel.innerHTML = '<option value="">Brak zadań w projekcie</option>'; }
  } catch(e) {
    taskSel.innerHTML = '<option value="">Błąd ładowania</option>';
    if (errEl) { errEl.textContent = e.message; errEl.style.display = 'block'; }
  }
}

export async function tcgPickerLoad() {
  var taskId = (document.getElementById('tcg-picker-task') || {}).value;
  var taskName = '';
  var taskSel = document.getElementById('tcg-picker-task');
  if (taskSel && taskSel.selectedOptions[0]) taskName = taskSel.selectedOptions[0].textContent;
  var errEl = document.getElementById('tcg-picker-error');
  if (!taskId) { if (errEl) { errEl.textContent = 'Wybierz zadanie.'; errEl.style.display = 'block'; } return; }

  var btn = document.querySelector('#tcg-task-picker .btn-primary');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Ładowanie...'; }

  try {
    var results = await Promise.all([
      twGet('/tasks/' + taskId + '.json'),
      twGet('/tasks/' + taskId + '/comments.json?pageSize=500')
    ]);
    var taskItem = results[0]['todo-item'] || {};
    var comments = results[1].comments || [];

    function stripHtml(html) {
      return (html || '')
        .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<\/li>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/\n{3,}/g, '\n\n').trim();
    }

    var lines = ['ZADANIE: ' + taskName];
    var desc = stripHtml(taskItem['description'] || '');
    if (desc) lines.push('\nOPIS:\n' + desc);
    if (comments.length) {
      lines.push('\nKOMENTARZE:');
      comments.forEach(function(c) {
        var author = ((c['author-firstname'] || '') + ' ' + (c['author-lastname'] || '')).trim();
        var body = stripHtml(c['html-body'] || c.body || '');
        if (body) lines.push((author ? author + ': ' : '') + body);
      });
    }

    var textarea = document.getElementById('tcg-task-input');
    textarea.value = lines.join('\n');
    textarea.focus();
    document.getElementById('tcg-task-picker').style.display = 'none';
    toast('Załadowano (' + comments.length + ' komentarzy)', 'success');

  } catch(e) {
    if (errEl) { errEl.textContent = 'Błąd: ' + e.message; errEl.style.display = 'block'; }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '⬇ Załaduj zadanie'; }
  }
}

export async function tcgLoadFromTW() {
  if (!state.currentTask) {
    toast('Otwórz najpierw jakiś task w sesji testowej.', 'error');
    return;
  }

  var btn = document.getElementById('tcg-load-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⟳ Ładowanie...'; }

  try {
    var results = await Promise.all([
      twGet('/tasks/' + state.currentTask.id + '.json'),
      twGet('/tasks/' + state.currentTask.id + '/comments.json?pageSize=500')
    ]);
    var taskItem = results[0]['todo-item'] || {};
    var comments = results[1].comments || [];

    // Strip HTML helper
    function stripHtml(html) {
      return (html || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<\/li>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    var lines = [];
    lines.push('ZADANIE: ' + state.currentTask.content);

    var desc = stripHtml(taskItem['description'] || '');
    if (desc) lines.push('\nOPIS:\n' + desc);

    if (comments.length) {
      lines.push('\nKOMENTARZE:');
      comments.forEach(function(c) {
        var author = ((c['author-firstname'] || '') + ' ' + (c['author-lastname'] || '')).trim();
        var body   = stripHtml(c['html-body'] || c.body || '');
        if (body) lines.push((author ? author + ': ' : '') + body);
      });
    }

    var textarea = document.getElementById('tcg-task-input');
    textarea.value = lines.join('\n');
    textarea.focus();
    toast('Załadowano z Teamwork (' + (comments.length) + ' komentarzy)!', 'success');

  } catch(e) {
    toast('Błąd ładowania z TW: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '⬇ Załaduj z aktywnego taska'; }
  }
}
