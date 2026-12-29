import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { CODING_MODELS, LIVE_MODELS, SPECIALIZED_MODELS } from './lib/models.mjs';
import { KeyVault } from './lib/keyVault.mjs';
import {
  sanitizeProjectName,
  resolveSafePath,
  listDirTree,
  verifyProjectDirectory,
  createZipFromDir,
  listWorkspaceProjects,
} from './lib/agentTools.mjs';
import { runAutonomousAgent } from './lib/agentOrchestrator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(process.env.BANGLA_AGENT_DATA_DIR || path.join(__dirname, '.data'));
const WORKSPACE_DIR = path.join(process.env.BANGLA_AGENT_WORKSPACE || path.join(__dirname, 'agent-workspace'));
const EXPORTS_DIR = path.join(DATA_DIR, 'exports');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(WORKSPACE_DIR, { recursive: true });
fs.mkdirSync(EXPORTS_DIR, { recursive: true });

// Lightweight .env loader
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const vault = new KeyVault(DATA_DIR, process.env.GEMINI_API_KEY || '');

const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm',
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res, baseDir, relPath, reqMethod = 'GET') {
  let target;
  try {
    target = resolveSafePath(baseDir, relPath);
  } catch {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(target, (err, stats) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    if (stats.isDirectory()) {
      const idx = path.join(target, 'index.html');
      if (fs.existsSync(idx)) {
        return serveStaticFile(res, baseDir, path.relative(baseDir, idx), reqMethod);
      }
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=600',
    });
    if (reqMethod === 'HEAD') return res.end();
    fs.createReadStream(target).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const urlPath = parsedUrl.pathname;

  try {
    // Health & Config
    if (urlPath === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, platform: process.platform, node: process.version });
    }

    if (urlPath === '/api/models' && req.method === 'GET') {
      return sendJson(res, 200, {
        coding: CODING_MODELS,
        live: LIVE_MODELS,
        specialized: SPECIALIZED_MODELS,
      });
    }

    if (urlPath === '/api/config' && req.method === 'GET') {
      const vs = vault.getPublicState();
      return sendJson(res, 200, {
        serverKeyConfigured: vs.configuredCount > 0,
        configuredKeyCount: vs.configuredCount,
        defaultModel: vs.preferredLiveModel,
        defaultCodingModel: vs.preferredCodingModel,
        defaultVoice: vs.voice,
        workspaceDir: WORKSPACE_DIR,
        platform: process.platform,
      });
    }

    // 10-Key Vault CRUD
    if (urlPath === '/api/vault' && req.method === 'GET') {
      return sendJson(res, 200, vault.getPublicState());
    }

    if (urlPath === '/api/vault' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const updated = vault.update(body);
      return sendJson(res, 200, updated);
    }

    if (urlPath === '/api/vault/test' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const slot = Number(body.slot);
      const candidateKey =
        typeof body.value === 'string' && body.value.trim() && !body.value.includes('••')
          ? { index: slot - 1, slot, key: body.value.trim() }
          : vault.getKeyBySlot(slot);
      if (!candidateKey?.key) {
        return sendJson(res, 400, { ok: false, error: 'এই স্লটে কোনো API Key নেই।' });
      }
      const testModel = body.model || 'gemini-3.5-flash-lite';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(testModel)}:generateContent?key=${encodeURIComponent(candidateKey.key)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
          generationConfig: { maxOutputTokens: 8 },
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.ok) {
        if (candidateKey.index >= 0) vault.markKeySuccess(candidateKey.index);
        return sendJson(res, 200, { ok: true, slot, model: testModel, message: `Key #${slot} সচল ও সঠিক ✓` });
      }
      const errMsg = json?.error?.message || `HTTP ${resp.status}`;
      if (candidateKey.index >= 0) vault.markKeyFailure(candidateKey.index, resp.status, errMsg);
      return sendJson(res, 200, { ok: false, slot, error: errMsg });
    }

    // Autonomous Coding Agent SSE Stream
    if (urlPath === '/api/agent/run' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const prompt = String(body.prompt || '').trim();
      if (!prompt) {
        return sendJson(res, 400, { ok: false, error: 'নির্দেশনা খালি রাখা যাবে না।' });
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      const emit = (payload) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
      };

      try {
        await runAutonomousAgent({
          prompt,
          history: Array.isArray(body.history) ? body.history : [],
          preferredModel: body.preferredModel || undefined,
          vault,
          workspaceDir: WORKSPACE_DIR,
          exportsDir: EXPORTS_DIR,
          emit,
        });
      } catch (err) {
        emit({ type: 'error', error: err.message || 'এজেন্ট চালাতে সমস্যা হয়েছে।' });
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    // PC Build & Download Center
    if (urlPath === '/api/workspace/projects' && req.method === 'GET') {
      return sendJson(res, 200, {
        workspaceDir: WORKSPACE_DIR,
        projects: listWorkspaceProjects(WORKSPACE_DIR, EXPORTS_DIR),
      });
    }

    if (urlPath === '/api/workspace/files' && req.method === 'GET') {
      const project = sanitizeProjectName(parsedUrl.searchParams.get('project'));
      const projDir = resolveSafePath(WORKSPACE_DIR, project);
      return sendJson(res, 200, {
        project,
        files: listDirTree(projDir, '.', 5),
      });
    }

    if (urlPath === '/api/workspace/verify' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = sanitizeProjectName(body.project);
      const projDir = resolveSafePath(WORKSPACE_DIR, project);
      const report = await verifyProjectDirectory(projDir);
      return sendJson(res, 200, { project, ...report });
    }

    if (urlPath === '/api/workspace/package' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const project = sanitizeProjectName(body.project);
      const projDir = resolveSafePath(WORKSPACE_DIR, project);
      if (!fs.existsSync(projDir)) {
        return sendJson(res, 404, { ok: false, error: 'প্রোজেক্ট পাওয়া যায়নি।' });
      }
      const zipPath = path.join(EXPORTS_DIR, `${project}.zip`);
      const { sizeBytes } = await createZipFromDir(projDir, zipPath);
      return sendJson(res, 200, {
        ok: true,
        project,
        sizeBytes,
        downloadUrl: `/api/workspace/download?project=${encodeURIComponent(project)}`,
      });
    }

    if (urlPath === '/api/workspace/download' && req.method === 'GET') {
      const project = sanitizeProjectName(parsedUrl.searchParams.get('project'));
      const projDir = resolveSafePath(WORKSPACE_DIR, project);
      if (!fs.existsSync(projDir)) {
        return sendJson(res, 404, { ok: false, error: 'প্রোজেক্ট পাওয়া যায়নি।' });
      }
      const zipPath = path.join(EXPORTS_DIR, `${project}.zip`);
      if (!fs.existsSync(zipPath)) {
        await createZipFromDir(projDir, zipPath);
      }
      const stat = fs.statSync(zipPath);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${project}.zip"`,
        'Content-Length': stat.size,
      });
      fs.createReadStream(zipPath).pipe(res);
      return;
    }

    // Download THIS entire app (Bangla Live Studio + Windows Electron config) as ZIP
    if (urlPath === '/api/self-download' && req.method === 'GET') {
      const outZip = path.join(EXPORTS_DIR, 'bangla-live-studio-windows.zip');
      await createZipFromDir(__dirname, outZip, [
        'node_modules',
        '.git',
        '.data',
        'agent-workspace',
        'dist',
        '__pycache__',
        '.env',
      ]);
      const stat = fs.statSync(outZip);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="bangla-live-studio-windows.zip"',
        'Content-Length': stat.size,
      });
      fs.createReadStream(outZip).pipe(res);
      return;
    }

    // Live Preview of Agent-built web apps on this PC
    if (urlPath.startsWith('/workspace-preview/')) {
      const rest = decodeURIComponent(urlPath.slice('/workspace-preview/'.length));
      if (!rest) return sendJson(res, 404, { error: 'Not found' });
      return serveStaticFile(res, WORKSPACE_DIR, rest, req.method);
    }

    // Static app assets
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end('Method Not Allowed');
      return;
    }
    const decoded = decodeURIComponent(urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
    return serveStaticFile(res, PUBLIC_DIR, decoded, req.method);
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: err.message || 'Internal Server Error' });
    }
  }
});

// ---- LIVE VOICE WEBSOCKET PROXY WITH 10-KEY & MULTI-MODEL AUTO-FAILOVER ----
const wss = new WebSocketServer({ server, path: '/ws/live' });

wss.on('connection', (clientWs, req) => {
  const urlObj = new URL(req.url || '/ws/live', 'http://localhost');
  const requestedModel = urlObj.searchParams.get('model') || '';

  const keys = vault.getActiveKeys();
  if (keys.length === 0) {
    clientWs.send(
      JSON.stringify({
        error: {
          message: 'কোনো Gemini API Key সেট করা নেই। Settings → ১০-কী ভল্টে অন্তত ১টি Key যোগ করুন।',
        },
      })
    );
    clientWs.close(1008, 'No API key');
    return;
  }

  const models = vault.getLiveModelChain(requestedModel);
  const attempts = [];
  for (const m of models) {
    for (const k of keys) {
      attempts.push({ model: m, keyInfo: k });
    }
  }

  let currentAttemptIdx = 0;
  let upstreamWs = null;
  let setupPayloadText = null;
  let setupCompleted = false;
  let clientClosed = false;
  const pendingClientFrames = [];

  const sendClient = (data) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(data);
    }
  };

  function connectNextAttempt() {
    if (clientClosed) return;
    if (currentAttemptIdx >= attempts.length) {
      sendClient(
        JSON.stringify({
          error: { message: 'সব Live মডেল ও API Key চেষ্টা করেও কানেক্ট করা যায়নি।' },
        })
      );
      clientWs.close(1011, 'All failover attempts exhausted');
      return;
    }

    const { model, keyInfo } = attempts[currentAttemptIdx++];
    const upstreamUrl = `${GEMINI_LIVE_WS_BASE}?key=${encodeURIComponent(keyInfo.key)}`;
    const ws = new WebSocket(upstreamUrl);
    upstreamWs = ws;
    let failedBeforeSetup = false;

    sendClient(
      JSON.stringify({
        _proxyInfo: {
          type: 'connecting',
          model,
          keySlot: keyInfo.slot,
        },
      })
    );

    ws.on('open', () => {
      if (clientClosed) {
        ws.close(1000);
        return;
      }
      if (setupPayloadText) {
        try {
          const parsed = JSON.parse(setupPayloadText);
          if (parsed.setup) {
            parsed.setup.model = `models/${model}`;
          }
          ws.send(JSON.stringify(parsed));
        } catch {
          ws.send(setupPayloadText);
        }
      }
      while (pendingClientFrames.length > 0 && setupCompleted) {
        ws.send(pendingClientFrames.shift());
      }
    });

    ws.on('message', (data, isBinary) => {
      const text = isBinary ? data : data.toString('utf8');
      if (!setupCompleted && !isBinary) {
        try {
          const parsed = JSON.parse(text);
          if (parsed.setupComplete) {
            setupCompleted = true;
            vault.markKeySuccess(keyInfo.index);
            sendClient(
              JSON.stringify({
                _proxyInfo: { type: 'connected', model, keySlot: keyInfo.slot },
              })
            );
            while (pendingClientFrames.length > 0) {
              ws.send(pendingClientFrames.shift());
            }
          }
        } catch {}
      }
      sendClient(text);
    });

    ws.on('error', (err) => {
      if (!setupCompleted) {
        failedBeforeSetup = true;
        vault.markKeyFailure(keyInfo.index, 0, err.message);
      }
    });

    ws.on('close', (code, reasonBuf) => {
      const reason = reasonBuf ? reasonBuf.toString('utf8') : '';
      if (!setupCompleted && !clientClosed) {
        failedBeforeSetup = true;
        const lower = reason.toLowerCase();
        if (lower.includes('not found') || lower.includes('not supported') || code === 1007) {
          vault.markModelUnavailable(model);
        } else {
          vault.markKeyFailure(keyInfo.index, code, reason || `WS closed ${code}`);
        }
        sendClient(
          JSON.stringify({
            _proxyInfo: {
              type: 'failover',
              failedModel: model,
              failedSlot: keyInfo.slot,
              reason: reason || `কোড ${code}`,
            },
          })
        );
        connectNextAttempt();
        return;
      }

      if (!failedBeforeSetup && clientWs.readyState === WebSocket.OPEN) {
        const safeCode = code >= 1000 && code <= 4999 && code !== 1005 && code !== 1006 ? code : 1000;
        clientWs.close(safeCode, reason.slice(0, 120) || 'Closed');
      }
    });
  }

  clientWs.on('message', (data, isBinary) => {
    const payload = isBinary ? data : data.toString('utf8');
    if (!setupPayloadText && !isBinary) {
      try {
        const parsed = JSON.parse(payload);
        if (parsed.setup) {
          setupPayloadText = payload;
          connectNextAttempt();
          return;
        }
      } catch {}
    }

    if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN && setupCompleted) {
      upstreamWs.send(payload);
    } else if (pendingClientFrames.length < 40) {
      pendingClientFrames.push(payload);
    }
  });

  clientWs.on('close', () => {
    clientClosed = true;
    if (upstreamWs && (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING)) {
      upstreamWs.close(1000, 'Client disconnected');
    }
  });
});

server.listen(PORT, HOST, () => {
  const vs = vault.getPublicState();
  console.log(`Bangla Live Studio running at http://${HOST}:${PORT}`);
  console.log(`Vault keys active: ${vs.configuredCount}/10 | Workspace: ${WORKSPACE_DIR}`);
});

export { server };
