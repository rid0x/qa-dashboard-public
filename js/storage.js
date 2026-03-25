import { cfg, state } from './config.js';
import { updateBugCount } from './utils.js';

export function ls(k, v) {
  if (v !== undefined) { try { localStorage.setItem(k, v); } catch(e){} return v; }
  try { return localStorage.getItem(k); } catch(e) { return null; }
}

export function loadStorage() {
  cfg.tw_key = ls('qa_tw_key') || '';
  cfg.tw_domain = (ls('qa_tw_domain') || 'https://your-domain.teamwork.com').replace(/\/$/, '');
  cfg.tw_bot_key = ls('qa_tw_bot_key') || '';
  cfg.qase_key = ls('qa_qase_key') || '';
  cfg.anthropic_key = ls('qa_anthropic_key') || '';
  cfg.lang = ls('qa_cfg_lang') || 'PL';
  cfg.env = ls('qa_cfg_env') || 'PROD';
  cfg.github_token = ls('qa_github_token') || cfg.github_token || '';
  cfg.github_repo = ls('qa_github_repo') || cfg.github_repo || '';
  cfg.tests_path = ls('qa_tests_path') || '';
  try { state.mappings = JSON.parse(ls('qa_mappings') || '{}'); } catch(e) { state.mappings = {}; }
  try { state.bugs = JSON.parse(ls('qa_bugs') || '[]'); } catch(e) { state.bugs = []; }
  try { state.testRunHistory = JSON.parse(ls('qa_test_runs') || '[]'); } catch(e) { state.testRunHistory = []; }
  try { state.currentSessionTCs = JSON.parse(ls('qa_session_tcs') || 'null'); } catch(e) { state.currentSessionTCs = null; }
}

export function saveSessionTCs() {
  ls('qa_session_tcs', JSON.stringify(state.currentSessionTCs));
}

export function saveBugs() {
  ls('qa_bugs', JSON.stringify(state.bugs));
  updateBugCount();
}

export function saveTestRuns() {
  ls('qa_test_runs', JSON.stringify(state.testRunHistory));
}
