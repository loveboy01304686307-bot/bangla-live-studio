import { AGENT_FUNCTION_DECLARATIONS, executeAgentTool } from './agentTools.mjs';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_AGENT_STEPS = 20;

function buildAgentSystemPrompt(vaultState, workspaceDir) {
  const name = vaultState.agentName || 'রাহি';
  const pronoun = vaultState.pronoun || 'তুমি';
  return `তুমি "${name}" — Google Antigravity-র মতো একজন অত্যন্ত দক্ষ, সতর্ক ও স্বয়ংসম্পূর্ণ (autonomous) সফটওয়্যার ইঞ্জিনিয়ারিং ও বাংলা ভয়েস এজেন্ট।
তোমার কাছে এই PC-তে বাস্তব টুল আছে (workspace: ${workspaceDir}):
- list_files, read_file, write_file, edit_file, delete_file, search_code
- run_command (টার্মিনালে npm/node/python/build/test চালানোর জন্য)
- verify_project (অটোমেটিক সিনট্যাক্স, JSON, HTML script ও build চেক)
- create_project_zip (তৈরি অ্যাপকে ডাউনলোডযোগ্য .zip বানানোর জন্য)
- web_fetch (ডকুমেন্টেশন দেখার জন্য)
- list_built_projects

কাজের কঠোর নিয়ম (ভুল শূন্য রাখার জন্য):
১. যেকোনো অ্যাপ বা ওয়েব অ্যাপ বানাতে বললে প্রথমে সুন্দর ফোল্ডার নাম ঠিক করো (যেমন: "expense-tracker", "bangla-calculator") এবং সব ফাইল ওই ফোল্ডারের ভেতরে তৈরি করো।
২. কখনোই প্লেসহোল্ডার কোড, "TODO" বা অসম্পূর্ণ ফাংশন লিখবে না—সম্পূর্ণ, চালু ও সুন্দর (responsive, modern UI) অ্যাপ তৈরি করবে।
৩. আগে থেকে থাকা ফাইল এডিট করার আগে read_file দিয়ে পড়বে এবং সম্ভব হলে edit_file ব্যবহার করবে।
৪. সব ফাইল তৈরি/আপডেট শেষ হলে অবশ্যই **verify_project** কল করে নিজে টেস্ট করবে। যদি কোনো এরর আসে, নিজেই ঠিক করে আবার verify_project চালাবে যতক্ষণ না 100% পাস করে।
৫. যাচাই সফল হলে **create_project_zip** কল করে অ্যাপটি .zip প্যাকেজ করে দেবে, যাতে ইউজার এক ক্লিকেই ডাউনলোড করতে পারে।
৬. ইউজারের সাথে "${pronoun}" বলে স্পষ্ট, আন্তরিক ও সংক্ষিপ্ত বাংলায় কথা বলবে।`;
}

async function callGeminiWithFailover({
  vault,
  contents,
  systemInstruction,
  preferredModel,
  emit,
}) {
  const keys = vault.getActiveKeys();
  if (keys.length === 0) {
    throw new Error('কোনো Gemini API Key পাওয়া যায়নি। Settings-এ গিয়ে অন্তত ১টি (সর্বোচ্চ ১০টি) API Key যোগ করুন।');
  }
  const models = vault.getCodingModelChain(preferredModel);
  const errors = [];

  for (const modelId of models) {
    let modelUnavailable = false;
    for (const keyInfo of keys) {
      const url = `${GEMINI_API_BASE}/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(keyInfo.key)}`;
      const body = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ functionDeclarations: AGENT_FUNCTION_DECLARATIONS }],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: 16384,
        },
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 90_000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timer);

        const data = await res.json().catch(() => ({}));
        if (res.ok && data.candidates && data.candidates.length > 0) {
          vault.markKeySuccess(keyInfo.index);
          return { data, modelId, keySlot: keyInfo.slot };
        }

        const errMsg = data?.error?.message || `HTTP ${res.status}`;
        errors.push(`${modelId} [Key #${keyInfo.slot}]: ${errMsg}`);

        const lower = errMsg.toLowerCase();
        // If model itself is not found/supported, immediately try next upgraded model
        if (res.status === 404 || lower.includes('not found') || lower.includes('not supported') || lower.includes('does not exist')) {
          vault.markModelUnavailable(modelId);
          modelUnavailable = true;
          emit?.({
            type: 'model_switch',
            from: modelId,
            reason: `মডেল পাওয়া যায়নি—পরবর্তী মডেলে যাচ্ছে (${errMsg.slice(0, 80)})`,
          });
          break;
        }

        // Auth or quota failure -> rotate key
        vault.markKeyFailure(keyInfo.index, res.status, errMsg);
        emit?.({
          type: 'key_switch',
          model: modelId,
          slot: keyInfo.slot,
          reason: `Key #${keyInfo.slot} ব্যর্থ (${res.status})—পরের Key চেষ্টা করছে`,
        });
      } catch (err) {
        clearTimeout(timer);
        const msg = err.name === 'AbortError' ? 'Request timeout (90s)' : err.message;
        errors.push(`${modelId} [Key #${keyInfo.slot}]: ${msg}`);
        vault.markKeyFailure(keyInfo.index, 0, msg);
        emit?.({
          type: 'key_switch',
          model: modelId,
          slot: keyInfo.slot,
          reason: `Key #${keyInfo.slot} সংযোগ এরর—পরের Key চেষ্টা করছে`,
        });
      }
    }

    if (!modelUnavailable) {
      emit?.({
        type: 'model_switch',
        from: modelId,
        reason: `${modelId} সব Key-তে ব্যর্থ—পরবর্তী মডেলে সুইচ করছে`,
      });
    }
  }

  throw new Error(`সব Gemini মডেল ও API Key চেষ্টা করেও কাজ হয়নি।\nশেষ এরর: ${errors.slice(-2).join(' | ')}`);
}

export async function runAutonomousAgent({
  prompt,
  history = [],
  preferredModel,
  vault,
  workspaceDir,
  exportsDir,
  emit,
}) {
  const vaultState = vault.getPublicState();
  const systemInstruction = buildAgentSystemPrompt(vaultState, workspaceDir);

  // Convert lightweight chat history into Gemini contents
  const contents = [];
  for (const h of history.slice(-10)) {
    if (!h?.text) continue;
    contents.push({
      role: h.role === 'assistant' || h.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(h.text).slice(0, 6000) }],
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: String(prompt) }],
  });

  emit({ type: 'status', text: 'পরিকল্পনা ও উপযুক্ত Gemini মডেল নির্বাচন করছে...' });

  const downloads = [];
  let finalModel = '';
  let finalKeySlot = 1;
  let finalText = '';
  let totalToolCalls = 0;

  for (let step = 1; step <= MAX_AGENT_STEPS; step++) {
    const { data, modelId, keySlot } = await callGeminiWithFailover({
      vault,
      contents,
      systemInstruction,
      preferredModel,
      emit,
    });
    finalModel = modelId;
    finalKeySlot = keySlot;

    emit({ type: 'active_engine', model: modelId, keySlot, step });

    const candidate = data.candidates[0];
    const modelContent = candidate.content || { role: 'model', parts: [] };
    const parts = Array.isArray(modelContent.parts) ? modelContent.parts : [];

    // Push model turn verbatim (preserves thought signatures if any)
    contents.push({ role: 'model', parts });

    const textParts = parts.filter((p) => typeof p.text === 'string' && p.text.trim());
    const fnCalls = parts.filter((p) => p.functionCall && p.functionCall.name);

    if (textParts.length > 0) {
      const joined = textParts.map((p) => p.text).join('\n');
      finalText = joined;
      emit({ type: 'assistant_text', text: joined, step, model: modelId, keySlot });
    }

    if (fnCalls.length === 0) {
      break;
    }

    const responseParts = [];
    for (const part of fnCalls) {
      const fc = part.functionCall;
      totalToolCalls += 1;
      emit({
        type: 'tool_call',
        step,
        name: fc.name,
        args: summarizeArgs(fc.name, fc.args),
      });

      let result;
      try {
        result = await executeAgentTool(fc.name, fc.args || {}, { workspaceDir, exportsDir });
      } catch (err) {
        result = { ok: false, error: err.message };
      }

      if (fc.name === 'create_project_zip' && result.ok && result.downloadUrl) {
        downloads.push({
          project: result.project,
          downloadUrl: result.downloadUrl,
          previewUrl: result.previewUrl,
          sizeBytes: result.sizeBytes,
        });
        emit({ type: 'download_ready', ...result });
      }

      emit({
        type: 'tool_result',
        step,
        name: fc.name,
        ok: Boolean(result.ok),
        summary: summarizeResult(fc.name, result),
      });

      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: { result },
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  const summary = {
    text: finalText || 'কাজ সম্পন্ন হয়েছে।',
    model: finalModel,
    keySlot: finalKeySlot,
    totalToolCalls,
    downloads,
  };
  emit({ type: 'done', ...summary });
  return summary;
}

function summarizeArgs(name, args = {}) {
  if (name === 'write_file') return { path: args.path, bytes: String(args.content || '').length };
  if (name === 'edit_file') return { path: args.path };
  if (name === 'run_command') return { command: args.command, cwd: args.cwd || '.' };
  return args;
}

function summarizeResult(name, res = {}) {
  if (!res.ok) return `ত্রুটি: ${String(res.error || res.stderr || 'ব্যর্থ').slice(0, 140)}`;
  if (name === 'write_file') return `${res.path} তৈরি হয়েছে (${res.bytes} bytes)`;
  if (name === 'edit_file') return `${res.path} আপডেট হয়েছে`;
  if (name === 'list_files') return `${res.count}টি ফাইল/ফোল্ডার`;
  if (name === 'verify_project') return `যাচাই সফল (${res.passedCount}/${res.totalCount} পাস)`;
  if (name === 'create_project_zip') return `${res.project}.zip প্রস্তুত (${Math.max(1, Math.round(res.sizeBytes / 1024))} KB)`;
  if (name === 'run_command') return (res.stdout || 'সফলভাবে সম্পন্ন').trim().slice(0, 140);
  if (name === 'search_code') return `${res.count}টি ম্যাচ পাওয়া গেছে`;
  if (name === 'list_built_projects') return `${(res.projects || []).length}টি প্রোজেক্ট`;
  return 'সম্পন্ন';
}
