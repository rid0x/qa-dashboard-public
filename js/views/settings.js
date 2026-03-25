import { cfg, state } from '../config.js';
import { twGet } from '../api/teamwork.js';
import { qaseGet, qasePost } from '../api/qase.js';
import { ls } from '../storage.js';
import { esc, toast, updateBadge, loadTwUser } from '../utils.js';
import { githubSaveMappings } from '../api/github.js';

export function loadSettingsUI() {
  document.getElementById('cfg-tw-key').value = cfg.tw_key || '';
  document.getElementById('cfg-tw-domain').value = cfg.tw_domain || '';
  if (document.getElementById('cfg-tw-bot-key')) document.getElementById('cfg-tw-bot-key').value = cfg.tw_bot_key || '';
  document.getElementById('cfg-qase-key').value = cfg.qase_key || '';
  document.getElementById('cfg-anthropic-key').value = cfg.anthropic_key || '';
  if (document.getElementById('cfg-github-token')) document.getElementById('cfg-github-token').value = cfg.github_token || '';
  if (document.getElementById('cfg-github-repo')) document.getElementById('cfg-github-repo').value = cfg.github_repo || '';
  if (document.getElementById('cfg-tests-path')) document.getElementById('cfg-tests-path').value = cfg.tests_path || '';
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) {}
  document.querySelectorAll('[data-group="cfg-lang"]').forEach(p => p.classList.toggle('active', p.dataset.val === cfg.lang));
  document.querySelectorAll('[data-group="cfg-env"]').forEach(p => p.classList.toggle('active', p.dataset.val === cfg.env));
}

export function saveSettings() {
  cfg.tw_key = document.getElementById('cfg-tw-key').value.trim();
  cfg.tw_domain = document.getElementById('cfg-tw-domain').value.trim().replace(/\/$/, '');
  if (document.getElementById('cfg-tw-bot-key')) cfg.tw_bot_key = document.getElementById('cfg-tw-bot-key').value.trim();
  cfg.qase_key = document.getElementById('cfg-qase-key').value.trim();
  cfg.anthropic_key = document.getElementById('cfg-anthropic-key').value.trim();
  if (document.getElementById('cfg-github-token')) cfg.github_token = document.getElementById('cfg-github-token').value.trim();
  if (document.getElementById('cfg-github-repo')) cfg.github_repo = document.getElementById('cfg-github-repo').value.trim();
  if (document.getElementById('cfg-tests-path')) cfg.tests_path = document.getElementById('cfg-tests-path').value.trim();
  ls('qa_tw_key', cfg.tw_key);
  ls('qa_tw_domain', cfg.tw_domain);
  ls('qa_tw_bot_key', cfg.tw_bot_key || '');
  ls('qa_qase_key', cfg.qase_key);
  ls('qa_anthropic_key', cfg.anthropic_key);
  ls('qa_github_token', cfg.github_token);
  ls('qa_github_repo', cfg.github_repo);
  ls('qa_tests_path', cfg.tests_path || '');
  ls('qa_cfg_lang', cfg.lang);
  ls('qa_cfg_env', cfg.env);
  ls('qa_mappings', JSON.stringify(state.mappings));
  toast('✓ Ustawienia zapisane', 'success');
}

export async function testConnections() {
  toast('Testuję połączenia...', 'info');
  try {
    await twGet('/account.json');
    updateBadge('tw-badge', true, 'TW');
    toast('✓ Teamwork połączony', 'success');
    loadTwUser();
  } catch(e) {
    updateBadge('tw-badge', false, 'TW');
    toast('✗ Teamwork: ' + e.message, 'error');
  }
  try {
    await qaseGet('/project?limit=1');
    updateBadge('qase-badge', true, 'QASE');
    toast('✓ Qase połączony', 'success');
  } catch(e) {
    updateBadge('qase-badge', false, 'QASE');
    toast('✗ Qase: ' + e.message, 'error');
  }
}

export async function loadMappingUI() {
  const container = document.getElementById('mapping-container');
  container.innerHTML = '<div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';
  try {
    const [twData, qaseData] = await Promise.all([
      twGet('/projects.json'),
      qaseGet('/project?limit=50')
    ]);
    state.projects = twData.projects || [];
    state.qaseProjects = qaseData.result?.entities || [];
    renderMappingUI(container);
  } catch(e) {
    container.innerHTML = `<div style="font-size:11px;color:var(--red)">Błąd ładowania projektów: ${e.message}</div>`;
  }
}

export function renderMappingUI(container) {
  if (!state.projects.length) {
    container.innerHTML = '<div style="font-size:11px;color:var(--text-dim)">Brak projektów — kliknij Odśwież projekty</div>';
    return;
  }
  var html = '';
  state.projects.forEach(function(p) {
    var code = state.mappings[p.id] || '';
    if (code) {
      html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;padding:6px 0;border-bottom:1px solid var(--border)">';
      html += '<div style="font-size:11px;color:var(--text-muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name) + '</div>';
      html += '<span style="font-size:10px;padding:3px 8px;background:var(--green-dim);border:1px solid rgba(16,185,129,.3);border-radius:3px;color:var(--green);white-space:nowrap">✓ ' + esc(code) + '</span>';
      html += '<button style="font-size:10px;padding:2px 7px;background:none;border:1px solid var(--border2);border-radius:3px;color:var(--text-dim);cursor:pointer;flex-shrink:0" onclick="removeMappingFor(' + p.id + ')">✕</button>';
      html += '</div>';
    } else {
      html += '<div id="map-row-' + p.id + '" style="display:flex;align-items:center;gap:8px;margin-bottom:6px;padding:6px 0;border-bottom:1px solid var(--border)">';
      html += '<div style="font-size:11px;color:var(--text-muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name) + '</div>';
      html += '<div id="map-select-' + p.id + '">';
      html += '<button class="btn-secondary" style="font-size:10px;padding:3px 10px;white-space:nowrap" data-twid="' + p.id + '" data-twname="' + esc(p.name) + '" onclick="handleCreateQase(this)">+ Utwórz w Qase</button>';
      html += '</div></div>';
    }
  });
  container.innerHTML = html || '<div style="font-size:11px;color:var(--green)">✓ Wszystkie projekty zmapowane</div>';
}

export function removeMappingFor(twId) {
  delete state.mappings[twId];
  ls('qa_mappings', JSON.stringify(state.mappings));
  githubSaveMappings(state.mappings);
  var container = document.getElementById('mapping-container');
  if (container) renderMappingUI(container);
  toast('Usunięto mapowanie', 'info');
}

export function handleCreateQase(btn) {
  var twId = parseInt(btn.getAttribute('data-twid'));
  var twName = btn.getAttribute('data-twname');
  createQaseProject(twId, twName);
}

export async function createQaseProject(twId, twName) {
  var cleanBase = twName.replace(/^\[.*?\]\s*/, '').trim() || twName;
  var cleaned = cleanBase.replace(/[^A-Za-z0-9\s]/g, ' ').trim();
  var words = cleaned.split(/\s+/).filter(function(w) { return w.length > 0; });
  var code = '';
  if (words.length >= 2) {
    code = words.slice(0, 5).map(function(w) { return w[0].toUpperCase(); }).join('');
  } else if (words.length === 1) {
    code = words[0].substring(0, 8).toUpperCase();
  }
  code = code.replace(/^[^A-Z]+/, '').replace(/[^A-Z0-9]/g, '').substring(0, 10);
  if (code.length < 2) code = ('QA' + String(twId)).substring(0, 8);

  var el = document.getElementById('map-select-' + twId);
  if (el) el.innerHTML = '<span style="font-size:11px;color:var(--orange)">⟳ Sprawdzanie...</span>';

  try {
    var existingProjects = [];
    try {
      var checkData = await qaseGet('/project?limit=100');
      existingProjects = (checkData.result && checkData.result.entities) ? checkData.result.entities : [];
    } catch(e) {}

    var existing = existingProjects.find(function(p) {
      return p.title.toLowerCase() === twName.toLowerCase() || p.title.toLowerCase() === cleanBase.toLowerCase();
    });

    var finalCode, finalTitle;
    if (existing) {
      finalCode = existing.code;
      finalTitle = existing.title;
      toast('Projekt już istnieje w Qase (' + finalCode + ') — zmapowano', 'info');
    } else {
      var usedCodes = new Set(existingProjects.map(function(p) { return p.code; }));
      var baseCode = code;
      var attempt = 0;
      while (usedCodes.has(code) && attempt < 10) {
        attempt++;
        code = (baseCode + attempt).substring(0, 10);
      }

      if (el) el.innerHTML = '<span style="font-size:11px;color:var(--orange)">⟳ Tworzenie...</span>';
      var res = await qasePost('/project', {
        title: twName,
        code: code,
        description: 'Projekt z Teamwork (ID: ' + twId + ')',
        access: 'all'
      });
      finalCode = res.result.code;
      finalTitle = res.result.title;
      toast('✓ Utworzono projekt Qase: ' + finalTitle + ' (' + finalCode + ')', 'success');
    }

    state.mappings[twId] = finalCode;
    ls('qa_mappings', JSON.stringify(state.mappings));
    githubSaveMappings(state.mappings).then(function(ok) {
      if (ok) toast('✓ Mapowanie zsynchronizowane z GitHub', 'success');
    });

    var container = document.getElementById('mapping-container');
    if (container) renderMappingUI(container);

    try {
      var data = await qaseGet('/project?limit=50');
      state.qaseProjects = (data.result && data.result.entities) ? data.result.entities : [];
    } catch(e) {}

  } catch(e) {
    if (el) el.innerHTML = '<span style="font-size:11px;color:var(--red)">✗ ' + e.message + '</span>';
    toast('Błąd Qase: ' + e.message, 'error');
  }
}
