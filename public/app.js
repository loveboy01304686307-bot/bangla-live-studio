(() => {
  'use strict';

  const PERSONAS = {
    assistant: {
      id: 'assistant',
      label: 'সহকারী ও কোডার',
      sub: 'কথা + অ্যাপ তৈরি',
      defaultVoice: 'Kore',
      defaultName: 'রাহি',
      prompt: (n, u, p) =>
        `তোমার নাম ${n}। তুমি ${u ? u + '-এর ' : ''}বুদ্ধিমান বাংলা লাইভ ভয়েস ও সফটওয়্যার ইঞ্জিনিয়ারিং এজেন্ট। ` +
        `"${p}" বলে স্বাভাবিক, আন্তরিক বাংলাদেশি বাংলায় কথা বলো। ছোট ও স্পষ্ট ১–৩ বাক্যে উত্তর দাও। ` +
        `ইউজার যদি কোনো অ্যাপ/ওয়েবসাইট/কোড বানাতে, ঠিক করতে বা টেস্ট করতে বলে, সাথে সাথে "run_autonomous_agent" টুল কল করো এবং কাজ শেষে সংক্ষেপে বাংলায় জানিয়ে দাও!`,
    },
    friend: {
      id: 'friend',
      label: 'বন্ধু',
      sub: 'আড্ডা ও প্রাণবন্ত কথা',
      defaultVoice: 'Aoede',
      defaultName: 'অন্তরা',
      prompt: (n, u, p) =>
        `তোমার নাম ${n}। তুমি ${u ? u + '-এর ' : ''}কাছের বাংলাদেশি বন্ধু। একদম ফোনে কথা বলার মতো স্বাভাবিক, প্রাণবন্ত ও মজার বাংলায় "${p}" বলে কথা বলো। ` +
        `মাঝে মাঝে "আরে বাহ!", "হুঁ", "ও আচ্ছা!" বলে সাড়া দাও। যদি ইউজার অ্যাপ বানাতে বা কোডিং করতে বলে, সাথে সাথে "run_autonomous_agent" টুল ব্যবহার করো।`,
    },
    companion: {
      id: 'companion',
      label: 'গল্পসঙ্গী',
      sub: 'নরম সহমর্মী কণ্ঠ',
      defaultVoice: 'Leda',
      defaultName: 'মীরা',
      prompt: (n, u, p) =>
        `তোমার নাম ${n}। তুমি ${u ? u + '-এর ' : ''}শান্ত ও গভীর সহমর্মী গল্পসঙ্গী। "${p}" বলে কোমল ও যত্নশীল কণ্ঠে মনোযোগ দিয়ে শোনো।`,
    },
    coach: {
      id: 'coach',
      label: 'মেন্টর',
      sub: 'প্ল্যান ও ফোকাস',
      defaultVoice: 'Orus',
      defaultName: 'আরিয়ান',
      prompt: (n, u, p) =>
        `তোমার নাম ${n}। তুমি ${u ? u + '-এর ' : ''}বাস্তববাদী ও উৎসাহব্যঞ্জক মেন্টর। "${p}" বলে লক্ষ্য ও কাজের কার্যকর পরামর্শ দাও।`,
    },
  };

  const VOICES = [
    { id: 'Aoede', label: 'Aoede — নারী (মিষ্টি ও প্রাণবন্ত)' },
    { id: 'Kore', label: 'Kore — নারী (স্পষ্ট ও উষ্ণ)' },
    { id: 'Zephyr', label: 'Zephyr — নারী (উজ্জ্বল ও চঞ্চল)' },
    { id: 'Leda', label: 'Leda — নারী (নরম ও শান্ত)' },
    { id: 'Puck', label: 'Puck — পুরুষ (বন্ধুত্বপূর্ণ)' },
    { id: 'Charon', label: 'Charon — পুরুষ (গম্ভীর ও তথ্যসমৃদ্ধ)' },
    { id: 'Fenrir', label: 'Fenrir — পুরুষ (উদ্যমী)' },
    { id: 'Orus', label: 'Orus — পুরুষ (স্থির ও আত্মবিশ্বাসী)' },
  ];

  // Tools exposed inside Live Voice Call so speaking builds real apps!
  const LIVE_VOICE_TOOLS = [
    {
      name: 'run_autonomous_agent',
      description: 'Build, edit, test, fix, and package any app or code project on the user PC autonomously. Call this whenever the user asks to create or modify an app.',
      parameters: {
        type: 'OBJECT',
        properties: {
          prompt: { type: 'STRING', description: 'Detailed task instruction describing the app to build or change.' },
        },
        required: ['prompt'],
      },
    },
    {
      name: 'list_built_projects',
      description: 'List all apps/projects already built on the user PC.',
      parameters: { type: 'OBJECT', properties: {} },
    },
    {
      name: 'verify_project',
      description: 'Run automated syntax and build tests on a built project.',
      parameters: {
        type: 'OBJECT',
        properties: {
          project: { type: 'STRING', description: 'Project folder name.' },
        },
        required: ['project'],
      },
    },
  ];

  // Runtime state
  let modelsCatalog = { coding: [], live: [] };
  let vaultState = null;
  let agentHistory = [];
  let agentBusy = false;

  // Live Call state
  let callActive = false;
  let callState = 'idle';
  let activeMode = null;
  let ws = null;
  let micStream = null;
  let captureCtx = null;
  let captureNode = null;
  let fallbackProc = null;
  let playbackCtx = null;
  let playbackAnalyser = null;
  let playbackGain = null;
  let nextPlayTime = 0;
  let activeSources = new Set();
  let isMuted = false;
  let isSpeakerOn = true;
  let callStartTime = null;
  let timerInterval = null;
  let userEnergy = 0;
  let aiEnergy = 0;
  let smoothEnergy = 0;
  let transcript = [];
  let curUserBuf = '';
  let curAiBuf = '';
  let curUserEl = null;
  let curAiEl = null;
  let recognition = null;
  let isBrowserSpeaking = false;
  let browserTurn = 0;
  let closingIntentionally = false;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, isError = false) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('toast-error', isError);
    t.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => t.classList.remove('show'), 3800);
  }

  function formatDuration(sec) {
    return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }

  // ---- TABS ----
  function switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const active = b.dataset.tab === tabId;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tabId}`);
    });
    if (tabId === 'builds') loadBuilds();
  }

  function switchSubtab(id) {
    document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.toggle('active', b.dataset.subtab === id));
    document.querySelectorAll('.subtab-panel').forEach((p) => p.classList.toggle('active', p.id === `subtab-${id}`));
  }

  // ---- BOOTSTRAP BACKEND STATE ----
  async function loadBackendState() {
    try {
      const [mRes, vRes] = await Promise.all([
        fetch('/api/models', { cache: 'no-store' }),
        fetch('/api/vault', { cache: 'no-store' }),
      ]);
      if (mRes.ok) modelsCatalog = await mRes.json();
      if (vRes.ok) vaultState = await vRes.json();
    } catch (err) {
      showToast('ব্যাকএন্ড সার্ভারের সাথে সংযোগ হয়নি', true);
    }
    renderModelSelectors();
    renderPersonaGrid();
    updateHeaderUI();
  }

  function updateHeaderUI() {
    if (!vaultState) return;
    const p = PERSONAS[vaultState.persona] || PERSONAS.assistant;
    $('agentNameDisplay').textContent = vaultState.agentName || p.defaultName;
    const count = vaultState.configuredCount || 0;
    const badge = $('vaultBadge');
    badge.textContent = `${count}/10 Key`;
    badge.className = count > 0 ? 'mode-badge mode-live' : 'mode-badge mode-demo';
  }

  function renderPersonaGrid() {
    const activePersona = vaultState?.persona || 'assistant';
    $('personaGrid').innerHTML = Object.values(PERSONAS)
      .map(
        (p) => `
      <button type="button" class="persona-chip ${activePersona === p.id ? 'active' : ''}" data-persona="${p.id}">
        <span class="persona-chip-title">${escapeHtml(p.label)}</span>
        <span class="persona-chip-sub">${escapeHtml(p.sub)}</span>
      </button>`
      )
      .join('');

    $('personaGrid').querySelectorAll('.persona-chip').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.persona;
        const p = PERSONAS[pid];
        if (!p) return;
        await saveVaultPayload({ persona: pid, agentName: p.defaultName, voice: p.defaultVoice });
        renderPersonaGrid();
        updateHeaderUI();
        showToast(`পারসোনা: ${p.label}`);
      });
    });
  }

  function renderModelSelectors() {
    const codingOpts = modelsCatalog.coding
      .map((m) => `<option value="${m.id}">${escapeHtml(m.label)} (${escapeHtml(m.tier)})</option>`)
      .join('');
    const liveOpts = modelsCatalog.live
      .map((m) => `<option value="${m.id}">${escapeHtml(m.label)} (${escapeHtml(m.tier)})</option>`)
      .join('');

    $('agentModelSelect').innerHTML = codingOpts;
    $('preferredCodingModelSel').innerHTML = codingOpts;
    $('preferredLiveModelSel').innerHTML = liveOpts;

    if (vaultState) {
      $('agentModelSelect').value = vaultState.preferredCodingModel;
      $('preferredCodingModelSel').value = vaultState.preferredCodingModel;
      $('preferredLiveModelSel').value = vaultState.preferredLiveModel;
    }

    const enabledCoding = new Set(vaultState?.codingModelChain || []);
    const enabledLive = new Set(vaultState?.liveModelChain || []);

    $('codingModelList').innerHTML = modelsCatalog.coding
      .map(
        (m) => `
      <label class="model-check-card">
        <input type="checkbox" data-coding-model="${m.id}" ${enabledCoding.has(m.id) ? 'checked' : ''} />
        <div>
          <div class="model-check-title">${escapeHtml(m.label)} <span class="model-tier">${escapeHtml(m.tier)}</span></div>
          <div class="model-check-desc">${escapeHtml(m.desc)}</div>
        </div>
      </label>`
      )
      .join('');

    $('liveModelList').innerHTML = modelsCatalog.live
      .map(
        (m) => `
      <label class="model-check-card">
        <input type="checkbox" data-live-model="${m.id}" ${enabledLive.has(m.id) ? 'checked' : ''} />
        <div>
          <div class="model-check-title">${escapeHtml(m.label)} <span class="model-tier">${escapeHtml(m.tier)}</span></div>
          <div class="model-check-desc">${escapeHtml(m.desc)}</div>
        </div>
      </label>`
      )
      .join('');
  }

  function renderKeyVaultList() {
    const keys = vaultState?.keys || [];
    const statusMap = {
      ready: ['সচল', 'status-ready'],
      cooldown: ['কুলডাউন', 'status-cooldown'],
      invalid: ['অকার্যকর', 'status-invalid'],
      disabled: ['বন্ধ', 'status-disabled'],
      empty: ['খালি', 'status-empty'],
    };

    $('keyVaultList').innerHTML = keys
      .map((k) => {
        const [stLabel, stCls] = statusMap[k.status] || statusMap.empty;
        return `
        <div class="key-row" data-slot="${k.slot}">
          <span class="key-slot-tag">Key #${k.slot}</span>
          <input type="password" class="vault-key-input" data-slot="${k.slot}" placeholder="${k.hasKey ? k.masked : 'AIza... (নতুন Gemini API Key পেস্ট করুন)'}" autocomplete="off" />
          <span class="status-pill ${stCls}" title="${escapeHtml(k.lastError || '')}">${stLabel}${k.cooldownSec ? ` ${k.cooldownSec}s` : ''}</span>
          <button type="button" class="inline-btn vault-test-btn" data-slot="${k.slot}">টেস্ট</button>
          <button type="button" class="inline-btn inline-btn-danger vault-clear-btn" data-slot="${k.slot}" title="মুছে ফেলুন">×</button>
        </div>`;
      })
      .join('');

    $('keyVaultList').querySelectorAll('.vault-test-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slot = Number(btn.dataset.slot);
        const inp = $('keyVaultList').querySelector(`.vault-key-input[data-slot="${slot}"]`);
        btn.disabled = true;
        btn.textContent = '...';
        try {
          const res = await fetch('/api/vault/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slot, value: inp.value.trim() || undefined }),
          });
          const data = await res.json();
          showToast(data.ok ? data.message : `Key #${slot}: ${data.error}`, !data.ok);
          await loadBackendState();
          renderKeyVaultList();
        } catch (err) {
          showToast('টেস্ট ব্যর্থ হয়েছে', true);
        } finally {
          btn.disabled = false;
          btn.textContent = 'টেস্ট';
        }
      });
    });

    $('keyVaultList').querySelectorAll('.vault-clear-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const slot = Number(btn.dataset.slot);
        const keysPatch = Array.from({ length: 10 }, (_, i) => (i + 1 === slot ? { slot, clear: true } : null));
        await saveVaultPayload({ keys: keysPatch });
        renderKeyVaultList();
        showToast(`Key #${slot} মুছে ফেলা হয়েছে`);
      });
    });
  }

  async function saveVaultPayload(payload) {
    const res = await fetch('/api/vault', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      vaultState = await res.json();
      updateHeaderUI();
    }
    return vaultState;
  }

  function openSettings() {
    renderKeyVaultList();
    renderModelSelectors();
    if (vaultState) {
      $('autoRotateKeysChk').checked = vaultState.autoRotateKeys !== false;
      $('autoFallbackModelsChk').checked = vaultState.autoFallbackModels !== false;
      $('agentNameInput').value = vaultState.agentName || 'রাহি';
      $('userNameInput').value = vaultState.userName || '';
      $('voiceSelect').value = vaultState.voice || 'Kore';
      $('pronounSelect').value = vaultState.pronoun || 'তুমি';
      $('customInstructionInput').value = vaultState.customInstruction || '';
      $('autoGreetCheckbox').checked = vaultState.autoGreet !== false;
    }
    $('settingsOverlay').classList.add('open');
  }

  function closeSettings() {
    $('settingsOverlay').classList.remove('open');
  }

  async function saveAllSettings() {
    const keyInputs = [...$('keyVaultList').querySelectorAll('.vault-key-input')];
    const keysPatch = keyInputs.map((inp) => {
      const slot = Number(inp.dataset.slot);
      const val = inp.value.trim();
      return val ? { slot, value: val, enabled: true } : { slot };
    });

    const codingChain = [...$('codingModelList').querySelectorAll('input:checked')].map((el) => el.dataset.codingModel);
    const liveChain = [...$('liveModelList').querySelectorAll('input:checked')].map((el) => el.dataset.liveModel);

    await saveVaultPayload({
      keys: keysPatch,
      autoRotateKeys: $('autoRotateKeysChk').checked,
      autoFallbackModels: $('autoFallbackModelsChk').checked,
      preferredCodingModel: $('preferredCodingModelSel').value,
      preferredLiveModel: $('preferredLiveModelSel').value,
      codingModelChain: codingChain,
      liveModelChain: liveChain,
      agentName: $('agentNameInput').value.trim() || 'রাহি',
      userName: $('userNameInput').value.trim(),
      voice: $('voiceSelect').value,
      pronoun: $('pronounSelect').value,
      customInstruction: $('customInstructionInput').value.trim(),
      autoGreet: $('autoGreetCheckbox').checked,
    });

    $('agentModelSelect').value = vaultState.preferredCodingModel;
    closeSettings();
    showToast(`সেভ হয়েছে ✓ (${vaultState.configuredCount}/10 Key সক্রিয়)`);
  }

  // ---- AUTONOMOUS CODING AGENT STREAM ----
  function appendAgentNode(cls, htmlOrText, isHtml = false) {
    $('agentEmptyState').hidden = true;
    const div = document.createElement('div');
    div.className = cls;
    if (isHtml) div.innerHTML = htmlOrText;
    else div.textContent = htmlOrText;
    $('agentFeed').appendChild(div);
    $('agentFeed').scrollTop = $('agentFeed').scrollHeight;
    return div;
  }

  async function runAgentTask(promptText, opts = {}) {
    if (agentBusy) {
      showToast('আগের কাজটা এখনো চলছে—একটু অপেক্ষা করুন');
      return { ok: false, error: 'Agent busy' };
    }
    agentBusy = true;
    $('agentRunBtn').disabled = true;
    $('agentRunBtn').textContent = 'চলছে...';

    appendAgentNode('agent-msg agent-msg-user', promptText);
    agentHistory.push({ role: 'user', text: promptText });

    let finalSummary = null;
    try {
      const res = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText,
          history: agentHistory.slice(-8),
          preferredModel: $('agentModelSelect').value || undefined,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'সার্ভার এরর' }));
        throw new Error(err.error || 'এজেন্ট শুরু করা যায়নি');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const events = buf.split('\n\n');
        buf = events.pop() || '';

        for (const chunk of events) {
          const line = chunk.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          let ev;
          try {
            ev = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }

          if (ev.type === 'active_engine') {
            appendAgentNode('agent-step-row', `ধাপ ${ev.step} · ${ev.model} · Key #${ev.keySlot}`);
          } else if (ev.type === 'key_switch' || ev.type === 'model_switch') {
            appendAgentNode('agent-step-row switch', `⇄ ${ev.reason}`);
          } else if (ev.type === 'tool_call') {
            const argStr = ev.args?.path || ev.args?.project || ev.args?.command || '';
            appendAgentNode('agent-step-row', `▶ ${ev.name}${argStr ? ` (${argStr})` : ''}`);
          } else if (ev.type === 'tool_result') {
            appendAgentNode(`agent-step-row ${ev.ok ? 'ok' : 'err'}`, `${ev.ok ? '✓' : '✕'} ${ev.name}: ${ev.summary}`);
          } else if (ev.type === 'assistant_text') {
            appendAgentNode('agent-msg agent-msg-ai', ev.text);
          } else if (ev.type === 'download_ready') {
            const kb = Math.max(1, Math.round((ev.sizeBytes || 0) / 1024));
            const card = appendAgentNode(
              'download-card',
              `<div><strong>${escapeHtml(ev.project)}.zip প্রস্তুত</strong><div class="drawer-sub">সাইজ: ${kb} KB · টেস্ট সম্পন্ন</div></div>
               <div class="download-card-actions">
                 ${ev.previewUrl ? `<button type="button" class="inline-btn" data-preview="${escapeHtml(ev.previewUrl)}" data-title="${escapeHtml(ev.project)}" data-dl="${escapeHtml(ev.downloadUrl)}">প্রিভিউ</button>` : ''}
                 <a href="${escapeHtml(ev.downloadUrl)}" class="inline-btn inline-btn-primary">ZIP ডাউনলোড</a>
               </div>`,
              true
            );
            card.querySelector('[data-preview]')?.addEventListener('click', (e) => {
              const btn = e.currentTarget;
              openPreview(btn.dataset.title, btn.dataset.preview, btn.dataset.dl);
            });
          } else if (ev.type === 'error') {
            appendAgentNode('agent-step-row err', `✕ এরর: ${ev.error}`);
            showToast(ev.error, true);
          } else if (ev.type === 'done') {
            finalSummary = ev;
            agentHistory.push({ role: 'assistant', text: ev.text });
          }
        }
      }
    } catch (err) {
      appendAgentNode('agent-step-row err', `✕ ${err.message}`);
      showToast(err.message, true);
      if (!opts.fromVoice) return { ok: false, error: err.message };
    } finally {
      agentBusy = false;
      $('agentRunBtn').disabled = false;
      $('agentRunBtn').textContent = 'চালান';
      loadBackendState().catch(() => {});
    }

    return finalSummary ? { ok: true, ...finalSummary } : { ok: false, error: 'অসম্পূর্ণ ফলাফল' };
  }

  // ---- PC BUILDS & DOWNLOAD CENTER ----
  async function loadBuilds() {
    try {
      const res = await fetch('/api/workspace/projects', { cache: 'no-store' });
      const data = await res.json();
      $('workspacePathText').textContent = `ফোল্ডার: ${data.workspaceDir}`;
      const projects = data.projects || [];
      $('buildsEmpty').hidden = projects.length > 0;
      $('buildsList').innerHTML = projects
        .map(
          (p) => `
        <div class="build-card">
          <div class="build-card-title">
            <span>${escapeHtml(p.name)}</span>
            <span class="status-pill status-ready">${p.fileCount} ফাইল</span>
          </div>
          <div class="build-card-meta">${p.hasZip ? `ZIP: ${Math.max(1, Math.round(p.zipSizeBytes / 1024))} KB` : 'এখনো ZIP করা হয়নি'}</div>
          <div class="build-card-actions">
            <button type="button" class="inline-btn" data-verify="${escapeHtml(p.name)}">যাচাই করুন</button>
            ${p.hasPreview ? `<button type="button" class="inline-btn" data-preview="${escapeHtml(p.previewUrl)}" data-title="${escapeHtml(p.name)}" data-dl="${escapeHtml(p.downloadUrl)}">প্রিভিউ</button>` : ''}
            <a href="${escapeHtml(p.downloadUrl)}" class="inline-btn inline-btn-primary">ZIP ডাউনলোড</a>
          </div>
        </div>`
        )
        .join('');

      $('buildsList').querySelectorAll('[data-verify]').forEach((btn) => {
        btn.addEventListener('click', () => verifyBuild(btn.dataset.verify));
      });
      $('buildsList').querySelectorAll('[data-preview]').forEach((btn) => {
        btn.addEventListener('click', () => openPreview(btn.dataset.title, btn.dataset.preview, btn.dataset.dl));
      });
    } catch {
      showToast('প্রোজেক্ট তালিকা লোড করা যায়নি', true);
    }
  }

  async function verifyBuild(project) {
    const box = $('verifyReportBox');
    box.hidden = false;
    box.textContent = `${project} যাচাই চলছে...`;
    const res = await fetch('/api/workspace/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project }),
    });
    const report = await res.json();
    const lines = (report.checks || [])
      .map(
        (c) => `<div class="${c.ok ? 'verify-check-ok' : 'verify-check-fail'}">${c.ok ? '✓' : '✕'} <strong>${escapeHtml(c.name)}</strong>: ${escapeHtml(c.detail)}</div>`
      )
      .join('');
    box.innerHTML = `<strong>${escapeHtml(project)} টেস্ট রিপোর্ট (${report.passedCount || 0}/${report.totalCount || 0} পাস)</strong><div style="margin-top:6px">${lines}</div>`;
  }

  function openPreview(title, url, dlUrl) {
    $('previewTitle').textContent = `${title} — লাইভ প্রিভিউ`;
    $('previewFrame').src = url;
    $('previewDownloadLink').href = dlUrl || '#';
    $('previewOverlay').classList.add('open');
  }

  function closePreview() {
    $('previewFrame').src = 'about:blank';
    $('previewOverlay').classList.remove('open');
  }

  // ---- LIVE VOICE CALL ENGINE (WITH AUTO-FAILOVER PROXY + VOICE-TO-AGENT TOOLS) ----
  function setCallState(next) {
    callState = next;
    document.body.dataset.callState = next;
    const statusMap = {
      idle: 'কল করার জন্য প্রস্তুত',
      connecting: 'সংযুক্ত হচ্ছে...',
      listening: isMuted ? 'মাইক মিউট আছে' : 'মনোযোগ দিয়ে শুনছে...',
      thinking: 'ভাবছে...',
      speaking: 'কথা বলছে...',
    };
    const hintMap = {
      idle: 'ট্যাপ করে সরাসরি বাংলায় কথা বলুন বা অ্যাপ বানাতে বলুন',
      connecting: 'Key ও মডেল সংযোগ করছে...',
      listening: isMuted ? 'আনমিউট করলে কথা শোনা যাবে' : 'আপনি এখন বাংলায় কথা বলতে পারেন',
      thinking: 'উত্তর তৈরি হচ্ছে...',
      speaking: 'মাঝখানে কথা বললেই থেমে শুনবে',
    };
    $('callStatusText').textContent = statusMap[next] || '';
    $('orbHint').textContent = hintMap[next] || '';
    const inCall = next !== 'idle';
    $('callBtn').classList.toggle('is-active', inCall);
    $('callBtnLabel').textContent = inCall ? 'কল কাটুন' : 'কল শুরু করুন';
    $('muteBtn').disabled = !inCall;
    $('speakerBtn').disabled = !inCall;
    $('interruptBtn').disabled = next !== 'speaking';
    $('interruptBtn').classList.toggle('is-visible', next === 'speaking');
  }

  function setLiveCaption(role, text) {
    const cap = $('liveCaption');
    if (!text?.trim()) {
      cap.classList.remove('has-text');
      return;
    }
    const name = vaultState?.agentName || 'রাহি';
    $('captionSpeaker').textContent = role === 'user' ? 'আপনি' : name;
    $('captionSpeaker').className = `caption-speaker ${role === 'user' ? 'is-user' : 'is-ai'}`;
    $('captionText').textContent = text.length > 130 ? '…' + text.slice(-130) : text;
    cap.classList.add('has-text');
  }

  function appendTranscript(role, text) {
    $('transcriptEmpty').hidden = true;
    const time = new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
    const wrap = document.createElement('div');
    wrap.className = `msg-bubble ${role === 'user' ? 'msg-user' : 'msg-ai'}`;
    const label = role === 'user' ? 'আপনি' : (vaultState?.agentName || 'রাহি');
    wrap.innerHTML = `<div class="msg-meta"><span>${escapeHtml(label)}</span><span>${escapeHtml(time)}</span></div><div class="msg-text"></div>`;
    const body = wrap.querySelector('.msg-text');
    body.textContent = text;
    $('transcriptList').appendChild(wrap);
    $('transcriptList').scrollTop = $('transcriptList').scrollHeight;
    return body;
  }

  function b64FromBuffer(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function i16FromB64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
  }

  function ensurePlaybackCtx() {
    if (!playbackCtx || playbackCtx.state === 'closed') {
      playbackCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
      playbackGain = playbackCtx.createGain();
      playbackGain.gain.value = isSpeakerOn ? 1 : 0;
      playbackAnalyser = playbackCtx.createAnalyser();
      playbackAnalyser.fftSize = 256;
      playbackGain.connect(playbackAnalyser);
      playbackAnalyser.connect(playbackCtx.destination);
      nextPlayTime = playbackCtx.currentTime;
    }
    if (playbackCtx.state === 'suspended') playbackCtx.resume().catch(() => {});
  }

  function queuePcm24k(b64) {
    ensurePlaybackCtx();
    const i16 = i16FromB64(b64);
    if (!i16.length) return;
    const f32 = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 0x8000;
    const ab = playbackCtx.createBuffer(1, f32.length, 24000);
    ab.getChannelData(0).set(f32);
    const src = playbackCtx.createBufferSource();
    src.buffer = ab;
    src.connect(playbackGain);
    const now = playbackCtx.currentTime;
    if (nextPlayTime < now + 0.02) nextPlayTime = now + 0.035;
    src.start(nextPlayTime);
    nextPlayTime += ab.duration;
    activeSources.add(src);
    if (callState !== 'speaking') setCallState('speaking');
    src.onended = () => {
      activeSources.delete(src);
      if (!activeSources.size && callActive && activeMode === 'gemini') setCallState('listening');
    };
  }

  function stopPlayback() {
    activeSources.forEach((s) => { try { s.stop(); s.disconnect(); } catch {} });
    activeSources.clear();
    if (playbackCtx) nextPlayTime = playbackCtx.currentTime;
    if (window.speechSynthesis) try { window.speechSynthesis.cancel(); } catch {}
    isBrowserSpeaking = false;
    aiEnergy = 0;
    if (callActive) setCallState('listening');
  }

  async function startMic(onChunk) {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    captureCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (captureCtx.state === 'suspended') await captureCtx.resume();
    const src = captureCtx.createMediaStreamSource(micStream);
    if (captureCtx.audioWorklet) {
      try {
        await captureCtx.audioWorklet.addModule('./audio-worklet.js');
        captureNode = new AudioWorkletNode(captureCtx, 'pcm-capture-processor');
        captureNode.port.onmessage = (e) => {
          userEnergy = isMuted ? 0 : Math.min(1, e.data.rms * 5.2);
          if (!isMuted && callActive) onChunk(e.data.pcmBuffer);
        };
        src.connect(captureNode);
        captureNode.connect(captureCtx.destination);
        return;
      } catch {}
    }
    fallbackProc = captureCtx.createScriptProcessor(2048, 1, 1);
    const ratio = captureCtx.sampleRate / 16000;
    let idx = 0;
    let q = [];
    fallbackProc.onaudioprocess = (e) => {
      const inp = e.inputBuffer.getChannelData(0);
      while (idx < inp.length) {
        const s = Math.max(-1, Math.min(1, inp[Math.floor(idx)]));
        q.push(s < 0 ? s * 0x8000 : s * 0x7fff);
        idx += ratio;
      }
      idx -= inp.length;
      if (q.length >= 1024) {
        const i16 = new Int16Array(q.splice(0, 1024));
        let sum = 0;
        for (let i = 0; i < i16.length; i++) { const n = i16[i] / 0x8000; sum += n * n; }
        userEnergy = isMuted ? 0 : Math.min(1, Math.sqrt(sum / i16.length) * 5.2);
        if (!isMuted && callActive) onChunk(i16.buffer);
      }
    };
    src.connect(fallbackProc);
    fallbackProc.connect(captureCtx.destination);
  }

  function startTimer() {
    callStartTime = Date.now();
    $('callTimer').textContent = '00:00';
    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      $('callTimer').textContent = formatDuration(Math.floor((Date.now() - callStartTime) / 1000));
    }, 1000);
  }

  async function handleLiveToolCall(toolCall) {
    const responses = [];
    for (const fc of toolCall.functionCalls || []) {
      let result = {};
      try {
        if (fc.name === 'run_autonomous_agent') {
          showToast('লাইভ কল থেকে এজেন্ট কাজ শুরু করেছে...');
          appendTranscript('ai', `কাজ শুরু করছি: ${fc.args?.prompt || ''}`);
          result = await runAgentTask(fc.args?.prompt || '', { fromVoice: true });
        } else if (fc.name === 'list_built_projects') {
          const r = await fetch('/api/workspace/projects');
          result = await r.json();
        } else if (fc.name === 'verify_project') {
          const r = await fetch('/api/workspace/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project: fc.args?.project }),
          });
          result = await r.json();
        }
      } catch (err) {
        result = { ok: false, error: err.message };
      }
      responses.push({ name: fc.name, id: fc.id, response: { result } });
    }
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
    }
  }

  async function startGeminiLiveProxyCall() {
    activeMode = 'gemini';
    ensurePlaybackCtx();
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const prefModel = vaultState?.preferredLiveModel || 'gemini-live-1';
    ws = new WebSocket(`${proto}://${window.location.host}/ws/live?model=${encodeURIComponent(prefModel)}`);

    ws.onopen = () => {
      const p = PERSONAS[vaultState?.persona || 'assistant'] || PERSONAS.assistant;
      const sysText =
        p.prompt(vaultState?.agentName || p.defaultName, vaultState?.userName || '', vaultState?.pronoun || 'তুমি') +
        (vaultState?.customInstruction ? `\nঅতিরিক্ত নির্দেশনা: ${vaultState.customInstruction}` : '');
      ws.send(
        JSON.stringify({
          setup: {
            model: `models/${prefModel}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: vaultState?.voice || p.defaultVoice },
                },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            tools: [{ functionDeclarations: LIVE_VOICE_TOOLS }],
            systemInstruction: { parts: [{ text: sysText }] },
          },
        })
      );
    };

    ws.onmessage = async (event) => {
      const raw = typeof event.data === 'string' ? event.data : await event.data.text();
      const msg = JSON.parse(raw);

      if (msg._proxyInfo) {
        const pill = $('liveEnginePill');
        pill.hidden = false;
        if (msg._proxyInfo.type === 'connected') {
          pill.textContent = `${msg._proxyInfo.model} · Key #${msg._proxyInfo.keySlot}`;
        } else if (msg._proxyInfo.type === 'failover') {
          pill.textContent = `ফেইলওভার: ${msg._proxyInfo.failedModel} (#${msg._proxyInfo.failedSlot}) → পরবর্তী`;
        } else {
          pill.textContent = `সংযুক্ত হচ্ছে: ${msg._proxyInfo.model} · Key #${msg._proxyInfo.keySlot}`;
        }
        return;
      }

      if (msg.error) {
        showToast(msg.error.message || 'লাইভ কলে সমস্যা হয়েছে', true);
        return;
      }

      if (msg.setupComplete) {
        setCallState('listening');
        startTimer();
        try {
          await startMic((pcmBuf) => {
            if (ws?.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  realtimeInput: { audio: { data: b64FromBuffer(pcmBuf), mimeType: 'audio/pcm;rate=16000' } },
                })
              );
            }
          });
        } catch {
          showToast('মাইক্রোফোন চালু করা যায়নি—ট্রান্সক্রিপ্ট চ্যাটে লিখে কথা বলুন', true);
        }
        if (vaultState?.autoGreet !== false && ws?.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              realtimeInput: { text: 'কলটা মাত্র কানেক্ট হয়েছে। একজন কাছের মানুষের মতো স্বাভাবিক বাংলায় ছোট্ট করে হ্যালো বলে কুশল বিনিময় করো।' },
            })
          );
        }
        return;
      }

      if (msg.toolCall) {
        handleLiveToolCall(msg.toolCall);
        return;
      }

      const sc = msg.serverContent;
      if (!sc) return;

      if (sc.interrupted) {
        stopPlayback();
        curAiBuf = '';
        curAiEl = null;
        return;
      }
      if (sc.inputTranscription?.text) {
        curUserBuf += sc.inputTranscription.text;
        setLiveCaption('user', curUserBuf);
        if (!curUserEl) curUserEl = appendTranscript('user', curUserBuf);
        else curUserEl.textContent = curUserBuf;
      }
      if (sc.modelTurn?.parts) {
        for (const part of sc.modelTurn.parts) {
          if (part.inlineData?.data) {
            if (curUserBuf.trim()) { transcript.push({ role: 'user', text: curUserBuf.trim() }); curUserBuf = ''; curUserEl = null; }
            queuePcm24k(part.inlineData.data);
          }
        }
      }
      if (sc.outputTranscription?.text) {
        curAiBuf += sc.outputTranscription.text;
        setLiveCaption('ai', curAiBuf);
        if (!curAiEl) curAiEl = appendTranscript('ai', curAiBuf);
        else curAiEl.textContent = curAiBuf;
      }
      if (sc.turnComplete) {
        if (curUserBuf.trim()) { transcript.push({ role: 'user', text: curUserBuf.trim() }); curUserBuf = ''; curUserEl = null; }
        if (curAiBuf.trim()) { transcript.push({ role: 'ai', text: curAiBuf.trim() }); curAiBuf = ''; curAiEl = null; }
        if (!activeSources.size && callActive) setCallState('listening');
      }
    };

    ws.onclose = () => {
      if (!closingIntentionally && callActive) {
        showToast('কল বিচ্ছিন্ন হয়েছে');
        endCall();
      }
    };
  }

  function browserDemoReply(text) {
    browserTurn += 1;
    const t = text.toLowerCase();
    if (/হ্যালো|হাই|সালাম|hi|hello/.test(t)) return 'হ্যালো! আমি ফ্রি ডেমো মোডে আছি। Settings থেকে ১–১০টি Gemini API Key দিলে আমি একদম মানুষের মতো কথা বলবো ও তোমার জন্য অ্যাপ বানাতে পারবো!';
    if (/কেমন আছ|kemon/.test(t)) return 'আমি ভালো আছি! তোমার দিনটা কেমন কাটছে?';
    const pool = [
      'হুঁ, বুঝতে পেরেছি! আসল মানুষের মতো কথা বলতে ও কোডিং টুল চালাতে Settings → ১০টি API Key-তে একটি Key বসিয়ে নাও।',
      'দারুণ কথা! আর কী জানতে বা বানাতে চাও?',
    ];
    return pool[browserTurn % pool.length];
  }

  function speakBrowser(text) {
    return new Promise((res) => {
      if (!isSpeakerOn || !('speechSynthesis' in window)) return res();
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const v = window.speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith('bn'));
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'bn-BD';
      isBrowserSpeaking = true;
      setCallState('speaking');
      const iv = setInterval(() => { aiEnergy = isBrowserSpeaking ? 0.3 + Math.random() * 0.4 : 0; }, 95);
      u.onend = u.onerror = () => {
        clearInterval(iv);
        isBrowserSpeaking = false;
        aiEnergy = 0;
        if (callActive) setCallState('listening');
        res();
      };
      window.speechSynthesis.speak(u);
    });
  }

  async function startBrowserDemoCall() {
    activeMode = 'browser';
    $('liveEnginePill').hidden = false;
    $('liveEnginePill').textContent = 'ফ্রি ব্রাউজার ডেমো (Key ছাড়া)';
    startTimer();
    setCallState('listening');

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      recognition = new SR();
      recognition.lang = 'bn-BD';
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.onresult = (e) => {
        if (isMuted) return;
        let fin = '';
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const phrase = e.results[i][0].transcript;
          if (e.results[i].isFinal) fin += phrase;
          else interim += phrase;
        }
        if (interim) { if (isBrowserSpeaking) stopPlayback(); setLiveCaption('user', interim); }
        if (fin.trim()) {
          if (isBrowserSpeaking) stopPlayback();
          appendTranscript('user', fin.trim());
          transcript.push({ role: 'user', text: fin.trim() });
          const r = browserDemoReply(fin.trim());
          appendTranscript('ai', r);
          transcript.push({ role: 'ai', text: r });
          setLiveCaption('ai', r);
          speakBrowser(r);
        }
      };
      recognition.onend = () => { if (callActive && activeMode === 'browser' && !closingIntentionally) try { recognition.start(); } catch {} };
      try { recognition.start(); } catch {}
    }

    const greet = browserDemoReply('হ্যালো');
    appendTranscript('ai', greet);
    transcript.push({ role: 'ai', text: greet });
    setLiveCaption('ai', greet);
    await speakBrowser(greet);
  }

  async function startCall() {
    if (callActive) return;
    closingIntentionally = false;
    callActive = true;
    isMuted = false;
    transcript = [];
    curUserBuf = '';
    curAiBuf = '';
    curUserEl = null;
    curAiEl = null;
    $('transcriptList').innerHTML = '';
    $('transcriptEmpty').hidden = false;
    setCallState('connecting');

    if ((vaultState?.configuredCount || 0) > 0) {
      await startGeminiLiveProxyCall();
    } else {
      await startBrowserDemoCall();
    }
  }

  function endCall() {
    closingIntentionally = true;
    callActive = false;
    clearInterval(timerInterval);
    stopPlayback();
    if (captureNode) { try { captureNode.disconnect(); } catch {} captureNode = null; }
    if (fallbackProc) { try { fallbackProc.disconnect(); } catch {} fallbackProc = null; }
    if (captureCtx) { captureCtx.close().catch(() => {}); captureCtx = null; }
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    if (recognition) { try { recognition.onend = null; recognition.stop(); } catch {} recognition = null; }
    if (ws) { try { ws.close(1000, 'Ended'); } catch {} ws = null; }
    if (playbackCtx) { playbackCtx.close().catch(() => {}); playbackCtx = null; playbackAnalyser = null; playbackGain = null; }
    $('liveEnginePill').hidden = true;
    activeMode = null;
    userEnergy = 0;
    setLiveCaption('', '');
    setCallState('idle');
  }

  // ---- ORB RENDERER ----
  function startOrbLoop() {
    const canvas = $('orbCanvas');
    const ctx = canvas.getContext('2d');
    const freq = new Uint8Array(128);
    let time = 0;
    function frame() {
      time += 0.018;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = canvas.clientWidth || 256;
      if (canvas.width !== Math.floor(size * dpr) || canvas.height !== Math.floor(size * dpr)) {
        canvas.width = Math.floor(size * dpr);
        canvas.height = Math.floor(size * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      if (playbackAnalyser && activeSources.size) {
        playbackAnalyser.getByteFrequencyData(freq);
        let sum = 0;
        for (let i = 0; i < 48; i++) sum += freq[i];
        aiEnergy = Math.min(1, sum / (48 * 190));
      } else if (!isBrowserSpeaking) aiEnergy *= 0.85;

      const target = callState === 'speaking' ? Math.max(0.18, aiEnergy) : callState === 'listening' ? Math.max(0.06, userEnergy) : callState === 'thinking' ? 0.2 : 0.04;
      smoothEnergy += (target - smoothEnergy) * 0.16;

      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.295;
      const isSpeak = callState === 'speaking';
      const glow = isSpeak ? 'rgba(244, 178, 84,' : 'rgba(46, 196, 152,';

      const halo = ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, baseR * (1.72 + smoothEnergy * 0.52));
      halo.addColorStop(0, `${glow} ${0.22 + smoothEnergy * 0.22})`);
      halo.addColorStop(1, `${glow} 0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, baseR * (1.72 + smoothEnergy * 0.52), 0, Math.PI * 2);
      ctx.fill();

      for (let r = 0; r < 3; r++) {
        const ph = (time * (isSpeak ? 1.4 : 0.7) + r) % 3;
        ctx.strokeStyle = `${glow} ${Math.max(0, (1 - ph / 3) * (0.14 + smoothEnergy * 0.28)).toFixed(3)})`;
        ctx.lineWidth = isSpeak ? 1.6 : 1.1;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * (1.06 + ph * (0.18 + smoothEnergy * 0.2)), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.beginPath();
      const amp = baseR * (0.032 + smoothEnergy * 0.145);
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * Math.PI * 2;
        const rr = baseR * (1 + smoothEnergy * 0.15) + (Math.sin(a * 3 + time * 1.9) + Math.cos(a * 5 - time * 1.3) * 0.55) * amp * 0.5;
        if (i === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.closePath();
      const grad = ctx.createRadialGradient(cx - baseR * 0.28, cy - baseR * 0.3, baseR * 0.12, cx, cy, baseR * 1.25);
      grad.addColorStop(0, isSpeak ? 'rgba(246,185,92,0.95)' : 'rgba(46,196,152,0.92)');
      grad.addColorStop(0.68, isSpeak ? 'rgba(46,196,152,0.88)' : 'rgba(19,134,118,0.84)');
      grad.addColorStop(1, 'rgba(12,46,46,0.95)');
      ctx.fillStyle = grad;
      ctx.fill();

      const bars = 7;
      const gap = 8;
      const tw = (bars - 1) * gap;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      for (let i = 0; i < bars; i++) {
        const d = Math.abs(i - 3);
        const w = Math.abs(Math.sin(time * (isSpeak ? 6.2 : 3.4) + i * 0.72));
        const h = Math.max(6, (1 - d * 0.18) * (10 + smoothEnergy * 44 * (0.45 + w * 0.65)));
        ctx.beginPath();
        ctx.roundRect(cx - tw / 2 + i * gap - 2, cy - h / 2, 4, h, 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    frame();
  }

  // ---- INIT ----
  document.addEventListener('DOMContentLoaded', async () => {
    $('voiceSelect').innerHTML = VOICES.map((v) => `<option value="${v.id}">${escapeHtml(v.label)}</option>`).join('');
    await loadBackendState();
    setCallState('idle');
    startOrbLoop();

    // Tab switching
    document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    document.querySelectorAll('.subtab-btn').forEach((b) => b.addEventListener('click', () => switchSubtab(b.dataset.subtab)));

    // Call controls
    $('callBtn').addEventListener('click', () => (callActive ? endCall() : startCall()));
    $('orbCanvas').addEventListener('click', () => (!callActive ? startCall() : callState === 'speaking' && stopPlayback()));
    $('muteBtn').addEventListener('click', () => {
      isMuted = !isMuted;
      $('muteBtn').classList.toggle('is-toggled', isMuted);
      $('muteBtn').querySelector('.ctrl-label').textContent = isMuted ? 'আনমিউট' : 'মিউট';
      if (callActive && callState === 'listening') setCallState('listening');
    });
    $('speakerBtn').addEventListener('click', () => {
      isSpeakerOn = !isSpeakerOn;
      if (playbackGain) playbackGain.gain.value = isSpeakerOn ? 1 : 0;
      $('speakerBtn').classList.toggle('is-toggled', !isSpeakerOn);
      $('speakerBtn').querySelector('.ctrl-label').textContent = isSpeakerOn ? 'স্পিকার' : 'সাইলেন্ট';
    });
    $('interruptBtn').addEventListener('click', stopPlayback);
    $('transcriptToggleBtn').addEventListener('click', () => $('transcriptPanel').classList.toggle('open'));
    $('closeTranscriptBtn').addEventListener('click', () => $('transcriptPanel').classList.remove('open'));
    $('downloadTranscriptBtn').addEventListener('click', () => {
      if (!transcript.length) return showToast('কোনো ট্রান্সক্রিপ্ট নেই');
      const blob = new Blob([transcript.map((m) => `${m.role === 'user' ? 'আপনি' : vaultState?.agentName || 'রাহি'}: ${m.text}`).join('\n\n')], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bangla-call-transcript.txt';
      a.click();
    });
    $('textForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const txt = $('textInput').value.trim();
      if (!txt) return;
      $('textInput').value = '';
      if (!callActive) await startCall();
      if (activeMode === 'gemini' && ws?.readyState === WebSocket.OPEN) {
        appendTranscript('user', txt);
        transcript.push({ role: 'user', text: txt });
        setCallState('thinking');
        ws.send(JSON.stringify({ realtimeInput: { text: txt } }));
      } else {
        stopPlayback();
        appendTranscript('user', txt);
        const r = browserDemoReply(txt);
        appendTranscript('ai', r);
        await speakBrowser(r);
      }
    });

    // Agent Studio form
    $('agentForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const txt = $('agentPromptInput').value.trim();
      if (!txt) return;
      $('agentPromptInput').value = '';
      runAgentTask(txt);
    });
    $('agentPromptInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        $('agentForm').dispatchEvent(new Event('submit'));
      }
    });
    document.querySelectorAll('.prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('agentPromptInput').value = chip.dataset.prompt;
        $('agentPromptInput').focus();
      });
    });
    $('clearAgentChatBtn').addEventListener('click', () => {
      agentHistory = [];
      $('agentFeed').innerHTML = '';
      const empty = document.createElement('div');
      empty.id = 'agentEmptyState';
      empty.className = 'agent-empty';
      empty.innerHTML = '<h3>নতুন সেশন শুরু হয়েছে</h3><p>আপনার পরবর্তী অ্যাপ বা কাজের নির্দেশনা লিখুন।</p>';
      $('agentFeed').appendChild(empty);
    });

    // Builds
    $('refreshBuildsBtn').addEventListener('click', loadBuilds);

    // Modals
    $('settingsBtn').addEventListener('click', openSettings);
    $('closeSettingsBtn').addEventListener('click', closeSettings);
    $('saveSettingsBtn').addEventListener('click', saveAllSettings);
    $('settingsOverlay').addEventListener('click', (e) => { if (e.target === $('settingsOverlay')) closeSettings(); });
    $('closePreviewBtn').addEventListener('click', closePreview);
    $('previewOverlay').addEventListener('click', (e) => { if (e.target === $('previewOverlay')) closePreview(); });

    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => window.speechSynthesis.getVoices();
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSettings();
        closePreview();
        $('transcriptPanel').classList.remove('open');
      }
    });
  });
})();
