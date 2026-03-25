import { state } from './config.js';

function _renderScreenshots() {
  var list = document.getElementById('modal-screenshots-list');
  if (!list) return;
  list.innerHTML = '';
  state.modalScreenshots.forEach(function(ss, i) {
    var div = document.createElement('div');
    div.className = 'ss-thumb';
    var url = URL.createObjectURL(ss.file);
    var img = document.createElement('img');
    img.src = url;
    img.title = ss.name;
    var btn = document.createElement('button');
    btn.className = 'ss-thumb-remove';
    btn.textContent = '✕';
    btn.onclick = function(e) { e.stopPropagation(); removeScreenshot(i); };
    div.appendChild(img);
    div.appendChild(btn);
    list.appendChild(div);
  });
  var label = document.getElementById('modal-file-label');
  if (label) {
    var n = state.modalScreenshots.length;
    label.textContent = n ? '✅ ' + n + (n === 1 ? ' screenshot' : ' screenshoty') : '📎 Przeciągnij, kliknij lub wklej (Ctrl+V)';
  }
}

function _addFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  state.modalScreenshots.push({ file: file, type: file.type, name: file.name || 'screenshot.png' });
  _renderScreenshots();
}

export function removeScreenshot(idx) {
  state.modalScreenshots.splice(idx, 1);
  _renderScreenshots();
}

export function openBugModal() {
  document.getElementById('modal-overlay').classList.add('open');

  document.getElementById('modal-desc').value = '';
  document.getElementById('modal-logs').value = '';
  document.getElementById('modal-file-label').textContent = '📎 Przeciągnij, kliknij lub wklej (Ctrl+V)';
  document.getElementById('modal-error').style.display = 'none';
  if (document.getElementById('modal-file')) document.getElementById('modal-file').value = '';

  document.getElementById('report-output-area').innerHTML = '<div class="report-placeholder">Raport pojawi się tutaj po wygenerowaniu</div>';
  var titleWrap = document.getElementById('report-title-wrap');
  if (titleWrap) titleWrap.style.display = 'none';
  var titleInput = document.getElementById('report-title-input');
  if (titleInput) titleInput.value = '';
  document.getElementById('report-actions').style.display = 'none';
  var qaseBtn = document.getElementById('btn-send-qase');
  if (qaseBtn) { qaseBtn.disabled = false; qaseBtn.textContent = 'Wyślij do Qase'; qaseBtn.style.opacity = ''; }
  var twPanel = document.getElementById('tw-send-panel');
  if (twPanel) twPanel.classList.remove('open');
  var twTitle = document.getElementById('tw-task-title');
  if (twTitle) twTitle.value = '';
  var twErr = document.getElementById('tw-send-error');
  if (twErr) { twErr.style.display = 'none'; twErr.textContent = ''; }

  state.modalScreenshots = [];
  _renderScreenshots();
  state.generatedReport = '';

  state.modalEnv = new Set(['PROD']);
  document.querySelectorAll('[data-group="modal-env"]').forEach(function(p) {
    p.classList.toggle('active', p.dataset.val === 'PROD');
  });

  state.modalLang = new Set(['PL']);
  document.querySelectorAll('[data-group="modal-lang"]').forEach(function(p) {
    p.classList.toggle('active', p.dataset.val === 'PL');
  });

  state.modalDesktop = new Set(['Chrome 145']);
  document.querySelectorAll('[data-group="modal-desktop"]').forEach(function(p) {
    p.classList.toggle('active', p.dataset.val === 'Chrome 145');
  });
  state.modalMobile = new Set();
  document.querySelectorAll('[data-group="modal-mobile"]').forEach(function(p) {
    p.classList.remove('active');
  });

  state.modalSeverity = new Set(['3']);
  document.querySelectorAll('[data-group="modal-severity"]').forEach(function(p) {
    p.classList.toggle('active', p.dataset.val === '3');
  });

  document.querySelectorAll('[data-tw-tag]').forEach(function(el) {
    el.classList.toggle('active', el.dataset.twTag === 'FE');
  });

  var parentLabel = document.getElementById('tw-parent-label');
  if (parentLabel) parentLabel.textContent = state.currentTask ? state.currentTask.content : '—';
}

export function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
}

export function openBugFromTC(idx) {
  var tcTitle = '';
  if (state.currentSessionTCs && state.currentSessionTCs.cases[idx]) {
    tcTitle = state.currentSessionTCs.cases[idx].title;
  }
  state.pendingBugFromTC = idx;
  openBugModal();
  var desc = document.getElementById('modal-desc');
  if (desc) {
    desc.value = 'Przypadek testowy: ' + tcTitle + '\n\nKroki do reprodukcji:\n1. \n\nOczekiwane zachowanie:\n\nRzeczywiste zachowanie:';
    desc.focus();
  }
}

// ── File upload event listeners ──
document.getElementById('modal-file').addEventListener('change', e => {
  Array.from(e.target.files).forEach(_addFile);
  e.target.value = '';
});

const mDz = document.getElementById('modal-dropzone');
mDz.addEventListener('dragover', e => { e.preventDefault(); mDz.style.borderColor = 'var(--cyan)'; });
mDz.addEventListener('dragleave', () => { mDz.style.borderColor = 'var(--border2)'; });
mDz.addEventListener('drop', e => {
  e.preventDefault(); mDz.style.borderColor = 'var(--border2)';
  Array.from(e.dataTransfer.files).forEach(function(f) {
    if (f.type.startsWith('image/')) _addFile(f);
  });
});

// Click outside modal does NOT close it — use Anuluj button or ✕

// ── Paste screenshot (Ctrl+V) ──
document.addEventListener('paste', function(e) {
  if (!document.getElementById('modal-overlay').classList.contains('open')) return;
  var items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (var i = 0; i < items.length; i++) {
    if (items[i].type.indexOf('image') !== -1) {
      var file = items[i].getAsFile();
      if (file) _addFile(file);
    }
  }
});
