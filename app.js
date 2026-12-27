(function () {
  "use strict";

  // Worker address. Change only this line if the worker address changes.
  var API_BASE = "https://sparky.muhammadfha86.workers.dev";
  var API_URL = API_BASE + "/api/chat";
  var MEMORY_URL = API_BASE + "/api/memory";
  var LOGIN_URL = API_BASE + "/api/login";
  var HEALTH_URL = API_BASE + "/health";
  var APPS_STATUS_URL = API_BASE + "/api/apps/status";
  var GMAIL_START_URL = API_BASE + "/api/apps/gmail/start";
  var TEACH_URL = API_BASE + "/api/teach";

  var TOKEN_KEY = "sparky_token";

  var MAX_LEN_CHAT = 1000;
  var MAX_LEN_CODE = 3000;
  var MAX_LEN_BUILD = 1000;
  var HISTORY_LIMIT = 12;
  var TIMEOUT_MS = 50000;
  var TIMEOUT_BUILD_MS = 150000;

  var WELCOME = "Hi! I am Sparky. Ask me anything about computers, code or your lessons.";
  var NOT_CONNECTED = "I am not connected yet. The next step turns on my brain.";
  var THINKING = "Sparky is thinking...";
  var BUILDING = "Sparky is building...";
  var OFFLINE = "You are offline. Sparky needs internet to answer.";
  var BUSY = "I am busy right now. Try again in a minute.";
  var FAILED = "I could not think right now. Please try again.";
  var BUILD_STILL_WORKING = "This is taking longer than expected. Your build may still finish in the cloud. Open https://muhammadhadi1111.github.io/sparky-builds/ or ask again in a minute.";
  var LOCK_PROMPT = "Enter the password to continue.";
  var LOCKED = "This app is locked. Enter the password to continue.";
  var WRONG_PASSWORD = "That password is not right. Try again.";
  var NO_PASSWORD_SET = "The password is not set up yet. Ask Muhammad Hadi to set it up in Cloudflare.";
  var OFFLINE_LOCK = "I need internet to check the password. Check your connection and try again.";
  var MEMORY_EMPTY = "No notes yet. Sparky saves lessons and progress here.";
  var MEMORY_FAILED = "I could not load memory right now. Please try again.";
  var MEMORY_NEED_BOTH = "Write a short title and the note first.";
  var CLEAR_CONFIRM = "Clear saved chat history on this device?";
  var APPS_CONNECTED = "Connected";
  var APPS_NOT_CONNECTED = "Not connected";
  var APPS_NOT_SET_UP = "Not set up yet";
  var APPS_CHECKING = "Checking...";
  var APPS_OPENING = "Opening Google sign in...";
  var APPS_FAILED = "I could not check the apps right now. Please try again.";
  var TEACH_EMPTY = "No saved lessons yet. Paste a good answer to save it.";
  var TEACH_FAILED = "I could not load lessons right now. Please try again.";
  var TEACH_NEED_BOTH = "Write the question and paste the answer first.";
  var TEACH_PREVIEW = 280;

  var HINTS = {
    chat: "Ask me anything about computers or code...",
    code: "Say what you want to build, or paste an error...",
    lessons: "What lesson are you working on?",
    build: "Describe the small app or page you want me to build..."
  };

  var H = window.SparkyHistory;

  var chat = document.getElementById("chat");
  var form = document.getElementById("sendForm");
  var input = document.getElementById("input");
  var sendBtn = form.querySelector(".send");
  var clearBtn = document.getElementById("clearChat");
  var modeBtns = document.querySelectorAll(".mode[data-mode]");
  var offlineNote = document.getElementById("offlineNote");

  var openMemoryBtn = document.getElementById("openMemory");
  var memoryPanel = document.getElementById("memoryPanel");
  var closeMemoryBtn = document.getElementById("closeMemory");
  var memoryList = document.getElementById("memoryList");
  var memoryForm = document.getElementById("memoryForm");
  var memoryTitle = document.getElementById("memoryTitle");
  var memoryText = document.getElementById("memoryText");
  var memoryStatus = document.getElementById("memoryStatus");

  var openAppsBtn = document.getElementById("openApps");
  var appsPanel = document.getElementById("appsPanel");
  var closeAppsBtn = document.getElementById("closeApps");
  var gmailStatus = document.getElementById("gmailStatus");
  var githubStatus = document.getElementById("githubStatus");
  var connectGmailBtn = document.getElementById("connectGmail");
  var appsStatus = document.getElementById("appsStatus");

  var teachBtn = document.getElementById("openTeach");
  var teachPanel = document.getElementById("teachPanel");
  var closeTeachBtn = document.getElementById("closeTeach");
  var teachList = document.getElementById("teachList");
  var teachForm = document.getElementById("teachForm");
  var teachQuestion = document.getElementById("teachQuestion");
  var teachAnswer = document.getElementById("teachAnswer");
  var teachStatus = document.getElementById("teachStatus");

  var lockEl = document.getElementById("lock");
  var lockForm = document.getElementById("lockForm");
  var lockInput = document.getElementById("lockPassword");
  var lockBtn = document.getElementById("lockBtn");
  var lockMsg = document.getElementById("lockMsg");
  var lockError = document.getElementById("lockError");

  var mode = "chat";
  var history = [];
  var waiting = false;
  var requestId = 0;

  function store() {
    try {
      return window.localStorage;
    } catch (e) {
      return null;
    }
  }

  var saved = H.read(store());

  function remember(modeName, role, content) {
    saved = H.add(saved, modeName, role, content);
    H.write(store(), saved);
  }

  function maxLenFor(m) {
    if (m === "code") return MAX_LEN_CODE;
    if (m === "build") return MAX_LEN_BUILD;
    return MAX_LEN_CHAT;
  }

  // The session token stays in memory only, so the lock shows on every open.
  var tokenMemory = "";

  function getToken() {
    return tokenMemory;
  }

  function setToken(value) {
    tokenMemory = value || "";
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch (e) {
      // The lock screen still works for this visit when storage is blocked.
    }
  }

  function sha256Hex(text) {
    var enc = new TextEncoder();
    return crypto.subtle
      .digest("SHA-256", enc.encode(text))
      .then(function (buf) {
        var bytes = new Uint8Array(buf);
        var out = "";
        for (var i = 0; i < bytes.length; i++) {
          out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
        }
        return out;
      });
  }

  function showLock(message, canLogin) {
    lockMsg.textContent = message || LOCK_PROMPT;
    lockError.textContent = "";
    lockForm.hidden = canLogin === false;
    lockEl.hidden = false;
    if (canLogin !== false) lockInput.focus();
  }

  function hideLock() {
    lockEl.hidden = true;
    lockError.textContent = "";
    lockInput.value = "";
  }

  function handleLocked() {
    setToken("");
    memoryPanel.hidden = true;
    appsPanel.hidden = true;
    teachPanel.hidden = true;
    showLock(LOCKED, true);
  }

  function updateOffline() {
    offlineNote.hidden = navigator.onLine !== false;
  }

  function scrollToBottom() {
    chat.scrollTop = chat.scrollHeight;
  }

  function addMessage(role, label, text) {
    var wrap = document.createElement("div");
    wrap.className = "msg " + role;

    var who = document.createElement("span");
    who.className = "who";
    who.textContent = label;

    var p = document.createElement("p");
    p.textContent = text;

    wrap.appendChild(who);
    wrap.appendChild(p);
    chat.appendChild(wrap);
    scrollToBottom();
    return p;
  }

  function showWelcome() {
    addMessage("bot", "Sparky", WELCOME);
  }

  function renderMode() {
    chat.innerHTML = "";
    var list = H.forMode(saved, mode);
    if (list.length === 0) {
      showWelcome();
    } else {
      for (var j = 0; j < list.length; j++) {
        var item = list[j];
        if (item.role === "user") addMessage("user", "You", item.content);
        else addMessage("bot", "Sparky", item.content);
      }
    }
    history = list.slice(-HISTORY_LIMIT);
    scrollToBottom();
  }

  function setMode(next) {
    mode = next;
    for (var i = 0; i < modeBtns.length; i++) {
      var btn = modeBtns[i];
      var active = btn.getAttribute("data-mode") === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
    input.placeholder = HINTS[mode] || HINTS.chat;
    input.maxLength = maxLenFor(mode);
    if (!waiting) renderMode();
  }

  function errorText(data) {
    if (!data || typeof data !== "object") return NOT_CONNECTED;
    var code = typeof data.error === "string" ? data.error : "";
    if (code === "not_set_up") return NOT_CONNECTED;
    if (typeof data.message === "string" && data.message) return data.message;
    if (code === "busy") return BUSY;
    return FAILED;
  }

  function restoreInput(text) {
    if (text && !input.value) input.value = text;
  }

  function ask(sentText) {
    waiting = true;
    sendBtn.disabled = true;
    var myId = ++requestId;
    var requestMode = mode;

    var replyEl = addMessage(
      "bot",
      "Sparky",
      requestMode === "build" ? BUILDING : THINKING
    );
    var wrap = replyEl.parentNode;
    wrap.classList.add("is-thinking");

    function finish(text, isAnswer) {
      if (myId !== requestId) return;
      wrap.classList.remove("is-thinking");
      replyEl.textContent = text;
      scrollToBottom();
      if (isAnswer) {
        if (requestMode === mode) {
          history.push({ role: "assistant", content: text });
          if (history.length > HISTORY_LIMIT * 2) {
            history = history.slice(-HISTORY_LIMIT * 2);
          }
        }
        remember(requestMode, "assistant", text);
      }
      waiting = false;
      sendBtn.disabled = false;
      input.focus();
    }

    if (navigator.onLine === false) {
      finish(OFFLINE, false);
      restoreInput(sentText);
      return;
    }

    var payload = {
      mode: requestMode,
      messages: history.slice(-HISTORY_LIMIT)
    };

    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = null;
    var timedOut = false;
    if (ctrl) {
      timer = setTimeout(function () {
        timedOut = true;
        ctrl.abort();
      }, requestMode === "build" ? TIMEOUT_BUILD_MS : TIMEOUT_MS);
    }

    fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Sparky-Token": getToken() },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined
    })
      .then(function (res) {
        return res.text().then(function (raw) {
          var data = null;
          try {
            data = JSON.parse(raw);
          } catch (err) {
            data = null;
          }
          return data;
        });
      })
      .then(function (data) {
        if (timer) clearTimeout(timer);
        if (data && data.error === "locked") {
          handleLocked();
          finish(errorText(data), false);
        } else if (data && data.error === "password_not_set_up") {
          setToken("");
          showLock(NO_PASSWORD_SET, false);
          finish(errorText(data), false);
        } else if (data && typeof data.reply === "string" && data.reply && !data.error) {
          finish(data.reply, true);
        } else {
          finish(errorText(data), false);
        }
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        if (navigator.onLine === false) {
          finish(OFFLINE, false);
          restoreInput(sentText);
        } else if (timedOut && requestMode === "build") {
          finish(BUILD_STILL_WORKING, false);
        } else {
          finish(FAILED, false);
        }
      });
  }

  // ---- Memory panel ----

  function panelRequest(url, options) {
    var opts = options || {};
    var headers = opts.headers || {};
    headers["X-Sparky-Token"] = getToken();
    opts.headers = headers;
    return fetch(url, opts).then(function (res) {
      return res.json().catch(function () {
        return null;
      });
    });
  }

  function memoryRequest(query, options) {
    return panelRequest(MEMORY_URL + query, options);
  }

  function teachRequest(query, options) {
    return panelRequest(TEACH_URL + query, options);
  }

  function memoryProblem(data, fallback) {
    if (data && data.error === "locked") {
      handleLocked();
      return LOCKED;
    }
    if (data && data.error === "password_not_set_up") {
      setToken("");
      memoryPanel.hidden = true;
      appsPanel.hidden = true;
      teachPanel.hidden = true;
      showLock(NO_PASSWORD_SET, false);
      return NO_PASSWORD_SET;
    }
    if (data && typeof data.message === "string" && data.message) return data.message;
    return fallback;
  }

  function setMemoryStatus(text) {
    memoryStatus.textContent = text || "";
  }

  function renderMemory(notes) {
    memoryList.innerHTML = "";
    if (!notes || notes.length === 0) {
      var empty = document.createElement("p");
      empty.className = "memory-empty";
      empty.textContent = MEMORY_EMPTY;
      memoryList.appendChild(empty);
      return;
    }
    for (var i = 0; i < notes.length; i++) {
      var note = notes[i];
      var item = document.createElement("div");
      item.className = "memory-item";

      var head = document.createElement("div");
      head.className = "memory-head";
      var title = document.createElement("strong");
      title.textContent = note.title;
      var del = document.createElement("button");
      del.type = "button";
      del.className = "memory-del";
      del.textContent = "Delete";
      del.setAttribute("data-id", note.id);
      del.addEventListener("click", function () {
        deleteNote(this.getAttribute("data-id"));
      });
      head.appendChild(title);
      head.appendChild(del);

      var body = document.createElement("p");
      body.textContent = note.text;

      item.appendChild(head);
      item.appendChild(body);
      memoryList.appendChild(item);
    }
  }

  function loadMemory() {
    setMemoryStatus("Loading...");
    memoryRequest("", { method: "GET" })
      .then(function (data) {
        if (data && Array.isArray(data.notes)) {
          renderMemory(data.notes);
          setMemoryStatus("");
          return;
        }
        renderMemory([]);
        setMemoryStatus(memoryProblem(data, MEMORY_FAILED));
      })
      .catch(function () {
        renderMemory([]);
        setMemoryStatus(MEMORY_FAILED);
      });
  }

  function deleteNote(id) {
    if (!id) return;
    setMemoryStatus("Deleting...");
    memoryRequest("?id=" + encodeURIComponent(id), { method: "DELETE" })
      .then(function (data) {
        if (data && data.ok) {
          loadMemory();
          return;
        }
        setMemoryStatus(memoryProblem(data, MEMORY_FAILED));
      })
      .catch(function () {
        setMemoryStatus(MEMORY_FAILED);
      });
  }

  openMemoryBtn.addEventListener("click", function () {
    memoryPanel.hidden = false;
    setMemoryStatus("");
    loadMemory();
  });

  closeMemoryBtn.addEventListener("click", function () {
    memoryPanel.hidden = true;
  });

  memoryForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var title = memoryTitle.value.trim();
    var text = memoryText.value.trim();
    if (!title || !text) {
      setMemoryStatus(MEMORY_NEED_BOTH);
      return;
    }
    setMemoryStatus("Saving...");
    memoryRequest("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title, text: text })
    })
      .then(function (data) {
        if (data && data.ok) {
          memoryTitle.value = "";
          memoryText.value = "";
          setMemoryStatus("");
          loadMemory();
          return;
        }
        setMemoryStatus(memoryProblem(data, MEMORY_FAILED));
      })
      .catch(function () {
        setMemoryStatus(MEMORY_FAILED);
      });
  });

  // ---- Apps panel ----

  function appRequest(url) {
    return fetch(url, { headers: { "X-Sparky-Token": getToken() } }).then(function (res) {
      return res.json().catch(function () {
        return null;
      });
    });
  }

  function loadApps() {
    gmailStatus.textContent = APPS_CHECKING;
    githubStatus.textContent = APPS_CHECKING;
    appsStatus.textContent = "";
    connectGmailBtn.hidden = true;
    connectGmailBtn.disabled = false;
    appRequest(APPS_STATUS_URL)
      .then(function (data) {
        if (data && data.ok) {
          gmailStatus.textContent = data.gmail
            ? APPS_CONNECTED
            : data.gmailSet
              ? APPS_NOT_CONNECTED
              : APPS_NOT_SET_UP;
          githubStatus.textContent = data.github ? APPS_CONNECTED : APPS_NOT_CONNECTED;
          connectGmailBtn.hidden = Boolean(data.gmail) || !data.gmailSet;
          return;
        }
        gmailStatus.textContent = APPS_NOT_CONNECTED;
        githubStatus.textContent = APPS_NOT_CONNECTED;
        appsStatus.textContent = memoryProblem(data, APPS_FAILED);
      })
      .catch(function () {
        gmailStatus.textContent = APPS_NOT_CONNECTED;
        githubStatus.textContent = APPS_NOT_CONNECTED;
        appsStatus.textContent = APPS_FAILED;
      });
  }

  openAppsBtn.addEventListener("click", function () {
    appsPanel.hidden = false;
    loadApps();
  });

  closeAppsBtn.addEventListener("click", function () {
    appsPanel.hidden = true;
  });

  connectGmailBtn.addEventListener("click", function () {
    appsStatus.textContent = APPS_OPENING;
    connectGmailBtn.disabled = true;
    appRequest(GMAIL_START_URL)
      .then(function (data) {
        if (data && data.ok && typeof data.url === "string" && data.url) {
          window.location.href = data.url;
          return;
        }
        connectGmailBtn.disabled = false;
        appsStatus.textContent = memoryProblem(data, APPS_FAILED);
      })
      .catch(function () {
        connectGmailBtn.disabled = false;
        appsStatus.textContent = APPS_FAILED;
      });
  });

  // ---- Teach panel ----

  function setTeachStatus(text) {
    teachStatus.textContent = text || "";
  }

  function renderLessons(lessons) {
    teachList.innerHTML = "";
    if (!lessons || lessons.length === 0) {
      var empty = document.createElement("p");
      empty.className = "memory-empty";
      empty.textContent = TEACH_EMPTY;
      teachList.appendChild(empty);
      return;
    }
    for (var i = 0; i < lessons.length; i++) {
      var lesson = lessons[i];
      var item = document.createElement("div");
      item.className = "memory-item";

      var head = document.createElement("div");
      head.className = "memory-head";
      var question = document.createElement("strong");
      question.textContent = lesson.question;
      var del = document.createElement("button");
      del.type = "button";
      del.className = "memory-del";
      del.textContent = "Delete";
      del.setAttribute("data-id", lesson.id);
      del.addEventListener("click", function () {
        deleteLesson(this.getAttribute("data-id"));
      });
      head.appendChild(question);
      head.appendChild(del);

      var body = document.createElement("p");
      var answer = String(lesson.answer || "");
      body.textContent =
        answer.length > TEACH_PREVIEW ? answer.slice(0, TEACH_PREVIEW) + "..." : answer;

      item.appendChild(head);
      item.appendChild(body);
      teachList.appendChild(item);
    }
  }

  function loadLessons(doneText) {
    setTeachStatus("Loading...");
    teachRequest("", { method: "GET" })
      .then(function (data) {
        if (data && Array.isArray(data.lessons)) {
          renderLessons(data.lessons);
          setTeachStatus(doneText || "");
          return;
        }
        renderLessons([]);
        setTeachStatus(memoryProblem(data, TEACH_FAILED));
      })
      .catch(function () {
        renderLessons([]);
        setTeachStatus(TEACH_FAILED);
      });
  }

  function deleteLesson(id) {
    if (!id) return;
    setTeachStatus("Deleting...");
    teachRequest("/" + encodeURIComponent(id), { method: "DELETE" })
      .then(function (data) {
        if (data && data.ok) {
          loadLessons("");
          return;
        }
        setTeachStatus(memoryProblem(data, TEACH_FAILED));
      })
      .catch(function () {
        setTeachStatus(TEACH_FAILED);
      });
  }

  teachBtn.addEventListener("click", function () {
    teachPanel.hidden = false;
    setTeachStatus("");
    loadLessons();
  });

  closeTeachBtn.addEventListener("click", function () {
    teachPanel.hidden = true;
  });

  teachForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var question = teachQuestion.value.trim();
    var answer = teachAnswer.value.trim();
    if (!question || !answer) {
      setTeachStatus(TEACH_NEED_BOTH);
      return;
    }
    setTeachStatus("Saving...");
    teachRequest("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: question, answer: answer })
    })
      .then(function (data) {
        if (data && data.ok) {
          teachQuestion.value = "";
          teachAnswer.value = "";
          loadLessons("Lesson saved.");
          return;
        }
        setTeachStatus(memoryProblem(data, TEACH_FAILED));
      })
      .catch(function () {
        setTeachStatus(TEACH_FAILED);
      });
  });

  // ---- Lock screen ----

  lockForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var password = lockInput.value;
    if (!password) {
      lockInput.focus();
      return;
    }
    lockError.textContent = "";
    lockBtn.disabled = true;
    if (!window.crypto || !crypto.subtle) {
      lockBtn.disabled = false;
      lockError.textContent = OFFLINE_LOCK;
      return;
    }
    sha256Hex("sparky-login-v1:" + password)
      .then(function (passwordHash) {
        return fetch(LOGIN_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passwordHash: passwordHash })
        });
      })
      .then(function (res) {
        return res.json().catch(function () {
          return null;
        });
      })
      .then(function (data) {
        lockBtn.disabled = false;
        if (data && typeof data.token === "string" && data.token) {
          setToken(data.token);
          hideLock();
          return;
        }
        if (data && data.error === "password_not_set_up") {
          showLock(NO_PASSWORD_SET, false);
          return;
        }
        if (data && data.error === "wrong_password") {
          lockError.textContent = WRONG_PASSWORD;
          lockInput.value = "";
          lockInput.focus();
          return;
        }
        if (data && data.error === "bad_request") {
          lockError.textContent = WRONG_PASSWORD;
          lockInput.value = "";
          lockInput.focus();
          return;
        }
        lockError.textContent = OFFLINE_LOCK;
      })
      .catch(function () {
        lockBtn.disabled = false;
        lockError.textContent = OFFLINE_LOCK;
      });
  });

  function checkHealth() {
    fetch(HEALTH_URL)
      .then(function (res) {
        return res.json();
      })
      .then(function (data) {
        if (data && data.ok && data.passwordSet === false) {
          setToken("");
          memoryPanel.hidden = true;
          appsPanel.hidden = true;
          teachPanel.hidden = true;
          showLock(NO_PASSWORD_SET, false);
        }
      })
      .catch(function () {
        // The lock screen stays as it is when the check cannot run.
      });
  }

  for (var i = 0; i < modeBtns.length; i++) {
    modeBtns[i].addEventListener("click", function () {
      setMode(this.getAttribute("data-mode"));
    });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (waiting) return;
    var limit = maxLenFor(mode);
    var text = input.value.trim().slice(0, limit);
    if (!text) {
      input.focus();
      return;
    }
    if (navigator.onLine === false) {
      addMessage("bot", "Sparky", OFFLINE);
      input.focus();
      return;
    }
    addMessage("user", "You", text);
    input.value = "";
    history.push({ role: "user", content: text });
    remember(mode, "user", text);
    ask(text);
  });

  clearBtn.addEventListener("click", function () {
    if (!window.confirm(CLEAR_CONFIRM)) return;
    requestId++;
    waiting = false;
    sendBtn.disabled = false;
    history = [];
    saved = H.blank();
    H.clear(store());
    chat.innerHTML = "";
    showWelcome();
  });

  setMode("chat");
  setToken("");
  hideLock();
  showLock(LOCK_PROMPT, true);
  checkHealth();
  updateOffline();
  window.addEventListener("online", updateOffline);
  window.addEventListener("offline", updateOffline);

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {
        // The page still works without the offline cache.
      });
    });
  }
})();
