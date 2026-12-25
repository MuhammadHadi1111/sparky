// Sparky apps helpers: Gmail and GitHub, read only.
// All Gmail and GitHub calls here are GET requests. Nothing is sent, deleted or changed.
// Keys stay in Worker secrets. Tokens are never logged and never sent to the page.

const ALLOWED_ORIGIN = "https://muhammadhadi1111.github.io";
let gmailTokenCache = { token: "", exp: 0 };

const GMAIL_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GMAIL_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const GMAIL_CALLBACK_PATH = "/api/apps/gmail/callback";
const GITHUB_API = "https://api.github.com";
const GITHUB_OWNER_DEFAULT = "MuhammadHadi1111";
const APPS_TIMEOUT_MS = 15000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_EMAILS = 5;
const MAX_REPOS = 10;
const MAX_ISSUES = 8;
const MAX_EMAIL_HEADER = 120;
const MAX_EMAIL_SNIPPET = 220;
const MAX_EMAIL_READ = 500;
const MAX_REPO_DESC = 90;
const MAX_FILE_CHARS = 3500;

const MESSAGES = {
  apps_gmail_not_set_up: "Gmail is not set up yet. Ask Muhammad Hadi to add its keys in Cloudflare.",
  apps_gmail_not_connected: "Gmail is not connected yet. Open Apps on the page and tap Connect Gmail.",
  apps_gmail_failed: "I could not read Gmail right now. Please try again.",
  apps_github_not_connected:
    "GitHub is not connected yet. Ask Muhammad Hadi to add the GitHub read token in Cloudflare.",
  apps_github_not_found: "I could not find that on GitHub. Check the repo name and try again.",
  apps_github_failed: "I could not read GitHub right now. Please try again.",
  apps_unknown: "I did not understand that app command. Try /gmail 3 or /github repos.",
  apps_failed: "I could not read that right now. Please try again."
};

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

function sessionKey(password) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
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


async function fetchWithTimeout(url, options, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    ctrl.abort();
  }, ms);
  try {
    const opts = Object.assign({}, options || {}, { signal: ctrl.signal });
    return await fetch(url, opts);
  } finally {
    clearTimeout(timer);
  }
}

function gmailConfig(env) {
  const id = env && env.GMAIL_CLIENT_ID ? String(env.GMAIL_CLIENT_ID).trim() : "";
  const secret = env && env.GMAIL_CLIENT_SECRET ? String(env.GMAIL_CLIENT_SECRET).trim() : "";
  if (!id || !secret) return null;
  return { id: id, secret: secret };
}

function githubReadToken(env) {
  return env && env.GITHUB_READ_TOKEN ? String(env.GITHUB_READ_TOKEN).trim() : "";
}

async function getAppToken(env, provider) {
  const db = env && env.DB;
  if (!db) return "";
  try {
    const row = await db
      .prepare("SELECT refresh_token FROM app_tokens WHERE provider = ?")
      .bind(provider)
      .first();
    return row && typeof row.refresh_token === "string" ? row.refresh_token : "";
  } catch (e) {
    return "";
  }
}

async function saveAppToken(env, provider, refreshToken) {
  const db = env && env.DB;
  if (!db) return false;
  try {
    await db
      .prepare(
        "INSERT INTO app_tokens (provider, refresh_token, updated_at) VALUES (?, ?, ?) " +
          "ON CONFLICT(provider) DO UPDATE SET refresh_token = excluded.refresh_token, updated_at = excluded.updated_at"
      )
      .bind(provider, refreshToken, new Date().toISOString())
      .run();
    return true;
  } catch (e) {
    return false;
  }
}

function randomNonce() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return b64url(bytes);
}

async function makeOAuthState(password) {
  const exp = String(Date.now() + OAUTH_STATE_TTL_MS);
  const base = exp + "." + randomNonce();
  const key = await sessionKey(password);
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("sparky-oauth:" + base)
  );
  return base + "." + b64url(new Uint8Array(sig));
}

async function checkOAuthState(password, state) {
  if (typeof state !== "string") return false;
  const parts = state.split(".");
  if (parts.length !== 3) return false;
  if (!/^\d{10,16}$/.test(parts[0]) || !/^[A-Za-z0-9_-]{8,}$/.test(parts[1]) || !parts[2]) return false;
  if (Number(parts[0]) < Date.now()) return false;
  try {
    const key = await sessionKey(password);
    const sig = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode("sparky-oauth:" + parts[0] + "." + parts[1])
    );
    return timingSafeEqualStr(b64url(new Uint8Array(sig)), parts[2]);
  } catch (e) {
    return false;
  }
}

function htmlResponse(title, message, ok) {
  const page = ALLOWED_ORIGIN + "/sparky/";
  const body =
    "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
    "<meta http-equiv=\"refresh\" content=\"" +
    (ok ? "2" : "5") +
    ";url=" +
    page +
    "\"><title>" +
    title +
    "</title></head>" +
    "<body style=\"margin:0;padding:24px;background:#060b14;color:#e6eef6;font-family:system-ui,Arial,sans-serif\">" +
    "<h2>" +
    title +
    "</h2><p>" +
    message +
    "</p><p><a style=\"color:#5eead4\" href=\"" +
    page +
    "\">Open Sparky</a></p></body></html>";
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

async function gmailAccessToken(env) {
  const cfg = gmailConfig(env);
  if (!cfg) return { error: "apps_gmail_not_set_up" };
  if (gmailTokenCache.token && gmailTokenCache.exp > Date.now() + 60000) {
    return { token: gmailTokenCache.token };
  }
  const refresh = await getAppToken(env, "gmail");
  if (!refresh) return { error: "apps_gmail_not_connected" };
  let res = null;
  try {
    res = await fetchWithTimeout(
      GMAIL_TOKEN_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cfg.id,
          client_secret: cfg.secret,
          refresh_token: refresh,
          grant_type: "refresh_token"
        }).toString()
      },
      APPS_TIMEOUT_MS
    );
  } catch (e) {
    return { error: "apps_gmail_failed" };
  }
  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }
  if (!res.ok || !data || typeof data.access_token !== "string" || !data.access_token) {
    if (data && data.error === "invalid_grant") return { error: "apps_gmail_not_connected" };
    return { error: "apps_gmail_failed" };
  }
  const expires = Number(data.expires_in) > 0 ? Number(data.expires_in) * 1000 : 3600000;
  gmailTokenCache = { token: data.access_token, exp: Date.now() + expires };
  return { token: data.access_token };
}

async function gmailGet(token, path) {
  let res = null;
  try {
    res = await fetchWithTimeout(
      GMAIL_API + path,
      { headers: { Authorization: "Bearer " + token } },
      APPS_TIMEOUT_MS
    );
  } catch (e) {
    return { error: "apps_gmail_failed" };
  }
  if (!res.ok) return { error: "apps_gmail_failed" };
  try {
    const data = await res.json();
    return { data: data };
  } catch (e) {
    return { error: "apps_gmail_failed" };
  }
}

function cut(text, max) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 3).trim() + "...";
}

function headerValue(payload, name) {
  const headers = payload && Array.isArray(payload.headers) ? payload.headers : [];
  const want = String(name).toLowerCase();
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i] || {};
    if (String(h.name || "").toLowerCase() === want) return String(h.value || "");
  }
  return "";
}

function emailLines(msg, id, snippetMax, withId) {
  const from = cut(headerValue(msg && msg.payload, "From"), MAX_EMAIL_HEADER);
  const subject = cut(headerValue(msg && msg.payload, "Subject"), MAX_EMAIL_HEADER);
  const date = cut(headerValue(msg && msg.payload, "Date"), MAX_EMAIL_HEADER);
  const snippet = cut(msg && msg.snippet, snippetMax);
  const lines = [];
  lines.push("From: " + (from || "(unknown sender)"));
  lines.push("Subject: " + (subject || "(no subject)"));
  if (date) lines.push("Date: " + date);
  lines.push("Text: " + (snippet || "(no preview)"));
  if (withId) lines.push("Email id: " + id);
  return lines;
}

async function gmailList(env, cmd) {
  const auth = await gmailAccessToken(env);
  if (auth.error) return { error: auth.error };
  const count = Math.min(Math.max(Number(cmd.count) || 3, 1), MAX_EMAILS);
  let path = "/users/me/messages?maxResults=" + count;
  if (cmd.unread) path += "&q=" + encodeURIComponent("is:unread");
  const list = await gmailGet(auth.token, path);
  if (list.error) return list;
  const raw = list.data && Array.isArray(list.data.messages) ? list.data.messages : [];
  const ids = [];
  for (let i = 0; i < raw.length && ids.length < count; i++) {
    const id = raw[i] && typeof raw[i].id === "string" ? raw[i].id : "";
    if (/^[A-Za-z0-9_-]{6,64}$/.test(id)) ids.push(id);
  }
  if (ids.length === 0) {
    return { text: cmd.unread ? "No unread emails." : "No emails found." };
  }
  const lines = [];
  for (let i = 0; i < ids.length; i++) {
    const got = await gmailGet(
      auth.token,
      "/users/me/messages/" +
        encodeURIComponent(ids[i]) +
        "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date"
    );
    if (got.error) return got;
    const item = emailLines(got.data || {}, ids[i], MAX_EMAIL_SNIPPET, true);
    lines.push(i + 1 + ". " + item[0]);
    for (let j = 1; j < item.length; j++) lines.push(item[j]);
    if (i < ids.length - 1) lines.push("");
  }
  return { text: lines.join("\n") };
}

async function gmailRead(env, cmd) {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(cmd.id)) return { error: "apps_unknown" };
  const auth = await gmailAccessToken(env);
  if (auth.error) return { error: auth.error };
  const got = await gmailGet(
    auth.token,
    "/users/me/messages/" +
      encodeURIComponent(cmd.id) +
      "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date"
  );
  if (got.error) return got;
  return { text: emailLines(got.data || {}, cmd.id, MAX_EMAIL_READ, false).join("\n") };
}

async function githubGet(token, path, raw) {
  const headers = {
    Authorization: "Bearer " + token,
    "User-Agent": "Sparky",
    "X-GitHub-Api-Version": "2022-11-28",
    Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json"
  };
  let res = null;
  try {
    res = await fetchWithTimeout(GITHUB_API + path, { headers: headers }, APPS_TIMEOUT_MS);
  } catch (e) {
    return { error: "apps_github_failed" };
  }
  if (res.status === 404) return { error: "apps_github_not_found" };
  if (!res.ok) return { error: "apps_github_failed" };
  if (raw) {
    try {
      return { text: await res.text() };
    } catch (e) {
      return { error: "apps_github_failed" };
    }
  }
  try {
    return { data: await res.json() };
  } catch (e) {
    return { error: "apps_github_failed" };
  }
}

async function githubRepos(env) {
  const token = githubReadToken(env);
  if (!token) return { error: "apps_github_not_connected" };
  const got = await githubGet(
    token,
    "/user/repos?sort=updated&per_page=" + MAX_REPOS + "&affiliation=owner",
    false
  );
  if (got.error) return got;
  const items = Array.isArray(got.data) ? got.data : [];
  const lines = ["Your GitHub repos:"];
  for (let i = 0; i < items.length && lines.length <= MAX_REPOS; i++) {
    const r = items[i] || {};
    if (typeof r.name !== "string" || !r.name) continue;
    const desc = cut(r.description || "", MAX_REPO_DESC);
    const kind = r.private ? "private" : "public";
    lines.push(lines.length + ". " + r.name + " (" + kind + ")" + (desc ? " - " + desc : ""));
  }
  if (lines.length === 1) return { text: "No GitHub repos found." };
  return { text: lines.join("\n") };
}

async function githubIssues(env, cmd) {
  const token = githubReadToken(env);
  if (!token) return { error: "apps_github_not_connected" };
  const repoFull = cmd.owner + "/" + cmd.repo;
  const got = await githubGet(
    token,
    "/repos/" +
      encodeURIComponent(cmd.owner) +
      "/" +
      encodeURIComponent(cmd.repo) +
      "/issues?state=open&per_page=30",
    false
  );
  if (got.error) return got;
  const items = Array.isArray(got.data) ? got.data : [];
  const lines = [];
  for (let i = 0; i < items.length && lines.length < MAX_ISSUES; i++) {
    const it = items[i] || {};
    if (it.pull_request) continue;
    if (typeof it.number !== "number" || typeof it.title !== "string") continue;
    const comments = Number(it.comments) || 0;
    lines.push(lines.length + 1 + ". #" + it.number + " " + cut(it.title, 120) + " (" + comments + " comments)");
  }
  if (lines.length === 0) return { text: "No open issues in " + repoFull + "." };
  return { text: "Open issues in " + repoFull + ":\n" + lines.join("\n") };
}

async function githubReadFile(env, cmd) {
  const token = githubReadToken(env);
  if (!token) return { error: "apps_github_not_connected" };
  const repoFull = cmd.owner + "/" + cmd.repo;
  const encodedPath = cmd.path
    .split("/")
    .map(function (part) {
      return encodeURIComponent(part);
    })
    .join("/");
  const got = await githubGet(
    token,
    "/repos/" +
      encodeURIComponent(cmd.owner) +
      "/" +
      encodeURIComponent(cmd.repo) +
      "/contents/" +
      encodedPath,
    true
  );
  if (got.error) return got;
  let text = typeof got.text === "string" ? got.text : "";
  if (text.length > MAX_FILE_CHARS) text = text.slice(0, MAX_FILE_CHARS).trim() + "\n... (cut short)";
  if (!text.trim()) return { text: "The file " + cmd.path + " in " + repoFull + " is empty." };
  return { text: "File " + cmd.path + " in " + repoFull + ":\n\n" + text };
}

async function runAppCommand(env, cmd) {
  let result = null;
  if (cmd.app === "gmail" && cmd.action === "list") result = await gmailList(env, cmd);
  else if (cmd.app === "gmail" && cmd.action === "read") result = await gmailRead(env, cmd);
  else if (cmd.app === "github" && cmd.action === "repos") result = await githubRepos(env);
  else if (cmd.app === "github" && cmd.action === "issues") result = await githubIssues(env, cmd);
  else if (cmd.app === "github" && cmd.action === "read") result = await githubReadFile(env, cmd);
  else return { ok: false, message: MESSAGES.apps_unknown };
  if (result && result.error) {
    return { ok: false, message: MESSAGES[result.error] || MESSAGES.apps_failed };
  }
  return { ok: true, text: String(result.text || "") };
}

function isSafeRepoPath(path) {
  if (typeof path !== "string" || !path || path.length > 180) return false;
  if (path.charAt(0) === "/" || path.indexOf("..") >= 0 || path.indexOf("//") >= 0) return false;
  return /^[A-Za-z0-9_.\-\/]+$/.test(path);
}

function normalizeRepo(spec) {
  const raw = String(spec || "").trim();
  if (!raw) return null;
  const parts = raw.indexOf("/") >= 0 ? raw.split("/") : [GITHUB_OWNER_DEFAULT, raw];
  if (parts.length !== 2) return null;
  const owner = parts[0];
  const repo = parts[1];
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(owner)) return null;
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(repo) || repo === "." || repo === "..") return null;
  return { owner: owner, repo: repo };
}

function parseAppSpec(app, spec) {
  const s = String(spec || "").trim();
  const name = String(app || "").toLowerCase();
  if (name === "gmail") {
    if (!s) return { app: "gmail", action: "list", count: 3, unread: false };
    if (/^unread$/i.test(s)) return { app: "gmail", action: "list", count: 3, unread: true };
    let m = /^read\s+([A-Za-z0-9_-]{6,64})$/i.exec(s);
    if (m) return { app: "gmail", action: "read", id: m[1] };
    m = /^(?:last\s+)?(\d{1,2})$/i.exec(s);
    if (m) {
      const n = Math.min(Math.max(parseInt(m[1], 10) || 3, 1), MAX_EMAILS);
      return { app: "gmail", action: "list", count: n, unread: false };
    }
    return null;
  }
  if (name === "github") {
    if (!s || /^repos?$/i.test(s)) return { app: "github", action: "repos" };
    let m = /^issues?\s+(\S+)$/i.exec(s);
    if (m) {
      const r = normalizeRepo(m[1]);
      if (!r) return null;
      return { app: "github", action: "issues", owner: r.owner, repo: r.repo };
    }
    m = /^read\s+(\S+)(?:\s+(\S+))?$/i.exec(s);
    if (m) {
      const r = normalizeRepo(m[1]);
      const path = m[2] || "README.md";
      if (!r || !isSafeRepoPath(path)) return null;
      return { app: "github", action: "read", owner: r.owner, repo: r.repo, path: path };
    }
    return null;
  }
  return null;
}

function parseSlashCommand(text) {
  const m = /^\/(gmail|github)(?:[ \t]+([^\n]+))?$/i.exec(String(text || "").trim());
  if (!m) return null;
  const cmd = parseAppSpec(m[1].toLowerCase(), m[2] || "");
  if (!cmd) return { unknown: true };
  return cmd;
}

const APP_TAG_RE = /^[ \t]*\[(gmail|github):\s*([^\]\n]+?)\s*\][ \t]*$/gim;

function stripAppTags(text) {
  return String(text || "")
    .replace(APP_TAG_RE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function takeAppTag(text) {
  let found = null;
  const rest = String(text || "").replace(APP_TAG_RE, function (all, app, spec) {
    if (!found) found = { app: String(app).toLowerCase(), spec: String(spec) };
    return "";
  });
  if (!found) return { reply: rest.trim(), cmd: null };
  return {
    reply: rest.replace(/\n{3,}/g, "\n\n").trim(),
    cmd: parseAppSpec(found.app, found.spec)
  };
}

async function handleAppsStatus(env, headers) {
  const gmailSet = Boolean(gmailConfig(env));
  let gmail = false;
  if (gmailSet) gmail = Boolean(await getAppToken(env, "gmail"));
  const github = Boolean(githubReadToken(env));
  return json({ ok: true, gmail: gmail, gmailSet: gmailSet, github: github }, 200, headers);
}

async function handleGmailStart(request, env, headers) {
  const cfg = gmailConfig(env);
  if (!cfg) return appError("apps_gmail_not_set_up", 200, headers);
  const pass = env && env.SPARKY_PASSWORD ? String(env.SPARKY_PASSWORD) : "";
  if (!pass) return appError("password_not_set_up", 401, headers);
  const redirectUri = new URL(request.url).origin + GMAIL_CALLBACK_PATH;
  const state = await makeOAuthState(pass);
  const params = new URLSearchParams({
    client_id: cfg.id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: state
  });
  return json({ ok: true, url: GMAIL_AUTH_URL + "?" + params.toString() }, 200, headers);
}

async function handleGmailCallback(request, env, url) {
  const pass = env && env.SPARKY_PASSWORD ? String(env.SPARKY_PASSWORD) : "";
  if (!pass) return htmlResponse("Sparky", "The password is not set up yet.", false);
  if (url.searchParams.get("error")) {
    return htmlResponse(
      "Gmail not connected",
      "Google sign in was cancelled or refused. Open Sparky, open Apps and try again.",
      false
    );
  }
  const state = url.searchParams.get("state") || "";
  if (!(await checkOAuthState(pass, state))) {
    return htmlResponse(
      "Gmail not connected",
      "This sign in link is old or not valid. Open Sparky, open Apps and tap Connect Gmail again.",
      false
    );
  }
  const code = url.searchParams.get("code") || "";
  if (!code) {
    return htmlResponse(
      "Gmail not connected",
      "Google did not send a sign in code. Open Sparky, open Apps and try again.",
      false
    );
  }
  const cfg = gmailConfig(env);
  if (!cfg) {
    return htmlResponse(
      "Gmail not set up",
      "Gmail is not set up yet. Ask Muhammad Hadi to add its keys in Cloudflare.",
      false
    );
  }
  const redirectUri = url.origin + GMAIL_CALLBACK_PATH;
  let res = null;
  try {
    res = await fetchWithTimeout(
      GMAIL_TOKEN_URL,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: cfg.id,
          client_secret: cfg.secret,
          code: code,
          grant_type: "authorization_code",
          redirect_uri: redirectUri
        }).toString()
      },
      APPS_TIMEOUT_MS
    );
  } catch (e) {
    res = null;
  }
  let data = null;
  if (res) {
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
  }
  const refresh = data && typeof data.refresh_token === "string" ? data.refresh_token.trim() : "";
  if (!res || !res.ok || !refresh) {
    return htmlResponse(
      "Gmail not connected",
      "Google did not finish the sign in. Open Sparky, open Apps and try again.",
      false
    );
  }
  const saved = await saveAppToken(env, "gmail", refresh);
  if (!saved) {
    return htmlResponse(
      "Gmail not saved",
      "The database is not ready. Ask Muhammad Hadi to run the new SQL in Cloudflare.",
      false
    );
  }
  gmailTokenCache = { token: "", exp: 0 };
  return htmlResponse(
    "Gmail is connected",
    "Sparky can now read your Gmail. You can ask him to show your emails. You can close this tab.",
    true
  );
}

const APP_MESSAGES = MESSAGES;

export {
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
};
