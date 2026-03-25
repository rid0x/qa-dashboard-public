import { state, cfg } from './config.js';

const singleGroups = new Set(['modal-env', 'modal-lang', 'modal-severity', 'cfg-lang', 'cfg-env']);

document.addEventListener('click', e => {
  const pill = e.target.closest('.pill[data-group]');
  if (!pill) return;
  const group = pill.dataset.group;
  const val = pill.dataset.val;

  if (singleGroups.has(group)) {
    document.querySelectorAll(`.pill[data-group="${group}"]`).forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    if (group === 'modal-env') state.modalEnv = new Set([val]);
    if (group === 'modal-lang') state.modalLang = new Set([val]);
    if (group === 'modal-severity') state.modalSeverity = new Set([val]);
    if (group === 'cfg-lang') cfg.lang = val;
    if (group === 'cfg-env') cfg.env = val;
  } else {
    const setMap = { 'modal-desktop': 'modalDesktop', 'modal-mobile': 'modalMobile' };
    const sKey = setMap[group];
    if (!sKey) return;
    if (state[sKey].has(val)) { state[sKey].delete(val); pill.classList.remove('active'); }
    else { state[sKey].add(val); pill.classList.add('active'); }
  }
});
