// ===================== Dil Arkadaşı =====================
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- Storage ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("da_" + k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem("da_" + k, JSON.stringify(v)); },
};
let settings = store.get("settings", { apiKey: "", model: "gemini-2.5-flash", voice: "", rate: 1, sttLang: "en-US", level: "B1" });
let vocab = store.get("vocab", []);       // {en, tr, pos, example, box, added, next}
let stats = store.get("stats", { messages: 0, corrections: 0, texts: 0, quizRight: 0, quizTotal: 0, exercises: 0, exerciseScore: 0, days: [] });
let mistakes = store.get("mistakes", []); // {wrong, right, why, date}

function saveAll() { store.set("settings", settings); store.set("vocab", vocab); store.set("stats", stats); store.set("mistakes", mistakes); }
function markDay() {
  const d = new Date().toISOString().slice(0, 10);
  if (!stats.days.includes(d)) { stats.days.push(d); saveAll(); }
}
function toast(msg, ms = 2500) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), ms);
}
const level = () => $("#level").value;

// ---------- Gemini ----------
async function gemini({ system, contents, prompt, json = true, temperature = 0.8 }) {
  if (!settings.apiKey) { openSettings(); throw new Error("Önce Ayarlar'dan Gemini API anahtarını gir."); }
  if (!contents) contents = [{ role: "user", parts: [{ text: prompt }] }];
  const body = { contents, generationConfig: { temperature } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (json) body.generationConfig.responseMimeType = "application/json";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model || "gemini-2.5-flash")}:generateContent`;
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": settings.apiKey }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || "API hatası: " + res.status);
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!json) return text;
  try { return JSON.parse(text); }
  catch { const m = text.match(/\{[\s\S]*\}/); if (m) return JSON.parse(m[0]); throw new Error("Cevap çözümlenemedi."); }
}

const LEVEL_GUIDE = {
  A1: "Use very simple, short sentences, present simple, most common 500 words. Speak slowly and clearly.",
  A2: "Use simple sentences, basic past/future tenses, common everyday vocabulary.",
  B1: "Use clear standard English, moderate vocabulary, some phrasal verbs, mixed tenses.",
  B2: "Use natural fluent English with varied grammar, idioms occasionally.",
  C1: "Use rich, natural, nuanced English including idioms and complex structures.",
  C2: "Speak like an educated native speaker with sophisticated vocabulary and nuance.",
};

// ---------- Speech ----------
let voices = [];
function loadVoices() {
  voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  const sel = $("#voiceSelect");
  sel.innerHTML = voices.map((v) => `<option value="${esc(v.name)}">${esc(v.name)} (${v.lang})</option>`).join("");
  if (settings.voice) sel.value = settings.voice;
}
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

function speak(text, opts = {}) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = voices.find((x) => x.name === settings.voice) || voices.find((x) => x.lang === "en-US") || voices[0];
  if (v) u.voice = v;
  u.lang = v?.lang || "en-US";
  const lvlRate = { A1: 0.8, A2: 0.88, B1: 0.95, B2: 1, C1: 1, C2: 1.05 }[level()];
  u.rate = (settings.rate || 1) * lvlRate * (opts.rate || 1);
  if (opts.onend) u.onend = opts.onend;
  // Chrome bazen kuyruğu iptal sonrası hemen başlatmaz; küçük gecikme
  setTimeout(() => speechSynthesis.speak(u), 30);
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recog = null, listening = false;
function toggleMic() {
  if (!SR) return toast("Tarayıcın ses tanımayı desteklemiyor. Chrome veya Edge kullan.", 4000);
  if (listening) { recog.stop(); return; }
  speechSynthesis.cancel();
  recog = new SR();
  recog.lang = settings.sttLang || "en-US";
  recog.interimResults = true;
  recog.continuous = false;
  let finalText = "";
  recog.onstart = () => { listening = true; $("#micBtn").classList.add("on"); };
  recog.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    $("#chatText").value = (finalText + interim).trim();
  };
  recog.onerror = (e) => { if (e.error !== "no-speech" && e.error !== "aborted") toast("Mikrofon hatası: " + e.error); };
  recog.onend = () => {
    listening = false; $("#micBtn").classList.remove("on");
    if (finalText.trim()) sendChat();
  };
  recog.start();
}

// ---------- Tabs ----------
$$(".tab").forEach((b) => b.onclick = () => {
  $$(".tab").forEach((x) => x.classList.remove("active"));
  $$(".panel").forEach((x) => x.classList.remove("active"));
  b.classList.add("active");
  $("#tab-" + b.dataset.tab).classList.add("active");
  if (b.dataset.tab === "vocab") renderVocab();
  if (b.dataset.tab === "progress") renderStats();
});
$("#level").value = settings.level || "B1";
$("#level").onchange = () => { settings.level = level(); saveAll(); toast("Seviye: " + level()); };

// ---------- Settings ----------
function openSettings() {
  $("#apiKey").value = settings.apiKey; $("#model").value = settings.model;
  $("#rate").value = settings.rate; $("#rateVal").textContent = settings.rate;
  $("#sttLang").value = settings.sttLang; loadVoices();
  $("#settingsModal").classList.remove("hidden");
}
$("#settingsBtn").onclick = openSettings;
$("#closeSettings").onclick = () => $("#settingsModal").classList.add("hidden");
$("#rate").oninput = (e) => $("#rateVal").textContent = e.target.value;
$("#saveSettings").onclick = () => {
  settings.apiKey = $("#apiKey").value.trim();
  settings.model = $("#model").value.trim() || "gemini-2.5-flash";
  settings.voice = $("#voiceSelect").value;
  settings.rate = parseFloat($("#rate").value);
  settings.sttLang = $("#sttLang").value;
  saveAll(); $("#settingsModal").classList.add("hidden"); toast("Kaydedildi ✔");
  speak("Hello! I'm ready to practice with you.");
};

// =================== CHAT ===================
const SCENARIOS = {
  free: "a friendly free conversation about the learner's life, hobbies and interests",
  restaurant: "a restaurant. You are the waiter; the learner is a customer ordering food",
  airport: "an airport check-in desk. You are the airline staff; the learner is a passenger",
  hotel: "a hotel reception. You are the receptionist; the learner is a guest",
  interview: "a job interview. You are the interviewer; the learner is the candidate",
  doctor: "a doctor's office. You are the doctor; the learner is a patient",
  shopping: "a clothing store. You are the shop assistant; the learner is a customer",
  directions: "a street in London. You are a local; the learner is a tourist asking for directions",
  smalltalk: "a party where you meet the learner for the first time",
  debate: "a friendly debate. Pick an interesting, light topic and take a position; encourage the learner to argue theirs",
};
let history = []; // gemini contents

function chatSystem() {
  return `You are "Robi", a warm, encouraging English conversation partner for a Turkish learner.
Learner CEFR level: ${level()}. ${LEVEL_GUIDE[level()]}
Role-play setting: ${SCENARIOS[$("#scenario").value]}.
Rules:
- Stay in character and keep the conversation going; end most replies with a question.
- Keep replies short (1-3 sentences for A1-B1, up to 4 for B2+), suitable for being spoken aloud. No emojis, no markdown.
- Analyse the learner's LAST message for grammar, vocabulary or naturalness errors.
Respond ONLY with JSON:
{"reply": "your in-character reply in English",
 "correction": {"has_error": true/false, "corrected": "corrected/more natural version of learner's message (empty if none)", "explanation_tr": "short explanation in Turkish (empty if none)"}}`;
}

function addMsg(role, html, extra = "") {
  const d = document.createElement("div");
  d.className = "msg " + role + (extra ? " " + extra : "");
  d.innerHTML = html;
  $("#chatLog").appendChild(d);
  $("#chatLog").scrollTop = $("#chatLog").scrollHeight;
  return d;
}
function addBotMsg(text) {
  const d = addMsg("bot", `<div>${esc(text)}</div><div class="msg-tools"><button data-a="speak">🔊 Dinle</button><button data-a="tr">🇹🇷 Çevir</button></div>`);
  d.querySelector('[data-a="speak"]').onclick = () => speak(text);
  d.querySelector('[data-a="tr"]').onclick = async (e) => {
    e.target.disabled = true;
    try {
      const tr = await gemini({ prompt: `Translate to natural Turkish. Return only the translation:\n${text}`, json: false, temperature: 0.2 });
      d.insertAdjacentHTML("beforeend", `<div class="translation">${esc(tr.trim())}</div>`);
    } catch (err) { toast(err.message); e.target.disabled = false; }
  };
  if ($("#autoSpeak").checked) speak(text);
}

async function startChat() {
  history = [];
  $("#chatLog").innerHTML = "";
  addMsg("sys", `Seviye <b>${level()}</b> · Senaryo: <b>${esc($("#scenario").selectedOptions[0].text)}</b><br>Yazarak ya da 🎤 ile konuşarak cevap ver. Takılırsan 💡 İpucu'ya bas.`);
  if (!settings.apiKey) { addMsg("sys", "⚠️ Başlamak için sağ üstteki ⚙️ Ayarlar'dan Gemini API anahtarını gir."); return; }
  const typing = addMsg("bot", "", "typing");
  try {
    history.push({ role: "user", parts: [{ text: "(Start the conversation now with a short greeting and an opening question appropriate to the setting. There is no learner message to correct yet.)" }] });
    const r = await gemini({ system: chatSystem(), contents: history });
    typing.remove();
    history.push({ role: "model", parts: [{ text: r.reply }] });
    addBotMsg(r.reply);
  } catch (e) { typing.remove(); addMsg("sys", "❌ " + esc(e.message)); }
}

async function sendChat() {
  const text = $("#chatText").value.trim();
  if (!text) return;
  $("#chatText").value = ""; autoGrow();
  addMsg("user", esc(text));
  history.push({ role: "user", parts: [{ text }] });
  stats.messages++; markDay(); saveAll();
  const typing = addMsg("bot", "", "typing");
  $("#sendBtn").disabled = true;
  try {
    const r = await gemini({ system: chatSystem(), contents: history });
    typing.remove();
    const c = r.correction || {};
    if ($("#showCorrections").checked) {
      if (c.has_error && c.corrected) {
        addMsg("correction", `✏️ <b>Daha doğru:</b> ${esc(c.corrected)}<br><span class="muted">${esc(c.explanation_tr)}</span>`);
      } else {
        addMsg("correction", "👍 Harika, cümlen doğru!", "good");
      }
    }
    if (c.has_error && c.corrected) {
      stats.corrections++;
      mistakes.unshift({ wrong: text, right: c.corrected, why: c.explanation_tr, date: new Date().toISOString() });
      mistakes = mistakes.slice(0, 100); saveAll();
    }
    history.push({ role: "model", parts: [{ text: r.reply }] });
    addBotMsg(r.reply);
  } catch (e) { typing.remove(); history.pop(); addMsg("sys", "❌ " + esc(e.message)); }
  $("#sendBtn").disabled = false;
}

async function hint() {
  if (!history.length) return;
  const box = addMsg("hint-box", "💡 Düşünüyorum...");
  try {
    const convo = history.slice(-6).map((h) => `${h.role === "model" ? "Robi" : "Learner"}: ${h.parts[0].text}`).join("\n");
    const r = await gemini({ prompt: `A Turkish English learner (CEFR ${level()}) is in this conversation:\n${convo}\n\nSuggest 3 possible replies the learner could say next, at their level. JSON: {"suggestions":[{"en":"...","tr":"Turkish meaning"}]}` });
    box.innerHTML = `💡 <b>Şunları söyleyebilirsin</b> (tıkla → kutuya yazılsın):<ul>${r.suggestions.map((s) => `<li data-en="${esc(s.en)}">${esc(s.en)} <span class="muted">— ${esc(s.tr)}</span></li>`).join("")}</ul>`;
    box.querySelectorAll("li").forEach((li) => li.onclick = () => { $("#chatText").value = li.dataset.en; $("#chatText").focus(); });
  } catch (e) { box.textContent = "❌ " + e.message; }
}

function autoGrow() { const t = $("#chatText"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 140) + "px"; }
$("#chatText").addEventListener("input", autoGrow);
$("#chatText").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendChat(); } });
$("#sendBtn").onclick = sendChat;
$("#micBtn").onclick = toggleMic;
$("#hintBtn").onclick = hint;
$("#newChat").onclick = startChat;
$("#scenario").onchange = startChat;

// =================== PRACTICE ===================
let exercise = null;
const MODE_TEXT = {
  tr2en: "Give a Turkish sentence for the learner to translate into English.",
  en2tr: "Give an English sentence for the learner to translate into Turkish.",
  fix: "Give an English sentence containing 1-2 typical grammar mistakes Turkish learners make; the learner must rewrite it correctly.",
  fill: "Give an English sentence with one blank shown as ____ and a Turkish hint in parentheses; the learner must write the missing word(s).",
};
$("#newExercise").onclick = async () => {
  const btn = $("#newExercise"); btn.disabled = true;
  $("#practiceArea").classList.remove("hidden");
  $("#practicePrompt").innerHTML = `<span class="typing"></span>`;
  $("#practiceResult").innerHTML = ""; $("#practiceAnswer").value = "";
  const mode = $("#practiceMode").value, topic = $("#practiceTopic").value.trim();
  try {
    exercise = await gemini({
      temperature: 1,
      prompt: `Create one exercise for a Turkish learner at CEFR ${level()}. ${MODE_TEXT[mode]} ${topic ? "Focus: " + topic + "." : "Vary topics and grammar."}
JSON: {"instruction_tr":"short instruction in Turkish","prompt":"the sentence","answer":"one ideal answer"}`,
    });
    exercise.mode = mode;
    $("#practicePrompt").innerHTML = `<div class="muted small">${esc(exercise.instruction_tr)}</div>${esc(exercise.prompt)}`;
    $("#practiceAnswer").focus();
  } catch (e) { $("#practicePrompt").textContent = "❌ " + e.message; }
  btn.disabled = false;
};
$("#checkExercise").onclick = async () => {
  if (!exercise) return;
  const ans = $("#practiceAnswer").value.trim();
  if (!ans) return toast("Önce cevabını yaz.");
  const btn = $("#checkExercise"); btn.disabled = true;
  $("#practiceResult").innerHTML = `<div class="result typing"></div>`;
  try {
    const r = await gemini({
      temperature: 0.3,
      prompt: `Exercise for a Turkish learner (CEFR ${level()}): ${MODE_TEXT[exercise.mode]}
Prompt: "${exercise.prompt}"  Reference answer: "${exercise.answer}"
Learner's answer: "${ans}"
Evaluate fairly (accept any correct alternative). JSON: {"score":0-100,"correct_version":"best corrected version of the learner's answer","feedback_tr":"encouraging feedback in Turkish explaining mistakes","alternatives":["other natural answers"]}`,
    });
    stats.exercises++; stats.exerciseScore += r.score; markDay(); saveAll();
    const color = r.score >= 80 ? "var(--ok)" : r.score >= 50 ? "var(--warn)" : "var(--bad)";
    $("#practiceResult").innerHTML = `<div class="result" style="border-color:${color}">
      <div class="score" style="color:${color}">${r.score}/100</div>
      <p><b>Doğru hali:</b> ${esc(r.correct_version)} <button class="btn ghost small" id="spk">🔊</button></p>
      <p>${esc(r.feedback_tr)}</p>
      ${r.alternatives?.length ? `<p class="muted small">Alternatifler: ${r.alternatives.map(esc).join(" · ")}</p>` : ""}
      <button class="btn" id="nextEx">Sonraki soru ➜</button></div>`;
    $("#spk").onclick = () => speak(exercise.mode === "en2tr" ? exercise.prompt : r.correct_version);
    $("#nextEx").onclick = () => $("#newExercise").click();
    if (r.score < 80 && exercise.mode !== "en2tr") { mistakes.unshift({ wrong: ans, right: r.correct_version, why: r.feedback_tr, date: new Date().toISOString() }); saveAll(); }
  } catch (e) { $("#practiceResult").innerHTML = `<div class="result">❌ ${esc(e.message)}</div>`; }
  btn.disabled = false;
};
$("#skipExercise").onclick = () => { if (exercise) $("#practiceResult").innerHTML = `<div class="result"><b>Örnek cevap:</b> ${esc(exercise.answer)}</div>`; };
$("#practiceAnswer").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#checkExercise").click(); } });

// =================== VOCAB ===================
function addVocab(item) {
  if (vocab.some((v) => v.en.toLowerCase() === item.en.toLowerCase())) return toast("Bu kelime zaten defterde.");
  vocab.unshift({ box: 1, added: Date.now(), next: Date.now(), ...item });
  saveAll(); toast(`"${item.en}" deftere eklendi ✔`);
}
$("#addWord").onclick = async () => {
  const w = $("#newWord").value.trim(); if (!w) return;
  $("#addWord").disabled = true;
  try {
    const info = await gemini({ temperature: 0.2, prompt: `English word/phrase: "${w}". JSON: {"en":"${w}","tr":"Turkish meaning(s)","pos":"part of speech in Turkish","example":"simple example sentence at CEFR ${level()}"}` });
    addVocab(info); $("#newWord").value = ""; renderVocab();
  } catch (e) { toast(e.message); }
  $("#addWord").disabled = false;
};
$("#newWord").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#addWord").click(); });

function renderVocab() {
  $("#vocabList").innerHTML = vocab.length ? `<div class="card" style="padding:0">${vocab.map((v, i) => `
    <div class="vocab-item"><div><span class="en">${esc(v.en)}</span> <span class="muted small">${esc(v.pos || "")}</span> — <span class="tr">${esc(v.tr)}</span>
      ${v.example ? `<div class="ex">${esc(v.example)}</div>` : ""}</div>
      <div class="row" style="margin:0;flex-wrap:nowrap"><span class="box-badge">Kutu ${v.box}/5</span><button class="btn ghost small" data-sp="${i}">🔊</button><button class="btn ghost small" data-del="${i}">🗑</button></div></div>`).join("")}</div>`
    : `<p class="muted">Defterin boş. Metin çalışmasında kelimelere tıklayarak ya da yukarıdan kelime ekleyebilirsin.</p>`;
  $$("[data-sp]").forEach((b) => b.onclick = () => speak(vocab[b.dataset.sp].en));
  $$("[data-del]").forEach((b) => b.onclick = () => { vocab.splice(+b.dataset.del, 1); saveAll(); renderVocab(); });
}

// Leitner flashcards: box n => next review after interval
const INTERVAL = [0, 0, 1, 3, 7, 14].map((d) => d * 864e5);
let queue = [];
$("#startReview").onclick = () => {
  const now = Date.now();
  queue = vocab.filter((v) => (v.next || 0) <= now).sort(() => Math.random() - 0.5);
  if (!queue.length) queue = [...vocab].sort((a, b) => a.box - b.box).slice(0, 10);
  if (!queue.length) return toast("Önce deftere kelime ekle.");
  showCard();
};
function showCard() {
  const fc = $("#flashcard");
  if (!queue.length) { fc.innerHTML = `<div class="card">🎉 Tekrar bitti! Harika iş.</div>`; renderVocab(); return; }
  const v = queue[0]; let flipped = false;
  fc.classList.remove("hidden");
  fc.innerHTML = `<p class="muted">Kalan: ${queue.length} · Karta tıkla, çevir</p>
    <div class="fc" id="fcCard"><div class="big">${esc(v.en)}</div><div class="muted">${esc(v.pos || "")}</div></div>
    <div class="row" style="justify-content:center"><button class="btn danger" style="margin:0" id="fcNo">✗ Bilmedim</button><button class="btn" style="background:var(--ok)" id="fcYes">✓ Bildim</button><button class="btn ghost" id="fcStop">Bitir</button></div>`;
  speak(v.en);
  $("#fcCard").onclick = () => {
    flipped = !flipped;
    $("#fcCard").innerHTML = flipped ? `<div class="big" style="color:var(--accent2)">${esc(v.tr)}</div>${v.example ? `<div class="muted" style="margin-top:10px"><i>${esc(v.example)}</i></div>` : ""}`
      : `<div class="big">${esc(v.en)}</div><div class="muted">${esc(v.pos || "")}</div>`;
  };
  const answer = (ok) => {
    v.box = ok ? Math.min(5, v.box + 1) : 1;
    v.next = Date.now() + INTERVAL[v.box];
    queue.shift(); if (!ok) queue.push(v);
    markDay(); saveAll(); showCard();
  };
  $("#fcYes").onclick = () => answer(true);
  $("#fcNo").onclick = () => answer(false);
  $("#fcStop").onclick = () => { fc.classList.add("hidden"); renderVocab(); };
}

// =================== PROGRESS ===================
function streak() {
  const set = new Set(stats.days); let n = 0; const d = new Date();
  if (!set.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (set.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function renderStats() {
  const learned = vocab.filter((v) => v.box >= 4).length;
  const items = [
    ["🔥", streak(), "Günlük seri"], ["📅", stats.days.length, "Çalışılan gün"],
    ["💬", stats.messages, "Gönderilen mesaj"], ["✏️", stats.corrections, "Düzeltilen cümle"],
    ["📖", stats.texts, "Okunan metin"], ["❓", stats.quizTotal ? Math.round(100 * stats.quizRight / stats.quizTotal) + "%" : "–", "Okuma doğruluğu"],
    ["✍️", stats.exercises, "Çeviri alıştırması"], ["🎯", stats.exercises ? Math.round(stats.exerciseScore / stats.exercises) : "–", "Ortalama puan"],
    ["🗂️", vocab.length, "Defterdeki kelime"], ["🧠", learned, "Öğrenilen kelime"],
  ];
  $("#stats").innerHTML = items.map(([i, n, l]) => `<div class="stat"><div class="n">${i} ${n}</div><div class="l">${l}</div></div>`).join("");
  $("#mistakeList").innerHTML = mistakes.length ? mistakes.slice(0, 20).map((m) => `<div class="card">
    <div style="color:var(--bad);text-decoration:line-through">${esc(m.wrong)}</div>
    <div style="color:var(--ok)">${esc(m.right)}</div><div class="muted small">${esc(m.why)}</div></div>`).join("")
    : `<p class="muted">Henüz düzeltme yok.</p>`;
}
$("#resetData").onclick = () => {
  if (!confirm("Kelime defteri, istatistikler ve hatalar silinecek. Emin misin?")) return;
  vocab = []; mistakes = []; stats = { messages: 0, corrections: 0, texts: 0, quizRight: 0, quizTotal: 0, exercises: 0, exerciseScore: 0, days: [] };
  saveAll(); renderStats();
};

// ---------- Init ----------
startChat();
if (!settings.apiKey) openSettings();
