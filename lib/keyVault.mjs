import fs from 'node:fs';
import path from 'node:path';
import {
  CODING_MODELS,
  LIVE_MODELS,
  getDefaultCodingChain,
  getDefaultLiveChain,
  buildOrderedChain,
} from './models.mjs';

const MAX_KEYS = 10;
const COOLDOWN_MS_QUOTA = 60_000; // 1 min cooldown on 429/rate-limit
const COOLDOWN_MS_MODEL = 5 * 60_000; // 5 min cooldown if a model is 404/unavailable

function maskKey(key) {
  if (!key || typeof key !== 'string') return '';
  const trimmed = key.trim();
  if (trimmed.length <= 10) return '••••••••';
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

export class KeyVault {
  constructor(dataDir, envFallbackKey = '') {
    this.dataDir = dataDir;
    this.vaultPath = path.join(dataDir, 'vault.json');
    this.envFallbackKey = (envFallbackKey || '').trim();
    this.runtimeKeyStatus = new Map(); // slotIndex -> { status, cooldownUntil, lastError, successCount, failCount, lastUsed }
    this.runtimeModelCooldown = new Map(); // modelId -> cooldownUntil
    this.roundRobinCursor = 0;

    fs.mkdirSync(dataDir, { recursive: true });
    this.data = this._load();
  }

  _defaultData() {
    const keys = Array.from({ length: MAX_KEYS }, (_, i) => ({
      slot: i + 1,
      label: `কী #${i + 1}`,
      value: i === 0 && this.envFallbackKey ? this.envFallbackKey : '',
      enabled: true,
    }));
    return {
      keys,
      autoRotateKeys: true,
      autoFallbackModels: true,
      preferredCodingModel: 'gemini-4-carbon',
      preferredLiveModel: 'gemini-live-1',
      codingModelChain: getDefaultCodingChain(),
      liveModelChain: getDefaultLiveChain(),
      voice: 'Aoede',
      persona: 'assistant',
      agentName: 'রাহি',
      userName: '',
      pronoun: 'তুমি',
      customInstruction: '',
      autoGreet: true,
    };
  }

  _load() {
    try {
      if (!fs.existsSync(this.vaultPath)) {
        return this._defaultData();
      }
      const raw = JSON.parse(fs.readFileSync(this.vaultPath, 'utf8'));
      const def = this._defaultData();
      const mergedKeys = Array.from({ length: MAX_KEYS }, (_, i) => {
        const existing = Array.isArray(raw.keys) ? raw.keys[i] : null;
        return {
          slot: i + 1,
          label: existing?.label || `কী #${i + 1}`,
          value: typeof existing?.value === 'string' ? existing.value.trim() : '',
          enabled: existing?.enabled !== false,
        };
      });
      if (mergedKeys.every((k) => !k.value) && this.envFallbackKey) {
        mergedKeys[0].value = this.envFallbackKey;
      }
      return {
        ...def,
        ...raw,
        keys: mergedKeys,
        codingModelChain:
          Array.isArray(raw.codingModelChain) && raw.codingModelChain.length > 0
            ? raw.codingModelChain
            : def.codingModelChain,
        liveModelChain:
          Array.isArray(raw.liveModelChain) && raw.liveModelChain.length > 0
            ? raw.liveModelChain
            : def.liveModelChain,
      };
    } catch {
      return this._defaultData();
    }
  }

  _save() {
    fs.writeFileSync(this.vaultPath, JSON.stringify(this.data, null, 2), 'utf8');
  }

  getPublicState() {
    const now = Date.now();
    const keys = this.data.keys.map((k, idx) => {
      const rt = this.runtimeKeyStatus.get(idx) || {};
      let status = 'empty';
      if (k.value) {
        if (!k.enabled) status = 'disabled';
        else if (rt.invalid) status = 'invalid';
        else if (rt.cooldownUntil && rt.cooldownUntil > now) status = 'cooldown';
        else status = 'ready';
      }
      return {
        slot: k.slot,
        label: k.label,
        masked: maskKey(k.value),
        hasKey: Boolean(k.value),
        enabled: k.enabled,
        status,
        cooldownSec: rt.cooldownUntil && rt.cooldownUntil > now ? Math.ceil((rt.cooldownUntil - now) / 1000) : 0,
        lastError: rt.lastError || '',
        successCount: rt.successCount || 0,
        failCount: rt.failCount || 0,
      };
    });

    const configuredCount = keys.filter((k) => k.hasKey && k.enabled).length;

    return {
      maxKeys: MAX_KEYS,
      configuredCount,
      keys,
      autoRotateKeys: this.data.autoRotateKeys !== false,
      autoFallbackModels: this.data.autoFallbackModels !== false,
      preferredCodingModel: this.data.preferredCodingModel || 'gemini-4-carbon',
      preferredLiveModel: this.data.preferredLiveModel || 'gemini-live-1',
      codingModelChain: this.data.codingModelChain,
      liveModelChain: this.data.liveModelChain,
      voice: this.data.voice || 'Aoede',
      persona: this.data.persona || 'assistant',
      agentName: this.data.agentName || 'রাহি',
      userName: this.data.userName || '',
      pronoun: this.data.pronoun || 'তুমি',
      customInstruction: this.data.customInstruction || '',
      autoGreet: this.data.autoGreet !== false,
      modelHealth: Object.fromEntries(
        [...CODING_MODELS, ...LIVE_MODELS].map((m) => {
          const until = this.runtimeModelCooldown.get(m.id) || 0;
          return [m.id, until > now ? Math.ceil((until - now) / 1000) : 0];
        })
      ),
    };
  }

  update(payload = {}) {
    if (Array.isArray(payload.keys)) {
      for (let i = 0; i < payload.keys.length; i++) {
        const incoming = payload.keys[i];
        if (!incoming) continue;
        const targetIdx =
          Number.isInteger(incoming.slot) && incoming.slot >= 1 && incoming.slot <= MAX_KEYS
            ? incoming.slot - 1
            : i;
        if (targetIdx < 0 || targetIdx >= MAX_KEYS) continue;
        const current = this.data.keys[targetIdx];
        if (typeof incoming.label === 'string' && incoming.label.trim()) {
          current.label = incoming.label.trim().slice(0, 32);
        }
        if (typeof incoming.enabled === 'boolean') {
          current.enabled = incoming.enabled;
        }
        // Only overwrite key value when explicitly supplied (clear=true wipes it)
        if (incoming.clear === true) {
          current.value = '';
          this.runtimeKeyStatus.delete(targetIdx);
        } else if (typeof incoming.value === 'string' && incoming.value.trim() && !incoming.value.includes('••')) {
          current.value = incoming.value.trim();
          this.runtimeKeyStatus.delete(targetIdx);
        }
      }
    }

    const boolFields = ['autoRotateKeys', 'autoFallbackModels', 'autoGreet'];
    for (const f of boolFields) {
      if (typeof payload[f] === 'boolean') this.data[f] = payload[f];
    }

    const strFields = [
      'preferredCodingModel',
      'preferredLiveModel',
      'voice',
      'persona',
      'agentName',
      'userName',
      'pronoun',
      'customInstruction',
    ];
    for (const f of strFields) {
      if (typeof payload[f] === 'string') this.data[f] = payload[f].trim();
    }

    if (Array.isArray(payload.codingModelChain)) {
      this.data.codingModelChain = payload.codingModelChain.filter((x) => typeof x === 'string');
    }
    if (Array.isArray(payload.liveModelChain)) {
      this.data.liveModelChain = payload.liveModelChain.filter((x) => typeof x === 'string');
    }

    this._save();
    return this.getPublicState();
  }

  getActiveKeys() {
    const now = Date.now();
    const all = [];
    for (let i = 0; i < this.data.keys.length; i++) {
      const k = this.data.keys[i];
      if (!k.value || !k.enabled) continue;
      const rt = this.runtimeKeyStatus.get(i) || {};
      if (rt.invalid) continue;
      const inCooldown = Boolean(rt.cooldownUntil && rt.cooldownUntil > now);
      all.push({ index: i, slot: k.slot, label: k.label, key: k.value, inCooldown });
    }
    if (all.length === 0) return [];

    // Rotate starting slot for balanced usage if auto-rotate enabled
    if (this.data.autoRotateKeys && all.length > 1) {
      const offset = this.roundRobinCursor % all.length;
      this.roundRobinCursor = (this.roundRobinCursor + 1) % all.length;
      const rotated = [...all.slice(offset), ...all.slice(0, offset)];
      return [...rotated.filter((x) => !x.inCooldown), ...rotated.filter((x) => x.inCooldown)];
    }
    return [...all.filter((x) => !x.inCooldown), ...all.filter((x) => x.inCooldown)];
  }

  getKeyBySlot(slot) {
    const idx = Number(slot) - 1;
    if (idx < 0 || idx >= MAX_KEYS) return null;
    const k = this.data.keys[idx];
    if (!k?.value) return null;
    return { index: idx, slot: k.slot, label: k.label, key: k.value };
  }

  getCodingModelChain(requestedPrimary) {
    const primary = requestedPrimary || this.data.preferredCodingModel;
    if (this.data.autoFallbackModels === false) {
      return [primary || 'gemini-4-carbon'];
    }
    const ordered = buildOrderedChain(primary, this.data.codingModelChain, CODING_MODELS);
    const now = Date.now();
    return [
      ...ordered.filter((id) => (this.runtimeModelCooldown.get(id) || 0) <= now),
      ...ordered.filter((id) => (this.runtimeModelCooldown.get(id) || 0) > now),
    ];
  }

  getLiveModelChain(requestedPrimary) {
    const primary = requestedPrimary || this.data.preferredLiveModel;
    if (this.data.autoFallbackModels === false) {
      return [primary || 'gemini-live-1'];
    }
    const ordered = buildOrderedChain(primary, this.data.liveModelChain, LIVE_MODELS);
    const now = Date.now();
    return [
      ...ordered.filter((id) => (this.runtimeModelCooldown.get(id) || 0) <= now),
      ...ordered.filter((id) => (this.runtimeModelCooldown.get(id) || 0) > now),
    ];
  }

  markKeySuccess(index) {
    const rt = this.runtimeKeyStatus.get(index) || {};
    this.runtimeKeyStatus.set(index, {
      ...rt,
      invalid: false,
      cooldownUntil: 0,
      lastError: '',
      successCount: (rt.successCount || 0) + 1,
      lastUsed: Date.now(),
    });
  }

  markKeyFailure(index, httpStatus, message) {
    const rt = this.runtimeKeyStatus.get(index) || {};
    const lower = String(message || '').toLowerCase();
    const isAuth =
      httpStatus === 401 ||
      httpStatus === 403 ||
      lower.includes('api key not valid') ||
      lower.includes('invalid api key') ||
      lower.includes('permission denied');
    const isQuota =
      httpStatus === 429 ||
      lower.includes('quota') ||
      lower.includes('resource_exhausted') ||
      lower.includes('rate limit');

    this.runtimeKeyStatus.set(index, {
      ...rt,
      invalid: isAuth,
      cooldownUntil: isQuota ? Date.now() + COOLDOWN_MS_QUOTA : Date.now() + 15_000,
      lastError: String(message || `HTTP ${httpStatus}`).slice(0, 140),
      failCount: (rt.failCount || 0) + 1,
      lastUsed: Date.now(),
    });
  }

  markModelUnavailable(modelId) {
    if (!modelId) return;
    this.runtimeModelCooldown.set(modelId, Date.now() + COOLDOWN_MS_MODEL);
  }
}
