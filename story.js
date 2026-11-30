// =================== HİKAYE & METİN ===================
// Cümle cümle iki dilli metin: tıkla → çeviri sağda/altında, sesli okuma (kelime/cümle)

let story = store.get("story", null); // {title_en, title_tr, paragraphs:[[{en,tr}]], questions:[]}
let selIdx = -1;
let playToken = 0;
let allTrOpen = false;
const sOpt = Object.assign({ show: "tr", pos: "side", tts: "sentence" }, store.get("storyOpts", {}));

$("#showLang").value = sOpt.show;
$("#trPos").value = sOpt.pos;
$("#ttsMode").value = sOpt.tts;
["showLang", "trPos", "ttsMode"].forEach((id) => $("#" + id).onchange = () => {
  sOpt.show = $("#showLang").value; sOpt.pos = $("#trPos").value; sOpt.tts = $("#ttsMode").value;
  store.set("storyOpts", sOpt);
  if (id !== "ttsMode") renderStory();
});

const sents = () => (story ? story.paragraphs.flat() : []);

// İngilizce metni tıklanabilir kelimelere böler
function wordify(text) {
  return String(text).split(/(\s+)/).map((tok) => {
    if (/^\s+$/.test(tok)) return tok;
    const m = tok.match(/^([^A-Za-z']*)([A-Za-z'’-]+)([^A-Za-z']*)$/);
    if (!m) return esc(tok);
    return `${esc(m[1])}<span class="w" data-w="${esc(m[2])}">${esc(m[2])}</span>${esc(m[3])}`;
  }).join("");
}

// ---------- Oluşturma ----------
const STORY_SCHEMA = `JSON: {"title_en":"...","title_tr":"...","paragraphs":[[{"en":"English sentence","tr":"doğal Türkçe çevirisi"}]],"questions":[{"q":"question in English","options":["a","b","c","d"],"answer":0}]}`;

$("#genText").onclick = async () => {
  const btn = $("#genText"); btn.disabled = true;
  stopAll();
  $("#readingArea").innerHTML = `<div class="card typing">Hazırlanıyor </div>`;
  const words = { short: "80-120", medium: "150-230", long: "280-400" }[$("#readLength").value];
  const type = { story: "short story", text: "informative text", dialogue: "dialogue between two people (prefix each line with the speaker's name)", fairy: "fairy tale", news: "news article" }[$("#readType").value];
  const topic = $("#readTopic").value.trim() || "any interesting topic (surprise me)";
  try {
    const r = await gemini({
      prompt: `Write an engaging English ${type} for a Turkish learner at CEFR ${level()}. ${LEVEL_GUIDE[level()]}
Topic: ${topic}. Length: ${words} words, 2-5 paragraphs.
Split it into paragraphs and sentences. For EVERY sentence give the English original and a natural Turkish translation.
Also write 4 multiple-choice comprehension questions (4 options each).
${STORY_SCHEMA}`,
    });
    setStory(r);
  } catch (e) { $("#readingArea").innerHTML = `<div class="card">❌ ${esc(e.message)}</div>`; }
  btn.disabled = false;
};

$("#customToggle").onclick = () => $("#customBox").classList.toggle("hidden");
$("#useCustom").onclick = async () => {
  const txt = $("#customText").value.trim();
  if (!txt) return toast("Önce bir metin yapıştır.");
  const btn = $("#useCustom"); btn.disabled = true;
  stopAll();
  $("#readingArea").innerHTML = `<div class="card typing">Metnin hazırlanıyor </div>`;
  try {
    const r = await gemini({
      temperature: 0.2,
      prompt: `The text below may be in Turkish or English. Keep the original wording exactly, split it into paragraphs and sentences, and for each sentence provide both "en" and "tr" (translate naturally into the missing language). Also write 3 simple comprehension questions in English (CEFR ${level()}).
${STORY_SCHEMA}
TEXT:
"""${txt.slice(0, 8000)}"""`,
    });
    setStory(r);
    $("#customBox").classList.add("hidden");
  } catch (e) { $("#readingArea").innerHTML = `<div class="card">❌ ${esc(e.message)}</div>`; }
  btn.disabled = false;
};

function setStory(r) {
  if (!r?.paragraphs?.length) throw new Error("Metin oluşturulamadı, tekrar dene.");
  story = r; selIdx = -1; allTrOpen = false;
  store.set("story", story);
  stats.texts++; markDay(); saveAll();
  renderStory();
}

// ---------- Görünüm ----------
function renderStory() {
  if (!story) return;
  const showEn = sOpt.show === "en";
  const below = sOpt.pos === "below";
  let i = 0;
  const body = story.paragraphs.map((p) => `<p class="${below ? "para-below" : ""}">` + p.map((s) => {
    const idx = i++;
    const main = showEn ? wordify(s.en) : esc(s.tr);
    return `<span class="sent" data-i="${idx}">${main}</span><span class="sent-tr${allTrOpen ? "" : " hidden"}" data-t="${idx}">${trHtml(s)}</span> `;
  }).join("") + "</p>").join("");

  const title = showEn ? story.title_en : story.title_tr;
  const sub = showEn ? story.title_tr : story.title_en;
  $("#readingArea").innerHTML = `
    <div class="story-layout ${below ? "below" : ""}">
      <div class="card story-main">
        <h2 style="margin:0">${esc(title)}</h2>
        <div class="muted" style="margin-bottom:10px">${esc(sub)}</div>
        <div class="reading-text" id="storyText">${body}</div>
      </div>
      <aside class="card side-panel ${below ? "hidden" : ""}" id="sidePanel">
        <p class="muted">👈 Bir cümleye tıkla, ${showEn ? "Türkçesi" : "İngilizcesi"} burada görünsün.</p>
      </aside>
    </div>
    ${story.questions?.length ? quizHtml() : ""}`;
  if (story.questions?.length) bindQuiz();
  if (selIdx >= 0) select(selIdx, false);
}

// Çeviri satırı (altında modu / tüm çeviriler)
function trHtml(s) {
  if (sOpt.show === "en") return esc(s.tr);
  return `${wordify(s.en)} <button class="mini" data-say="1" title="Dinle">🔊</button>`;
}

function select(i, speakIt = true) {
  const list = sents();
  if (i < 0 || i >= list.length) return;
  selIdx = i;
  const s = list[i];
  $$("#storyText .sent").forEach((el) => el.classList.toggle("active", +el.dataset.i === i));
  if (sOpt.pos === "below") {
    const t = document.querySelector(`.sent-tr[data-t="${i}"]`);
    if (t && !allTrOpen) {
      const isOpen = !t.classList.contains("hidden");
      $$(".sent-tr").forEach((x) => x.classList.add("hidden"));
      // Kullanıcı açık cümleye tekrar tıklarsa kapanır; diğer durumlarda açılır
      if (speakIt !== true || !isOpen) t.classList.remove("hidden");
    }
  } else {
    fillPanel(i);
  }
  const el = document.querySelector(`#storyText .sent[data-i="${i}"]`);
  el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  if (speakIt === true && sOpt.tts === "sentence") speak(s.en);
}

function fillPanel(i) {
  const list = sents(), s = list[i];
  $("#sidePanel").innerHTML = `
    <div class="muted small">Cümle ${i + 1} / ${list.length}</div>
    <div class="sp-label">🇹🇷 Türkçe</div>
    <div class="sp-tr">${esc(s.tr)}</div>
    <div class="sp-label">🇬🇧 English <span class="muted small">(kelimeye tıkla → dinle & anlamı)</span></div>
    <div class="sp-en">${wordify(s.en)}</div>
    <div class="row">
      <button class="btn small" id="spSay">🔊 Oku</button>
      <button class="btn ghost small" id="spSlow">🐢 Yavaş</button>
      <button class="btn ghost small" id="spMe">🎤 Sen oku</button>
    </div>
    <div class="row">
      <button class="btn ghost small" id="spPrev" ${i === 0 ? "disabled" : ""}>◀ Önceki</button>
      <button class="btn ghost small" id="spNext" ${i === list.length - 1 ? "disabled" : ""}>Sonraki ▶</button>
    </div>
    <div id="pronResult"></div>`;
  $("#spSay").onclick = () => speak(s.en);
  $("#spSlow").onclick = () => speak(s.en, { rate: 0.65 });
  $("#spMe").onclick = () => pronounce(s.en);
  $("#spPrev").onclick = () => select(i - 1);
  $("#spNext").onclick = () => select(i + 1);
}

// ---------- Tıklama ----------
$("#readingArea").addEventListener("click", (e) => {
  const sayBtn = e.target.closest("[data-say]");
  if (sayBtn) {
    const t = sayBtn.closest(".sent-tr");
    if (t) speak(sents()[+t.dataset.t].en);
    return;
  }
  const w = e.target.closest(".w");
  const inPanel = e.target.closest("#sidePanel, .sent-tr");
  const sent = e.target.closest(".sent");

  // Çeviri alanındaki İngilizce kelime: her zaman dinlet + anlam
  if (w && inPanel) {
    stopAll(false);
    speak(w.dataset.w);
    const idx = selIdx >= 0 ? selIdx : +(inPanel.dataset?.t ?? 0);
    wordPopup(w.dataset.w, e, sents()[idx]?.en || "");
    return;
  }
  if (sent) {
    stopAll(false);
    const i = +sent.dataset.i;
    if (w && sOpt.tts === "word") {          // Kelime modu: kelimeyi oku
      select(i, false);
      speak(w.dataset.w);
      wordPopup(w.dataset.w, e, sents()[i].en);
    } else {
      select(i, true);
    }
  }
});

// ---------- Tümünü oku (karaoke) ----------
$("#playAll").onclick = () => {
  const list = sents();
  if (!list.length) return toast("Önce bir metin oluştur.");
  const token = ++playToken;
  let i = selIdx >= 0 && selIdx < list.length - 1 ? selIdx : 0;
  const step = () => {
    if (token !== playToken || i >= list.length) { $$(".sent.playing").forEach((x) => x.classList.remove("playing")); return; }
    $$(".sent.playing").forEach((x) => x.classList.remove("playing"));
    document.querySelector(`#storyText .sent[data-i="${i}"]`)?.classList.add("playing");
    select(i, "play");
    speak(list[i].en, { onend: () => { if (token === playToken) { i++; setTimeout(step, 250); } } });
  };
  step();
};
function stopAll(cancel = true) {
  playToken++;
  $$(".sent.playing").forEach((x) => x.classList.remove("playing"));
  if (cancel && "speechSynthesis" in window) speechSynthesis.cancel();
}
$("#stopAll").onclick = () => stopAll();
$("#toggleAllTr").onclick = () => {
  allTrOpen = !allTrOpen;
  $$(".sent-tr").forEach((x) => x.classList.toggle("hidden", !allTrOpen));
};

// ---------- Telaffuz denemesi ----------
function pronounce(target) {
  if (!SR) return toast("Ses tanıma için Chrome veya Edge kullan.", 4000);
  speechSynthesis.cancel();
  const r = new SR(); r.lang = settings.sttLang || "en-US"; r.interimResults = false;
  const out = $("#pronResult");
  out.innerHTML = `<div class="result">🎤 Dinliyorum... cümleyi oku.</div>`;
  r.onresult = (e) => {
    const said = e.results[0][0].transcript;
    const norm = (t) => t.toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
    const saidSet = new Set(norm(said));
    const words = norm(target);
    const hit = words.filter((w) => saidSet.has(w)).length;
    const pct = Math.round((100 * hit) / Math.max(words.length, 1));
    const color = pct >= 85 ? "var(--ok)" : pct >= 60 ? "var(--warn)" : "var(--bad)";
    out.innerHTML = `<div class="result" style="border-color:${color}">
      <div class="score" style="color:${color}">${pct}%</div>
      <div>${words.map((w) => `<span style="color:${saidSet.has(w) ? "var(--ok)" : "var(--bad)"}">${esc(w)}</span>`).join(" ")}</div>
      <div class="muted small">Duyduğum: "${esc(said)}"</div></div>`;
    markDay();
  };
  r.onerror = (e) => out.innerHTML = `<div class="result">❌ ${esc(e.error)}</div>`;
  r.start();
}

// ---------- Kelime açıklama penceresi ----------
const wordCache = {};
async function wordPopup(word, ev, context) {
  const pop = $("#wordPop");
  pop.style.left = Math.max(8, Math.min(ev.clientX, innerWidth - 300)) + "px";
  pop.style.top = Math.min(ev.clientY + 14, innerHeight - 230) + "px";
  pop.innerHTML = `<h4>${esc(word)}</h4><div class="typing"></div>`;
  pop.classList.remove("hidden");
  try {
    const key = word.toLowerCase() + "|" + context.slice(0, 60);
    const info = wordCache[key] || (wordCache[key] = await gemini({
      temperature: 0.2,
      prompt: `For a Turkish learner, explain the English word "${word}" as used in: "${context}"
JSON: {"lemma":"base form","pos":"Türkçe sözcük türü (isim/fiil/sıfat...)","tr":"bu bağlamdaki Türkçe anlamı","example":"a simple new example sentence"}`,
    }));
    pop.innerHTML = `<h4>${esc(info.lemma || word)} <span class="muted small">${esc(info.pos)}</span></h4>
      <div style="color:var(--accent2);font-size:16px">${esc(info.tr)}</div>
      <div class="muted small" style="margin:6px 0"><i>${esc(info.example)}</i></div>
      <div class="row"><button class="btn small" id="popAdd">➕ Deftere</button><button class="btn ghost small" id="popSpeak">🔊</button><button class="btn ghost small" id="popEx">🔊 Örnek</button><button class="btn ghost small" id="popClose">✕</button></div>`;
    $("#popAdd").onclick = () => { addVocab({ en: info.lemma || word, tr: info.tr, pos: info.pos, example: info.example }); pop.classList.add("hidden"); };
    $("#popSpeak").onclick = () => speak(info.lemma || word);
    $("#popEx").onclick = () => speak(info.example);
    $("#popClose").onclick = () => pop.classList.add("hidden");
  } catch (e) { pop.innerHTML = `<h4>${esc(word)}</h4>❌ ${esc(e.message)}`; }
}
document.addEventListener("mousedown", (e) => {
  if (!e.target.closest("#wordPop") && !e.target.closest(".w")) $("#wordPop").classList.add("hidden");
});

// ---------- Anlama soruları ----------
function quizHtml() {
  return `<div class="card"><h3>❓ Anlama soruları</h3>
    ${story.questions.map((q, i) => `<div class="q" data-i="${i}"><b>${i + 1}. ${esc(q.q)}</b>${q.options.map((o, j) => `<label><input type="radio" name="q${i}" value="${j}"> ${esc(o)}</label>`).join("")}</div>`).join("")}
    <button class="btn" id="checkQuiz">Cevapları kontrol et</button> <span id="quizScore" class="score"></span></div>`;
}
function bindQuiz() {
  $("#checkQuiz").onclick = () => {
    let right = 0;
    story.questions.forEach((q, i) => {
      const box = document.querySelector(`.q[data-i="${i}"]`);
      const sel = box.querySelector("input:checked");
      box.querySelectorAll("label").forEach((l, j) => { l.classList.remove("right", "wrong"); if (j === q.answer) l.classList.add("right"); });
      if (sel && +sel.value === q.answer) right++;
      else if (sel) sel.parentElement.classList.add("wrong");
    });
    $("#quizScore").textContent = `${right} / ${story.questions.length}`;
    if (!$("#checkQuiz").dataset.done) { stats.quizRight += right; stats.quizTotal += story.questions.length; saveAll(); $("#checkQuiz").dataset.done = 1; }
  };
}

renderStory();
