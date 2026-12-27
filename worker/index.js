// Sparky worker: one fetch handler, no build step.
// Keys and the app password live only in Worker secrets. Never put them in this file.
// Secrets: GROQ_API_KEY, GITHUB_TOKEN, GITHUB_READ_TOKEN, SPARKY_PASSWORD, GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET.
// Binding: DB (D1 database sparky-db).

import {
  APP_MESSAGES,
  gmailConfig,
  githubReadToken,
  handleAppsStatus,
  handleGmailCallback,
  handleGmailStart,
  parseSlashCommand,
  runAppCommand,
  stripAppTags,
  takeAppTag
} from "./apps.js";
import { handleTeach, loadLessons, teachBlock } from "./teach.js";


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
const MAX_BUILD_FILES_READ = 40;
const MAX_BUILD_FOLDERS = 40;
const MAX_BUILD_FILE_CHARS = 40000;
const MAX_BUILD_TOTAL_CHARS = 90000;
const GITHUB_TIMEOUT_MS = 25000;
const BUILD_BUDGET_MS = 130000;
const BUILD_BUDGET_MAX_MS = 135000;
const BUILD_WRITE_RESERVE_MS = 20000;

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_MEMORY_NOTES = 50;
const MAX_MEMORY_TITLE = 80;
const MAX_MEMORY_TEXT = 1000;
const MAX_MEMORY_PROMPT_CHARS = 2000;


const MESSAGES = {
  not_set_up: "I am not set up yet. My key is missing.",
  busy: "I am busy right now. Try again in a minute.",
  failed: "I could not think right now. Please try again.",
  bad_request: "I could not read that message. Please try again.",
  forbidden: "This page is not allowed to talk to me.",
  build_not_set_up: "I cannot build yet. My GitHub key is missing.",
  build_failed: "I could not build that right now. Please try again.",
  build_timeout:
    "The build took too long, so I stopped. Try again in a minute. You can also open https://muhammadhadi1111.github.io/sparky-builds/ to check.",
  build_busy: "I am busy right now. Try again in a few minutes.",
  locked: "This app is locked. Enter the password to continue.",
  wrong_password: "That password is not right. Try again.",
  password_not_set_up: "The password is not set up yet. Ask Muhammad Hadi to set it up in Cloudflare.",
  privacy_blocked:
    "I blocked that message because it may contain private details like a password, key, phone number, address or bank details. Remove those details and try again.",
  memory_privacy_blocked:
    "I did not save that note because it may contain private details like a password, key, phone number, address or bank details. Remove those details and try again.",
  memory_not_set_up: "My memory is not set up yet. My database is missing.",
  memory_full: "My memory is full. Delete a note first.",
  memory_failed: "I could not read or save memory right now. Please try again.",
  memory_title_missing: "Please give the note a short title.",
  memory_title_long: "That title is too long. Use 80 characters or less.",
  memory_text_missing: "Please write the note text.",
  memory_text_long: "That note is too long. Use 1000 characters or less.",
  memory_id_missing: "I do not know which note to delete."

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
  "Use commas and round brackets for small notes, for example: a resistor (measured in ohms) slows the current.",
  "To remember a lesson, progress or project for later, add one line on its own at the end of your reply in this exact form: [remember: short title | short note]. Use it only for lessons, progress and projects. Never put private details in it.",
  "To read his real Gmail or GitHub, write one tag on its own line and nothing else, in this exact form: [gmail: last 3], [gmail: unread], [gmail: read EMAIL_ID], [github: repos], [github: issues OWNER/REPO], [github: read OWNER/REPO PATH]. For a repo he names without the owner, use MuhammadHadi1111/REPO. To read a repo README, use [github: read MuhammadHadi1111/REPO README.md]. Never make up emails, repos, issues or files. When you write a tag, stop there; the worker will send the real data back to you to answer."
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
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Sparky-Token",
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

// ---- Password gate helpers ----

function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x[i] || 0) ^ (y[i] || 0);
  }
  return diff === 0;
}

function b64url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  const bytes = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
  }
  return out;
}

// The page sends this hash instead of the plain password.
function passwordHashOf(password) {
  return sha256Hex("sparky-login-v1:" + String(password));
}

function sessionKey(passwordHash) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passwordHash),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function makeSession(passwordHash) {
  const key = await sessionKey(passwordHash);
  const exp = String(Date.now() + SESSION_TTL_MS);
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("sparky-session:" + exp)
  );
  return exp + "." + b64url(new Uint8Array(sig));
}

async function checkSession(passwordHash, token) {
  if (typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d{10,16}$/.test(parts[0])) return false;
  if (!parts[1]) return false;
  const exp = Number(parts[0]);
  if (!exp || exp < Date.now()) return false;
  try {
    const key = await sessionKey(passwordHash);
    const sig = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode("sparky-session:" + parts[0])
    );
    return timingSafeEqualStr(b64url(new Uint8Array(sig)), parts[1]);
  } catch (e) {
    return false;
  }
}

function readToken(request) {
  const header = request.headers.get("X-Sparky-Token");
  if (header && header.trim()) return header.trim();
  const auth = request.headers.get("Authorization") || "";
  if (auth.toLowerCase().indexOf("bearer ") === 0) return auth.slice(7).trim();
  return "";
}

async function checkAuth(request, env, headers) {
  const pass = env && env.SPARKY_PASSWORD ? String(env.SPARKY_PASSWORD) : "";
  if (!pass) return appError("password_not_set_up", 401, headers);
  const token = readToken(request);
  const hash = await passwordHashOf(pass);
  if (!token || !(await checkSession(hash, token))) {
    return appError("locked", 401, headers);
  }
  return null;
}

async function handleLogin(request, env, headers) {
  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return appError("bad_request", 400, headers);
  }
  const pass = env && env.SPARKY_PASSWORD ? String(env.SPARKY_PASSWORD) : "";
  if (!pass) return appError("password_not_set_up", 200, headers);
  const given = typeof body.passwordHash === "string" ? body.passwordHash : "";
  if (!/^[0-9a-f]{64}$/.test(given)) {
    return appError("bad_request", 400, headers);
  }
  const expected = await passwordHashOf(pass);
  if (!timingSafeEqualStr(given, expected)) {
    return appError("wrong_password", 401, headers);
  }
  const token = await makeSession(expected);
  return json({ ok: true, token: token }, 200, headers);
}

// ---- Privacy block helpers ----

const PRIVATE_KEY_PATTERNS = [
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/,
  /\bgsk_[A-Za-z0-9_-]{16,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{15,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/,
  /\b(?:api[ _-]?key|secret[ _-]?key|access[ _-]?token)\s*(?:is|are|:|=)\s*[A-Za-z0-9_-]{8,}/i
];

const PRIVATE_PASSWORD_PATTERNS = [
  /\b(?:password|passwd|passcode|pass\s?word|pwd)\s*(?:is|are|was|:|=)\s*["']?[A-Za-z0-9!@#$%^&*_.+-]{4,}(?=$|[\s.,;!?"'])/i,
  /\b(?:my|the|our|your)\s+pin\s*(?:is|:|=)\s*\d{4,8}\b/i,
  /\b(?:my|the|our|your)\s+pin\s+is\s*\d{4,8}\b/i
];

const PRIVATE_BANK_PATTERNS = [
  /\b(?:card|account)\s*(?:number|no\.?|#)\s*(?:is|:|=)?\s*[\d*]{4,}/i,
  /\b(?:routing|sort)\s*(?:number|code|no\.?)?\s*(?:is|:|=)?\s*\d{4,}/i,
  /\b(?:cvv|cvc|security\s+code)\s*(?:is|:|=)?\s*\d{3,4}\b/i,
  /\biban\s*(?:is|:|=)?\s*[A-Z]{2}\d{2}[A-Z0-9 ]{8,}/i
];

const PRIVATE_ADDRESS_PATTERNS = [
  /\b\d{1,5}\s+[A-Za-z][A-Za-z0-9.'-]*(?:\s+[A-Za-z][A-Za-z0-9.'-]*){0,4}\s+(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|court|ct|place|pl|terrace|sector|block|phase)\b/i,
  /\b(?:my|home|house|postal|mailing)?\s*address\s*(?:is|:|=)\s*\S+/i,
  /\b(?:house|flat|apartment|apt|plot|building)\s*(?:no\.?|number|#)?\s*(?:is|:|=)?\s*\d+/i,
  /\bi\s+(?:live|stay)\s+at\s+\d+/i
];

const PRIVATE_PHONE_PATTERNS = [
  { re: /\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,3}/g, min: 8 },
  { re: /\(\d{2,4}\)\s*\d{3,4}[\s.-]?\d{3,4}/g, min: 10 },
  { re: /\b\d{3,4}[\s.-]\d{3,4}[\s.-]?\d{2,4}\b/g, min: 10 }
];

function digitCount(s) {
  return (s.match(/\d/g) || []).length;
}

function luhnValid(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

// Return the kind of private detail found in the text, or "" when the text is clean.
function findPrivate(text) {
  const s = String(text || "");
  if (!s) return "";

  for (let i = 0; i < PRIVATE_KEY_PATTERNS.length; i++) {
    if (PRIVATE_KEY_PATTERNS[i].test(s)) return "key";
  }
  for (let i = 0; i < PRIVATE_PASSWORD_PATTERNS.length; i++) {
    if (PRIVATE_PASSWORD_PATTERNS[i].test(s)) return "password";
  }
  for (let i = 0; i < PRIVATE_BANK_PATTERNS.length; i++) {
    if (PRIVATE_BANK_PATTERNS[i].test(s)) return "bank";
  }

  const cards = s.match(/\b\d(?:[ -]?\d){12,18}\b/g) || [];
  for (let i = 0; i < cards.length; i++) {
    const digits = cards[i].replace(/\D/g, "");
    if (digits.length < 13 || digits.length > 19) continue;
    if (/[ -]/.test(cards[i]) || luhnValid(digits)) return "card";
  }

  for (let i = 0; i < PRIVATE_PHONE_PATTERNS.length; i++) {
    const item = PRIVATE_PHONE_PATTERNS[i];
    const matches = s.match(item.re) || [];
    for (let j = 0; j < matches.length; j++) {
      const n = digitCount(matches[j]);
      if (n >= item.min && n <= 15) return "phone";
    }
  }

  for (let i = 0; i < PRIVATE_ADDRESS_PATTERNS.length; i++) {
    if (PRIVATE_ADDRESS_PATTERNS[i].test(s)) return "address";
  }
  return "";
}

// ---- Memory helpers (Cloudflare D1) ----

async function loadMemory(env) {
  const db = env && env.DB;
  if (!db) return [];
  try {
    const res = await db
      .prepare("SELECT id, title, text, created_at FROM memory ORDER BY created_at DESC LIMIT ?")
      .bind(MAX_MEMORY_NOTES)
      .all();
    const rows = res && Array.isArray(res.results) ? res.results : [];
    const notes = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {};
      if (!row.title || !row.text) continue;
      notes.push({
        id: String(row.id || ""),
        title: String(row.title),
        text: String(row.text),
        createdAt: String(row.created_at || "")
      });
    }
    return notes;
  } catch (e) {
    return [];
  }
}

function memoryBlock(notes) {
  if (!notes || notes.length === 0) return "";
  const lines = ["What you remember about Muhammad Hadi (use it when it helps):"];
  let total = 0;
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const line = "- " + note.title + ": " + note.text.replace(/\s+/g, " ").trim();
    if (total + line.length > MAX_MEMORY_PROMPT_CHARS) break;
    lines.push(line);
    total += line.length + 1;
  }
  if (lines.length === 1) return "";
  return lines.join("\n");
}

async function upsertMemory(db, title, text) {
  const now = new Date().toISOString();
  const existing = await db
    .prepare("SELECT id FROM memory WHERE lower(title) = lower(?)")
    .bind(title)
    .first();
  if (existing && existing.id) {
    const id = String(existing.id);
    await db
      .prepare("UPDATE memory SET title = ?, text = ?, created_at = ? WHERE id = ?")
      .bind(title, text, now, id)
      .run();
    return { ok: true, id: id };
  }
  const countRow = await db.prepare("SELECT COUNT(*) AS n FROM memory").first();
  const n = countRow ? Number(countRow.n) || 0 : 0;
  if (n >= MAX_MEMORY_NOTES) return { ok: false, code: "memory_full" };
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO memory (id, title, text, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, title, text, now)
    .run();
  return { ok: true, id: id };
}

async function saveRemembered(env, items) {
  const db = env && env.DB;
  if (!db) return;
  for (let i = 0; i < items.length && i < 2; i++) {
    const title = String(items[i].title || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_MEMORY_TITLE);
    const text = String(items[i].text || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_MEMORY_TEXT);
    if (!title || !text) continue;
    if (findPrivate(title + " " + text)) continue;
    try {
      await upsertMemory(db, title, text);
    } catch (e) {
      // Memory is only a helper. A failed save must not break the reply.
    }
  }
}

const REMEMBER_RE = /^[ \t]*\[remember:\s*([^\]\n|]+?)\s*\|\s*([^\]\n]+?)\s*\][ \t]*$/gim;

function takeRemembered(text) {
  const found = [];
  const reply = String(text || "").replace(REMEMBER_RE, function (all, title, note) {
    found.push({ title: title, text: note });
    return "";
  });
  return {
    reply: reply.replace(/\n{3,}/g, "\n\n").trim(),
    items: found
  };
}

async function handleMemory(request, env, url, headers) {
  const db = env && env.DB;
  if (!db) return appError("memory_not_set_up", 200, headers);

  if (request.method === "GET") {
    const notes = await loadMemory(env);
    return json({ ok: true, notes: notes, limit: MAX_MEMORY_NOTES }, 200, headers);
  }

  if (request.method === "DELETE") {
    const id = (url.searchParams.get("id") || "").trim();
    if (!id) return appError("bad_request", 400, headers, MESSAGES.memory_id_missing);
    try {
      const res = await db.prepare("DELETE FROM memory WHERE id = ?").bind(id).run();
      const changed = res && res.meta && Number(res.meta.changes) > 0;
      return json({ ok: true, deleted: Boolean(changed) }, 200, headers);
    } catch (e) {
      return appError("memory_failed", 200, headers);
    }
  }

  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    body = null;
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return appError("bad_request", 400, headers);
  }
  let title = typeof body.title === "string" ? body.title : typeof body.key === "string" ? body.key : "";
  let text = typeof body.text === "string" ? body.text : "";
  title = title.replace(/\s+/g, " ").trim();
  text = text.trim();
  if (!title) return appError("bad_request", 400, headers, MESSAGES.memory_title_missing);
  if (title.length > MAX_MEMORY_TITLE) {
    return appError("bad_request", 400, headers, MESSAGES.memory_title_long);
  }
  if (!text) return appError("bad_request", 400, headers, MESSAGES.memory_text_missing);
  if (text.length > MAX_MEMORY_TEXT) {
    return appError("bad_request", 400, headers, MESSAGES.memory_text_long);
  }
  if (findPrivate(title + " " + text)) {
    return appError("privacy_blocked", 200, headers, MESSAGES.memory_privacy_blocked);
  }
  try {
    const saved = await upsertMemory(db, title, text);
    if (!saved.ok) return appError(saved.code, 200, headers);
    return json({ ok: true, note: { id: saved.id, title: title, text: text } }, 200, headers);
  } catch (e) {
    return appError("memory_failed", 200, headers);
  }
}

// ---- Groq helpers ----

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

async function callGroq(key, model, mode, messages, memoryText, deadline) {
  const isBuild = mode === "build";
  const isCode = mode === "code";
  const maxTokens = isBuild ? MAX_TOKENS_BUILD : isCode ? MAX_TOKENS_CODE : MAX_TOKENS_CHAT;
  let timeoutMs = isBuild
    ? GROQ_TIMEOUT_BUILD_MS
    : isCode
      ? GROQ_TIMEOUT_CODE_MS
      : GROQ_TIMEOUT_MS;
  // Build mode shares one overall time budget across all model calls.
  if (deadline) {
    const left = deadline - Date.now();
    if (left <= 0) return { error: "timeout" };
    if (left < timeoutMs) timeoutMs = left;
  }
  const temperature = isBuild ? TEMPERATURE_BUILD : TEMPERATURE;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(function () {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  let system = rulesFor(mode);
  if (memoryText) system += "\n\n" + memoryText;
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
    if (timedOut || ctrl.signal.aborted) return { error: "timeout" };
    return { error: "failed" };
  } finally {
    clearTimeout(timer);
  }
}

async function askGroq(key, env, mode, messages, memoryText, deadline) {
  const candidates = await modelCandidates(key, env);
  const tries = Math.min(candidates.length, MAX_MODEL_TRIES);
  for (let i = 0; i < tries; i++) {
    if (deadline && deadline - Date.now() <= 0) return { error: "timeout" };
    const model = candidates[i];
    const attempt = await callGroq(key, model, mode, messages, memoryText, deadline);
    if (attempt.ok) {
      cachedModel = model;
      return { reply: attempt.reply };
    }
    if (attempt.error === "busy") return { error: "busy" };
    if (attempt.error === "timeout") return { error: "timeout" };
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

function buildBranch(env) {
  return env && env.GITHUB_BUILD_BRANCH ? String(env.GITHUB_BUILD_BRANCH).trim() || "main" : "main";
}

function buildBudgetMs(env) {
  const raw = env && env.BUILD_BUDGET_MS ? Number(env.BUILD_BUDGET_MS) : 0;
  if (!raw || !isFinite(raw)) return BUILD_BUDGET_MS;
  if (raw < 500) return 500;
  return Math.min(raw, BUILD_BUDGET_MAX_MS);
}

function repoContentsBase(env) {
  return "https://api.github.com/repos/" + repoPath(env) + "/contents";
}

function githubHeaders(token) {
  return {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "Sparky",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

async function putRepoFile(token, env, folder, path, content, message, sha, deadline) {
  const encodedPath = path
    .split("/")
    .map(function (part) {
      return encodeURIComponent(part);
    })
    .join("/");
  const url =
    "https://api.github.com/repos/" +
    repoPath(env) +
    "/contents/" +
    encodeURIComponent(folder) +
    "/" +
    encodedPath;
  const branch = buildBranch(env);
  let timeoutMs = GITHUB_TIMEOUT_MS;
  if (deadline) {
    const left = deadline - Date.now();
    if (left <= 0) return "timeout";
    if (left < timeoutMs) timeoutMs = left;
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(function () {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const body = { message: message, content: toBase64(content), branch: branch };
    if (sha) body.sha = sha;
    const res = await fetch(url, {
      method: "PUT",
      headers: githubHeaders(token),
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    return res.ok ? "ok" : "fail";
  } catch (e) {
    if (timedOut || ctrl.signal.aborted) return "timeout";
    return "fail";
  } finally {
    clearTimeout(timer);
  }
}

async function githubGetJson(token, url, deadline) {
  let timeoutMs = GITHUB_TIMEOUT_MS;
  if (deadline) {
    const left = deadline - Date.now();
    if (left <= 0) return { ok: false, timeout: true };
    if (left < timeoutMs) timeoutMs = left;
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(function () {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const res = await fetch(url, {
      headers: githubHeaders(token),
      signal: ctrl.signal
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return { ok: true, data: data };
  } catch (e) {
    if (timedOut || ctrl.signal.aborted) return { ok: false, timeout: true };
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

function decodeBase64(text) {
  const clean = String(text || "").replace(/\s+/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function isSafeFolderName(name) {
  if (typeof name !== "string" || !name || name.length > 80) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) return false;
  return name.indexOf("..") < 0;
}

async function listBuildFolders(token, env, deadline) {
  const branchQ = "?ref=" + encodeURIComponent(buildBranch(env));
  const root = await githubGetJson(token, repoContentsBase(env) + branchQ, deadline);
  if (!root.ok || !Array.isArray(root.data)) return null;
  const folders = [];
  for (let i = 0; i < root.data.length && folders.length < MAX_BUILD_FOLDERS; i++) {
    const item = root.data[i];
    if (!item || item.type !== "dir") continue;
    if (!isSafeFolderName(item.name)) continue;
    folders.push({ folder: item.name, title: "" });
  }
  for (let i = 0; i < folders.length; i++) {
    const folder = folders[i].folder;
    const url = repoContentsBase(env) + "/" + encodeURIComponent(folder) + "/README.md" + branchQ;
    const res = await githubGetJson(token, url, deadline);
    let title = "";
    if (res.ok && res.data && typeof res.data.content === "string") {
      const lines = decodeBase64(res.data.content).split(/\r?\n/);
      for (let j = 0; j < lines.length; j++) {
        const line = lines[j].replace(/^#+\s*/, "").trim();
        if (line) {
          title = line.slice(0, 80);
          break;
        }
      }
    }
    folders[i].title = title || folder;
  }
  return folders;
}

async function loadBuildFiles(token, env, folder, deadline) {
  const branchQ = "?ref=" + encodeURIComponent(buildBranch(env));
  const base = repoContentsBase(env) + "/" + encodeURIComponent(folder);
  const list = await githubGetJson(token, base + branchQ, deadline);
  if (!list.ok || !Array.isArray(list.data)) return null;
  const existing = {};
  const items = list.data;
  for (let i = 0; i < items.length && i < MAX_BUILD_FILES_READ; i++) {
    const item = items[i];
    if (!item || item.type !== "file") continue;
    const path = typeof item.name === "string" ? item.name : "";
    if (!isSafeBuildPath(path) || !item.sha) continue;
    existing[path.toLowerCase()] = { path: path, sha: String(item.sha), content: null };
  }
  const keys = Object.keys(existing);
  const modelFiles = [];
  let total = 0;
  for (let i = 0; i < keys.length; i++) {
    const entry = existing[keys[i]];
    const url = base + "/" + encodeURIComponent(entry.path) + branchQ;
    const got = await githubGetJson(token, url, deadline);
    if (!got.ok || !got.data || typeof got.data.content !== "string") return null;
    const content = decodeBase64(got.data.content);
    if (got.data.sha) entry.sha = String(got.data.sha);
    entry.content = content;
    if (
      modelFiles.length < MAX_BUILD_FILES &&
      content.length <= MAX_BUILD_FILE_CHARS &&
      total + content.length <= MAX_BUILD_TOTAL_CHARS
    ) {
      modelFiles.push({ path: entry.path, content: content });
      total += content.length;
    }
  }
  return { existing: existing, modelFiles: modelFiles };
}

const MATCH_STOP_WORDS = {};
(
  "the a an and or to of in on for my me you your it its this that with from at by as is are be do please can " +
  "add change update edit fix remove delete make made build create new some more less game games app apps page web " +
  "site project thing stuff want need like into onto also just very then there here all any one use using put set " +
  "turn move show hide bigger smaller faster slower repair improve rename replace rewrite tweak adjust touch controls " +
  "control color colors colour colours style styles version please"
)
  .split(" ")
  .forEach(function (word) {
    MATCH_STOP_WORDS[word] = true;
  });

const NEW_BUILD_RE = /\b(new|create|another|fresh)\b|\b(build|make)\s+(me\s+|us\s+)?(a|an|some)\b/i;
const UPDATE_BUILD_RE = /\b(add|change|update|edit|fix|remove|delete|repair|improve|rename|replace|rewrite|tweak|adjust|turn|put|set|hide|show|move|resize|bigger|smaller|faster|slower)\b/i;

// Words for short friendly chat in Build mode, such as "ok nice game" or "thank you".
const CHAT_STRONG_WORDS = {};
(
  "ok okay okk k kk nice cool great good job well done thanks thank thx ty hello hi hey hiya " +
  "bye goodbye love awesome amazing perfect wonderful super really wow yes yeah yep yup no nope " +
  "fine alright sure glad happy whats what how can could do does help please keep up smart best " +
  "neat lovely beautiful pretty clean simple easy fast quick fun funny more see ya later morning " +
  "evening night sorry apologies apologize oops whoops welcome cya gn tc"
)
  .split(" ")
  .forEach(function (word) {
    CHAT_STRONG_WORDS[word] = true;
  });
const CHAT_FILLER_WORDS = {};
(
  "you u it its that this so much very too for the a an to and or is are was be am me us i my we " +
  "your our game games app apps page pages site thing things build make made project projects one " +
  "now then there here all any again today bro mate buddy friend man"
)
  .split(" ")
  .forEach(function (word) {
    CHAT_FILLER_WORDS[word] = true;
  });

// Short friendly chat with no build or change intent.
function isPlainChat(text) {
  const raw = String(text || "").trim();
  if (!raw) return false;
  if (NEW_BUILD_RE.test(raw) || UPDATE_BUILD_RE.test(raw)) return false;
  const words = wordsOf(raw);
  if (words.length === 0 || words.length > 8) return false;
  let strong = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (CHAT_STRONG_WORDS[w]) {
      strong++;
      continue;
    }
    if (CHAT_FILLER_WORDS[w]) continue;
    return false;
  }
  return strong > 0;
}

function buildChatReply(text) {
  const msg = " " + wordsOf(text).join(" ") + " ";
  if (
    /\b(what can you do|what do you do|what can i (say|ask|do)|what (do|can) you (make|build|do)|how (do|can) i (use|start)|help)\b/.test(
      msg
    )
  ) {
    return (
      "In Build mode I make small web pages and games for you.\n" +
      "Tell me what to make, like: build me a small game with a score."
    );
  }
  if (/\b(thanks|thank|thx|ty)\b/.test(msg)) {
    return "You are welcome! Tell me what to add or change, like: add a score label.";
  }
  if (/\b(bye|goodbye|cya|gn|tc)\b|\bsee ya\b|\blater\b|\bnight\b/.test(msg)) {
    return "Bye! Come back when you want to build or change something.";
  }
  if (/\b(sorry|oops|apologies|apologize|whoops)\b|\bmy bad\b/.test(msg)) {
    return "No problem! Tell me what to make, or what to add or change.";
  }
  if (/\b(hello|hi|hey|hiya|morning|evening|welcome)\b/.test(msg)) {
    return "Hello! Tell me what to make, or tell me what to add or change, like: add a score label.";
  }
  return "Thank you! Tell me what to add or change, like: add a score label.";
}

function stripSuffix(folder) {
  const match = /^(.*)-[a-z0-9]{4}$/.exec(folder);
  if (match && match[1] && match[1].length >= 2) return match[1];
  return folder;
}

function wordsOf(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function phraseOf(text) {
  return " " + wordsOf(text).join(" ") + " ";
}

function matchTokens(text) {
  const words = wordsOf(text);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.length < 2 || MATCH_STOP_WORDS[w] || out.indexOf(w) >= 0) continue;
    out.push(w);
  }
  return out;
}

function isUpdateRequest(text) {
  return UPDATE_BUILD_RE.test(String(text || ""));
}

// Pick the build the message clearly names. "many" means it could be more than one.
function matchBuild(text, folders) {
  const msg = String(text || "").toLowerCase();
  const msgPhrase = phraseOf(msg);

  // The exact folder name always wins, even when he asks for a new version.
  const named = [];
  for (let i = 0; i < folders.length; i++) {
    const folder = folders[i].folder.toLowerCase();
    const folderRe = new RegExp(
      "(^|[^a-z0-9-])" + folder.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z0-9-]|$)"
    );
    if (folderRe.test(msg)) named.push(folders[i].folder);
  }
  if (named.length === 1) return { kind: "one", folder: named[0] };
  if (named.length > 1) {
    return { kind: "many", folders: folders.filter((f) => named.indexOf(f.folder) >= 0) };
  }
  // A clear ask for a brand new project is not an update.
  if (NEW_BUILD_RE.test(msg)) return { kind: "none" };

  const strong = [];
  for (let i = 0; i < folders.length; i++) {
    const folder = folders[i].folder.toLowerCase();
    const base = stripSuffix(folder);
    const title = String(folders[i].title || "").toLowerCase();
    let hit = false;
    if (msgPhrase.indexOf(phraseOf(base)) >= 0) hit = true;
    if (!hit && title && title !== folder && title !== base && msgPhrase.indexOf(phraseOf(title)) >= 0) {
      hit = true;
    }
    if (hit) strong.push(folders[i].folder);
  }
  if (strong.length === 1) return { kind: "one", folder: strong[0] };
  if (strong.length > 1) {
    return { kind: "many", folders: folders.filter((f) => strong.indexOf(f.folder) >= 0) };
  }

  const tokens = matchTokens(msg);
  if (tokens.length === 0) return { kind: "none" };
  let best = 0;
  let winners = [];
  for (let i = 0; i < folders.length; i++) {
    const words = wordsOf(stripSuffix(folders[i].folder.toLowerCase()).replace(/-/g, " "))
      .concat(wordsOf(String(folders[i].title || "").toLowerCase()));
    let score = 0;
    for (let j = 0; j < tokens.length; j++) {
      if (words.indexOf(tokens[j]) >= 0) score++;
    }
    if (score > best) {
      best = score;
      winners = [folders[i].folder];
    } else if (score === best && score > 0) {
      winners.push(folders[i].folder);
    }
  }
  if (best === 0) return { kind: "none" };
  if (winners.length === 1) return { kind: "one", folder: winners[0] };
  const candidates = folders.filter(function (f) {
    return winners.indexOf(f.folder) >= 0;
  });
  return { kind: "many", folders: candidates };
}

function buildQuestion(folders) {
  if (!folders || folders.length === 0) {
    return "Which build do you mean? I do not have any saved builds yet. Tell me what you want to make.";
  }
  const lines = ["Which build do you mean? Reply with the folder name.", ""];
  for (let i = 0; i < folders.length; i++) {
    lines.push(i + 1 + ". " + folders[i].folder + " (" + folders[i].title + ")");
  }
  return lines.join("\n");
}

async function handleBuildWrite(env, token, plan, headers, deadline) {
  const folder = plan.name + "-" + randomSuffix();
  const message = "Add " + plan.title;
  const written = [];

  for (let i = 0; i < plan.files.length; i++) {
    const file = plan.files[i];
    const res = await putRepoFile(token, env, folder, file.path, file.content, message, "", deadline);
    if (res === "timeout") return appError("build_timeout", 200, headers);
    if (res !== "ok") return appError("build_failed", 200, headers, MESSAGES.build_failed);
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
    const res = await putRepoFile(token, env, folder, "README.md", readme, message, "", deadline);
    if (res === "timeout") return appError("build_timeout", 200, headers);
    if (res !== "ok") return appError("build_failed", 200, headers, MESSAGES.build_failed);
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

async function handleBuildUpdateWrite(env, token, folder, plan, existing, headers, deadline) {
  const message = "Update " + plan.title;
  const kept = {};
  const finalPaths = [];

  for (let i = 0; i < plan.files.length; i++) {
    const file = plan.files[i];
    const low = file.path.toLowerCase();
    const cur = existing[low];
    const path = cur ? cur.path : file.path;
    kept[low] = true;
    finalPaths.push(path);
    if (cur && cur.content === file.content) continue;
    const res = await putRepoFile(
      token,
      env,
      folder,
      path,
      file.content,
      message,
      cur ? cur.sha : "",
      deadline
    );
    if (res === "timeout") return appError("build_timeout", 200, headers);
    if (res !== "ok") return appError("build_failed", 200, headers, MESSAGES.build_failed);
  }

  const keys = Object.keys(existing);
  for (let i = 0; i < keys.length; i++) {
    if (!kept[keys[i]]) finalPaths.push(existing[keys[i]].path);
  }

  const live = BUILD_PAGES_BASE + folder + "/";
  const lines = [];
  lines.push(plan.title);
  lines.push(plan.summary);
  lines.push("");
  lines.push("Files:");
  for (let i = 0; i < finalPaths.length; i++) lines.push(i + 1 + ". " + finalPaths[i]);
  lines.push("");
  lines.push("Live link:");
  lines.push(live);
  lines.push("");
  lines.push("How to use:");
  for (let i = 0; i < plan.how_to_use.length; i++) {
    lines.push(i + 1 + ". " + plan.how_to_use[i]);
  }
  lines.push("");
  lines.push("This change can take up to about a minute to show.");
  return json({ reply: lines.join("\n") }, 200, headers);
}

async function planBuild(key, env, sendMessages, memoryText, modelDeadline) {
  let messages = sendMessages;
  let parsed = { ok: false };

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await askGroq(key, env, "build", messages, memoryText, modelDeadline);
    if (result.error) return { error: result.error };
    parsed = parseBuildJson(result.reply);
    if (parsed.ok) break;
    if (attempt === 0) {
      messages = sendMessages.concat([
        { role: "assistant", content: result.reply.slice(0, 2000) },
        { role: "user", content: BUILD_RETRY_NOTE }
      ]);
    }
  }

  if (!parsed.ok) return { error: "build_failed" };
  const checked = validateBuild(parsed.value);
  if (!checked.ok) return { error: "build_failed" };
  return { ok: true, value: checked.value };
}

function buildPlanError(error, headers) {
  if (error === "busy") return appError("busy", 200, headers);
  if (error === "timeout") return appError("build_timeout", 200, headers);
  return appError("build_failed", 200, headers, MESSAGES.build_failed);
}

async function handleBuildNew(key, env, token, messages, headers, memoryText, deadline, modelDeadline) {
  // Use only the latest message for a new build, so old build history cannot make a new build.
  const latest = messages[messages.length - 1];
  const plan = await planBuild(
    key,
    env,
    [{ role: "user", content: latest.content }],
    memoryText,
    modelDeadline
  );
  if (plan.error) return buildPlanError(plan.error, headers);
  return handleBuildWrite(env, token, plan.value, headers, deadline);
}

async function handleBuildUpdate(key, env, token, folder, folders, text, headers, memoryText, deadline, modelDeadline) {
  const loaded = await loadBuildFiles(token, env, folder, modelDeadline);
  if (!loaded) {
    if (modelDeadline - Date.now() <= 0) return appError("build_timeout", 200, headers);
    return appError("build_failed", 200, headers, MESSAGES.build_failed);
  }
  let title = folder;
  for (let i = 0; i < folders.length; i++) {
    if (folders[i].folder === folder && folders[i].title) title = folders[i].title;
  }
  const slug = cleanBuildName(stripSuffix(folder)) || "project";
  const prompt = [
    "Update the existing project in folder " + folder + " (title: " + title + ").",
    "Here are the current files as JSON:",
    JSON.stringify(loaded.modelFiles),
    "Change request from Muhammad Hadi:",
    String(text || "").slice(0, MAX_CHARS_BUILD),
    "Reply with one JSON object only, with the same keys: name, title, summary, files, how_to_use.",
    "name must be " + slug + ". Keep title the same unless the change request asks for a new title.",
    "summary is one short sentence about the updated project.",
    "files must include every project file you want to keep or change. Each file must have the complete content, never a patch or a part. Keep index.html. You may add new files inside the folder. Keep existing paths the same when you can.",
    "how_to_use is an array of short steps in simple English."
  ].join("\n");
  const plan = await planBuild(
    key,
    env,
    [{ role: "user", content: prompt }],
    memoryText,
    modelDeadline
  );
  if (plan.error === "busy") return appError("busy", 200, headers);
  if (plan.error === "timeout") return appError("build_timeout", 200, headers);
  if (plan.error) return appError("build_failed", 200, headers, MESSAGES.build_failed);
  return handleBuildUpdateWrite(env, token, folder, plan.value, loaded.existing, headers, deadline);
}

async function handleBuild(key, env, messages, headers, memoryText) {
  const budget = buildBudgetMs(env);
  const deadline = Date.now() + budget;
  // Keep a slice of the budget for the GitHub file writes.
  const reserve = Math.min(BUILD_WRITE_RESERVE_MS, Math.floor(budget / 4));
  const modelDeadline = deadline - reserve;
  const token = env && env.GITHUB_TOKEN ? String(env.GITHUB_TOKEN).trim() : "";
  const text = messages[messages.length - 1].content;
  const folders = await listBuildFolders(token, env, modelDeadline);
  const pick = folders ? matchBuild(text, folders) : { kind: "none" };

  if (pick.kind === "many") return json({ reply: buildQuestion(pick.folders || folders) }, 200, headers);
  if (pick.kind === "one") {
    return handleBuildUpdate(
      key,
      env,
      token,
      pick.folder,
      folders,
      text,
      headers,
      memoryText,
      deadline,
      modelDeadline
    );
  }
  if (isUpdateRequest(text)) {
    if (!folders) return appError("build_failed", 200, headers, MESSAGES.build_failed);
    return json({ reply: buildQuestion(folders) }, 200, headers);
  }
  // Plain chat in Build mode gets a short friendly reply. No model call, no file writes.
  if (isPlainChat(text)) return json({ reply: buildChatReply(text) }, 200, headers);
  return handleBuildNew(key, env, token, messages, headers, memoryText, deadline, modelDeadline);
}

const APP_FOLLOW_NOTE =
  "Use only the data below to answer his last question in simple plain text. Do not write a [gmail: ...] or [github: ...] line. Do not make up emails, repos or issues.\n\n";

async function appReply(env, cmd, key, mode, messages, memoryText) {
  const data = await runAppCommand(env, cmd);
  if (!data.ok) return { reply: data.message };
  let reply = data.text;
  if (key) {
    const follow = await askGroq(
      key,
      env,
      mode,
      messages.concat([
        { role: "assistant", content: "Let me check." },
        { role: "user", content: APP_FOLLOW_NOTE + data.text }
      ]),
      memoryText
    );
    if (follow.reply) reply = follow.reply;
  }
  return { reply: stripAppTags(reply) };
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

  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === "user" && findPrivate(messages[i].content)) {
      return appError("privacy_blocked", 200, headers);
    }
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
    const memoryText = memoryBlock(await loadMemory(env));
    return handleBuild(key, env, messages, headers, memoryText);
  }

  const slash = parseSlashCommand(messages[messages.length - 1].content);
  if (slash) {
    if (rateLimited(ip)) return appError("busy", 200, headers);
    if (slash.unknown) return json({ reply: APP_MESSAGES.apps_unknown }, 200, headers);
    const cmdMemory = key ? memoryBlock(await loadMemory(env)) : "";
    const answered = await appReply(env, slash, key, mode, messages, cmdMemory);
    return json({ reply: answered.reply }, 200, headers);
  }

  if (!key) return appError("not_set_up", 200, headers);
  if (rateLimited(ip)) return appError("busy", 200, headers);

  const memoryText = memoryBlock(await loadMemory(env));
  const lessonText = teachBlock(await loadLessons(env), messages[messages.length - 1].content);
  const contextText = [memoryText, lessonText].filter(Boolean).join("\n\n");
  const result = await askGroq(key, env, mode, messages, contextText);
  if (result.error === "busy") return appError("busy", 200, headers);
  if (result.error) return appError("failed", 200, headers);

  let reply = result.reply;
  const tagged = takeAppTag(reply);
  if (tagged.cmd) {
    const answered = await appReply(env, tagged.cmd, key, mode, messages, contextText);
    reply = answered.reply;
  } else {
    reply = tagged.reply;
  }
  if (!reply) return appError("failed", 200, headers);
  if (reply.indexOf("[remember:") >= 0) {
    const taken = takeRemembered(reply);
    reply = taken.reply;
    if (taken.items.length > 0) await saveRemembered(env, taken.items);
  }
  return json({ reply: reply }, 200, headers);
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
      const pass = env && env.SPARKY_PASSWORD ? String(env.SPARKY_PASSWORD) : "";
      return json(
        {
          ok: true,
          keySet: Boolean(key),
          buildReady: Boolean(env && env.GITHUB_TOKEN),
          gmailSet: Boolean(gmailConfig(env)),
          githubReadSet: Boolean(githubReadToken(env)),
          passwordSet: Boolean(pass)
        },
        200,
        cors
      );
    }

    const path = url.pathname;
    const isChat = path === "/api/chat";
    const isMemory = path === "/api/memory";
    const isLogin = path === "/api/login";
    const isAppsStatus = path === "/api/apps/status";
    const isGmailStart = path === "/api/apps/gmail/start";
    const isGmailCallback = path === "/api/apps/gmail/callback";
    const isTeach = path === "/api/teach";
    const isTeachOne = path.indexOf("/api/teach/") === 0;

    // Google sends the browser here with no app header. The signed state guards it.
    if (isGmailCallback) {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, {});
      return handleGmailCallback(request, env, url);
    }

    if (
      !isChat &&
      !isMemory &&
      !isLogin &&
      !isAppsStatus &&
      !isGmailStart &&
      !isTeach &&
      !isTeachOne
    ) {
      return json({ error: "not_found" }, 404, cors);
    }

    if (isChat && request.method !== "POST") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }
    if (isLogin && request.method !== "POST") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }
    if (isMemory && request.method !== "GET" && request.method !== "POST" && request.method !== "DELETE") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }
    if ((isAppsStatus || isGmailStart) && request.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }
    if (
      isTeach &&
      request.method !== "GET" &&
      request.method !== "POST" &&
      request.method !== "DELETE"
    ) {
      return json({ error: "method_not_allowed" }, 405, cors);
    }
    if (isTeachOne && request.method !== "DELETE") {
      return json({ error: "method_not_allowed" }, 405, cors);
    }

    if (!allowed) {
      return appError("forbidden", 403, {});
    }

    if (isLogin) return handleLogin(request, env, cors);

    const denied = await checkAuth(request, env, cors);
    if (denied) return denied;

    if (isAppsStatus) return handleAppsStatus(env, cors);
    if (isGmailStart) return handleGmailStart(request, env, cors);
    if (isMemory) return handleMemory(request, env, url, cors);
    if (isTeach || isTeachOne) return handleTeach(request, env, url, cors, findPrivate);
    return handleChat(request, env, cors);
  }
};
