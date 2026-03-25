import { cfg, state, SYSTEM_PROMPT } from './config.js';
import { qasePost, qaseUploadAttachment } from './api/qase.js';
import { ls, saveBugs, saveSessionTCs } from './storage.js';
import { closeModal } from './modal.js';
import { renderSessionBugs, reloadTwSubtasks, reloadQaseBugs } from './views/session.js';
import { toast, showError, toBase64 } from './utils.js';
import { suggestMainTitle } from './teamwork-subtask.js';

function _linkBugToTC(bug) {
  var idx = state.pendingBugFromTC;
  state.pendingBugFromTC = null;
  if (idx == null || !state.currentSessionTCs) return;
  var tc = state.currentSessionTCs.cases[idx];
  if (!tc) return;
  tc.bugId = bug.id;
  saveSessionTCs();
}

export async function generateReport() {
  const desc = document.getElementById('modal-desc').value.trim();
  const logs = document.getElementById('modal-logs').value.trim();
  const errEl = document.getElementById('modal-error');

  if (!cfg.anthropic_key) { showError(errEl, 'Brak klucza Anthropic API — skonfiguruj w Ustawieniach'); return; }
  if (!desc && !state.modalScreenshots.length) { showError(errEl, 'Podaj opis błędu lub wrzuć screenshot'); return; }
  errEl.style.display = 'none';

  const btn = document.getElementById('btn-generate-report');
  btn.disabled = true; btn.textContent = '⟳ GENEROWANIE...';

  const outputArea = document.getElementById('report-output-area');
  outputArea.innerHTML = '<div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';
  document.getElementById('report-actions').style.display = 'none';

  try {
    const envStr = [...state.modalEnv][0] || 'STAGE';
    const langStr = [...state.modalLang][0] || 'PL';
    const desktopStr = [...state.modalDesktop].join(', ');
    const mobileStr = [...state.modalMobile].join(', ');
    const desktopLine = desktopStr ? `Desktop: ${desktopStr}` : '';
    const mobileLine = mobileStr ? `Mobile: ${mobileStr}` : '';
    const browserLines = [desktopLine, mobileLine].filter(Boolean).join('\n');

    const userContent = [];
    for (const ss of state.modalScreenshots) {
      const b64 = await toBase64(ss.file);
      userContent.push({ type: 'image', source: { type: 'base64', media_type: ss.type, data: b64 } });
    }
    let userText = '';
    if (state.currentTask) userText += `Kontekst: Zadanie "${state.currentTask.content}" (TW ID: ${state.currentTask.id})\n\n`;
    if (desc) userText += `Opis błędu:\n${desc}\n\n`;
    if (logs) userText += `Logi/konsola:\n${logs}\n\n`;
    userText += `Środowisko: ${envStr}\nJęzyk raportu: ${langStr}\nPrzeglądarki:\n${browserLines}`;
    userContent.push({ type: 'text', text: userText });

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
        max_tokens: 1000,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userContent }]
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `API ${res.status}`);
    const text = data.content?.map(b => b.text || '').join('') || '';
    if (!text) throw new Error('Pusta odpowiedź');

    state.generatedReport = text;
    renderReportOutput(text);
    document.getElementById('report-actions').style.display = 'flex';
    document.getElementById('report-title-wrap').style.display = 'block';
    suggestMainTitle();

  } catch(e) {
    showError(errEl, 'Błąd: ' + e.message);
    outputArea.innerHTML = '<div class="report-placeholder">Nie udało się wygenerować raportu</div>';
  } finally {
    btn.disabled = false; btn.textContent = '▶ GENERUJ RAPORT';
  }
}

export function renderReportOutput(text) {
  const area = document.getElementById('report-output-area');
  area.innerHTML = '';
  const ta = document.createElement('textarea');
  ta.id = 'report-output-textarea';
  ta.className = 'report-output-edit';
  ta.value = text;
  ta.addEventListener('input', function() { state.generatedReport = ta.value; });
  area.appendChild(ta);
}

export function formatReportHtml(report) {
  var lines = report.split('\n');
  var html = '';
  lines.forEach(function(line) {
    var trimmed = line.trim();
    if (!trimmed) { html += '<br>'; return; }
    trimmed = trimmed.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    if (/^\d+\./.test(trimmed)) {
      html += '<p style="margin-left:16px">' + trimmed + '</p>';
    } else {
      html += '<p>' + trimmed + '</p>';
    }
  });
  return html;
}

export function extractTitle(report) {
  const lines = report.replace(/\*\*/g, '').split('\n');
  const opisIdx = lines.findIndex(l => l.toLowerCase().includes('opis:'));
  if (opisIdx >= 0) {
    for (let i = opisIdx + 1; i < lines.length; i++) {
      const l = lines[i].trim();
      if (l && !l.includes(':')) return l.substring(0, 120);
    }
  }
  return 'Bug #' + Date.now();
}

export async function sendToQase() {
  if (!state.generatedReport) return;
  const p = state.currentProject;
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }
  const qaseCode = p ? state.mappings[p.id] : null;
  if (!qaseCode) { toast('Brak mapowania projektu do Qase — wejdź w Ustawienia → Mapowanie projektów', 'error'); return; }
  if (!cfg.qase_key) { toast('Brak klucza Qase API', 'error'); return; }

  const title = document.getElementById('report-title-input')?.value.trim() || extractTitle(state.generatedReport);
  const severity = parseInt([...state.modalSeverity][0] || '3');
  const env = [...state.modalEnv][0] || 'STAGE';
  const twTaskId = state.currentTask?.id;

  try {
    // Upload screenshots first so we have the hashes to attach to the defect
    let attachmentHashes = [];
    for (const ss of state.modalScreenshots) {
      try {
        const hashes = await qaseUploadAttachment(qaseCode, ss.file);
        attachmentHashes = attachmentHashes.concat(hashes);
      } catch(e) {
        console.warn('Qase attachment upload failed:', e.message);
      }
    }

    // Link defect to Qase test case if bug was opened from a TC
    let caseIds = [];
    if (state.pendingBugFromTC != null && state.currentSessionTCs) {
      const tc = state.currentSessionTCs.cases[state.pendingBugFromTC];
      if (tc?.id) {
        caseIds.push(tc.id);
      } else {
        toast('⚠ TC nie ma ID w Qase — wyślij najpierw wyniki do Qase, żeby połączyć defekt z przypadkiem', 'info');
      }
    }

    const body = {
      title: title,
      actual_result: state.generatedReport.replace(/\*\*/g, ''),
      severity: severity,
      tags: twTaskId ? [`tw-task-${twTaskId}`, `tw-project-${p?.id}`] : [],
      ...(attachmentHashes.length ? { attachments: attachmentHashes } : {}),
      ...(caseIds.length ? { case_ids: caseIds } : {})
    };
    const res = await qasePost(`/defect/${qaseCode}`, body);
    const defectId = res.result?.id;

    const bug = {
      id: Date.now(),
      title: title,
      report: state.generatedReport,
      env: env,
      severity: severity,
      twTaskId: twTaskId,
      twTaskName: state.currentTask?.content,
      twProjectId: p?.id,
      twProjectName: p?.name,
      qaseId: defectId,
      qaseCode: qaseCode,
      createdAt: new Date().toISOString(),
      sentToQase: true
    };
    state.bugs.unshift(bug);
    saveBugs();
    _linkBugToTC(bug);

    toast(`✓ Wysłano do Qase jako defect #${defectId}`, 'success');

    // Mark Qase button as sent but keep modal open for TW sending
    const qaseBtn = document.getElementById('btn-send-qase');
    if (qaseBtn) {
      qaseBtn.disabled = true;
      qaseBtn.textContent = '✓ Wysłano do Qase';
      qaseBtn.style.opacity = '0.6';
    }

    renderSessionBugs();
    reloadQaseBugs();
    reloadTwSubtasks();

  } catch(e) {
    toast('Błąd Qase: ' + e.message, 'error');
  }
}

export async function saveLocalOnly() {
  const title = document.getElementById('report-title-input')?.value.trim() || extractTitle(state.generatedReport);
  const bug = {
    id: Date.now(),
    title: title,
    report: state.generatedReport,
    env: [...state.modalEnv][0] || 'STAGE',
    severity: parseInt([...state.modalSeverity][0] || '3'),
    twTaskId: state.currentTask?.id,
    twTaskName: state.currentTask?.content,
    twProjectId: state.currentProject?.id,
    twProjectName: state.currentProject?.name,
    qaseId: null, qaseCode: null,
    createdAt: new Date().toISOString(),
    sentToQase: false
  };
  state.bugs.unshift(bug);
  saveBugs();
  _linkBugToTC(bug);
  toast('Zapisano lokalnie', 'info');
  closeModal();
  renderSessionBugs();
}

export function copyReport() {
  navigator.clipboard.writeText(state.generatedReport.replace(/\*\*/g, ''));
  toast('Skopiowano raport', 'info');
}
