(function () {
  "use strict";

  var MAX_LEN = 1000;
  var WELCOME = "Hi! I am Sparky. Ask me anything about computers, code or your lessons.";
  var NOT_CONNECTED = "I am not connected yet. The next step turns on my brain.";

  var HINTS = {
    chat: "Ask me anything about computers or code...",
    code: "Tell me about your code problem...",
    lessons: "What lesson are you working on?"
  };

  var chat = document.getElementById("chat");
  var form = document.getElementById("sendForm");
  var input = document.getElementById("input");
  var clearBtn = document.getElementById("clearChat");
  var modeBtns = document.querySelectorAll(".mode");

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
  }

  function showWelcome() {
    addMessage("bot", "Sparky", WELCOME);
  }

  function setMode(mode) {
    for (var i = 0; i < modeBtns.length; i++) {
      var btn = modeBtns[i];
      var active = btn.getAttribute("data-mode") === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
    input.placeholder = HINTS[mode] || HINTS.chat;
  }

  for (var i = 0; i < modeBtns.length; i++) {
    modeBtns[i].addEventListener("click", function () {
      setMode(this.getAttribute("data-mode"));
    });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = input.value.trim().slice(0, MAX_LEN);
    if (!text) {
      input.focus();
      return;
    }
    addMessage("user", "You", text);
    input.value = "";
    addMessage("bot", "Sparky", NOT_CONNECTED);
    input.focus();
  });

  clearBtn.addEventListener("click", function () {
    chat.innerHTML = "";
    showWelcome();
  });

  setMode("chat");
})();
