// Sparky worker: one fetch handler, no build step.
// The Groq key lives only in the Worker secret GROQ_API_KEY. Never put a key in this file.
// The GitHub token lives only in the Worker secret GITHUB_TOKEN. Never put a token in this file.

const ALLOWED_ORIGIN = "https://muhammadhadi1111.github.io";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";
const PREFERRED_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile"
];
const VALID_MODES = ["chat", "code", "lessons", "build"];

const MAX_CHARS_CHAT = 1000;
const MAX_CHARS_CODE = 3000;
const MAX_CHARS_BUILD = 1000;
const MAX_MESSAGES = 12;
const MAX_TOKENS_CHAT = 700;
const MAX_TOKENS_CODE = 1600;
const MAX_TOKENS_BUILD = 4000;
const TEMPERATURE = 0.4;
const TEMPERATURE_BUILD = 0.3;
const GROQ_TIMEOUT_MS = 25000;
const GROQ_TIMEOUT_CODE_MS = 45000;
const GROQ_TIMEOUT_BUILD_MS = 50000;
const MODELS_TIMEOUT_MS = 8000;
const MAX_MODEL_TRIES = 4;

const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60000;
const BUILD_RATE_LIMIT = 5;
const BUILD_RATE_WINDOW_MS = 10 * 60 * 1000;

const BUILD_REPO_DEFAULT = "MuhammadHadi1111/sparky-builds";
const BUILD_PAGES_BASE = "https://muhammadhadi1111.github.io/sparky-builds/";
const MAX_BUILD_FILES = 8;
const MAX_BUILD_FILE_CHARS = 40000;
const MAX_BUILD_TOTAL_CHARS = 90000;
const GITHUB_TIMEOUT_MS = 25000;

const MESSAGES = {
  not_set_up: "I am not set up yet. My key is missing.",
  busy: "I am busy right now. Try again in a minute.",
  failed: "I could not think right now. Please try again.",
  bad_request: "I could not read that message. Please try again.",
  forbidden: "This page is not allowed to talk to me.",
  build_not_set_up: "I cannot build yet. My GitHub key is missing.",
  build_failed: "I could not build that right now. Please try again.",
  build_busy: "I am busy right now. Try again in a few minutes."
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
  ],
  build: [
    "Mode: build. You plan and write small static web projects for Muhammad Hadi, a beginner.",
    "A build has no backend, no build step and no external server. Browser-only HTML, CSS and JavaScript are fine.",
    "Use a CDN script only when it is really needed.",
    "Every project is plain files that the browser can open directly.",
    "Reply with one JSON object only. Do not write any text before or after the JSON. Do not use code fences.",
    "The JSON object must have these keys: name, title, summary, files, how_to_use.",
    "name is a short lowercase slug with letters a-z, digits 0-9 and hyphens only. Example: timer-app.",
    "title is a short friendly name. summary is one short sentence that says what the project does.",
    "files is an array of 1 to 8 objects. Each object has path and content.",
    "Every path is relative inside the project folder. Use only letters, digits, underscore, hyphen, dot and slash. No leading slash and no two dots in a row.",
    "index.html must always be in files.",
    "Each path must end with .html, .css, .js, .json, .txt, .md or .svg.",
    "Write complete working code. Never write placeholders, three dots or comments that say to add code later.",
    "Keep the total code compact, about 3500 tokens or less.",
    "Write simple English in the page text and in how_to_use.",
    "how_to_use is an array of short steps in simple English, in order.",
    "Never put passwords, API keys or secret tokens in the files. Never ask for a sign-in."
  ]
};

const BUILD_RULES = MODE_RULES.build;

function rulesFor(mode) {
  if (mode === "build") return BUILD_RULES.join("\n");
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
let buildBuckets = new Map();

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

function appError(code, status, headers, message) {
  return json({ error: code, message: message || MESSAGES[code] }, status || 200, headers);
}

function rateLimitedIn(store, ip, limit, windowMs) {
  const now = Date.now();
  let list = store.get(ip);
  if (!list) list = [];
  let start = 0;
  while (start < list.length && now - list[start] >= windowMs) start++;
  if (start > 0) list = list.slice(start);
  if (list.length >= limit) {
    store.set(ip, list);
    return true;
  }
  list.push(now);
  if (store.size > 5000) store.clear();
  store.set(ip, list);
  return false;
}

function rateLimited(ip) {
  return rateLimitedIn(rateBuckets, ip, RATE_LIMIT, RATE_WINDOW_MS);
}

function buildRateLimited(ip) {
  return rateLimitedIn(buildBuckets, ip, BUILD_RATE_LIMIT, BUILD_RATE_WINDOW_MS);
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
  const isBuild = mode === "build";
  const isCode = mode === "code";
  const maxTokens = isBuild ? MAX_TOKENS_BUILD : isCode ? MAX_TOKENS_CODE : MAX_TOKENS_CHAT;
  const timeoutMs = isBuild
    ? GROQ_TIMEOUT_BUILD_MS
    : isCode
      ? GROQ_TIMEOUT_CODE_MS
      : GROQ_TIMEOUT_MS;
  const temperature = isBuild ? TEMPERATURE_BUILD : TEMPERATURE;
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
        temperature: temperature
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
    // Build mode needs the raw JSON text. Text modes get cleaned plain text.
    if (isBuild) return { ok: true, reply: content };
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

// ---- Build mode helpers ----

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SAFE_PATH_RE = /^[A-Za-z0-9_.\-\/]+$/;
const SAFE_EXT_RE = /\.(html|css|js|json|txt|md|svg)$/i;
const BUILD_RETRY_NOTE = "Your last reply was not valid JSON. Send only the JSON object and nothing else.";

function toBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function randomSuffix() {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < 4; i++) out += chars.charAt(bytes[i] % chars.length);
  return out;
}

function parseBuildJson(text) {
  let s = String(text || "").trim();
  // Strip code fence lines such as ``` or ```json.
  s = s.replace(/^[ \t]*```[a-zA-Z0-9_+-]*[ \t]*$/gm, "");
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return { ok: false };
  try {
    const value = JSON.parse(s.slice(a, b + 1));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false };
    return { ok: true, value: value };
  } catch (e) {
    return { ok: false };
  }
}

function cleanBuildName(value) {
  let name = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!NAME_RE.test(name)) {
    name = name
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[^a-z0-9]+/, "")
      .slice(0, 40)
      .replace(/-+$/, "");
  }
  if (!name || !NAME_RE.test(name)) return "";
  return name;
}

function isSafeBuildPath(path) {
  if (typeof path !== "string" || !path || path.length > 200) return false;
  if (path.charAt(0) === "/" || path.indexOf("\\") >= 0) return false;
  if (path.indexOf("..") >= 0) return false;
  if (!SAFE_PATH_RE.test(path)) return false;
  if (!SAFE_EXT_RE.test(path)) return false;
  const parts = path.split("/");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || part === "." || part === "..") return false;
  }
  return true;
}

function validateBuild(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false };
  const name = cleanBuildName(data.name);
  if (!name) return { ok: false };

  const rawFiles = data.files;
  if (!Array.isArray(rawFiles) || rawFiles.length < 1 || rawFiles.length > MAX_BUILD_FILES) {
    return { ok: false };
  }

  const seen = {};
  const files = [];
  let total = 0;
  for (let i = 0; i < rawFiles.length; i++) {
    const item = rawFiles[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) return { ok: false };
    const path = typeof item.path === "string" ? item.path.trim() : "";
    if (!isSafeBuildPath(path)) return { ok: false };
    const low = path.toLowerCase();
    if (seen[low]) return { ok: false };
    const content = item.content;
    if (typeof content !== "string" || !content.trim()) return { ok: false };
    if (content.length > MAX_BUILD_FILE_CHARS) return { ok: false };
    total += content.length;
    if (total > MAX_BUILD_TOTAL_CHARS) return { ok: false };
    seen[low] = true;
    files.push({ path: path, content: content });
  }

  let hasIndex = false;
  for (let i = 0; i < files.length; i++) {
    if (files[i].path === "index.html") hasIndex = true;
  }
  if (!hasIndex) return { ok: false };

  let title = typeof data.title === "string" ? data.title.replace(/\s+/g, " ").trim() : "";
  if (!title) title = name;
  title = title.slice(0, 120);

  let summary = typeof data.summary === "string" ? data.summary.replace(/\s+/g, " ").trim() : "";
  if (!summary) summary = "A small web project.";
  summary = summary.slice(0, 300);

  const steps = [];
  if (Array.isArray(data.how_to_use)) {
    for (let i = 0; i < data.how_to_use.length && steps.length < 12; i++) {
      const step = data.how_to_use[i];
      if (typeof step !== "string") continue;
      const t = step.replace(/\s+/g, " ").trim();
      if (t) steps.push(t.slice(0, 300));
    }
  }
  if (steps.length === 0) steps.push("Open the live link and try it.");

  return {
    ok: true,
    value: {
      name: name,
      title: title,
      summary: summary,
      files: files,
      how_to_use: steps
    }
  };
}

function repoPath(env) {
  const raw = env && env.GITHUB_BUILD_REPO ? String(env.GITHUB_BUILD_REPO).trim() : "";
  const repo = raw || BUILD_REPO_DEFAULT;
  const parts = repo.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    const def = BUILD_REPO_DEFAULT.split("/");
    return encodeURIComponent(def[0]) + "/" + encodeURIComponent(def[1]);
  }
  return encodeURIComponent(parts[0]) + "/" + encodeURIComponent(parts[1]);
}

async function putRepoFile(token, env, folder, path, content, message) {
  const repo = repoPath(env);
  const encodedPath = path
    .split("/")
    .map(function (part) {
      return encodeURIComponent(part);
    })
    .join("/");
  const url =
    "https://api.github.com/repos/" +
    repo +
    "/contents/" +
    encodeURIComponent(folder) +
    "/" +
    encodedPath;
  const branch =
    env && env.GITHUB_BUILD_BRANCH ? String(env.GITHUB_BUILD_BRANCH).trim() || "main" : "main";
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    ctrl.abort();
  }, GITHUB_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "Sparky",
        "X-GitHub-Api-Version": "2022-11-28"
      },
      body: JSON.stringify({
        message: message,
        content: toBase64(content),
        branch: branch
      }),
      signal: ctrl.signal
    });
    return res.ok;
  } catch (e) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function handleBuildWrite(env, plan, headers) {
  const token = env && env.GITHUB_TOKEN ? String(env.GITHUB_TOKEN).trim() : "";
  const folder = plan.name + "-" + randomSuffix();
  const message = "Add " + plan.title;
  const written = [];

  for (let i = 0; i < plan.files.length; i++) {
    const file = plan.files[i];
    const ok = await putRepoFile(token, env, folder, file.path, file.content, message);
    if (!ok) return appError("build_failed", 200, headers, MESSAGES.build_failed);
    written.push(file.path);
  }

  let hasReadme = false;
  for (let i = 0; i < written.length; i++) {
    if (written[i].toLowerCase() === "readme.md") hasReadme = true;
  }
  if (!hasReadme) {
    const readme =
      plan.title +
      "\n\n" +
      plan.summary +
      "\n\nLive link: " +
      BUILD_PAGES_BASE +
      folder +
      "/\n";
    const ok = await putRepoFile(token, env, folder, "README.md", readme, message);
    if (!ok) return appError("build_failed", 200, headers, MESSAGES.build_failed);
    written.push("README.md");
  }

  const live = BUILD_PAGES_BASE + folder + "/";
  const lines = [];
  lines.push(plan.title);
  lines.push(plan.summary);
  lines.push("");
  lines.push("Files:");
  for (let i = 0; i < written.length; i++) lines.push(i + 1 + ". " + written[i]);
  lines.push("");
  lines.push("Live link:");
  lines.push(live);
  lines.push("");
  lines.push("How to use:");
  for (let i = 0; i < plan.how_to_use.length; i++) {
    lines.push(i + 1 + ". " + plan.how_to_use[i]);
  }
  lines.push("");
  lines.push("A new build can take up to about a minute to appear.");
  return json({ reply: lines.join("\n") }, 200, headers);
}

async function handleBuild(key, env, messages, headers) {
  let sendMessages = messages;
  let parsed = { ok: false };

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await askGroq(key, env, "build", sendMessages);
    if (result.error === "busy") return appError("busy", 200, headers);
    if (result.error) return appError("failed", 200, headers);
    parsed = parseBuildJson(result.reply);
    if (parsed.ok) break;
    if (attempt === 0) {
      sendMessages = messages.concat([
        { role: "assistant", content: result.reply.slice(0, 2000) },
        { role: "user", content: BUILD_RETRY_NOTE }
      ]);
    }
  }

  if (!parsed.ok) return appError("build_failed", 200, headers, MESSAGES.build_failed);
  const checked = validateBuild(parsed.value);
  if (!checked.ok) return appError("build_failed", 200, headers, MESSAGES.build_failed);
  return handleBuildWrite(env, checked.value, headers);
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
  const textLimit =
    mode === "code" ? MAX_CHARS_CODE : mode === "build" ? MAX_CHARS_BUILD : MAX_CHARS_CHAT;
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

  if (mode === "build") {
    const token = env && env.GITHUB_TOKEN ? String(env.GITHUB_TOKEN).trim() : "";
    if (!token) return appError("build_not_set_up", 200, headers, MESSAGES.build_not_set_up);
    if (!key) return appError("not_set_up", 200, headers);
    if (buildRateLimited(ip)) {
      return appError("busy", 200, headers, MESSAGES.build_busy);
    }
    return handleBuild(key, env, messages, headers);
  }

  if (!key) return appError("not_set_up", 200, headers);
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
      return json({ ok: true, keySet: Boolean(key), buildReady: Boolean(env && env.GITHUB_TOKEN) }, 200, cors);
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

    return handleChat(request, env, cors);
  }
};
