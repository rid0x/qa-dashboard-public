import { cfg, state } from '../config.js';
import { esc } from '../utils.js';

export async function generateWeeklyReport() {
  var btn = document.getElementById('wr-generate-btn');
  var loadEl = document.getElementById('wr-loading');
  var resultEl = document.getElementById('wr-result');
  var errEl = document.getElementById('wr-error');

  errEl.style.display = 'none';
  resultEl.style.display = 'none';

  if (!cfg.anthropic_key) {
    errEl.textContent = '⚠ Brak klucza Anthropic API — skonfiguruj w Ustawieniach.';
    errEl.style.display = 'block';
    return;
  }

  btn.disabled = true;
  btn.textContent = '⟳ Generowanie...';
  loadEl.style.display = 'flex';

  // Collect data for current week
  var now = new Date();
  var dayOfWeek = now.getDay() || 7; // Mon=1..Sun=7
  var weekStart = new Date(now);
  weekStart.setDate(now.getDate() - (dayOfWeek - 1));
  weekStart.setHours(0, 0, 0, 0);

  var weekBugs = state.bugs.filter(function(b) {
    return b.createdAt && new Date(b.createdAt) >= weekStart;
  });

  var weekRuns = (state.testRunHistory || []).filter(function(r) {
    return r.date && new Date(r.date) >= weekStart;
  });

  // Group bugs by project
  var bugsByProject = {};
  weekBugs.forEach(function(b) {
    var pname = b.twProjectName || ('Projekt #' + b.twProjectId) || 'Bez projektu';
    if (!bugsByProject[pname]) bugsByProject[pname] = [];
    bugsByProject[pname].push(b);
  });

  var severityLabels = { 1: 'Blocker', 2: 'Krytyczny', 3: 'Poważny', 4: 'Mały', 5: 'Trywialny' };

  var dataDesc = '';

  // Bugs section
  if (weekBugs.length) {
    dataDesc += '## Zgłoszone bugi (' + weekBugs.length + '):\n';
    Object.keys(bugsByProject).forEach(function(pname) {
      dataDesc += '\n### ' + pname + ':\n';
      bugsByProject[pname].forEach(function(b) {
        var sev = severityLabels[b.severity] || 'Nieznany';
        var status = b.qaseStatus || 'open';
        dataDesc += '- [' + sev + '] ' + (b.title || 'Bez tytułu') + ' (status: ' + status + ')\n';
      });
    });
  } else {
    dataDesc += '## Bugi: Brak nowych bugów w tym tygodniu.\n';
  }

  // Test runs section
  if (weekRuns.length) {
    dataDesc += '\n## Sesje testowe (' + weekRuns.length + '):\n';
    weekRuns.forEach(function(r) {
      var passed = (r.results || []).filter(function(x) { return x.result === 'pass'; }).length;
      var failed = (r.results || []).filter(function(x) { return x.result === 'fail'; }).length;
      var blocked = (r.results || []).filter(function(x) { return x.result === 'block'; }).length;
      var total = (r.results || []).length;
      dataDesc += '- ' + (r.taskName || 'Zadanie') + ' — ' + total + ' TC (✓' + passed + ' ✗' + failed + ' ⊗' + blocked + ')\n';
    });
  } else {
    dataDesc += '\n## Sesje testowe: Brak w tym tygodniu.\n';
  }

  // Stats
  var openBugs = weekBugs.filter(function(b) { return !b.qaseStatus || b.qaseStatus === 'open' || b.qaseStatus === 'in_progress'; });
  var closedBugs = weekBugs.filter(function(b) { return b.qaseStatus === 'resolved' || b.qaseStatus === 'closed' || b.qaseStatus === 'invalid'; });
  dataDesc += '\n## Statystyki:\n';
  dataDesc += '- Nowych bugów: ' + weekBugs.length + '\n';
  dataDesc += '- Otwartych: ' + openBugs.length + '\n';
  dataDesc += '- Zamkniętych: ' + closedBugs.length + '\n';
  dataDesc += '- Sesji testowych: ' + weekRuns.length + '\n';

  var systemPrompt = 'Jesteś QA Engineer w agencji e-commerce. Na podstawie danych z tygodnia napisz profesjonalny raport tygodniowy QA po polsku.\n\nRaport powinien zawierać:\n1. Krótkie podsumowanie tygodnia (2-3 zdania)\n2. Najważniejsze bugi i ich status\n3. Pokrycie testami\n4. Wnioski i rekomendacje\n\nPisz konkretnie, rzeczowo. Używaj wypunktowań. Maksymalnie 300 słów.';

  var userMsg = 'Dane z tego tygodnia:\n\n' + dataDesc;

  try {
    var res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.anthropic_key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMsg }]
      })
    });

    if (!res.ok) {
      var err = await res.json();
      throw new Error(err.error && err.error.message ? err.error.message : 'HTTP ' + res.status);
    }

    var data = await res.json();
    var text = (data.content[0].text || '').trim();

    // Render with basic markdown → HTML
    document.getElementById('wr-output').innerHTML = _mdToHtml(text);
    resultEl.style.display = 'block';
    resultEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    // Store raw text for copy
    resultEl.dataset.raw = text;

  } catch(e) {
    errEl.textContent = '⚠ ' + e.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = '▶ Generuj raport';
    loadEl.style.display = 'none';
  }
}

function _mdToHtml(md) {
  return md
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/^### (.+)$/gm, '<strong style="color:var(--orange);display:block;margin-top:10px;margin-bottom:2px">$1</strong>')
    .replace(/^## (.+)$/gm, '<strong style="color:var(--text);display:block;margin-top:12px;margin-bottom:4px;font-size:12px">$1</strong>')
    .replace(/^# (.+)$/gm, '<strong style="color:var(--text);display:block;margin-bottom:6px;font-size:13px">$1</strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^- (.+)$/gm, '<div style="padding:2px 0 2px 12px;color:var(--text-muted)">• $1</div>')
    .replace(/\n/g, '<br>');
}

export function copyWeeklyReport() {
  var resultEl = document.getElementById('wr-result');
  var text = (resultEl && resultEl.dataset.raw) || '';
  if (!text) return;
  navigator.clipboard.writeText(text).then(function() {
    var btn = document.getElementById('wr-copy-btn');
    if (btn) { btn.textContent = '✓ Skopiowano!'; setTimeout(function() { btn.textContent = '⧉ Kopiuj'; }, 1500); }
  });
}
