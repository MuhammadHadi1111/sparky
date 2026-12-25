// Sparky chat history on this device. Saved in localStorage, one list per mode.
(function (root) {
  "use strict";

  var STORAGE_KEY = "sparky_history";
  var LIMIT = 60;
  var MODES = ["chat", "code", "lessons", "build"];

  function blank() {
    return { chat: [], code: [], lessons: [], build: [] };
  }

  function cleanMode(mode) {
    return MODES.indexOf(mode) >= 0 ? mode : "chat";
  }

  function cleanEntry(item) {
    if (!item || typeof item !== "object") return null;
    if (item.role !== "user" && item.role !== "assistant") return null;
    if (typeof item.content !== "string") return null;
    var content = item.content.trim();
    if (!content) return null;
    return { role: item.role, content: content };
  }

  function cleanList(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var entry = cleanEntry(list[i]);
      if (entry) out.push(entry);
    }
    if (out.length > LIMIT) out = out.slice(-LIMIT);
    return out;
  }

  // Read saved history. Bad or missing data gives an empty history.
  function read(storage) {
    var saved = blank();
    if (!storage) return saved;
    var raw = null;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return saved;
    }
    if (!raw) return saved;
    var parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return saved;
    }
    if (!parsed || typeof parsed !== "object") return saved;
    for (var i = 0; i < MODES.length; i++) {
      var m = MODES[i];
      if (Array.isArray(parsed[m])) saved[m] = cleanList(parsed[m]);
    }
    return saved;
  }

  // Save history. Returns true when the write worked.
  function write(storage, saved) {
    if (!storage) return false;
    var data = blank();
    for (var i = 0; i < MODES.length; i++) {
      var m = MODES[i];
      data[m] = cleanList(saved && saved[m]);
    }
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }

  // Add one message to a mode list and keep only the newest LIMIT messages.
  function add(saved, mode, role, content) {
    var data = saved || blank();
    var entry = cleanEntry({ role: role, content: content });
    if (!entry) return data;
    var key = cleanMode(mode);
    var list = Array.isArray(data[key]) ? data[key].slice() : [];
    list.push(entry);
    if (list.length > LIMIT) list = list.slice(-LIMIT);
    data[key] = list;
    return data;
  }

  function forMode(saved, mode) {
    var key = cleanMode(mode);
    return saved && Array.isArray(saved[key]) ? saved[key].slice() : [];
  }

  function clear(storage) {
    if (!storage) return;
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (e) {
      // Nothing to clear when storage is blocked.
    }
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    LIMIT: LIMIT,
    MODES: MODES,
    blank: blank,
    read: read,
    write: write,
    add: add,
    forMode: forMode,
    clear: clear
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.SparkyHistory = api;
})(typeof window !== "undefined" ? window : null);
