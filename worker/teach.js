// Sparky teacher lessons: save good answers and reuse them later in chat.
// Lessons live in the D1 database (table lessons). No other service is used.

const MAX_LESSONS = 100;
const MAX_QUESTION = 500;
const MAX_ANSWER = 6000;
const MAX_LESSONS_IN_PROMPT = 3;
const MAX_PROMPT_QUESTION = 200;
const MAX_PROMPT_ANSWER = 800;
const MAX_PROMPT_CHARS = 2600;

const LESSON_MESSAGES = {
  teach_not_set_up: "My lessons are not set up yet. Run the lessons table SQL in Cloudflare.",
  teach_failed: "I could not read or save lessons right now. Please try again.",
  teach_full: "My lesson list is full. Delete a lesson first.",
  teach_question_missing: "Please write the question first.",
  teach_question_long: "That question is too long. Use 500 characters or less.",
  teach_answer_missing: "Please paste the answer first.",
  teach_answer_long: "That answer is too long. Use 6000 characters or less.",
  teach_id_missing: "I do not know which lesson to delete.",
  teach_privacy_blocked:
    "I did not save that lesson because it may contain private details like a password, key, phone number, address or bank details. Remove those details and try again."
};

const TEACH_HEAD =
  "Lessons from his teacher: good answers he saved before. Use a lesson only when it fits his question. Rewrite it in your own plain text words and keep the plain text rules. If no lesson fits, ignore them.";

const STOP_WORDS = new Set([
  "a", "about", "after", "again", "all", "also", "am", "an", "and", "any", "are", "as", "at",
  "be", "because", "been", "before", "but", "by", "can", "could", "did", "do", "does", "done",
  "for", "from", "get", "give", "had", "has", "have", "he", "her", "here", "him", "his", "how",
  "i", "if", "in", "into", "is", "it", "its", "just", "like", "make", "me", "more", "most", "my",
  "need", "no", "not", "now", "of", "on", "one", "only", "or", "other", "our", "out", "please",
  "same", "she", "should", "show", "so", "some", "tell", "than", "that", "the", "their", "them",
  "then", "there", "these", "they", "this", "those", "to", "too", "up", "us", "use", "used",
  "using", "very", "want", "was", "we", "were", "what", "when", "where", "which", "who", "why",
  "will", "with", "would", "you", "your"
]);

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
  return json({ error: code, message: message || LESSON_MESSAGES[code] }, status || 200, headers);
}

function cleanRows(res) {
  const rows = res && Array.isArray(res.results) ? res.results : [];
  const lessons = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || {};
    if (!row.question || !row.answer) continue;
    lessons.push({
      id: String(row.id || ""),
      question: String(row.question),
      answer: String(row.answer),
      createdAt: String(row.created_at || "")
    });
  }
  return lessons;
}

// Read saved lessons, newest first. Bad data or a missing table gives an empty list.
export async function loadLessons(env) {
  const db = env && env.DB;
  if (!db) return [];
  try {
    const res = await db
      .prepare("SELECT id, question, answer, created_at FROM lessons ORDER BY created_at DESC LIMIT ?")
      .bind(MAX_LESSONS)
      .all();
    return cleanRows(res);
  } catch (e) {
    return [];
  }
}

// Simple keyword match. Returns the top lessons that share words with the question.
export function pickLessons(lessons, text) {
  if (!Array.isArray(lessons) || lessons.length === 0) return [];
  const rawWords = String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const words = new Set();
  for (let i = 0; i < rawWords.length; i++) {
    let w = rawWords[i];
    if (w.length < 2 || STOP_WORDS.has(w)) continue;
    if (w.length > 3 && w.charAt(w.length - 1) === "s") w = w.slice(0, -1);
    words.add(w);
  }
  if (words.size === 0) return [];

  const ranked = [];
  for (let i = 0; i < lessons.length; i++) {
    const lesson = lessons[i];
    if (!lesson || !lesson.answer) continue;
    const qWords = keywordSet(lesson.question);
    const aWords = keywordSet(lesson.answer);
    let score = 0;
    words.forEach(function (w) {
      if (qWords.has(w)) score += 2;
      else if (aWords.has(w)) score += 1;
    });
    if (score > 0) ranked.push({ lesson: lesson, score: score, order: i });
  }
  ranked.sort(function (x, y) {
    return y.score - x.score || x.order - y.order;
  });
  const out = [];
  for (let i = 0; i < ranked.length && i < MAX_LESSONS_IN_PROMPT; i++) {
    out.push(ranked[i].lesson);
  }
  return out;
}

function keywordSet(text) {
  const rawWords = String(text || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const words = new Set();
  for (let i = 0; i < rawWords.length; i++) {
    let w = rawWords[i];
    if (w.length < 2 || STOP_WORDS.has(w)) continue;
    if (w.length > 3 && w.charAt(w.length - 1) === "s") w = w.slice(0, -1);
    words.add(w);
  }
  return words;
}

// Build the short lesson block for the system prompt. Empty when nothing fits.
export function teachBlock(lessons, text) {
  const chosen = pickLessons(lessons, text);
  if (chosen.length === 0) return "";
  const parts = [];
  let total = TEACH_HEAD.length;
  let n = 0;
  for (let i = 0; i < chosen.length; i++) {
    const lesson = chosen[i];
    const q = String(lesson.question || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_PROMPT_QUESTION);
    const a = String(lesson.answer || "")
      .replace(/\r\n?/g, "\n")
      .trim()
      .slice(0, MAX_PROMPT_ANSWER);
    if (!q || !a) continue;
    const part = "Lesson " + (n + 1) + ".\nQuestion: " + q + "\nAnswer: " + a;
    if (total + part.length > MAX_PROMPT_CHARS) break;
    parts.push(part);
    total += part.length + 1;
    n++;
  }
  if (n === 0) return "";
  return TEACH_HEAD + "\n\n" + parts.join("\n\n");
}

// Routes: GET /api/teach (list), POST /api/teach (save), DELETE /api/teach/:id (remove).
// The password check runs before this in index.js.
export async function handleTeach(request, env, url, headers, isPrivate) {
  const db = env && env.DB;
  if (!db) return appError("teach_not_set_up", 200, headers);

  if (request.method === "GET") {
    try {
      const res = await db
        .prepare("SELECT id, question, answer, created_at FROM lessons ORDER BY created_at DESC LIMIT ?")
        .bind(MAX_LESSONS)
        .all();
      return json({ ok: true, lessons: cleanRows(res), limit: MAX_LESSONS }, 200, headers);
    } catch (e) {
      return appError("teach_not_set_up", 200, headers);
    }
  }

  if (request.method === "DELETE") {
    let id = "";
    try {
      id = decodeURIComponent(String(url.pathname || "").slice("/api/teach/".length)).trim();
    } catch (e) {
      id = "";
    }
    if (!id) return appError("bad_request", 400, headers, LESSON_MESSAGES.teach_id_missing);
    try {
      const res = await db.prepare("DELETE FROM lessons WHERE id = ?").bind(id).run();
      const changed = res && res.meta && Number(res.meta.changes) > 0;
      return json({ ok: true, deleted: Boolean(changed) }, 200, headers);
    } catch (e) {
      return appError("teach_not_set_up", 200, headers);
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
  const question = (typeof body.question === "string" ? body.question : "").trim();
  const answer = (typeof body.answer === "string" ? body.answer : "").trim();
  if (!question) return appError("bad_request", 400, headers, LESSON_MESSAGES.teach_question_missing);
  if (question.length > MAX_QUESTION) {
    return appError("bad_request", 400, headers, LESSON_MESSAGES.teach_question_long);
  }
  if (!answer) return appError("bad_request", 400, headers, LESSON_MESSAGES.teach_answer_missing);
  if (answer.length > MAX_ANSWER) {
    return appError("bad_request", 400, headers, LESSON_MESSAGES.teach_answer_long);
  }
  if (typeof isPrivate === "function" && (isPrivate(question) || isPrivate(answer))) {
    return appError("privacy_blocked", 200, headers, LESSON_MESSAGES.teach_privacy_blocked);
  }
  try {
    const countRow = await db.prepare("SELECT COUNT(*) AS n FROM lessons").first();
    const n = countRow ? Number(countRow.n) || 0 : 0;
    if (n >= MAX_LESSONS) return appError("teach_full", 200, headers);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db
      .prepare("INSERT INTO lessons (id, question, answer, created_at) VALUES (?, ?, ?, ?)")
      .bind(id, question, answer, now)
      .run();
    return json(
      { ok: true, lesson: { id: id, question: question, answer: answer, createdAt: now } },
      200,
      headers
    );
  } catch (e) {
    return appError("teach_not_set_up", 200, headers);
  }
}
