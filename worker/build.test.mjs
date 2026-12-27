// Build mode tests. Run: node --test worker/build.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const worker = (await import("./index.js")).default;

const ORIGIN = "https://muhammadhadi1111.github.io";
const PASSWORD = "test-password";
const REPO_API = "https://api.github.com/repos/MuhammadHadi1111/sparky-builds/contents";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

function jsonRes(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { "Content-Type": "application/json" }
  });
}

function b64(text) {
  return Buffer.from(text, "utf8").toString("base64");
}

function planJson(plan) {
  return JSON.stringify(plan);
}

function buildPlan(extra) {
  return Object.assign(
    {
      name: "space-shooter",
      title: "Space Shooter",
      summary: "Shoot rocks in space.",
      files: [{ path: "index.html", content: "NEW HTML" }],
      how_to_use: ["Open the link on your phone."]
    },
    extra || {}
  );
}

// One fake network for GitHub and Groq. Returns calls so tests can check them.
let ipCounter = 0;

function setup(options) {
  const folders = options.folders || [];
  const files = {};
  const source = options.files || {};
  Object.keys(source).forEach(function (path) {
    files[path] = { content: source[path], sha: "sha-" + path.replace(/\W+/g, "-") };
  });
  const puts = [];
  const groqCalls = [];
  let groqCount = 0;

  globalThis.fetch = async function (url, opts) {
    const u = String(url);
    const method = (opts && opts.method) || "GET";

    if (u === GROQ_URL) {
      groqCount++;
      groqCalls.push(JSON.parse(opts.body));
      if (options.groqHang) {
        return await new Promise(function (resolve, reject) {
          const signal = opts.signal;
          if (signal) {
            if (signal.aborted) return reject(new Error("aborted"));
            signal.addEventListener("abort", function () {
              reject(new Error("aborted"));
            });
          }
        });
      }
      const queue = options.groqReplies || [];
      const reply = typeof queue === "function" ? queue(groqCount, opts) : queue[Math.min(groqCount - 1, queue.length - 1)];
      return jsonRes({ choices: [{ message: { content: reply } }] });
    }

    if (u.indexOf("https://api.github.com/repos/") !== 0) {
      throw new Error("Unexpected fetch: " + u);
    }

    const urlObj = new URL(u);
    const path = urlObj.pathname.split("/contents")[1] || "";
    const ref = urlObj.searchParams.get("ref");
    if (method === "GET" && ref !== (options.branch || "main")) {
      throw new Error("Wrong branch ref: " + ref);
    }

    if (method === "GET" && path === "") {
      return jsonRes(
        folders.map(function (f) {
          return { name: f.folder, type: "dir" };
        })
      );
    }

    const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
    if (method === "GET" && parts.length === 1) {
      const prefix = parts[0] + "/";
      const items = [];
      let readme = null;
      Object.keys(files).forEach(function (p) {
        if (p.indexOf(prefix) !== 0) return;
        const name = p.slice(prefix.length);
        if (name.indexOf("/") >= 0) return;
        items.push({ name: name, type: "file", sha: files[p].sha });
        if (name === "README.md") readme = files[p].content;
      });
      if (items.length === 0) return jsonRes({ message: "Not found" }, 404);
      return jsonRes(items);
    }

    if (method === "GET" && parts.length === 2) {
      const key = parts[0] + "/" + parts[1];
      if (!files[key]) return jsonRes({ message: "Not found" }, 404);
      return jsonRes({ content: b64(files[key].content), sha: files[key].sha });
    }

    if (method === "PUT" && parts.length >= 2) {
      const key = parts.join("/");
      const body = JSON.parse(opts.body);
      puts.push({ path: key, body: body, url: u });
      files[key] = { content: Buffer.from(body.content, "base64").toString("utf8"), sha: "new-sha" };
      return jsonRes({ content: { path: key } }, 200);
    }

    return jsonRes({ message: "Bad route" }, 404);
  };

  return {
    puts: puts,
    groqCalls: groqCalls,
    files: files,
    env: Object.assign(
      {
        GROQ_API_KEY: "test-key",
        GITHUB_TOKEN: "test-token",
        SPARKY_PASSWORD: PASSWORD,
        GROQ_MODEL: "test-model"
      },
      options.env || {}
    )
  };
}

function loginHash(password) {
  return createHash("sha256").update("sparky-login-v1:" + password, "utf8").digest("hex");
}

async function loginRaw(env, passwordHash) {
  return worker.fetch(
    new Request("https://worker.test/api/login", {
      method: "POST",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ passwordHash: passwordHash })
    }),
    env
  );
}

async function login(env) {
  const res = await loginRaw(env, loginHash(PASSWORD));
  const data = await res.json();
  return data.token;
}

async function buildChatHistory(env, token, messages) {
  const res = await worker.fetch(
    new Request("https://worker.test/api/chat", {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/json",
        "X-Sparky-Token": token,
        "CF-Connecting-IP": "10.0.0." + ++ipCounter
      },
      body: JSON.stringify({ mode: "build", messages: messages })
    }),
    env
  );
  return res.json();
}

async function buildChat(env, token, text) {
  return buildChatHistory(env, token, [{ role: "user", content: text }]);
}

const SPACE_FOLDERS = [
  { folder: "space-shooter-tm9o", title: "Space Shooter" },
  { folder: "tip-calculator-tgkm", title: "Tip Calculator" }
];

const SPACE_FILES = {
  "space-shooter-tm9o/index.html": "OLD HTML",
  "space-shooter-tm9o/README.md": "# Space Shooter\n\nShoot rocks.\n",
  "tip-calculator-tgkm/index.html": "<html>tip</html>",
  "tip-calculator-tgkm/README.md": "Tip Calculator\n\nWork out a tip."
};

test("update writes only changed files into the same folder with the old sha", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [
      planJson(
        buildPlan({
          name: "other-name",
          files: [
            { path: "index.html", content: "NEW HTML" },
            { path: "README.md", content: "# Space Shooter\n\nShoot rocks.\n" }
          ]
        })
      )
    ]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "add touch controls to space-shooter");

  assert.equal(data.error, undefined);
  assert.match(data.reply, /^Space Shooter\n/);
  assert.match(data.reply, /Live link:\nhttps:\/\/muhammadhadi1111\.github\.io\/sparky-builds\/space-shooter-tm9o\//);
  assert.match(data.reply, /This change can take up to about a minute to show\./);
  assert.match(data.reply, /1\. index\.html/);
  assert.match(data.reply, /2\. README\.md/);

  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0].path, "space-shooter-tm9o/index.html");
  assert.equal(s.puts[0].body.sha, "sha-space-shooter-tm9o-index-html");
  assert.equal(s.puts[0].body.branch, "main");
  assert.equal(Buffer.from(s.puts[0].body.content, "base64").toString("utf8"), "NEW HTML");
  assert.equal(s.files["space-shooter-tm9o/README.md"].sha, "sha-space-shooter-tm9o-README-md");
  assert.equal(s.files["tip-calculator-tgkm/index.html"].content, "<html>tip</html>");
});

test("update can add a new file inside the folder and keeps the folder name", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [
      planJson(
        buildPlan({
          name: "renamed-by-model",
          files: [
            { path: "index.html", content: "OLD HTML" },
            { path: "style.css", content: "body{margin:0}" }
          ]
        })
      )
    ]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "change the colors of my tip calculator");

  assert.equal(data.error, undefined);
  assert.match(data.reply, /tip-calculator-tgkm\//);
  assert.equal(s.puts.length, 2);
  assert.equal(s.puts[0].path, "tip-calculator-tgkm/index.html");
  assert.equal(s.puts[0].body.sha, "sha-tip-calculator-tgkm-index-html");
  assert.equal(s.puts[1].path, "tip-calculator-tgkm/style.css");
  assert.equal(s.puts[1].body.sha, undefined);
  assert.equal(Object.keys(s.files).filter((p) => p.indexOf("renamed") >= 0).length, 0);
});

test("likely match on one word picks the build", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [planJson(buildPlan({ files: [{ path: "index.html", content: "NEW HTML" }] }))]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "add touch controls to space-shooter");
  assert.equal(data.error, undefined);
  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0].path, "space-shooter-tm9o/index.html");
});

test("two matching builds asks a question and writes nothing", async function () {
  const s = setup({
    folders: [
      { folder: "space-shooter-tm9o", title: "Space Shooter" },
      { folder: "space-runner-k2lp", title: "Space Runner" }
    ],
    files: {
      "space-shooter-tm9o/index.html": "A",
      "space-shooter-tm9o/README.md": "Space Shooter\n\nShoot.",
      "space-runner-k2lp/index.html": "B",
      "space-runner-k2lp/README.md": "Space Runner\n\nRun."
    },
    groqReplies: [planJson(buildPlan())]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "change the space game colors");

  assert.equal(data.error, undefined);
  assert.match(data.reply, /^Which build do you mean\?/);
  assert.match(data.reply, /space-shooter-tm9o \(Space Shooter\)/);
  assert.match(data.reply, /space-runner-k2lp \(Space Runner\)/);
  assert.equal(s.puts.length, 0);
  assert.equal(s.groqCalls.length, 0);
});

test("update words with no match asks a question and does not guess", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [planJson(buildPlan())]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "fix the basket speed");

  assert.equal(data.error, undefined);
  assert.match(data.reply, /^Which build do you mean\?/);
  assert.match(data.reply, /tip-calculator-tgkm \(Tip Calculator\)/);
  assert.equal(s.puts.length, 0);
  assert.equal(s.groqCalls.length, 0);
});

test("a brand new idea still makes a new folder and a new link", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [planJson(buildPlan({ name: "2d-game", title: "2D Game" }))]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "build me a 2d game in a web");

  assert.equal(data.error, undefined);
  const match = /sparky-builds\/(2d-game-[a-z0-9]{4})\//.exec(data.reply);
  assert.ok(match, "new folder link expected");
  const folder = match[1];
  assert.equal(s.puts[0].path, folder + "/index.html");
  assert.equal(s.puts[1].path, folder + "/README.md");
  assert.equal(s.files["space-shooter-tm9o/index.html"].content, "OLD HTML");
});

test("a new idea with the same words as an old build makes a new build", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [
      planJson(buildPlan({ name: "tip-calculator", title: "Tip Calculator" }))
    ]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "make a new tip calculator");

  assert.equal(data.error, undefined);
  assert.match(data.reply, /sparky-builds\/tip-calculator-[a-z0-9]{4}\//);
  assert.equal(s.files["tip-calculator-tgkm/index.html"].content, "<html>tip</html>");
});

test("unsafe paths from the model are rejected and nothing is written", async function () {
  for (const badPath of ["../evil.html", "/abs.html", "sub/../../x.html", "script.exe"]) {
    const s = setup({
      folders: SPACE_FOLDERS,
      files: SPACE_FILES,
      groqReplies: [
        planJson(buildPlan({ files: [{ path: badPath, content: "bad" }] }))
      ]
    });
    const token = await login(s.env);
    const data = await buildChat(s.env, token, "add touch controls to space-shooter");
    assert.equal(data.error, "build_failed", "path " + badPath);
    assert.equal(s.puts.length, 0, "path " + badPath);
  }
});

test("unsafe folder names from the repo listing are ignored", async function () {
  const s = setup({
    folders: [
      { folder: "../escape", title: "Bad" },
      { folder: "a..b", title: "Bad Two" }
    ],
    files: {},
    groqReplies: []
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "add something to escape");
  assert.equal(data.error, undefined);
  assert.match(data.reply, /any saved builds yet/);
  assert.doesNotMatch(data.reply, /escape|a\.\.b/);
  assert.equal(s.puts.length, 0);
});

test("time budget stops the build cleanly with a plain message", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqHang: true,
    env: { BUILD_BUDGET_MS: "1200" }
  });
  const token = await login(s.env);
  const start = Date.now();
  const data = await buildChat(s.env, token, "add touch controls to space-shooter");
  const elapsed = Date.now() - start;

  assert.equal(data.error, "build_timeout");
  assert.match(data.reply || data.message || "", /https:\/\/muhammadhadi1111\.github\.io\/sparky-builds\//);
  assert.ok(elapsed >= 700 && elapsed < 4000, "elapsed " + elapsed);
  assert.equal(s.groqCalls.length, 1);
  assert.equal(s.puts.length, 0);
});

const OLD_BUILD_TURN = [
  { role: "user", content: "build me a space shooter with touch controls" },
  {
    role: "assistant",
    content:
      "Space Shooter with Touch Controls\n\nShoot rocks in space.\n\nLive link:\nhttps://muhammadhadi1111.github.io/sparky-builds/space-shooter-touch-ktza/"
  }
];

test("plain chat in Build mode gets a short friendly reply and does not build", async function () {
  for (const text of ["ok nice game", "thank you", "nice", "thanks", "ok", "cool", "good job", "hello"]) {
    const s = setup({
      folders: SPACE_FOLDERS,
      files: SPACE_FILES,
      groqReplies: [planJson(buildPlan())]
    });
    const token = await login(s.env);
    const data = await buildChat(s.env, token, text);

    assert.equal(data.error, undefined, text);
    assert.equal(typeof data.reply, "string", text);
    assert.ok(data.reply.length > 0 && data.reply.length <= 160, text + " reply length " + data.reply.length);
    assert.doesNotMatch(data.reply, /[#*`]/, text + " markdown");
    assert.doesNotMatch(data.reply, /space-shooter|tip-calculator|Space Shooter|Tip Calculator/i, text + " folder list");
    assert.match(data.reply, /Tell me what to (add or change|make)/, text);
    assert.equal(s.puts.length, 0, text + " writes");
    assert.equal(s.groqCalls.length, 0, text + " model calls");
  }
});

test("what can you do in Build mode gives a two-line hint and no build", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [planJson(buildPlan())]
  });
  const token = await login(s.env);
  const data = await buildChat(s.env, token, "what can you do");

  assert.equal(data.error, undefined);
  assert.equal(data.reply.split("\n").length, 2);
  assert.match(data.reply, /Build mode/);
  assert.doesNotMatch(data.reply, /[#*`]/);
  assert.doesNotMatch(data.reply, /space-shooter|tip-calculator/i);
  assert.equal(s.puts.length, 0);
  assert.equal(s.groqCalls.length, 0);
});

test("plain chat after an earlier build request does not make a new build", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [planJson(buildPlan())]
  });
  const token = await login(s.env);
  const data = await buildChatHistory(
    s.env,
    token,
    OLD_BUILD_TURN.concat([{ role: "user", content: "ok nice game" }])
  );

  assert.equal(data.error, undefined);
  assert.match(data.reply, /Tell me what to add or change/);
  assert.ok(!/space-shooter-touch-/.test(data.reply));
  assert.equal(s.puts.length, 0);
  assert.equal(s.groqCalls.length, 0);
});

test("a new build uses only the latest message, not old build history", async function () {
  const s = setup({
    folders: SPACE_FOLDERS,
    files: SPACE_FILES,
    groqReplies: [planJson(buildPlan({ name: "2d-game", title: "2D Game" }))]
  });
  const token = await login(s.env);
  const data = await buildChatHistory(
    s.env,
    token,
    OLD_BUILD_TURN.concat([{ role: "user", content: "build me a 2d game in a web" }])
  );

  assert.equal(data.error, undefined);
  assert.match(data.reply, /sparky-builds\/2d-game-[a-z0-9]{4}\//);
  assert.equal(s.groqCalls.length, 1);
  const sent = s.groqCalls[0].messages;
  assert.equal(sent.length, 2, "system and one user message only");
  assert.equal(sent[0].role, "system");
  assert.equal(sent[1].role, "user");
  assert.equal(sent[1].content, "build me a 2d game in a web");
  assert.doesNotMatch(JSON.stringify(sent), /space shooter with touch controls/i);
});

test("page waits longer than the worker build budget", async function () {
  const fs = await import("node:fs");
  const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
  const wait = /TIMEOUT_BUILD_MS = (\d+)/.exec(app);
  assert.ok(wait, "TIMEOUT_BUILD_MS found");
  assert.ok(Number(wait[1]) >= 150000, "page wait " + wait[1]);
  const src = fs.readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const budget = /BUILD_BUDGET_MS = (\d+)/.exec(src);
  assert.ok(budget, "BUILD_BUDGET_MS found");
  assert.ok(Number(budget[1]) <= 135000 && Number(budget[1]) < Number(wait[1]) - 10000);
  assert.match(app, /may still finish in the cloud/);
  assert.match(sw, /CACHE_NAME = "sparky-v6"/);
});

test("login accepts the password hash, rejects a wrong or bad hash, and the token passes checkAuth", async function () {
  const s = setup({ folders: SPACE_FOLDERS, files: SPACE_FILES });
  const wrong = await loginRaw(s.env, loginHash("other-password"));
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).error, "wrong_password");

  const plain = await loginRaw(s.env, PASSWORD);
  assert.equal(plain.status, 400);
  assert.equal((await plain.json()).error, "bad_request");

  const upper = await loginRaw(s.env, loginHash(PASSWORD).toUpperCase());
  assert.equal(upper.status, 400);
  assert.equal((await upper.json()).error, "bad_request");

  const ok = await loginRaw(s.env, loginHash(PASSWORD));
  assert.equal(ok.status, 200);
  const data = await ok.json();
  assert.equal(data.ok, true);
  assert.match(data.token, /^\d{10,16}\.[A-Za-z0-9_-]+$/);

  const chat = await buildChat(s.env, data.token, "ok nice game");
  assert.equal(chat.error, undefined);
  assert.equal(typeof chat.reply, "string");

  const badToken = await buildChat(s.env, data.token.slice(0, -1) + "x", "ok nice game");
  assert.equal(badToken.error, "locked");
});

test("login token fails after the worker password changes", async function () {
  const s = setup({ folders: SPACE_FOLDERS, files: SPACE_FILES });
  const token = await login(s.env);
  const changed = Object.assign({}, s.env, { SPARKY_PASSWORD: "new-password" });
  const data = await buildChat(changed, token, "ok nice game");
  assert.equal(data.error, "locked");
});

test("build chat replies for hi, sorry, bye and oops without a build", async function () {
  const cases = [
    ["hi", /^Hello! Tell me what to make/],
    ["sorry", /^No problem! Tell me what to make, or what to add or change\.$/],
    ["oops", /^No problem! Tell me what to make, or what to add or change\.$/],
    ["bye", /^Bye! Come back when you want to build or change something\.$/]
  ];
  for (const [text, pattern] of cases) {
    const s = setup({
      folders: SPACE_FOLDERS,
      files: SPACE_FILES,
      groqReplies: [planJson(buildPlan())]
    });
    const token = await login(s.env);
    const data = await buildChat(s.env, token, text);
    assert.equal(data.error, undefined, text);
    assert.match(data.reply, pattern, text);
    assert.doesNotMatch(data.reply, /[#*`\n]/, text + " plain line");
    assert.equal(s.puts.length, 0, text + " writes");
    assert.equal(s.groqCalls.length, 0, text + " model calls");
  }
});
