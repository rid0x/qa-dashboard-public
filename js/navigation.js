import { state } from './config.js';
import { loadAllBugsFromQase } from './views/bugs.js';
import { loadSettingsUI } from './views/settings.js';
import { loadMyTasks } from './views/mytasks.js';
import { loadTimeEntries } from './views/time.js';
import { loadMonitoring } from './views/monitoring.js';
import { loadAutotests } from './views/autotests.js';
import { loadSecurityPatches } from './views/securitypatches.js';
var _RESTORABLE_VIEWS = ['projects','tasks','mytasks','all-bugs','time','monitoring','autotests','securitypatches','estimator','tcgenerator','bugreport','korektor','linkedin','weeklyreport','settings','notelist','notifications'];

export function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.sidebar-item').forEach(i => i.classList.remove('active'));
  const vEl = document.getElementById(`view-${name}`);
  if (vEl) vEl.classList.add('active');
  state.currentView = name;
  const navEl = document.getElementById(`nav-${name}`);
  if (navEl) navEl.classList.add('active');
  if (_RESTORABLE_VIEWS.indexOf(name) !== -1) localStorage.setItem('qa_last_view', name);
  if (name === 'all-bugs') loadAllBugsFromQase();
  if (name === 'settings') loadSettingsUI();
  if (name === 'mytasks') loadMyTasks();
  if (name === 'time') loadTimeEntries();
  if (name === 'monitoring') loadMonitoring();
  if (name === 'autotests') loadAutotests();
  if (name === 'securitypatches') loadSecurityPatches();
  updateBreadcrumb();
}

export function updateBreadcrumb() {
  const bc = document.getElementById('breadcrumb');
  let html = `<span onclick="showView('projects')">Projekty</span>`;
  if (state.currentView === 'tasks' && state.currentProject) {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">${state.currentProject.name}</span>`;
  } else if (state.currentView === 'session' && state.currentTask) {
    const backView = state.sessionFrom === 'mytasks' ? 'mytasks' : 'tasks';
    html += `<span style="color:var(--text-dim)"> / </span><span onclick="showView('${backView}')">${state.currentProject?.name}</span>`;
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">${state.currentTask.content}</span>`;
  } else if (state.currentView === 'settings') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Ustawienia</span>`;
  } else if (state.currentView === 'all-bugs') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Wszystkie bugi</span>`;
  } else if (state.currentView === 'mytasks') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Moje zadania</span>`;
  } else if (state.currentView === 'estimator') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Estymator WH</span>`;
  } else if (state.currentView === 'tcgenerator') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">TC Generator</span>`;
  } else if (state.currentView === 'bugreport') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Bug Report Generator</span>`;
  } else if (state.currentView === 'korektor') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Korektor</span>`;
  } else if (state.currentView === 'linkedin') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">LinkedIn</span>`;
  } else if (state.currentView === 'time') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Czas</span>`;
  } else if (state.currentView === 'weeklyreport') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Raport tygodniowy</span>`;
  } else if (state.currentView === 'monitoring') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Monitoring</span>`;
  } else if (state.currentView === 'autotests') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Testy automatyczne</span>`;
  } else if (state.currentView === 'securitypatches') {
    html += `<span style="color:var(--text-dim)"> / </span><span class="active">Security Patches</span>`;
  }
  bc.innerHTML = html;
}

export function backFromSession() {
  showView(state.sessionFrom === 'mytasks' ? 'mytasks' : 'tasks');
}
