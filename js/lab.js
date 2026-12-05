/* In-browser Python lab: renders a notebook (markdown + editable code cells) and runs it with Pyodide. */
(function () {
  "use strict";
  const { esc, qs, renderMarkdown, fetchJSON, fetchText } = window.App;

  const NOTEBOOKS = {
    warmups: {
      title: "Warm-ups: maths & physics",
      blurb: "Readiness checks from the two prerequisite lectures + the first airfoil script from Airflow Sim.txt.",
      load: async () => window.WARMUPS,
      aeroLab: true,
    },
    naca4: {
      title: "NACA 4-digit airfoil generator",
      blurb: "naca4_airfoil_generator.ipynb — geometry, thin-airfoil metrics, interactive knobs, .dat export.",
      load: () => fetchJSON("content/notebooks/naca4_airfoil_generator.json"),
      aeroLab: false,
    },
    graduate: {
      title: "Graduate aerodynamics exercises",
      blurb: "graduate_aerodynamics_exercises.ipynb + aero_lab.py — thin-airfoil theory, y⁺ meshing, FP16/32/64, optimisation, FP32 surrogate.",
      load: () => fetchJSON("content/notebooks/graduate_aerodynamics_exercises.json"),
      aeroLab: true,
    },
  };

  // ------------------------------------------------------------------ Python runner (Web Worker)
  class PyRunner {
    constructor(files, onStatus) {
      this.files = files; this.onStatus = onStatus; this.seq = 0; this.pending = new Map();
      this.ready = null; this.start();
    }
    start() {
      this.worker = new Worker("js/py-worker.js");
      this.ready = new Promise((resolve, reject) => { this._resolveReady = resolve; this._rejectReady = reject; });
      this.worker.onmessage = (ev) => this.onMessage(ev.data);
      this.worker.onerror = (e) => { this.onStatus("error", "Python worker failed to start: " + (e.message || e)); this._rejectReady(e); };
      this.onStatus("loading", "Starting Python…");
      this.worker.postMessage({ cmd: "init", files: this.files });
    }
    restart() {
      this.worker.terminate();
      for (const p of this.pending.values()) p.reject(new Error("Python was restarted"));
      this.pending.clear();
      this.start();
    }
    onMessage(m) {
      if (m.type === "status") this.onStatus("loading", m.text);
      else if (m.type === "ready") { this.info = m.info; this.onStatus("ready", m.info); this._resolveReady(); }
      else if (m.type === "fatal") { this.onStatus("error", m.text + " — check your internet connection (Pyodide loads from cdn.jsdelivr.net)."); this._rejectReady(new Error(m.text)); }
      else if (m.type === "stdout" || m.type === "stderr") { const p = this.pending.get(m.id); if (p && p.onOut) p.onOut(m.type, m.text); }
      else if (m.type === "done") { const p = this.pending.get(m.id); if (p) { this.pending.delete(m.id); p.resolve(m); } }
    }
    async run(code, onOut) {
      await this.ready;
      const id = ++this.seq;
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject, onOut });
        this.worker.postMessage({ cmd: "run", id, code });
      });
    }
  }

  // ------------------------------------------------------------------ page
  let runner = null;
  let execCount = 0;
  let queue = Promise.resolve();
  const codeCells = [];   // {idx, el, textarea, original, ran}
  let nbKey = "warmups";

  function setStatus(kind, text) {
    const bar = document.getElementById("py-status");
    bar.className = "py-status " + kind;
    bar.querySelector(".txt").textContent = text;
    bar.querySelector(".hint").textContent = kind === "loading" ? "First load downloads ~25 MB once; later visits use the browser cache." : (kind === "ready" ? "Shift + Enter runs a cell." : "");
  }

  function storageKey(i) { return `airflow-lab:${nbKey}:${i}`; }

  function autosize(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight + 4, 900) + "px";
  }

  function renderOutput(outEl, res, streamed) {
    outEl.classList.add("show");
    if (res.result && res.result !== "None") {
      const pre = document.createElement("pre"); pre.className = "stdout"; pre.textContent = "Out: " + res.result; outEl.appendChild(pre);
    }
    for (const b64 of res.figs || []) {
      const img = document.createElement("img"); img.src = "data:image/png;base64," + b64; img.alt = "matplotlib figure";
      outEl.appendChild(img);
    }
    if (res.files && res.files.length) {
      const d = document.createElement("div"); d.className = "downloads";
      d.innerHTML = '<span class="small muted">Files written by this cell:</span>';
      for (const f of res.files) {
        const a = document.createElement("a"); a.className = "btn sm";
        a.href = URL.createObjectURL(new Blob([f.text], { type: "text/plain" }));
        a.download = f.path.split("/").pop(); a.textContent = "⬇ " + f.path;
        d.appendChild(a);
      }
      outEl.appendChild(d);
    }
    if (res.error) {
      const pre = document.createElement("pre"); pre.className = "stderr";
      pre.textContent = res.error.replace(/^Traceback[\s\S]*?File "<exec>"/m, 'Traceback (most recent call last):\n  File "<cell>"');
      outEl.appendChild(pre);
    }
    if (!streamed.has && !(res.figs || []).length && !res.error && !(res.files || []).length && !(res.result && res.result !== "None")) {
      const pre = document.createElement("pre"); pre.className = "stdout muted"; pre.textContent = "✓ done (no output)"; outEl.appendChild(pre);
    }
  }

  function runCode(cellRec, code, outEl, cellEl) {
    queue = queue.then(async () => {
      cellEl.classList.add("running");
      setStatus("busy", "Running…");
      outEl.innerHTML = ""; outEl.classList.add("show");
      const stdout = document.createElement("pre"); stdout.className = "stdout"; outEl.appendChild(stdout);
      const streamed = { has: false };
      const t0 = performance.now();
      let res;
      try {
        res = await runner.run(code, (kind, text) => {
          streamed.has = true;
          if (kind === "stderr") {
            const pre = document.createElement("pre"); pre.className = "stderr"; pre.textContent = text; outEl.appendChild(pre);
          } else stdout.textContent += text;
        });
      } catch (e) {
        res = { error: String(e.message || e), figs: [], files: [] };
      }
      if (!stdout.textContent) stdout.remove();
      renderOutput(outEl, res, streamed);
      cellEl.classList.remove("running");
      if (cellRec) {
        cellRec.ran = !res.error;
        cellRec.countEl.textContent = `[${++execCount}]  ${((performance.now() - t0) / 1000).toFixed(2)} s`;
      }
      setStatus("ready", runner.info || "Python ready");
      return res;
    });
    return queue;
  }

  function buildCodeCell(cell, i, container) {
    const wrap = document.createElement("div");
    wrap.className = "nb-cell code-cell"; wrap.id = `cell-${i}`;
    const saved = localStorage.getItem(storageKey(i));
    wrap.innerHTML = `<div class="code-head"><span class="count">[ ]</span><span class="spacer"></span>
      <button class="btn sm" data-a="reset" title="Restore the original code">↺ Reset</button>
      <button class="btn sm primary" data-a="run" title="Run (Shift+Enter)">▶ Run</button></div>
      <textarea class="code" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
      <div class="cell-out"></div>`;
    const ta = wrap.querySelector("textarea");
    ta.value = saved !== null ? saved : cell.src;
    const rec = { idx: i, el: wrap, textarea: ta, original: cell.src, ran: false, countEl: wrap.querySelector(".count") };
    codeCells.push(rec);
    const out = wrap.querySelector(".cell-out");
    const run = () => runCode(rec, ta.value, out, wrap);
    wrap.querySelector("[data-a=run]").onclick = run;
    wrap.querySelector("[data-a=reset]").onclick = () => { ta.value = rec.original; localStorage.removeItem(storageKey(i)); autosize(ta); };
    ta.addEventListener("input", () => { localStorage.setItem(storageKey(i), ta.value); autosize(ta); });
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); run(); }
      else if (e.key === "Tab") {
        e.preventDefault();
        const s = ta.selectionStart, en = ta.selectionEnd;
        ta.value = ta.value.slice(0, s) + "    " + ta.value.slice(en);
        ta.selectionStart = ta.selectionEnd = s + 4;
      }
    });
    container.appendChild(wrap);
    requestAnimationFrame(() => autosize(ta));
    return rec;
  }

  function buildSliderCell(cell, i, container) {
    const wrap = document.createElement("div");
    wrap.className = "nb-cell slider-cell"; wrap.id = `cell-${i}`;
    const presetOpts = ['<option value="">Custom</option>'].concat(cell.presets.map((p, k) => `<option value="${k}" ${k === 1 ? "selected" : ""}>${esc(p[0])}</option>`)).join("");
    wrap.innerHTML = `<b>Interactive knobs</b> <span class="small muted">— ${esc(cell.note)}</span>
      <div class="grid">
        <label>Preset<select data-p="preset">${presetOpts}</select></label>
        ${cell.params.map(p => p.type === "checkbox"
          ? `<label><span>${esc(p.label)}</span><input type="checkbox" data-p="${p.name}" ${p.value ? "checked" : ""}></label>`
          : `<label><span>${esc(p.label)} = <b data-v="${p.name}">${p.value}</b></span><input type="range" data-p="${p.name}" min="${p.min}" max="${p.max}" step="${p.step}" value="${p.value}"></label>`).join("")}
      </div>
      <details><summary>Original Jupyter cell (ipywidgets)</summary><pre></pre></details>
      <div class="cell-out"></div>`;
    wrap.querySelector("details pre").textContent = cell.original;
    const out = wrap.querySelector(".cell-out");
    const get = (n) => wrap.querySelector(`[data-p="${n}"]`);
    let timer = null, busy = false, again = false;

    async function ensurePrereqs() {
      for (const rec of codeCells) {
        if (rec.idx > i) break;
        if (!rec.ran) await runCode(rec, rec.textarea.value, rec.el.querySelector(".cell-out"), rec.el);
      }
    }
    async function update() {
      if (busy) { again = true; return; }
      busy = true;
      try {
        await ensurePrereqs();
        const vals = {};
        for (const p of cell.params) {
          const el = get(p.name);
          vals[p.name] = p.type === "checkbox" ? (el.checked ? "True" : "False") : el.value;
          const v = wrap.querySelector(`[data-v="${p.name}"]`); if (v) v.textContent = el.value;
        }
        const call = cell.call.replace(/\{(\w+)\}/g, (_, k) => vals[k]);
        await runCode(null, call, out, wrap);
      } finally {
        busy = false;
        if (again) { again = false; update(); }
      }
    }
    const schedule = () => { clearTimeout(timer); timer = setTimeout(update, 220); };
    get("preset").addEventListener("change", (e) => {
      const p = cell.presets[+e.target.value];
      if (!p) return;
      get("M").value = p[1]; if (p[2] > 0) get("P").value = p[2]; get("XX").value = p[3];
      schedule();
    });
    cell.params.forEach(p => get(p.name).addEventListener("input", () => {
      const v = wrap.querySelector(`[data-v="${p.name}"]`); if (v) v.textContent = get(p.name).value;
      if (p.name !== "alpha_deg" && p.name !== "closed_te") get("preset").value = "";
      schedule();
    }));
    const btn = document.createElement("button");
    btn.className = "btn sm primary"; btn.textContent = "▶ Draw with these knobs";
    btn.onclick = update;
    wrap.insertBefore(btn, wrap.querySelector("details"));
    container.appendChild(wrap);
  }

  async function main() {
    window.App.renderTopbar("lab");
    nbKey = NOTEBOOKS[qs("nb")] ? qs("nb") : "warmups";
    const focus = qs("focus");

    // notebook switcher
    const side = document.getElementById("nb-tabs");
    side.innerHTML = Object.entries(NOTEBOOKS).map(([k, n]) =>
      `<button class="nb-tab ${k === nbKey ? "active" : ""}" data-k="${k}"><b>${esc(n.title)}</b><span class="muted">${esc(n.blurb)}</span></button>`).join("");
    side.querySelectorAll(".nb-tab").forEach(b => (b.onclick = () => { location.search = "?nb=" + b.dataset.k; }));

    const nbDef = NOTEBOOKS[nbKey];
    document.getElementById("nb-title").textContent = nbDef.title;
    const nb = await nbDef.load();
    document.getElementById("nb-source").textContent = "Source: " + nb.source;

    const files = {};
    if (nbDef.aeroLab) files["aero_lab.py"] = await fetchText("content/aero_lab.py");
    runner = new PyRunner(files, setStatus);

    const container = document.getElementById("cells");
    const outline = document.getElementById("outline");
    let focusEl = null;
    nb.cells.forEach((cell, i) => {
      if (cell.type === "md") {
        const div = document.createElement("div");
        div.className = "nb-cell nb-md"; div.id = `cell-${i}`;
        div.appendChild(renderMarkdown(cell.src));
        container.appendChild(div);
        const h = cell.src.match(/^#{1,3}\s+(.+)$/m);
        if (h) {
          const title = h[1]
            .replace(/\$([^$]+)\$/g, (_, t) => t.replace(/\\(bar|mathrm|text)\{([^}]*)\}/g, "$2").replace(/\\([a-zA-Z]+)/g, "$1").replace(/[{}]/g, ""))
            .replace(/[*`]/g, "");
          const a = document.createElement("a"); a.href = `#cell-${i}`; a.textContent = title.length > 60 ? title.slice(0, 58) + "…" : title;
          outline.appendChild(a);
          if (focus && !focusEl && title.replace(/^#+\s*/, "").startsWith(focus)) focusEl = div;
        }
      } else if (cell.type === "code") buildCodeCell(cell, i, container);
      else if (cell.type === "sliders") buildSliderCell(cell, i, container);
    });

    document.getElementById("run-all").onclick = async () => {
      for (const rec of codeCells) await runCode(rec, rec.textarea.value, rec.el.querySelector(".cell-out"), rec.el);
    };
    document.getElementById("restart").onclick = () => {
      runner.restart(); codeCells.forEach(r => { r.ran = false; r.countEl.textContent = "[ ]"; }); execCount = 0;
      queue = Promise.resolve();
    };
    if (focusEl) {
      setTimeout(() => { focusEl.scrollIntoView({ block: "start" }); focusEl.style.boxShadow = "inset 4px 0 0 var(--blue)"; }, 300);
    }
  }

  window.addEventListener("DOMContentLoaded", () => main().catch(e => {
    document.getElementById("cells").innerHTML = `<div class="callout callout-warn"><div class="callout-title">Could not load the notebook</div>${esc(e.message)}</div>`;
  }));
})();
