import { state, cfg } from '../config.js';
import { twGet } from '../api/teamwork.js';
import { showView } from '../navigation.js';
import { ls } from '../storage.js';
import { esc, updateBadge, loadTwUser } from '../utils.js';
import { loadTasklists } from './tasks.js';

const PROJECT_PERSONS = [
  { key: 'lukasz',     label: 'Łukasz' },
  { key: 'bartlomiej', label: 'Bartłomiej' },
];

let _projectFilter = null;

function _getProjectAssignees() {
  try { return JSON.parse(localStorage.getItem('qa_project_assignees') || '{}'); } catch(e) { return {}; }
}

export function setProjectAssignee(projectId, personKey) {
  const a = _getProjectAssignees();
  if (personKey) a[String(projectId)] = personKey;
  else delete a[String(projectId)];
  localStorage.setItem('qa_project_assignees', JSON.stringify(a));
}

export function setProjectFilter(filter) {
  _projectFilter = filter || null;
  renderProjects();
}

export async function loadProjects() {
  const grid = document.getElementById('projects-grid');
  grid.innerHTML = '<div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div>';
  try {
    const data = await twGet('/projects.json');
    state.projects = data.projects || [];
    renderProjects();
    updateBadge('tw-badge', true, 'TW');
    loadTwUser();
  } catch(e) {
    grid.innerHTML = `<div class="empty"><div class="empty-icon">⚠</div><div class="empty-text">Błąd ładowania projektów</div><div class="empty-sub">${e.message} — sprawdź klucz API i domenę w ustawieniach</div></div>`;
    updateBadge('tw-badge', false, 'TW');
  }
}

const SHORT_NAMES = {
  // Map project domain to display name, e.g.:
  // 'demo-shop.example.com': 'Demo Shop',
};

function _renderCard(p) {
  const qaseCode = state.mappings[p.id] || null;
  const bugsCount = state.bugs.filter(b => b.twProjectId == p.id).length;
  const shortName = SHORT_NAMES[p.name.toLowerCase()] || p.name.replace(/\.(pl|com|de|net|org).*$/, '').replace(/[-_.]/g, ' ').trim();
  const assignees = _getProjectAssignees();
  const assigneeKey = assignees[String(p.id)] || '';
  const personOpts = '<option value="">—</option>' + PROJECT_PERSONS.map(p => `<option value="${p.key}"${assigneeKey === p.key ? ' selected' : ''}>${p.label}</option>`).join('');
  const personIcon = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>`;
  return `<div class="card" onclick="openProject(${p.id}, '${esc(p.name)}')">
    <div class="card-border-spin"></div>
    <div class="card-flip-content">
      <div class="card-face-back">
        <div class="card-face-back-inner">
          <div class="card-back-name">${shortName}</div>
        </div>
      </div>
      <div class="card-face-front">
        <div class="card-circles">
          <div class="card-circle"></div>
          <div class="card-circle card-circle--bottom"></div>
          <div class="card-circle card-circle--right"></div>
        </div>
        <div class="card-front-content">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:4px">
            <small class="card-front-badge">${shortName}</small>
            <div class="mon-person-btn" title="Przypisz osobę" onclick="event.stopPropagation()" style="position:relative;z-index:2;flex-shrink:0">
              ${personIcon}
              <select class="mon-assignee-overlay" onchange="event.stopPropagation();setProjectAssignee(${p.id},this.value)">${personOpts}</select>
            </div>
          </div>
          <div class="card-front-desc">
            <div class="card-front-domain">${esc(p.name)}</div>
            <div class="card-front-chips">
              <span class="card-chip card-chip--tw-id">TW #${p.id}</span>
              ${qaseCode
                ? `<a class="card-chip card-chip--qase-ok" href="https://app.qase.io/project/${qaseCode}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Connected</a>`
                : '<span class="card-chip card-chip--warn">Not connected</span>'}
              ${bugsCount > 0 ? `<span class="card-chip card-chip--red">${bugsCount}</span>` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function _sortAlpha(projects) {
  return [...projects].sort((a, b) => {
    const na = SHORT_NAMES[a.name.toLowerCase()] || a.name;
    const nb = SHORT_NAMES[b.name.toLowerCase()] || b.name;
    return na.localeCompare(nb, 'pl');
  });
}

export function renderProjects() {
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }
  const grid = document.getElementById('projects-grid');
  if (!state.projects.length) {
    grid.innerHTML = '<div class="empty"><div class="empty-icon">📁</div><div class="empty-text">Brak projektów</div></div>';
    return;
  }

  // Filter pills
  const filters = [
    { key: null,           label: 'Wszyscy' },
    { key: 'lukasz',       label: 'Łukasz' },
    { key: 'bartlomiej',   label: 'Bartłomiej' },
    { key: 'unassigned',   label: 'Nieprzypisane' },
  ];
  const pillsHtml = '<div class="mon-filters" style="grid-column:1/-1;margin-bottom:4px">'
    + filters.map(f => {
        const active = _projectFilter === f.key;
        const arg = f.key === null ? 'null' : `'${f.key}'`;
        return `<button class="mon-filter-pill${active ? ' active' : ''}" onclick="setProjectFilter(${arg})">${f.label}</button>`;
      }).join('')
    + '</div>';

  // Apply filter
  const assignees = _getProjectAssignees();
  const _applyFilter = projects => {
    if (!_projectFilter) return projects;
    if (_projectFilter === 'unassigned') return projects.filter(p => !assignees[String(p.id)]);
    return projects.filter(p => assignees[String(p.id)] === _projectFilter);
  };

  const internal = _applyFilter(_sortAlpha(state.projects.filter(p => p.name.startsWith('[AC]'))));
  const moduly   = _applyFilter(_sortAlpha(state.projects.filter(p => p.name.startsWith('[Moduł]') || p.name.startsWith('[Modul]'))));
  const external = _applyFilter(_sortAlpha(state.projects.filter(p => !p.name.startsWith('[AC]') && !p.name.startsWith('[Moduł]') && !p.name.startsWith('[Modul]'))));

  let html = pillsHtml;
  if (external.length) {
    html += '<div class="section-title" style="grid-column:1/-1;margin-top:4px">Projekty zewnętrzne</div>';
    html += external.map(_renderCard).join('');
  }
  if (moduly.length) {
    html += '<div class="section-title" style="grid-column:1/-1;margin-top:20px">Moduły</div>';
    html += moduly.map(_renderCard).join('');
  }
  if (internal.length) {
    html += '<div class="section-title" style="grid-column:1/-1;margin-top:20px">Projekty wewnętrzne</div>';
    html += internal.map(_renderCard).join('');
  }
  if (!external.length && !moduly.length && !internal.length) {
    html += '<div class="empty" style="grid-column:1/-1"><div class="empty-icon">🔍</div><div class="empty-text">Brak projektów dla wybranego filtra</div></div>';
  }
  grid.innerHTML = html;
}

export async function openProject(id, name) {
  state.currentProject = { id, name };
  document.getElementById('tasks-project-title').textContent = name;
  document.getElementById('tasks-project-sub').textContent = `Projekt ID: ${id} · Wybierz zadanie aby rozpocząć sesję testową`;
  document.getElementById('sidebar-project-info').textContent = name;
  showView('tasks');
  await loadTasklists(id);
}
