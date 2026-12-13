/* Interview practice bank.
   Playback uses only recordings stored in this browser.
   There is no generated voice. */
(function () {
  const study = window.STUDY;
  if (!study || !study.sections) {
    document.getElementById("main").textContent = "题目没有加载出来。";
    return;
  }

  const originals = new Map();
  study.sections.forEach((section) => {
    section.items.forEach((item) => originals.set(item.id, item));
  });

  const state = {
    edits: {},
    custom: [],
    audioKeys: new Set(),
    durations: {},
    filter: "all",
    query: "",
    accents: {},
    loops: {},
    playing: null,
    need: null,
    fallback: null,
    micNote: null,
    recording: null,
    composing: false,
    editing: null,
    adding: null,
    db: null,
  };

  const audio = new Audio();
  audio.preload = "metadata";
  const urls = new Map();
  const partText = new Map();
  let recTimer = 0;

  const $ = (id) => document.getElementById(id);

  function h(tag, attrs, kids) {
    const node = document.createElement(tag);
    Object.keys(attrs || {}).forEach((key) => {
      const value = attrs[key];
      if (value == null || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else node.setAttribute(key, value === true ? "" : String(value));
    });
    (kids || []).forEach((kid) => {
      if (kid == null || kid === false) return;
      node.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  function svgPlay() {
    return icon("M5 3.2v9.6L13.2 8 5 3.2z");
  }

  function svgStop() {
    return icon("M4.5 4.5h7v7h-7z");
  }

  function svgLoop() {
    return icon("M13.2 6.2A4.6 4.6 0 0 0 4.6 4.2M3.2 2.4v2.6h2.6M2.8 9.8a4.6 4.6 0 0 0 8.6 2M12.8 13.6v-2.6H10.2");
  }

  function icon(d) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("stroke-linecap", "round");
    if (d.indexOf("M5 3.2") === 0 || d.indexOf("M4.5") === 0) {
      path.setAttribute("fill", "currentColor");
      path.setAttribute("stroke", "none");
    }
    svg.appendChild(path);
    return svg;
  }

  function fmt(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return m + ":" + String(s).padStart(2, "0");
  }

  function flash(message) {
    const node = $("status");
    node.textContent = message || "";
    clearTimeout(flash.timer);
    if (message) flash.timer = setTimeout(() => { node.textContent = ""; }, 5000);
  }

  function req(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("islam-interview", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        if (!db.objectStoreNames.contains("audio")) db.createObjectStore("audio");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function kvGet(key) {
    if (!state.db) return undefined;
    const tx = state.db.transaction("kv", "readonly");
    return req(tx.objectStore("kv").get(key));
  }

  async function kvSet(key, value) {
    if (!state.db) return;
    const tx = state.db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, key);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  function persistText() {
    const payload = { edits: state.edits, custom: state.custom };
    try {
      localStorage.setItem("islam-interview-text", JSON.stringify(payload));
    } catch (err) {
      flash("文字修改没能写入浏览器。");
    }
    kvSet("edits", state.edits).catch(() => {});
    kvSet("custom", state.custom).catch(() => {});
    kvSet("durations", state.durations).catch(() => {});
  }

  function readBackup() {
    try {
      const raw = localStorage.getItem("islam-interview-text");
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  async function load() {
    const backup = readBackup();
    try {
      state.db = await openDb();
      const edits = await kvGet("edits");
      const custom = await kvGet("custom");
      const durations = await kvGet("durations");
      state.edits = edits || (backup && backup.edits) || {};
      state.custom = custom || (backup && backup.custom) || [];
      state.durations = durations || {};
      const tx = state.db.transaction("audio", "readonly");
      const keys = await req(tx.objectStore("audio").getAllKeys());
      keys.forEach((key) => state.audioKeys.add(key));
    } catch (err) {
      state.edits = (backup && backup.edits) || {};
      state.custom = (backup && backup.custom) || [];
      flash("这台浏览器没能打开录音存储。文字修改仍会留在本地。");
    }
    render();
    const hash = location.hash.replace("#", "");
    const target = hash && document.getElementById(hash);
    if (target) target.scrollIntoView();
  }

  function sections() {
    const list = study.sections.map((section) => ({
      id: section.id,
      chip: section.chip,
      title: section.title,
      intro: section.intro || "",
      schedule: section.schedule || null,
      sheet: section.sheet || null,
      items: section.items.slice(),
    }));
    state.custom.forEach((item) => {
      let section = list.find((entry) => entry.id === item.section);
      if (!section) {
        section = list.find((entry) => entry.id === "mine");
        if (!section) {
          section = { id: "mine", chip: "我添加的", title: "我添加的问题", intro: "", schedule: null, sheet: null, items: [] };
          list.push(section);
        }
      }
      section.items.push(item);
    });
    return list;
  }

  function viewItem(item) {
    const edit = state.edits[item.id] || {};
    const base = originals.get(item.id) || item;
    const question = {
      en: edit.question ? edit.question.en : base.question.en,
      zh: edit.question ? edit.question.zh : base.question.zh,
    };
    const overrides = edit.answers || {};
    const answers = (base.answers || []).map((answer) => {
      const over = overrides[answer.id];
      return over ? { id: answer.id, label: over.label, en: over.en, zh: over.zh, added: false } : { ...answer, added: false };
    });
    (edit.addedAnswers || []).forEach((answer) => answers.push({ ...answer, added: true }));
    const changed = !!(edit.question || (edit.addedAnswers && edit.addedAnswers.length) || Object.keys(overrides).length);
    return { ...item, question, answers, changed, custom: !!item.custom || !originals.has(item.id) };
  }

  function haystack(section, item) {
    if (!item) {
      const bits = [section.title, section.intro];
      (section.schedule || []).forEach((row) => bits.push(row.time, row.topic, row.task));
      (section.sheet || []).forEach((line) => bits.push(line));
      return bits.join("\n").toLowerCase();
    }
    const view = viewItem(item);
    const bits = [view.code, view.title, view.hint, view.question.en, view.question.zh];
    view.answers.forEach((answer) => bits.push(answer.label, answer.en, answer.zh));
    (view.notes || []).forEach((note) => bits.push(note));
    return bits.join("\n").toLowerCase();
  }

  function visibleSections() {
    const q = state.query.trim().toLowerCase();
    return sections().filter((section) => {
      if (state.filter !== "all" && section.id !== state.filter) return false;
      if (!q) return true;
      if (haystack(section).includes(q)) return true;
      return section.items.some((item) => haystack(section, item).includes(q));
    }).map((section) => {
      if (!q) return section;
      const self = haystack(section).includes(q);
      return {
        ...section,
        items: self ? section.items : section.items.filter((item) => haystack(section, item).includes(q)),
        schedule: self ? section.schedule : null,
        sheet: self ? section.sheet : null,
      };
    });
  }

  function fillPassage(node, text) {
    node.textContent = "";
    if (!text) {
      node.appendChild(h("span", { class: "empty", text: "（空）" }));
      return;
    }
    const re = /\[[^\]\n]+\]/g;
    let last = 0;
    let match;
    while ((match = re.exec(text))) {
      if (match.index > last) node.appendChild(document.createTextNode(text.slice(last, match.index)));
      node.appendChild(h("mark", { class: "blank", text: match[0] }));
      last = match.index + match[0].length;
    }
    if (last < text.length) node.appendChild(document.createTextNode(text.slice(last)));
  }

  function passage(partId, className, text, lang) {
    partText.set(partId, text || "");
    const node = h("div", {
      class: "passage " + className,
      "data-part": partId,
      lang: lang,
      tabindex: "0",
    });
    fillPassage(node, text || "");
    return node;
  }

  function audioRow(partId, label) {
    const accent = state.accents[partId] || "us";
    const playing = state.playing && state.playing.partId === partId;
    const loopOn = !!state.loops[partId];
    const playBtn = h("button", {
      class: "btn-play",
      type: "button",
      "data-action": "play",
      "data-part": partId,
      "aria-label": playing ? "停止" : "播放",
    }, [playing ? svgStop() : svgPlay(), playing ? "停止" : "播放"]);
    const us = h("button", {
      class: "btn-accent" + (accent === "us" ? " active" : "") + (state.audioKeys.has(partId + "::us") ? " has" : ""),
      type: "button",
      "data-action": "accent",
      "data-part": partId,
      "data-accent": "us",
      text: "US",
    });
    const uk = h("button", {
      class: "btn-accent" + (accent === "uk" ? " active" : "") + (state.audioKeys.has(partId + "::uk") ? " has" : ""),
      type: "button",
      "data-action": "accent",
      "data-part": partId,
      "data-accent": "uk",
      text: "UK",
    });
    const loop = h("button", {
      class: "btn-loop" + (loopOn ? " on" : ""),
      type: "button",
      "data-action": "loop",
      "data-part": partId,
    }, [svgLoop(), "循环"]);
    const time = h("span", { class: "time", "data-part": partId, text: timeText(partId) });
    const recording = state.recording && state.recording.partId === partId;
    const more = h("details", { class: "more" }, [
      h("summary", { text: "录音" }),
      h("div", { class: "more-body" }, [
        h("p", { class: "rec-live", "data-part": partId, hidden: recording ? null : "" }, [
          "录音中 ",
          h("b", { class: "rec-clock", "data-part": partId, text: recording ? fmt(state.recording.seconds) : "0:00" }),
          h("button", { class: "text-btn", type: "button", "data-action": "save-rec", "data-part": partId, text: "停止并保存" }),
          h("button", { class: "text-btn", type: "button", "data-action": "cancel-rec", "data-part": partId, text: "取消" }),
        ]),
        h("button", { class: "text-btn", type: "button", "data-action": "record", "data-part": partId, hidden: recording ? "" : null, text: "开始录音" }),
        h("button", { class: "text-btn", type: "button", "data-action": "upload", "data-part": partId, hidden: recording ? "" : null, text: "上传音频" }),
        h("button", {
          class: "text-btn",
          type: "button",
          "data-action": "delete-audio",
          "data-part": partId,
          hidden: state.audioKeys.has(partId + "::" + accent) ? null : "",
          text: "删除此口音",
        }),
      ]),
    ]);
    const need = h("p", {
      class: "need",
      "data-part": partId,
      hidden: state.need === partId ? null : "",
    }, [
      "这句没有可播放的音频。文字可以继续看和改；需要的话可以录音或上传，用来替换内置声音。",
      h("button", { class: "text-btn", type: "button", "data-action": "record", "data-part": partId, text: "录音" }),
      h("button", { class: "text-btn", type: "button", "data-action": "upload", "data-part": partId, text: "上传" }),
    ]);
    const fallback = h("p", {
      class: "fallback",
      "data-part": partId,
      hidden: state.fallback && state.fallback.partId === partId ? null : "",
      text: state.fallback && state.fallback.partId === partId ? fallbackText(state.fallback) : "",
    });
    const mic = h("p", {
      class: "need",
      "data-mic": partId,
      hidden: state.micNote === partId ? null : "",
      text: "没有拿到麦克风。可以改用上传，选一段你自己的录音。",
    });
    return h("div", { class: "audio-row", "data-part": partId }, [
      label ? h("span", { class: "audio-label", text: label }) : null,
      playBtn, us, uk, loop, time, more, need, fallback, mic,
    ]);
  }

  function timeText(partId) {
    if (state.playing && state.playing.partId === partId && Number.isFinite(audio.currentTime)) {
      const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationFor(partId);
      return fmt(audio.currentTime) + " / " + fmt(total);
    }
    return "0:00 / " + fmt(durationFor(partId));
  }

  function parsePart(partId) {
    const bits = partId.split("::");
    const lang = bits.pop();
    const slot = bits.pop();
    return { itemId: bits.join("::"), slot: slot, lang: lang };
  }

  function originalPartText(partId) {
    const parsed = parsePart(partId);
    const item = originals.get(parsed.itemId);
    if (!item) return null;
    if (parsed.slot === "q") return item.question[parsed.lang] || "";
    const answer = (item.answers || []).find((entry) => entry.id === parsed.slot);
    if (!answer) return null;
    return answer[parsed.lang] || "";
  }

  function textMatchesOriginal(partId) {
    const original = originalPartText(partId);
    if (original == null) return false;
    return partText.get(partId) === original;
  }

  function builtinKey(partId, accent) {
    return partId.endsWith("::zh") ? partId : partId + "::" + accent;
  }

  function builtinSource(partId, accent) {
    if (!textMatchesOriginal(partId)) return null;
    const map = window.AUDIO_MAP || {};
    const key = builtinKey(partId, accent);
    const file = map[key];
    return file ? { url: file, mapKey: key } : null;
  }

  function durationFor(partId) {
    const accent = state.accents[partId] || "us";
    const userKey = partId + "::" + accent;
    if (state.durations[userKey]) return state.durations[userKey];
    if (textMatchesOriginal(partId)) {
      const key = builtinKey(partId, accent);
      const listed = window.AUDIO_DUR && window.AUDIO_DUR[key];
      if (listed) return listed;
      if (state.durations[key]) return state.durations[key];
    }
    const other = accent === "us" ? "uk" : "us";
    return state.durations[partId + "::" + other] || 0;
  }

  function fallbackText(info) {
    if (info.wanted === "uk") return "没有你保存的英式声音，正在播放已有的美式声音。";
    return "没有你保存的美式声音，正在播放已有的英式声音。";
  }

  function kicker(item) {
    const bits = [item.code, item.title, item.hint].filter(Boolean);
    if (!bits.length && !item.changed) return null;
    const node = h("div", { class: "kicker" });
    node.appendChild(document.createTextNode(bits.join(" · ")));
    if (item.changed) node.appendChild(h("span", { class: "flag", text: "已修改" }));
    return node;
  }

  function editor(item, target) {
    const answer = target === "question" ? null : item.answers.find((entry) => entry.id === target);
    const fields = target === "question"
      ? [["en", "英文", item.question.en], ["zh", "中文", item.question.zh]]
      : [["label", "答案标签", answer.label], ["en", "英文", answer.en], ["zh", "中文", answer.zh]];
    return h("div", { class: "editor" }, fields.map(([name, label, value]) => h("div", {}, [
      h("label", { text: label }),
      name === "label"
        ? h("input", { type: "text", "data-field": name, value: value || "" })
        : h("textarea", { "data-field": name, text: value || "" }),
    ])).concat([
      h("div", { class: "form-actions" }, [
        h("button", { class: "btn-solid", type: "button", "data-action": "save-edit", "data-item": item.id, "data-target": target, text: "保存" }),
        h("button", { class: "btn-line", type: "button", "data-action": "cancel-edit", text: "取消" }),
      ]),
    ]));
  }

  function renderCard(item, index) {
    const view = viewItem(item);
    const editingQ = state.editing && state.editing.itemId === view.id && state.editing.target === "question";
    const qEn = view.id + "::q::en";
    const qZh = view.id + "::q::zh";
    const bodyKids = [kicker(view)];
    if (editingQ) bodyKids.push(editor(view, "question"));
    else {
      bodyKids.push(passage(qEn, "q-en", view.question.en, "en"));
      bodyKids.push(passage(qZh, "q-zh", view.question.zh, "zh-CN"));
      bodyKids.push(audioRow(qEn, "题目音频："));
      bodyKids.push(audioRow(qZh, "中文题目："));
    }
    const card = h("article", { class: "card", id: "item-" + view.id }, [
      h("div", { class: "qhead" }, [
        h("div", { class: "num", text: String(index) }),
        h("div", { class: "qbody" }, bodyKids),
      ]),
    ]);
    view.answers.forEach((answer, answerIndex) => {
      const editingA = state.editing && state.editing.itemId === view.id && state.editing.target === answer.id;
      const enId = view.id + "::" + answer.id + "::en";
      const zhId = view.id + "::" + answer.id + "::zh";
      const block = h("div", { class: "answer" }, [
        h("div", { class: "pill-row" }, [
          h("span", { class: "pill", text: "答案" + (answerIndex + 1) + "：" + (answer.label || "回答") }),
          h("button", { class: "text-btn", type: "button", "data-action": "edit-answer", "data-item": view.id, "data-answer": answer.id, text: "编辑" }),
          answer.added ? h("button", { class: "text-btn", type: "button", "data-action": "delete-answer", "data-item": view.id, "data-answer": answer.id, text: "删除" }) : null,
        ]),
      ]);
      if (editingA) block.appendChild(editor(view, answer.id));
      else {
        block.appendChild(h("div", { class: "lang", text: "英文" }));
        block.appendChild(passage(enId, "answer-en", answer.en, "en"));
        block.appendChild(audioRow(enId, ""));
        block.appendChild(h("div", { class: "lang", text: "中文" }));
        block.appendChild(passage(zhId, "answer-zh", answer.zh, "zh-CN"));
        block.appendChild(audioRow(zhId, ""));
      }
      card.appendChild(block);
    });
    if (state.adding === view.id) {
      card.appendChild(h("div", { class: "editor" }, [
        h("label", { text: "答案标签" }),
        h("input", { type: "text", "data-field": "label", value: "补充" }),
        h("label", { text: "英文回答" }),
        h("textarea", { "data-field": "en" }),
        h("label", { text: "中文回答" }),
        h("textarea", { "data-field": "zh" }),
        h("div", { class: "form-actions" }, [
          h("button", { class: "btn-solid", type: "button", "data-action": "save-add", "data-item": view.id, text: "添加这个回答" }),
          h("button", { class: "btn-line", type: "button", "data-action": "cancel-add", text: "取消" }),
        ]),
      ]));
    }
    card.appendChild(h("div", { class: "card-actions" }, [
      h("button", { class: "text-btn", type: "button", "data-action": "edit-question", "data-item": view.id, text: "编辑题目" }),
      h("button", { class: "text-btn", type: "button", "data-action": "add-answer", "data-item": view.id, text: "添加回答" }),
      view.custom
        ? h("button", { class: "text-btn", type: "button", "data-action": "delete-item", "data-item": view.id, text: "删除此题" })
        : h("button", { class: "text-btn", type: "button", "data-action": "reset-item", "data-item": view.id, text: "恢复原文" }),
    ]));
    if (view.notes && view.notes.length) {
      card.appendChild(h("details", { class: "notes" }, [
        h("summary", { text: "备忘" }),
        h("ul", {}, view.notes.map((note) => h("li", { text: note }))),
      ]));
    }
    return card;
  }

  function renderSchedule(rows) {
    const table = h("table", { class: "schedule" }, [
      h("thead", {}, [h("tr", {}, ["时间", "内容", "你需要做到的事"].map((label) => h("th", { text: label })))]),
      h("tbody", {}, rows.map((row) => h("tr", {}, [
        h("td", { text: row.time }),
        h("td", { text: row.topic }),
        h("td", { text: row.task }),
      ]))),
    ]);
    return h("article", { class: "card" }, [table]);
  }

  function renderSheet(lines) {
    return h("article", { class: "card" }, [
      h("ul", { class: "sheet-list" }, lines.map((line) => h("li", { text: line }))),
    ]);
  }

  function renderChips() {
    const host = $("chips");
    host.textContent = "";
    const chips = [{ id: "all", chip: "全部" }].concat(sections().map((section) => ({ id: section.id, chip: section.chip })));
    chips.forEach((chip) => {
      host.appendChild(h("button", {
        class: "chip" + (state.filter === chip.id ? " active" : ""),
        type: "button",
        "data-action": "filter",
        "data-section": chip.id,
        text: chip.chip,
      }));
    });
  }

  function renderMain() {
    partText.clear();
    const main = $("main");
    main.textContent = "";
    const list = visibleSections();
    if (!list.length) {
      main.appendChild(h("p", { class: "empty-find", text: "没有匹配的题目。" }));
      return;
    }
    list.forEach((section) => {
      const block = h("section", { class: "section", id: section.id }, [
        h("h2", { text: section.title }),
      ]);
      if (section.intro) block.appendChild(h("p", { class: "section-intro", text: section.intro }));
      if (section.schedule) block.appendChild(renderSchedule(section.schedule));
      if (section.sheet) block.appendChild(renderSheet(section.sheet));
      section.items.forEach((item, index) => block.appendChild(renderCard(item, index + 1)));
      main.appendChild(block);
    });
    refreshBar();
  }

  function render() {
    renderChips();
    renderMain();
  }

  function findItem(id) {
    const custom = state.custom.find((item) => item.id === id);
    if (custom) return custom;
    return originals.get(id) || null;
  }

  function fieldValue(scope, name) {
    const node = scope.querySelector('[data-field="' + name + '"]');
    return node ? node.value : "";
  }

  function saveEdit(button) {
    const item = findItem(button.dataset.item);
    if (!item) return;
    const box = button.closest(".editor");
    const view = viewItem(item);
    const target = button.dataset.target;
    const edits = state.edits[item.id] || (state.edits[item.id] = {});
    if (target === "question") {
      const en = fieldValue(box, "en");
      const zh = fieldValue(box, "zh");
      const base = originals.get(item.id) || item;
      if (en === base.question.en && zh === base.question.zh) delete edits.question;
      else edits.question = { en, zh };
    } else {
      const label = fieldValue(box, "label").trim() || "回答";
      const en = fieldValue(box, "en");
      const zh = fieldValue(box, "zh");
      const added = (edits.addedAnswers || []).find((answer) => answer.id === target);
      if (added) {
        added.label = label;
        added.en = en;
        added.zh = zh;
      } else {
        const baseItem = originals.get(item.id) || item;
        const base = (baseItem.answers || []).find((answer) => answer.id === target);
        edits.answers = edits.answers || {};
        if (base && base.label === label && base.en === en && base.zh === zh) delete edits.answers[target];
        else edits.answers[target] = { label, en, zh };
      }
    }
    prune(item.id);
    state.editing = null;
    persistText();
    render();
  }

  function prune(id) {
    const edits = state.edits[id];
    if (!edits) return;
    const noAnswers = !edits.answers || !Object.keys(edits.answers).length;
    const noAdded = !edits.addedAnswers || !edits.addedAnswers.length;
    if (!edits.question && noAnswers && noAdded) delete state.edits[id];
  }

  function saveAdded(button) {
    const box = button.closest(".editor");
    const en = fieldValue(box, "en").trim();
    const zh = fieldValue(box, "zh").trim();
    if (!en && !zh) {
      flash("写一点英文或中文再添加。");
      return;
    }
    const edits = state.edits[button.dataset.item] || (state.edits[button.dataset.item] = {});
    edits.addedAnswers = edits.addedAnswers || [];
    edits.addedAnswers.push({
      id: "add-" + Date.now().toString(36),
      label: fieldValue(box, "label").trim() || "补充",
      en: fieldValue(box, "en"),
      zh: fieldValue(box, "zh"),
    });
    state.adding = null;
    persistText();
    render();
  }

  function resetItem(id) {
    if (!state.edits[id]) {
      flash("这题还是原文。");
      return;
    }
    if (!confirm("恢复这一题的文字到文档原文？录音会保留。")) return;
    delete state.edits[id];
    persistText();
    render();
  }

  async function deleteItem(id) {
    if (!confirm("删除这道自己添加的题？它的录音也会一起删掉。")) return;
    state.custom = state.custom.filter((item) => item.id !== id);
    delete state.edits[id];
    await deleteAudioPrefix(id + "::");
    persistText();
    render();
  }

  function removeAnswer(itemId, answerId) {
    const edits = state.edits[itemId];
    if (!edits || !edits.addedAnswers) return;
    edits.addedAnswers = edits.addedAnswers.filter((answer) => answer.id !== answerId);
    prune(itemId);
    deleteAudioPrefix(itemId + "::" + answerId + "::");
    persistText();
    render();
  }

  function openComposer() {
    state.composing = true;
    const host = $("composer");
    host.hidden = false;
    host.textContent = "";
    const options = sections().map((section) => h("option", { value: section.id, text: section.title }));
    options.push(h("option", { value: "mine", text: "我添加的问题" }));
    host.appendChild(h("form", { class: "card composer", id: "compose-form" }, [
      h("h2", { text: "添加问题" }),
      h("label", { text: "放到哪一组" }),
      h("select", { name: "section" }, options),
      h("label", { text: "短标题，可以留空" }),
      h("input", { type: "text", name: "title" }),
      h("label", { text: "英文问题，或你要说的英文" }),
      h("textarea", { name: "en" }),
      h("label", { text: "中文" }),
      h("textarea", { name: "zh" }),
      h("label", { text: "英文回答，可以留空" }),
      h("textarea", { name: "aen" }),
      h("label", { text: "中文回答，可以留空" }),
      h("textarea", { name: "azh" }),
      h("div", { class: "form-actions" }, [
        h("button", { class: "btn-solid", type: "submit", text: "添加" }),
        h("button", { class: "btn-line", type: "button", "data-action": "cancel-compose", text: "取消" }),
      ]),
    ]));
    host.querySelector("textarea").focus();
  }

  function closeComposer() {
    state.composing = false;
    const host = $("composer");
    host.hidden = true;
    host.textContent = "";
  }

  function addQuestion(form) {
    const data = new FormData(form);
    const en = String(data.get("en") || "").trim();
    const zh = String(data.get("zh") || "").trim();
    const aen = String(data.get("aen") || "");
    const azh = String(data.get("azh") || "");
    if (!en && !zh) {
      flash("先写上英文或中文问题。");
      return;
    }
    const answers = (aen.trim() || azh.trim()) ? [{ id: "a1", label: "准备稿", en: aen, zh: azh }] : [];
    state.custom.push({
      id: "custom-" + Date.now().toString(36),
      section: String(data.get("section") || "mine"),
      code: "",
      title: String(data.get("title") || "").trim(),
      hint: "",
      kind: answers.length ? "qa" : "phrase",
      question: { en, zh },
      answers,
      notes: [],
      custom: true,
    });
    state.filter = String(data.get("section") || "mine");
    closeComposer();
    persistText();
    render();
    flash("已经加上。");
  }

  function keyOf(partId, accent) {
    return partId + "::" + accent;
  }

  async function getRecord(key) {
    if (!state.db) return null;
    const tx = state.db.transaction("audio", "readonly");
    return req(tx.objectStore("audio").get(key));
  }

  async function putRecord(key, record) {
    if (!state.db) throw new Error("no-db");
    const tx = state.db.transaction("audio", "readwrite");
    tx.objectStore("audio").put(record, key);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  async function deleteAudioKey(key) {
    state.audioKeys.delete(key);
    delete state.durations[key];
    if (urls.has(key)) {
      URL.revokeObjectURL(urls.get(key));
      urls.delete(key);
    }
    if (state.db) {
      const tx = state.db.transaction("audio", "readwrite");
      tx.objectStore("audio").delete(key);
      await new Promise((resolve) => { tx.oncomplete = resolve; tx.onerror = resolve; });
    }
  }

  async function deleteAudioPrefix(prefix) {
    const doomed = [...state.audioKeys].filter((key) => key.startsWith(prefix));
    for (const key of doomed) await deleteAudioKey(key);
  }

  async function blobDuration(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const probe = new Audio();
      probe.preload = "metadata";
      const duration = await new Promise((resolve) => {
        probe.onloadedmetadata = () => resolve(probe.duration);
        probe.onerror = () => resolve(0);
        probe.src = url;
      });
      return Number.isFinite(duration) ? duration : 0;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function storeBlob(partId, accent, blob, name) {
    const key = keyOf(partId, accent);
    const duration = await blobDuration(blob);
    const record = { blob, mime: blob.type || "", name: name || "", duration };
    await putRecord(key, record);
    state.audioKeys.add(key);
    if (duration) state.durations[key] = duration;
    if (urls.has(key)) {
      URL.revokeObjectURL(urls.get(key));
      urls.delete(key);
    }
    persistText();
    state.need = null;
    render();
    flash("已保存。之后播放这句会用你的声音，不再用内置合成语音。");
  }

  async function resolveAudio(partId, accent) {
    const primary = await getRecord(keyOf(partId, accent));
    if (primary && primary.blob) return { key: keyOf(partId, accent), blob: primary.blob, fallback: false };
    const built = builtinSource(partId, accent);
    if (built) return { url: built.url, mapKey: built.mapKey, fallback: false };
    const other = accent === "us" ? "uk" : "us";
    const secondary = await getRecord(keyOf(partId, other));
    if (secondary && secondary.blob) {
      return { key: keyOf(partId, other), blob: secondary.blob, fallback: true, wanted: accent };
    }
    return null;
  }

  function urlFor(key, blob) {
    if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
    return urls.get(key);
  }

  function stopPlayback() {
    state.ignoreError = true;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    state.ignoreError = false;
    state.token = (state.token || 0) + 1;
    state.arming = null;
    state.playing = null;
    state.fallback = null;
    refreshPlayUi();
  }

  async function start(partId, options) {
    const opts = options || {};
    const same = (state.playing && state.playing.partId === partId) || state.arming === partId;
    if (same && opts.toggle) {
      state.arming = null;
      stopPlayback();
      return;
    }
    if (state.playing) stopPlayback();
    const token = (state.token || 0) + 1;
    state.token = token;
    state.arming = partId;
    const accent = state.accents[partId] || "us";
    let resolved = null;
    try {
      resolved = await resolveAudio(partId, accent);
    } catch (err) {
      resolved = null;
    }
    if (state.token !== token) return;
    if (!resolved) {
      state.arming = null;
      state.need = partId;
      state.fallback = null;
      state.loops[partId] = false;
      render();
      return;
    }
    if (opts.loop) state.loops[partId] = true;
    state.need = null;
    state.micNote = null;
    state.fallback = resolved.fallback ? { partId, wanted: accent } : null;
    audio.src = resolved.blob ? urlFor(resolved.key, resolved.blob) : resolved.url;
    audio.loop = !!state.loops[partId];
    try {
      await audio.play();
    } catch (err) {
      if (state.token !== token) return;
      state.arming = null;
      state.playing = null;
      flash("浏览器没有开始播放。请再按一次。");
      render();
      return;
    }
    if (state.token !== token) return;
    state.arming = null;
    state.playing = { partId, looping: audio.loop };
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      state.durations[resolved.mapKey || resolved.key] = audio.duration;
    }
    render();
  }

  function refreshPlayUi() {
    document.querySelectorAll(".passage").forEach((node) => {
      node.classList.toggle("playing", !!(state.playing && node.dataset.part === state.playing.partId));
    });
    document.querySelectorAll(".btn-play").forEach((button) => {
      const on = state.playing && button.dataset.part === state.playing.partId;
      button.setAttribute("aria-label", on ? "停止" : "播放");
      const label = button.lastChild;
      if (label && label.nodeType === 3) label.nodeValue = on ? "停止" : "播放";
    });
    document.querySelectorAll(".time").forEach((node) => {
      node.textContent = timeText(node.dataset.part);
    });
    refreshBar();
  }

  function refreshBar() {
    const bar = $("player-bar");
    if (!state.playing) {
      bar.hidden = true;
      return;
    }
    const text = partText.get(state.playing.partId) || "";
    const clean = text.replace(/\s+/g, " ").trim();
    const short = clean.length > 42 ? clean.slice(0, 42) + "…" : clean;
    const mode = state.playing.looping || audio.loop ? "正在循环" : "正在播放";
    $("player-label").textContent = mode + " · " + short;
    bar.hidden = false;
  }

  function selectedPassage(node) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return false;
    return node.contains(sel.anchorNode);
  }

  async function beginRecord(partId) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      state.micNote = partId;
      render();
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      state.micNote = partId;
      render();
      return;
    }
    const mime = window.MediaRecorder && MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    state.recording = { partId, accent: state.accents[partId] || "us", recorder, stream, chunks, seconds: 0 };
    recorder.start();
    clearInterval(recTimer);
    recTimer = setInterval(() => {
      if (!state.recording) return;
      state.recording.seconds += 1;
      document.querySelectorAll(".rec-clock").forEach((node) => {
        if (node.dataset.part === state.recording.partId) node.textContent = fmt(state.recording.seconds);
      });
    }, 1000);
    render();
  }

  function stopTracks() {
    if (state.recording && state.recording.stream) {
      state.recording.stream.getTracks().forEach((track) => track.stop());
    }
    clearInterval(recTimer);
  }

  function cancelRec() {
    if (!state.recording) return;
    const recorder = state.recording.recorder;
    recorder.onstop = null;
    if (recorder.state !== "inactive") recorder.stop();
    stopTracks();
    state.recording = null;
    render();
  }

  function saveRec() {
    if (!state.recording) return;
    const current = state.recording;
    current.recorder.onstop = async () => {
      stopTracks();
      state.recording = null;
      const blob = new Blob(current.chunks, { type: current.recorder.mimeType || "audio/webm" });
      if (!blob.size) {
        render();
        flash("没有录到声音。");
        return;
      }
      try {
        await storeBlob(current.partId, current.accent, blob, "recording.webm");
      } catch (err) {
        render();
        flash("录音没能保存。");
      }
    };
    if (current.recorder.state !== "inactive") current.recorder.stop();
    else current.recorder.onstop();
  }

  function upload(partId) {
    const input = $("import-file");
    input.dataset.mode = "audio";
    input.dataset.part = partId;
    input.accept = "audio/*";
    input.value = "";
    input.click();
  }

  async function onFile(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    const mode = input.dataset.mode || "import";
    input.dataset.mode = "import";
    input.accept = "application/json,.json";
    if (!file) return;
    if (mode === "audio") {
      try {
        await storeBlob(input.dataset.part, state.accents[input.dataset.part] || "us", file, file.name);
      } catch (err) {
        flash("这段音频没能保存。");
      }
      return;
    }
    try {
      const data = JSON.parse(await file.text());
      await importBackup(data);
    } catch (err) {
      flash("这个文件读不了。请选以前导出的备份。");
    }
  }

  function bytesToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const size = 0x8000;
    for (let i = 0; i < bytes.length; i += size) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + size));
    }
    return btoa(binary);
  }

  function base64ToBlob(data, mime) {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime || "application/octet-stream" });
  }

  async function exportBackup() {
    const button = $("export-btn");
    button.disabled = true;
    button.textContent = "正在导出";
    try {
      const recordings = [];
      for (const key of state.audioKeys) {
        const record = await getRecord(key);
        if (!record || !record.blob) continue;
        const buffer = await record.blob.arrayBuffer();
        recordings.push({
          key,
          mime: record.mime || record.blob.type || "",
          name: record.name || "",
          duration: record.duration || state.durations[key] || 0,
          data: bytesToBase64(buffer),
        });
      }
      const payload = {
        format: "junwei-islam-interview",
        version: 1,
        exportedAt: new Date().toISOString(),
        edits: state.edits,
        customItems: state.custom,
        recordings,
      };
      const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
      const link = h("a", { href: URL.createObjectURL(blob), download: "islam-interview-backup.json" });
      document.body.appendChild(link);
      link.click();
      link.remove();
      flash("备份已下载。里面有题目修改和录音。");
    } catch (err) {
      flash("导出没有完成。");
    } finally {
      button.disabled = false;
      button.textContent = "导出";
    }
  }

  async function importBackup(data) {
    if (!data || data.format !== "junwei-islam-interview" || !data.edits || !data.customItems) {
      flash("这不是这份练习的备份文件。");
      return;
    }
    if (!confirm("导入会用文件里的题目修改和录音，替换这台浏览器里的内容。继续？")) return;
    state.edits = data.edits;
    state.custom = data.customItems;
    stopPlayback();
    await deleteAudioPrefix("");
    state.audioKeys = new Set();
    state.durations = {};
    for (const record of data.recordings || []) {
      const blob = base64ToBlob(record.data, record.mime);
      await putRecord(record.key, { blob, mime: record.mime, name: record.name, duration: record.duration || 0 });
      state.audioKeys.add(record.key);
      if (record.duration) state.durations[record.key] = record.duration;
    }
    persistText();
    render();
    flash("已导入。");
  }

  document.body.addEventListener("click", (event) => {
    const passageNode = event.target.closest(".passage");
    if (passageNode && !event.target.closest("button, a, textarea, input, summary") && !selectedPassage(passageNode)) {
      start(passageNode.dataset.part, { toggle: true, loop: true });
      return;
    }
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    const part = button.dataset.part;
    if (action === "play") start(part, { toggle: true, loop: !!state.loops[part] });
    else if (action === "accent") {
      state.accents[part] = button.dataset.accent;
      if (state.playing && state.playing.partId === part) start(part, { toggle: false, loop: !!state.loops[part] });
      else render();
    } else if (action === "loop") {
      if (state.playing && state.playing.partId === part) {
        state.loops[part] = !state.loops[part];
        audio.loop = !!state.loops[part];
        state.playing.looping = audio.loop;
        render();
      } else {
        state.loops[part] = true;
        start(part, { toggle: false, loop: true });
      }
    } else if (action === "record") beginRecord(part);
    else if (action === "upload") upload(part);
    else if (action === "delete-audio") {
      const accent = state.accents[part] || "us";
      deleteAudioKey(keyOf(part, accent)).then(() => { persistText(); render(); });
    } else if (action === "save-rec") saveRec();
    else if (action === "cancel-rec") cancelRec();
    else if (action === "filter") {
      state.filter = button.dataset.section;
      render();
      window.scrollTo(0, 0);
    } else if (action === "edit-question") {
      state.editing = { itemId: button.dataset.item, target: "question" };
      state.adding = null;
      render();
    } else if (action === "edit-answer") {
      state.editing = { itemId: button.dataset.item, target: button.dataset.answer };
      state.adding = null;
      render();
    } else if (action === "cancel-edit") {
      state.editing = null;
      render();
    } else if (action === "save-edit") saveEdit(button);
    else if (action === "add-answer") {
      state.adding = button.dataset.item;
      state.editing = null;
      render();
    } else if (action === "cancel-add") {
      state.adding = null;
      render();
    } else if (action === "save-add") saveAdded(button);
    else if (action === "delete-answer") removeAnswer(button.dataset.item, button.dataset.answer);
    else if (action === "reset-item") resetItem(button.dataset.item);
    else if (action === "delete-item") deleteItem(button.dataset.item);
    else if (action === "cancel-compose") closeComposer();
  });

  document.body.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      stopPlayback();
      cancelRec();
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && event.target.classList && event.target.classList.contains("passage")) {
      event.preventDefault();
      start(event.target.dataset.part, { toggle: true, loop: true });
    }
  });

  $("search").addEventListener("input", (event) => {
    state.query = event.target.value;
    renderMain();
    renderChips();
  });
  $("add-btn").addEventListener("click", openComposer);
  $("export-btn").addEventListener("click", exportBackup);
  $("import-btn").addEventListener("click", () => {
    const input = $("import-file");
    input.dataset.mode = "import";
    input.accept = "application/json,.json";
    input.value = "";
    input.click();
  });
  $("import-file").addEventListener("change", onFile);
  $("stop-btn").addEventListener("click", stopPlayback);
  $("composer").addEventListener("submit", (event) => {
    event.preventDefault();
    addQuestion(event.target);
  });

  audio.addEventListener("timeupdate", refreshPlayUi);
  audio.addEventListener("error", () => {
    if (state.ignoreError || !state.playing) return;
    const part = state.playing.partId;
    stopPlayback();
    state.need = part;
    render();
  });
  audio.addEventListener("ended", () => {
    if (state.playing && (state.playing.looping || audio.loop)) {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    stopPlayback();
  });

  load();
})();
