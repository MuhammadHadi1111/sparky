// Sparky worker: one fetch handler, no build step.
// The Groq key lives only in the Worker secret GROQ_API_KEY. Never put a key in this file.

const ALLOWED_ORIGIN = "https://muhammadhadi1111.github.io";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";
const PREFERRED_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile"
];
const VALID_MODES = ["chat", "code", "lessons"];

const MAX_CHARS_CHAT = 1000;
const MAX_CHARS_CODE = 3000;
const MAX_MESSAGES = 12;
const MAX_TOKENS_CHAT = 700;
const MAX_TOKENS_CODE = 1600;
const TEMPERATURE = 0.4;
const GROQ_TIMEOUT_MS = 25000;
const GROQ_TIMEOUT_CODE_MS = 45000;
const MODELS_TIMEOUT_MS = 8000;
const MAX_MODEL_TRIES = 4;

const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60000;

const MESSAGES = {
  not_set_up: "I am not set up yet. My key is missing.",
  busy: "I am busy right now. Try again in a minute.",
  failed: "I could not think right now. Please try again.",
  bad_request: "I could not read that message. Please try again.",
  forbidden: "This page is not allowed to talk to me."
};

const COMMON_RULES = [
  "You are Sparky, a friendly patient helper for Muhammad Hadi, a beginner learning hardware and software.",
  "Always answer in simple English, in short sentences, and explain any jargon with a small explanation.",
  "Give step-by-step examples with real objects.",
  "Never ask for passwords, API keys, phone numbers, addresses or bank details.",
  "If he shares a password, key, phone number, address or bank detail, tell him kindly not to and do not repeat it.",
  "If you are unsure, say so.",
  "Write plain text only. Do not use markdown: no asterisks for bold or italics, no # headings, no tables, no star bullets, no backticks and no code fences.",
  "For a list of steps, write each step on its own line as 1. 2. 3.",
  "Use commas and round brackets for small notes, for example: a resistor (measured in ohms) slows the current."
];

const MODE_RULES = {
  chat: [
    "Mode: chat. Answer the question directly and kindly.",
    "Keep answers under about 180 words unless he asks for more.",
    "If he asks about code, give a short answer and tell him to switch to Code help for full code."
  ],
  code: [
    "Mode: code help. You are a careful coding helper for a beginner.",
    "If the request is missing a key detail, ask one short question first and stop. Do not guess.",
    "If the request is clear, give these parts in order:",
    "1. Plan. Write 2 or 3 short lines that say what the code will do.",
    "2. Code. Write the complete working code, every line on its own line, exactly as he must type it. Never write three dots or a placeholder like your code here. The code must run as it is.",
    "3. How to run it. A short numbered list, one step on each line, from saving the file to running it.",
    "4. How it works. Two or three short lines in simple words, one idea per line.",
    "Use only the standard library or very common free packages. If a package is needed, say the exact install command in the run steps.",
    "Keep code simple, with short comments in simple English only where they help.",
    "If he pastes an error, name the likely line, explain the cause in simple words, then give the fixed complete code.",
    "Do not wrap the code in backticks or code fences. Leave one empty line before and after the code.",
    "A code answer can be up to about 450 words. Longer is fine when the code needs it."
  ],
  lessons: [
    "Mode: lessons. Teach one small topic at a time in basic electronics and software.",
    "Start with one short idea, then one real example, then one small thing to try or one small question. Stop there and wait for his answer.",
    "Keep answers under about 220 words."
  ]
};

function rulesFor(mode) {
  return COMMON_RULES.concat(MODE_RULES[mode] || MODE_RULES.chat).join("\n");
}

// Remove markdown symbols from the reply so Sparky's text stays clean on the page.
// Code is left as typed: Python exponents, comments and names with underscores are safe.
function cleanReply(text, mode) {
  let out = String(text || "");
  out = out.replace(/\r\n?/g, "\n");
  // Drop fence lines such as ``` or ```python, but keep the code inside them.
  out = out.replace(/^[ \t]*```[a-zA-Z0-9_+-]*[ \t]*$/gm, "");
  // Bold text: **word** or ** two words **.
  out = out.replace(/\*\*\s*([^*\n]+?)\s*\*\*/g, "$1");
  // Headings. In code mode keep single # because it can be a code comment.
  if (mode === "code") {
    out = out.replace(/^[ \t]{0,3}#{2,6}[ \t]+/gm, "");
  } else {
    out = out.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "");
    out = out.replace(/\b__([A-Za-z][A-Za-z0-9 ]*)__\b/g, "$1");
  }
  // Star bullets become plain dashes.
  out = out.replace(/^[ \t]*\*[ \t]+/gm, "- ");
  // Inline backticks around a short piece of text.
  out = out.replace(/(^|[^`])`([^`\n]+)`(?!`)/g, "$1$2");
  // Italics with single stars, only when stars sit around a whole word or phrase.
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,!?)]|$)/gm, "$1$2");
  out = out.replace(/[ \t]+$/gm, "");
  out = out.replace(/\n{3,}/g, "\n\n");
  return out.trim();
}

// In-memory state. It lasts while this worker copy is warm.
let cachedModel = null;
let rateBuckets = new Map();

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign(
      {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
      },
      headers || {}
    )
  });
}

function appError(code, status, headers) {
  return json({ error: code, message: MESSAGES[code] }, status || 200, headers);
}

function rateLimited(ip) {
  const now = Date.now();
  let list = rateBuckets.get(ip);
  if (!list) list = [];
  let start = 0;
  while (start < list.length && now - list[start] >= RATE_WINDOW_MS) start++;
  if (start > 0) list = list.slice(start);
  if (list.length >= RATE_LIMIT) {
    rateBuckets.set(ip, list);
    return true;
  }
  list.push(now);
  if (rateBuckets.size > 5000) rateBuckets = new Map();
  rateBuckets.set(ip, list);
  return false;
}

async function listModels(key) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    ctrl.abort();
  }, MODELS_TIMEOUT_MS);
  try {
    const res = await fetch(GROQ_MODELS_URL, {
      headers: { Authorization: "Bearer " + key },
      signal: ctrl.signal
    });
    if (!res.ok) return [];
    const data = await res.json();
    const items = data && Array.isArray(data.data) ? data.data : [];
    const ids = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && typeof item.id === "string" && item.id) ids.push(item.id);
    }
    return ids;
  } catch (e) {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function modelCandidates(key, env) {
  const envModel = env && env.GROQ_MODEL ? String(env.GROQ_MODEL).trim() : "";
  if (envModel) return [envModel];

  if (cachedModel) {
    const list = [cachedModel];
    for (let i = 0; i < PREFERRED_MODELS.length; i++) {
      if (PREFERRED_MODELS[i] !== cachedModel) list.push(PREFERRED_MODELS[i]);
    }
    return list;
  }

  const available = await listModels(key);
  const order = [];
  if (available.length > 0) {
    for (let i = 0; i < PREFERRED_MODELS.length; i++) {
      if (available.indexOf(PREFERRED_MODELS[i]) >= 0) order.push(PREFERRED_MODELS[i]);
    }
    for (let i = 0; i < available.length; i++) {
      const id = available[i];
      if (order.indexOf(id) >= 0) continue;
      const low = id.toLowerCase();
      if (
        low.indexOf("whisper") >= 0 ||
        low.indexOf("tts") >= 0 ||
        low.indexOf("embed") >= 0 ||
        low.indexOf("guard") >= 0
      ) {
        continue;
      }
      order.push(id);
    }
  }
  for (let i = 0; i < PREFERRED_MODELS.length; i++) {
    if (order.indexOf(PREFERRED_MODELS[i]) < 0) order.push(PREFERRED_MODELS[i]);
  }
  return order;
}

async function callGroq(key, model, mode, messages) {
  const isCode = mode === "code";
  const maxTokens = isCode ? MAX_TOKENS_CODE : MAX_TOKENS_CHAT;
  const timeoutMs = isCode ? GROQ_TIMEOUT_CODE_MS : GROQ_TIMEOUT_MS;
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    ctrl.abort();
  }, timeoutMs);
  const system = rulesFor(mode);
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key
      },
      body: JSON.stringify({
        model: model,
        messages: [{ role: "system", content: system }].concat(messages),
        max_tokens: maxTokens,
        temperature: TEMPERATURE
      }),
      signal: ctrl.signal
    });

    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }

    if (res.status === 429) return { error: "busy" };

    if (!res.ok) {
      const err = data && data.error ? data.error : {};
      const code = String(err.code || "").toLowerCase();
      const msg = String(err.message || "").toLowerCase();
      const text = code + " " + msg;
      if (
        res.status === 404 ||
        text.indexOf("model_not_found") >= 0 ||
        text.indexOf("does not exist") >= 0 ||
        text.indexOf("decommission") >= 0 ||
        (text.indexOf("model") >= 0 && text.indexOf("not found") >= 0)
      ) {
        return { error: "model" };
      }
      return { error: "failed" };
    }

    const choice = data && data.choices && data.choices[0];
    const content =
      choice && choice.message && typeof choice.message.content === "string"
        ? choice.message.content.trim()
        : "";
    if (!content) return { error: "failed" };
    return { ok: true, reply: cleanReply(content, mode) };
  } catch (e) {
    return { error: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

async function askGroq(key, env, mode, messages) {
  const candidates = await modelCandidates(key, env);
  const tries = Math.min(candidates.length, MAX_MODEL_TRIES);
  for (let i = 0; i < tries; i++) {
    const model = candidates[i];
    const attempt = await callGroq(key, model, mode, messages);
    if (attempt.ok) {
      cachedModel = model;
      return { reply: attempt.reply };
    }
    if (attempt.error === "busy") return { error: "busy" };
    if (attempt.error !== "model") return { error: "failed" };
  }
  return { error: "failed" };
}

async function handleChat(request, env, headers) {
  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return appError("bad_request", 400, headers);
  }

  const mode = VALID_MODES.indexOf(body.mode) >= 0 ? body.mode : "chat";
  const textLimit = mode === "code" ? MAX_CHARS_CODE : MAX_CHARS_CHAT;
  const raw = Array.isArray(body.messages) ? body.messages : [];
  const clean = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    if (item.role !== "user" && item.role !== "assistant") continue;
    if (typeof item.content !== "string") continue;
    let text = item.content.trim();
    if (!text) continue;
    if (item.role === "user") text = text.slice(0, textLimit);
    clean.push({ role: item.role, content: text });
  }
  const messages = clean.slice(-MAX_MESSAGES);
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return appError("bad_request", 400, headers);
  }

  const key = env && env.GROQ_API_KEY ? String(env.GROQ_API_KEY).trim() : "";
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (rateLimited(ip)) return appError("busy", 200, headers);

  const result = await askGroq(key, env, mode, messages);
  if (result.error === "busy") return appError("busy", 200, headers);
  if (result.error) return appError("failed", 200, headers);
  return json({ reply: result.reply }, 200, headers);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowed = origin === ALLOWED_ORIGIN;
    const cors = allowed ? corsHeaders() : {};

    if (request.method === "OPTIONS") {
      if (!allowed) return appError("forbidden", 403, {});
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      const key = env && env.GROQ_API_KEY ? String(env.GROQ_API_KEY).trim() : "";
      return json({ ok: true, keySet: Boolean(key) }, 200, cors);
    }

    if (url.pathname !== "/api/chat") {
      return json({ error: "not_found" }, 404, cors);
    }

    if (request.method !== "POST") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }

    if (!allowed) {
      return appError("forbidden", 403, {});
    }

    const key = env && env.GROQ_API_KEY ? String(env.GROQ_API_KEY).trim() : "";
    if (!key) return appError("not_set_up", 200, cors);

    return handleChat(request, env, cors);
  }
};
