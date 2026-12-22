const state = {
  lang: "en",
  theme: "dark",
  catalogs: {},
  cues: [],
  issues: [],
  selectedCueId: null,
  vertical: false,
  batchFiles: []
};

function notify(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(notify._t);
  notify._t = setTimeout(() => (el.hidden = true), 2800);
}

function t(key) {
  return state.catalogs[state.lang]?.[key] ?? state.catalogs.en?.[key] ?? key;
}

function fmtMs(ms) {
  const s = Math.max(0, Math.round(ms));
  const h = Math.floor(s / 3600000);
  const m = Math.floor((s % 3600000) / 60000);
  const sec = Math.floor((s % 60000) / 1000);
  const mil = s % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(mil).padStart(3, "0")}`;
}

function applyTranslations() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.getAttribute("data-i18n"));
  });
  document.getElementById("btn-lang").textContent = state.lang === "en" ? "TR" : "EN";
  document.getElementById("btn-theme").textContent = state.theme === "dark" ? t("theme.light") : t("theme.dark");
  document.getElementById("btn-aspect").textContent = state.vertical ? t("editor.aspect916") : t("editor.aspect169");
}

function renderOverlay(text) {
  const ov = document.getElementById("subtitle-overlay");
  ov.textContent = text || "";
  ov.style.display = text ? "block" : "none";
}

function renderCues() {
  const list = document.getElementById("cue-list");
  list.innerHTML = "";
  document.getElementById("issue-badge").textContent = `${state.issues.length} issues`;

  state.cues.forEach((cue, idx) => {
    const card = document.createElement("div");
    card.className = `cue-card${cue.id === state.selectedCueId ? " active" : ""}`;
    card.onclick = () => {
      state.selectedCueId = cue.id;
      renderOverlay(cue.text);
      const v = document.getElementById("video-el");
      if (v.src) v.currentTime = cue.startMs / 1000;
    };

    const top = document.createElement("div");
    top.className = "cue-top";
    top.innerHTML = `<span class="mono" style="font-size:12px">#${idx + 1} · ${fmtMs(cue.startMs)} → ${fmtMs(cue.endMs)}</span>`;

    const actions = document.createElement("div");
    actions.className = "toolbar";

    const bSplit = document.createElement("button");
    bSplit.type = "button";
    bSplit.className = "btn btn-sm";
    bSplit.textContent = t("editor.split");
    bSplit.onclick = (e) => { e.stopPropagation(); runTransform("split", { cueId: cue.id }); };

    const bMerge = document.createElement("button");
    bMerge.type = "button";
    bMerge.className = "btn btn-sm";
    bMerge.textContent = t("editor.merge");
    bMerge.onclick = (e) => { e.stopPropagation(); runTransform("merge", { cueId: cue.id }); };

    const bDel = document.createElement("button");
    bDel.type = "button";
    bDel.className = "btn btn-sm";
    bDel.textContent = "×";
    bDel.onclick = (e) => {
      e.stopPropagation();
      state.cues = state.cues.filter((c) => c.id !== cue.id);
      validateCurrent();
    };

    actions.append(bSplit, bMerge, bDel);
    top.appendChild(actions);

    const ta = document.createElement("textarea");
    ta.className = "input cue-text";
    ta.value = cue.text;
    ta.oninput = (e) => {
      cue.text = e.target.value;
      if (state.selectedCueId === cue.id) renderOverlay(cue.text);
    };

    card.append(top, ta);
    list.appendChild(card);
  });

  const active = state.cues.find((c) => c.id === state.selectedCueId) || state.cues[0];
  renderOverlay(active ? active.text : "");
}

async function validateCurrent() {
  const res = await fetch("/api/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cues: state.cues })
  });
  const data = await res.json();
  state.issues = data.issues || [];
  renderCues();
}

async function runTransform(op, extra = {}) {
  const res = await fetch("/api/transform", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cues: state.cues, op, ...extra })
  });
  const data = await res.json();
  if (res.ok) {
    state.cues = data.cues;
    state.issues = data.issues || [];
    renderCues();
    notify(`Applied ${op}.`);
  } else {
    notify(data.error || "Transform failed");
  }
}

async function init() {
  const [en, tr, meta] = await Promise.all([
    fetch("/locales/en.json").then((r) => r.json()),
    fetch("/locales/tr.json").then((r) => r.json()),
    fetch("/api/meta").then((r) => r.json())
  ]);
  state.catalogs = { en, tr };
  state.cues = meta.sampleCues || [];
  state.selectedCueId = state.cues[0]?.id || null;

  const toolsEl = document.getElementById("tools-list");
  for (const tool of meta.tools || []) {
    const div = document.createElement("div");
    div.className = "cue-card";
    div.innerHTML = `<div class="cue-top"><strong>${tool.name}</strong><span class="pill mono">${tool.installed ? "installed" : "not_installed"}</span></div><div class="panel-sub">${tool.license}</div><div class="panel-sub">${tool.note}</div>`;
    toolsEl.appendChild(div);
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get("theme") === "light") {
    state.theme = "light";
    document.documentElement.setAttribute("data-theme", "light");
  }
  if (params.get("lang") === "tr") state.lang = "tr";

  applyTranslations();
  await validateCurrent();
}

document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.onclick = () => {
    const target = btn.getAttribute("data-tab");
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("view-editor").style.display = target === "editor" ? "grid" : "none";
    document.getElementById("view-batch").style.display = target === "batch" ? "block" : "none";
    document.getElementById("view-tools").style.display = target === "tools" ? "block" : "none";
  };
});

document.getElementById("btn-lang").onclick = () => { state.lang = state.lang === "en" ? "tr" : "en"; applyTranslations(); renderCues(); };
document.getElementById("btn-theme").onclick = () => {
  state.theme = state.theme === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", state.theme);
  applyTranslations();
};

document.getElementById("btn-import").onclick = () => document.getElementById("in-sub").click();
document.getElementById("in-sub").onchange = async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const text = await f.text();
  const res = await fetch("/api/parse", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text })
  });
  const data = await res.json();
  if (res.ok) {
    state.cues = data.cues;
    state.issues = data.issues || [];
    state.selectedCueId = state.cues[0]?.id || null;
    renderCues();
    notify(`Imported ${state.cues.length} cues.`);
  }
};

document.getElementById("btn-add-cue").onclick = () => {
  const lastEnd = state.cues.length > 0 ? state.cues[state.cues.length - 1].endMs : 0;
  const cue = { id: `cue-${Date.now()}`, startMs: lastEnd + 200, endMs: lastEnd + 2400, text: "New subtitle cue" };
  state.cues.push(cue);
  state.selectedCueId = cue.id;
  validateCurrent();
};

document.getElementById("btn-shift").onclick = () => runTransform("shift", { deltaMs: Number(document.getElementById("in-shift").value) || 0 });
document.getElementById("btn-autofix").onclick = () => runTransform("autofix");

document.getElementById("btn-aspect").onclick = () => {
  state.vertical = !state.vertical;
  const stage = document.getElementById("video-stage");
  stage.className = `video-stage ${state.vertical ? "ratio-916" : "ratio-169"}`;
  applyTranslations();
};

document.getElementById("btn-load-video").onclick = () => document.getElementById("in-video").click();
document.getElementById("in-video").onchange = (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  const v = document.getElementById("video-el");
  v.src = URL.createObjectURL(f);
  v.style.display = "block";
  document.getElementById("video-placeholder").style.display = "none";
  v.ontimeupdate = () => {
    const ms = v.currentTime * 1000;
    const hit = state.cues.find((c) => ms >= c.startMs && ms <= c.endMs);
    renderOverlay(hit ? hit.text : "");
  };
};

document.querySelectorAll("[data-export]").forEach((btn) => {
  btn.onclick = async () => {
    const format = btn.getAttribute("data-export");
    const res = await fetch("/api/export", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cues: state.cues, format })
    });
    const data = await res.json();
    if (!res.ok) return notify(data.error || "Export failed");
    const blob = new Blob([data.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `subtitles.${format}`; a.click();
    URL.revokeObjectURL(url);
    notify(`Exported .${format}`);
  };
});

document.getElementById("in-batch-files").onchange = async (e) => {
  state.batchFiles = [];
  for (const f of Array.from(e.target.files || [])) {
    state.batchFiles.push({ name: f.name, content: await f.text() });
  }
};

document.getElementById("btn-batch-run").onclick = async () => {
  if (state.batchFiles.length === 0) return notify("Select SRT/VTT files first.");
  const res = await fetch("/api/batch", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ files: state.batchFiles, format: document.getElementById("sel-batch-fmt").value, autoFix: true })
  });
  const data = await res.json();
  const out = document.getElementById("batch-results");
  out.innerHTML = "";
  for (const item of data.results || []) {
    const row = document.createElement("div");
    row.className = "cue-card";
    row.innerHTML = `<div class="cue-top"><strong class="mono">${item.filename}</strong><span class="pill mono">${item.cueCount} cues</span></div>`;
    const dl = document.createElement("button");
    dl.className = "btn btn-sm btn-primary"; dl.textContent = "Download";
    dl.onclick = () => {
      const b = new Blob([item.content], { type: "text/plain;charset=utf-8" });
      const u = URL.createObjectURL(b); const a = document.createElement("a"); a.href = u; a.download = item.filename; a.click(); URL.revokeObjectURL(u);
    };
    row.querySelector(".cue-top").appendChild(dl);
    out.appendChild(row);
  }
};

init();
