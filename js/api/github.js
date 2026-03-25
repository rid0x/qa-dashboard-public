import { cfg, state } from '../config.js';
import { ls } from '../storage.js';

export async function githubGetMappings() {
  var token = cfg.github_token;
  var repo  = cfg.github_repo;
  var file  = cfg.github_file;
  if (!token || !repo) return null;
  try {
    var res = await fetch('https://api.github.com/repos/' + repo + '/contents/' + file, {
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json' }
    });
    if (res.status === 404) return { mappings: {}, sha: null };
    if (!res.ok) return null;
    var data = await res.json();
    var decoded = JSON.parse(atob(data.content.replace(/\n/g, '')));
    decoded._sha = data.sha;
    return decoded;
  } catch(e) { console.warn('GitHub get failed:', e.message); return null; }
}

export async function githubSaveMappings(mappings) {
  var token = cfg.github_token;
  var repo  = cfg.github_repo;
  var file  = cfg.github_file;
  if (!token || !repo) return false;
  try {
    var shaRes = await fetch('https://api.github.com/repos/' + repo + '/contents/' + file, {
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json' }
    });
    var sha = null;
    if (shaRes.ok) { var d = await shaRes.json(); sha = d.sha; }
    var body = { message: 'update mappings', content: btoa(JSON.stringify({ mappings: mappings }, null, 2)) };
    if (sha) body.sha = sha;
    var res = await fetch('https://api.github.com/repos/' + repo + '/contents/' + file, {
      method: 'PUT',
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.ok;
  } catch(e) { console.warn('GitHub save failed:', e.message); return false; }
}

export async function githubGetEnvLinks() {
  var token = cfg.github_token;
  var repo  = cfg.github_repo;
  if (!token || !repo) return null;
  try {
    var res = await fetch('https://api.github.com/repos/' + repo + '/contents/envlinks.json', {
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json' }
    });
    if (res.status === 404) return {};
    if (!res.ok) return null;
    var data = await res.json();
    return JSON.parse(atob(data.content.replace(/\n/g, '')));
  } catch(e) { console.warn('GitHub get envlinks failed:', e.message); return null; }
}

export async function githubSaveEnvLinks(envLinks) {
  var token = cfg.github_token;
  var repo  = cfg.github_repo;
  if (!token || !repo) return false;
  try {
    var shaRes = await fetch('https://api.github.com/repos/' + repo + '/contents/envlinks.json', {
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json' }
    });
    var sha = null;
    if (shaRes.ok) { var d = await shaRes.json(); sha = d.sha; }
    var body = { message: 'update envlinks', content: btoa(unescape(encodeURIComponent(JSON.stringify(envLinks, null, 2)))) };
    if (sha) body.sha = sha;
    var res = await fetch('https://api.github.com/repos/' + repo + '/contents/envlinks.json', {
      method: 'PUT',
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.ok;
  } catch(e) { console.warn('GitHub save envlinks failed:', e.message); return false; }
}

export async function syncEnvLinksFromGitHub() {
  var data = await githubGetEnvLinks();
  if (data) { state.envLinks = data; return true; }
  return false;
}

export async function githubGetSecurityPatches() {
  var token = cfg.github_token;
  var repo  = cfg.github_repo;
  if (!token || !repo) return null;
  try {
    var res = await fetch('https://api.github.com/repos/' + repo + '/contents/securitypatches.json', {
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json' }
    });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    var data = await res.json();
    return JSON.parse(decodeURIComponent(escape(atob(data.content.replace(/\n/g, '')))));
  } catch(e) { console.warn('GitHub get securitypatches failed:', e.message); return null; }
}

export async function githubSaveSecurityPatches(data) {
  var token = cfg.github_token;
  var repo  = cfg.github_repo;
  if (!token || !repo) return false;
  try {
    var shaRes = await fetch('https://api.github.com/repos/' + repo + '/contents/securitypatches.json', {
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json' }
    });
    var sha = null;
    if (shaRes.ok) { var d = await shaRes.json(); sha = d.sha; }
    var body = { message: 'update securitypatches', content: btoa(unescape(encodeURIComponent(JSON.stringify(data, null, 2)))) };
    if (sha) body.sha = sha;
    var res = await fetch('https://api.github.com/repos/' + repo + '/contents/securitypatches.json', {
      method: 'PUT',
      headers: { 'Authorization': 'token ' + token, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.ok;
  } catch(e) { console.warn('GitHub save securitypatches failed:', e.message); return false; }
}

export async function syncMappingsFromGitHub() {
  var indicator = document.getElementById('gh-sync-status');
  if (indicator) { indicator.className = 'topbar-badge'; indicator.textContent = '⟳ GitHub'; }
  var data = await githubGetMappings();
  if (data && data.mappings) {
    state.mappings = data.mappings;
    ls('qa_mappings', JSON.stringify(state.mappings));
    if (indicator) { indicator.className = 'topbar-badge connected'; indicator.textContent = '✓ GitHub'; }
    return true;
  }
  if (indicator) { indicator.className = 'topbar-badge'; indicator.textContent = '— GitHub'; }
  return false;
}
