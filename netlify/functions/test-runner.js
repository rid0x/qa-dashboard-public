// Netlify Function: test-runner.js
// Runs Playwright tests locally and returns results as JSON.
// Works only with `npx netlify dev` — not on hosted Netlify.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json',
};

exports.handler = async function(event) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: CORS, body: '' };

  // GET — either check run status or scan project for available tests
  if (event.httpMethod === 'GET') {
    const params = event.queryStringParameters || {};

    // ?action=scan&project=xxx&testsPath=xxx — scan spec files for tags
    if (params.action === 'scan') {
      const { project, testsPath } = params;
      if (!project || !testsPath) {
        return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'Missing project or testsPath' }) };
      }
      const testsDir = path.join(testsPath, 'projects', project, 'tests');
      if (!fs.existsSync(testsDir)) {
        return { statusCode: 200, headers: CORS, body: JSON.stringify({ tags: [] }) };
      }
      const KNOWN_TAGS = ['@smoke', '@e2e', '@auth', '@checkout', '@catalog', '@cart'];
      const foundTags = new Set();
      function scanDir(dir) {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch(e) { return; }
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) { scanDir(full); continue; }
          if (!entry.name.endsWith('.spec.ts') && !entry.name.endsWith('.spec.js')) continue;
          let content;
          try { content = fs.readFileSync(full, 'utf8'); } catch(e) { continue; }
          for (const tag of KNOWN_TAGS) {
            if (content.includes(tag)) foundTags.add(tag);
          }
          // also detect from directory name
          const parts = full.split(path.sep);
          for (const part of parts) {
            for (const tag of KNOWN_TAGS) {
              if (part.toLowerCase() === tag.slice(1)) foundTags.add(tag);
            }
          }
        }
      }
      scanDir(testsDir);
      return { statusCode: 200, headers: CORS, body: JSON.stringify({ tags: Array.from(foundTags) }) };
    }

    // ?runId=xxx — check run status
    const { runId } = params;
    if (!runId) return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'Missing runId' }) };
    const statusFile = path.join(os.tmpdir(), `qa-run-${runId}.json`);
    if (!fs.existsSync(statusFile)) {
      return { statusCode: 404, headers: CORS, body: JSON.stringify({ status: 'unknown', error: 'Run not found' }) };
    }
    try {
      const data = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
      return { statusCode: 200, headers: CORS, body: JSON.stringify(data) };
    } catch(e) {
      return { statusCode: 500, headers: CORS, body: JSON.stringify({ error: e.message }) };
    }
  }

  // POST — start a new test run
  if (event.httpMethod === 'POST') {
    let body;
    try { body = JSON.parse(event.body || '{}'); } catch(e) { body = {}; }
    const { project, grep, testsPath } = body;

    if (!project) return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'Missing project' }) };
    if (!testsPath) return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: 'Ustaw ścieżkę do qa-tests w Ustawieniach' }) };

    const projectDir = path.join(testsPath, 'projects', project);
    if (!fs.existsSync(projectDir)) {
      return { statusCode: 400, headers: CORS, body: JSON.stringify({ error: `Folder nie istnieje: ${projectDir}` }) };
    }

    const runId = Date.now().toString();
    const statusFile = path.join(os.tmpdir(), `qa-run-${runId}.json`);
    const outputFile = path.join(os.tmpdir(), `qa-out-${runId}.json`);

    // Write initial status
    fs.writeFileSync(statusFile, JSON.stringify({
      status: 'running', project, grep: grep || null, startedAt: Date.now(),
    }));

    const args = ['playwright', 'test', `--reporter=json:${outputFile}`];
    if (grep) args.push('--grep', grep);

    const proc = spawn('npx', args, {
      cwd: projectDir,
      shell: true,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', (code) => {
      try {
        const results = fs.existsSync(outputFile)
          ? JSON.parse(fs.readFileSync(outputFile, 'utf8'))
          : null;
        fs.writeFileSync(statusFile, JSON.stringify({
          status: code === 0 ? 'passed' : 'failed',
          project, grep: grep || null,
          results,
          exitCode: code,
          finishedAt: Date.now(),
        }));
        if (fs.existsSync(outputFile)) fs.unlinkSync(outputFile);
      } catch(e) {
        fs.writeFileSync(statusFile, JSON.stringify({
          status: 'error',
          project, grep: grep || null,
          error: stderr.slice(-2000) || e.message,
          finishedAt: Date.now(),
        }));
      }
    });

    proc.unref();

    return { statusCode: 200, headers: CORS, body: JSON.stringify({ runId }) };
  }

  return { statusCode: 405, headers: CORS, body: JSON.stringify({ error: 'Method not allowed' }) };
};
