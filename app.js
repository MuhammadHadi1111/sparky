(function () {
  "use strict";

  // Worker address. Change only this line if the worker address changes.
  var API_URL = "https://sparky.muhammadfha86.workers.dev/api/chat";

  var MAX_LEN_CHAT = 1000;
  var MAX_LEN_CODE = 3000;
  var MAX_LEN_BUILD = 1000;
  var HISTORY_LIMIT = 12;
  var TIMEOUT_MS = 50000;
  var TIMEOUT_BUILD_MS = 65000;

  var WELCOME = "Hi! I am Sparky. Ask me anything about computers, code or your lessons.";
  var NOT_CONNECTED = "I am not connected yet. The next step turns on my brain.";
  var THINKING = "Sparky is thinking...";
  var BUILDING = "Sparky is building...";
  var OFFLINE = "I need internet to think. Check your connection and try again.";
  var BUSY = "I am busy right now. Try again in a minute.";
  var FAILED = "I could not think right now. Please try again.";

  var HINTS = {
    chat: "Ask me anything about computers or code...",
    code: "Say what you want to build, or paste an error...",
    lessons: "What lesson are you working on?",
    build: "Describe the small app or page you want me to build..."
  };

  var chat = document.getElementById("chat");
  var form = document.getElementById("sendForm");
  var input = document.getElementById("input");
  var sendBtn = form.querySelector(".send");
  var clearBtn = document.getElementById("clearChat");
  var modeBtns = document.querySelectorAll(".mode");

  var mode = "chat";
  var history = [];
  var waiting = false;
  var requestId = 0;

  function maxLenFor(m) {
    if (m === "code") return MAX_LEN_CODE;
    if (m === "build") return MAX_LEN_BUILD;
    return MAX_LEN_CHAT;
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
  }

  function errorText(data) {
    if (!data || typeof data !== "object") return NOT_CONNECTED;
    var code = typeof data.error === "string" ? data.error : "";
    if (code === "not_set_up") return NOT_CONNECTED;
    if (typeof data.message === "string" && data.message) return data.message;
    if (code === "busy") return BUSY;
    return FAILED;
  }

  function ask() {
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
        history.push({ role: "assistant", content: text });
        if (history.length > HISTORY_LIMIT * 2) {
          history = history.slice(-HISTORY_LIMIT * 2);
        }
      }
      waiting = false;
      sendBtn.disabled = false;
      input.focus();
    }

    if (navigator.onLine === false) {
      finish(OFFLINE, false);
      return;
    }

    var payload = {
      mode: requestMode,
      messages: history.slice(-HISTORY_LIMIT)
    };

    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = null;
    if (ctrl) {
      timer = setTimeout(function () {
        ctrl.abort();
      }, requestMode === "build" ? TIMEOUT_BUILD_MS : TIMEOUT_MS);
    }

    fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
        if (data && typeof data.reply === "string" && data.reply && !data.error) {
          finish(data.reply, true);
        } else {
          finish(errorText(data), false);
        }
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        if (navigator.onLine === false) {
          finish(OFFLINE, false);
        } else {
          finish(FAILED, false);
        }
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
    addMessage("user", "You", text);
    input.value = "";
    history.push({ role: "user", content: text });
    ask();
  });

  clearBtn.addEventListener("click", function () {
    requestId++;
    waiting = false;
    sendBtn.disabled = false;
    history = [];
    chat.innerHTML = "";
    showWelcome();
  });

  setMode("chat");
})();
