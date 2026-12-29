import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__', '.next', '.data']);

export function sanitizeProjectName(name) {
  const cleaned = String(name || 'my-app')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'my-app';
}

export function resolveSafePath(baseDir, relPath = '.') {
  const safeBase = path.resolve(baseDir);
  const target = path.resolve(safeBase, relPath || '.');
  if (target !== safeBase && !target.startsWith(safeBase + path.sep)) {
    throw new Error(`নিরাপত্তাজনিত কারণে এই পাথে অ্যাক্সেস নিষিদ্ধ: ${relPath}`);
  }
  return target;
}

export function listDirTree(rootDir, subPath = '.', maxDepth = 4) {
  const startDir = resolveSafePath(rootDir, subPath);
  if (!fs.existsSync(startDir)) return [];
  const results = [];

  function walk(dir, depth) {
    if (depth > maxDepth || results.length >= 250) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() && !b.isDirectory()) return -1;
      if (!a.isDirectory() && b.isDirectory()) return 1;
      return a.name.localeCompare(b.name);
    });
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        results.push({ path: rel + '/', type: 'dir' });
        walk(full, depth + 1);
      } else {
        let size = 0;
        try {
          size = fs.statSync(full).size;
        } catch {}
        results.push({ path: rel, type: 'file', size });
      }
      if (results.length >= 250) break;
    }
  }

  walk(startDir, 0);
  return results;
}

function collectFilesByExt(dir, exts) {
  const found = [];
  function walk(d) {
    if (!fs.existsSync(d) || found.length > 200) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (exts.includes(path.extname(entry.name).toLowerCase())) found.push(full);
    }
  }
  walk(dir);
  return found;
}

export async function verifyProjectDirectory(projectDir) {
  const checks = [];
  if (!fs.existsSync(projectDir)) {
    return { ok: false, checks: [{ name: 'Directory', ok: false, detail: 'প্রোজেক্ট ফোল্ডার পাওয়া যায়নি।' }] };
  }

  const allFiles = listDirTree(projectDir, '.', 5).filter((f) => f.type === 'file');
  checks.push({
    name: 'ফাইল কাঠামো',
    ok: allFiles.length > 0,
    detail: `মোট ${allFiles.length}টি ফাইল পাওয়া গেছে`,
  });

  // 1. Validate JSON files
  const jsonFiles = collectFilesByExt(projectDir, ['.json']);
  for (const jf of jsonFiles) {
    const rel = path.relative(projectDir, jf).replace(/\\/g, '/');
    try {
      JSON.parse(fs.readFileSync(jf, 'utf8'));
      checks.push({ name: `JSON: ${rel}`, ok: true, detail: 'বৈধ JSON' });
    } catch (err) {
      checks.push({ name: `JSON: ${rel}`, ok: false, detail: err.message });
    }
  }

  // 2. Validate JS/MJS/CJS syntax using node --check
  const jsFiles = collectFilesByExt(projectDir, ['.js', '.mjs', '.cjs']);
  for (const jsf of jsFiles) {
    const rel = path.relative(projectDir, jsf).replace(/\\/g, '/');
    try {
      await execAsync(`node --check "${jsf.replace(/"/g, '\\"')}"`, { timeout: 10_000 });
      checks.push({ name: `JS সিনট্যাক্স: ${rel}`, ok: true, detail: 'কোনো সিনট্যাক্স ভুল নেই' });
    } catch (err) {
      checks.push({
        name: `JS সিনট্যাক্স: ${rel}`,
        ok: false,
        detail: (err.stderr || err.message || '').trim().slice(0, 500),
      });
    }
  }

  // 3. Validate inline <script> inside HTML files
  const htmlFiles = collectFilesByExt(projectDir, ['.html']);
  for (const hf of htmlFiles) {
    const rel = path.relative(projectDir, hf).replace(/\\/g, '/');
    const content = fs.readFileSync(hf, 'utf8');
    const hasBasicTags = /<html|<body|<div|<!doctype/i.test(content);
    const scriptMatches = [...content.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
    let htmlOk = hasBasicTags;
    let detail = hasBasicTags ? `HTML ঠিক আছে (${scriptMatches.length}টি স্ক্রিপ্ট ব্লক)` : 'মূল HTML ট্যাগ অনুপস্থিত';

    for (let i = 0; i < scriptMatches.length; i++) {
      const openTag = scriptMatches[i][0].slice(0, scriptMatches[i][0].indexOf('>') + 1);
      if (/\bsrc\s*=/.test(openTag)) continue;
      if (/type\s*=\s*["']application\/(ld\+)?json["']/i.test(openTag)) continue;
      const body = scriptMatches[i][1];
      if (!body.trim()) continue;
      try {
        // Quick syntax check without executing
        new Function(body);
      } catch (err) {
        htmlOk = false;
        detail = `Inline script #${i + 1} সিনট্যাক্স এরর: ${err.message}`;
        break;
      }
    }
    checks.push({ name: `HTML: ${rel}`, ok: htmlOk, detail });
  }

  // 4. Validate Python syntax if python3 exists
  const pyFiles = collectFilesByExt(projectDir, ['.py']);
  if (pyFiles.length > 0) {
    const pyBin = process.platform === 'win32' ? 'python' : 'python3';
    for (const pf of pyFiles) {
      const rel = path.relative(projectDir, pf).replace(/\\/g, '/');
      try {
        await execAsync(`${pyBin} -m py_compile "${pf.replace(/"/g, '\\"')}"`, { timeout: 10_000 });
        checks.push({ name: `Python: ${rel}`, ok: true, detail: 'বৈধ Python সিনট্যাক্স' });
      } catch (err) {
        checks.push({
          name: `Python: ${rel}`,
          ok: false,
          detail: (err.stderr || err.message || '').trim().slice(0, 400),
        });
      }
    }
  }

  // 5. Run package.json check/test script if available & node_modules exists
  const pkgPath = path.join(projectDir, 'package.json');
  if (fs.existsSync(pkgPath) && fs.existsSync(path.join(projectDir, 'node_modules'))) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg.scripts?.build) {
        await execAsync('npm run build', { cwd: projectDir, timeout: 60_000 });
        checks.push({ name: 'npm run build', ok: true, detail: 'বিল্ড সফল হয়েছে' });
      }
    } catch (err) {
      checks.push({
        name: 'npm run build',
        ok: false,
        detail: (err.stderr || err.stdout || err.message || '').trim().slice(0, 600),
      });
    }
  }

  const ok = checks.length > 0 && checks.every((c) => c.ok);
  return {
    ok,
    passedCount: checks.filter((c) => c.ok).length,
    totalCount: checks.length,
    checks,
  };
}

// Cross-platform ZIP packager (uses Python zipfile on all OSes, falls back to system zip)
export async function createZipFromDir(sourceDir, outZipPath, excludeNames = ['node_modules', '.git', '.data', '__pycache__']) {
  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  if (fs.existsSync(outZipPath)) fs.unlinkSync(outZipPath);

  const pyCode = [
    'import os, sys, zipfile',
    'src, out = sys.argv[1], sys.argv[2]',
    'excludes = set(sys.argv[3].split(",")) if len(sys.argv) > 3 and sys.argv[3] else set()',
    'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:',
    '    for root, dirs, files in os.walk(src):',
    '        dirs[:] = [d for d in dirs if d not in excludes]',
    '        for f in files:',
    '            if f in excludes or f.endswith(".zip"):',
    '                continue',
    '            full = os.path.join(root, f)',
    '            rel = os.path.relpath(full, src)',
    '            zf.write(full, rel)',
  ].join('\n');

  const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
  const excludeCsv = excludeNames.join(',');

  try {
    await execAsync(`${pyCmd} -c ${JSON.stringify(pyCode)} ${JSON.stringify(sourceDir)} ${JSON.stringify(outZipPath)} ${JSON.stringify(excludeCsv)}`, {
      timeout: 60_000,
    });
  } catch {
    if (process.platform === 'win32') {
      await execAsync(
        `powershell -NoProfile -Command "Compress-Archive -Path '${sourceDir}\\*' -DestinationPath '${outZipPath}' -Force"`,
        { timeout: 60_000 }
      );
    } else {
      const excl = excludeNames.map((n) => `-x "${n}/*" "*/${n}/*"`).join(' ');
      await execAsync(`zip -r -q "${outZipPath}" . ${excl} -x "*.zip"`, {
        cwd: sourceDir,
        timeout: 60_000,
      });
    }
  }

  const stats = fs.statSync(outZipPath);
  return { zipPath: outZipPath, sizeBytes: stats.size };
}

export function listWorkspaceProjects(workspaceDir, exportsDir) {
  fs.mkdirSync(workspaceDir, { recursive: true });
  const entries = fs.readdirSync(workspaceDir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.'));

  return entries
    .map((entry) => {
      const dir = path.join(workspaceDir, entry.name);
      const files = listDirTree(dir, '.', 4).filter((f) => f.type === 'file');
      const hasIndexHtml =
        fs.existsSync(path.join(dir, 'index.html')) ||
        fs.existsSync(path.join(dir, 'public', 'index.html'));
      const previewEntry = fs.existsSync(path.join(dir, 'index.html'))
        ? `/workspace-preview/${encodeURIComponent(entry.name)}/index.html`
        : fs.existsSync(path.join(dir, 'public', 'index.html'))
          ? `/workspace-preview/${encodeURIComponent(entry.name)}/public/index.html`
          : null;
      const zipPath = path.join(exportsDir, `${entry.name}.zip`);
      const hasZip = fs.existsSync(zipPath);
      let updatedAt = 0;
      try {
        updatedAt = fs.statSync(dir).mtimeMs;
      } catch {}
      return {
        name: entry.name,
        fileCount: files.length,
        hasPreview: hasIndexHtml,
        previewUrl: previewEntry,
        hasZip,
        zipSizeBytes: hasZip ? fs.statSync(zipPath).size : 0,
        downloadUrl: `/api/workspace/download?project=${encodeURIComponent(entry.name)}`,
        updatedAt,
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

// Gemini Function Declarations for the Autonomous Coding Agent
export const AGENT_FUNCTION_DECLARATIONS = [
  {
    name: 'list_files',
    description: 'List files and directories inside the agent workspace (or a specific project folder).',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Relative path inside workspace, e.g. "." or "calculator-app".' },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Read a text file with 1-based line numbers so you can inspect code before editing.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Relative file path inside workspace.' },
        start_line: { type: 'INTEGER', description: 'Optional 1-based start line.' },
        end_line: { type: 'INTEGER', description: 'Optional 1-based end line.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create a new file or overwrite an existing file inside workspace. Creates parent directories automatically.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Relative file path, e.g. "todo-app/index.html".' },
        content: { type: 'STRING', description: 'Full file content to write.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description: 'Replace an exact contiguous text snippet inside an existing file without rewriting the whole file.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Relative file path.' },
        target: { type: 'STRING', description: 'Exact existing text to replace.' },
        replacement: { type: 'STRING', description: 'Replacement text.' },
      },
      required: ['path', 'target', 'replacement'],
    },
  },
  {
    name: 'delete_file',
    description: 'Delete a single file inside the workspace.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Relative file path to remove.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'search_code',
    description: 'Search for a text or regex pattern across files in the workspace.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Plain text or regex pattern to find.' },
        path: { type: 'STRING', description: 'Optional subfolder to search in.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'run_command',
    description: 'Execute a shell/terminal command on the PC inside the workspace (or a project subfolder) to install deps, build, test, or inspect.',
    parameters: {
      type: 'OBJECT',
      properties: {
        command: { type: 'STRING', description: 'Command string to run (e.g. "npm install" or "node --check app.js").' },
        cwd: { type: 'STRING', description: 'Optional relative working directory inside workspace.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'verify_project',
    description: 'Run automated zero-mistake checks on a project (JSON validity, JS syntax, HTML inline script syntax, Python compile, npm build). Always call this before finishing!',
    parameters: {
      type: 'OBJECT',
      properties: {
        project: { type: 'STRING', description: 'Project folder name inside workspace.' },
      },
      required: ['project'],
    },
  },
  {
    name: 'create_project_zip',
    description: 'Package a tested project folder into a downloadable .zip archive and return its download URL.',
    parameters: {
      type: 'OBJECT',
      properties: {
        project: { type: 'STRING', description: 'Project folder name inside workspace.' },
      },
      required: ['project'],
    },
  },
  {
    name: 'web_fetch',
    description: 'Fetch a public web URL (docs, API reference) and return readable plain text.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'HTTP/HTTPS URL to fetch.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'list_built_projects',
    description: 'List all apps/projects already built in the PC workspace along with preview and download status.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
];

export async function executeAgentTool(name, args = {}, { workspaceDir, exportsDir }) {
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(exportsDir, { recursive: true });

  switch (name) {
    case 'list_files': {
      const files = listDirTree(workspaceDir, args.path || '.', 4);
      return { ok: true, count: files.length, files };
    }

    case 'read_file': {
      const target = resolveSafePath(workspaceDir, args.path);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return { ok: false, error: `ফাইল পাওয়া যায়নি: ${args.path}` };
      }
      const lines = fs.readFileSync(target, 'utf8').split(/\r?\n/);
      const start = Math.max(1, Number(args.start_line) || 1);
      const end = Math.min(lines.length, Number(args.end_line) || Math.min(lines.length, start + 399));
      const slice = lines
        .slice(start - 1, end)
        .map((line, i) => `${start + i}: ${line}`)
        .join('\n');
      return { ok: true, path: args.path, totalLines: lines.length, showing: `${start}-${end}`, content: slice };
    }

    case 'write_file': {
      const target = resolveSafePath(workspaceDir, args.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, String(args.content ?? ''), 'utf8');
      return { ok: true, path: args.path, bytes: Buffer.byteLength(String(args.content ?? ''), 'utf8') };
    }

    case 'edit_file': {
      const target = resolveSafePath(workspaceDir, args.path);
      if (!fs.existsSync(target)) {
        return { ok: false, error: `ফাইল পাওয়া যায়নি: ${args.path}` };
      }
      const current = fs.readFileSync(target, 'utf8');
      const needle = String(args.target ?? '');
      if (!needle || !current.includes(needle)) {
        return { ok: false, error: 'টার্গেট টেক্সট ফাইলের মধ্যে হুবহু মেলেনি—প্রথমে read_file দিয়ে দেখে নিন।' };
      }
      const updated = current.replace(needle, String(args.replacement ?? ''));
      fs.writeFileSync(target, updated, 'utf8');
      return { ok: true, path: args.path, updated: true };
    }

    case 'delete_file': {
      const target = resolveSafePath(workspaceDir, args.path);
      if (!fs.existsSync(target)) {
        return { ok: false, error: `ফাইল পাওয়া যায়নি: ${args.path}` };
      }
      if (fs.statSync(target).isDirectory()) {
        return { ok: false, error: 'নিরাপত্তার জন্য একবারে পুরো ফোল্ডার মোছা যাবে না।' };
      }
      fs.unlinkSync(target);
      return { ok: true, path: args.path, deleted: true };
    }

    case 'search_code': {
      const searchRoot = resolveSafePath(workspaceDir, args.path || '.');
      const files = listDirTree(searchRoot, '.', 4).filter((f) => f.type === 'file');
      let matcher;
      try {
        matcher = new RegExp(args.query, 'i');
      } catch {
        const escaped = String(args.query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        matcher = new RegExp(escaped, 'i');
      }
      const hits = [];
      for (const f of files) {
        const full = path.join(searchRoot, f.path);
        let text = '';
        try {
          if (fs.statSync(full).size > 400_000) continue;
          text = fs.readFileSync(full, 'utf8');
        } catch {
          continue;
        }
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (matcher.test(lines[i])) {
            hits.push({ file: f.path, line: i + 1, text: lines[i].slice(0, 180) });
            if (hits.length >= 60) break;
          }
        }
        if (hits.length >= 60) break;
      }
      return { ok: true, count: hits.length, hits };
    }

    case 'run_command': {
      const cmd = String(args.command || '').trim();
      if (!cmd) return { ok: false, error: 'কমান্ড খালি।' };
      // Guard obvious destructive root wipes
      if (/\brm\s+-rf\s+\/(\s|$)|\bformat\s+[a-z]:/i.test(cmd)) {
        return { ok: false, error: 'বিপজ্জনক সিস্টেম কমান্ড ব্লক করা হয়েছে।' };
      }
      const cwd = resolveSafePath(workspaceDir, args.cwd || '.');
      fs.mkdirSync(cwd, { recursive: true });
      try {
        const { stdout, stderr } = await execAsync(cmd, {
          cwd,
          timeout: 60_000,
          maxBuffer: 2 * 1024 * 1024,
        });
        return {
          ok: true,
          stdout: (stdout || '').slice(0, 4000),
          stderr: (stderr || '').slice(0, 2000),
        };
      } catch (err) {
        return {
          ok: false,
          code: err.code,
          stdout: (err.stdout || '').slice(0, 2500),
          stderr: (err.stderr || err.message || '').slice(0, 2500),
        };
      }
    }

    case 'verify_project': {
      const project = sanitizeProjectName(args.project);
      const projDir = resolveSafePath(workspaceDir, project);
      return await verifyProjectDirectory(projDir);
    }

    case 'create_project_zip': {
      const project = sanitizeProjectName(args.project);
      const projDir = resolveSafePath(workspaceDir, project);
      if (!fs.existsSync(projDir)) {
        return { ok: false, error: `প্রোজেক্ট ফোল্ডার পাওয়া যায়নি: ${project}` };
      }
      const zipPath = path.join(exportsDir, `${project}.zip`);
      const { sizeBytes } = await createZipFromDir(projDir, zipPath);
      const previewUrl = fs.existsSync(path.join(projDir, 'index.html'))
        ? `/workspace-preview/${encodeURIComponent(project)}/index.html`
        : fs.existsSync(path.join(projDir, 'public', 'index.html'))
          ? `/workspace-preview/${encodeURIComponent(project)}/public/index.html`
          : null;
      return {
        ok: true,
        project,
        sizeBytes,
        downloadUrl: `/api/workspace/download?project=${encodeURIComponent(project)}`,
        previewUrl,
      };
    }

    case 'web_fetch': {
      const urlStr = String(args.url || '').trim();
      if (!/^https?:\/\//i.test(urlStr)) {
        return { ok: false, error: 'শুধু http/https URL সমর্থিত।' };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      try {
        const res = await fetch(urlStr, { signal: controller.signal });
        clearTimeout(timer);
        const raw = await res.text();
        const plain = raw
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 6000);
        return { ok: res.ok, status: res.status, url: urlStr, text: plain };
      } catch (err) {
        clearTimeout(timer);
        return { ok: false, error: err.message };
      }
    }

    case 'list_built_projects': {
      return { ok: true, projects: listWorkspaceProjects(workspaceDir, exportsDir) };
    }

    default:
      return { ok: false, error: `অজানা টুল: ${name}` };
  }
}
