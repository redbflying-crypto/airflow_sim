/* Shared helpers: navigation bar, progress store, markdown + math rendering, lightbox. */
(function () {
  "use strict";

  const PROGRESS_KEY = "airflow-course-progress-v1";

  // ---------------------------------------------------------------- progress
  const Progress = {
    load() {
      // "sequential" = stages unlock one by one through the quizzes. Default (absent) = every stage unlocked.
      // (An older "unlockAll" field is ignored, so existing browsers also start unlocked.)
      let p = null;
      try { p = JSON.parse(localStorage.getItem(PROGRESS_KEY)); } catch (e) { /* ignore */ }
      return { done: (p && p.done) || {}, sequential: !!(p && p.sequential) };
    },
    save(p) { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); },
    isDone(id) { return !!this.load().done[id]; },
    markDone(id) { const p = this.load(); p.done[id] = new Date().toISOString(); this.save(p); },
    reset() { const p = this.load(); this.save({ done: {}, sequential: p.sequential }); },
    setUnlockAll(v) { const p = this.load(); p.sequential = !v; this.save(p); },
    unlockAll() { return !this.load().sequential; },
    /** status: done | open | locked. A stage is open when every earlier stage is done. */
    status(id) {
      const stages = window.STAGES || [];
      const p = this.load();
      if (p.done[id]) return "done";
      if (!p.sequential) return "open";
      const idx = stages.findIndex(s => s.id === id);
      for (let i = 0; i < idx; i++) if (!p.done[stages[i].id]) return "locked";
      return "open";
    },
    nextOpen() {
      const stages = window.STAGES || [];
      return stages.find(s => this.status(s.id) === "open") || null;
    },
    count() {
      const stages = window.STAGES || [];
      const p = this.load();
      return { done: stages.filter(s => p.done[s.id]).length, total: stages.length };
    },
  };

  // ---------------------------------------------------------------- top bar
  const WING_ICON = '<svg width="30" height="18" viewBox="0 0 60 36" aria-hidden="true"><path d="M2 20 C 10 6, 32 4, 58 17 C 34 20, 14 24, 2 20 Z" fill="#93c5fd"/><path d="M0 30 Q 30 22 60 26" stroke="#4ade80" stroke-width="2.5" fill="none" stroke-dasharray="4 3"/></svg>';

  function renderTopbar(active) {
    const links = [
      ["index.html", "path", "Learning Path"],
      ["lecture.html", "lecture", "Main Lecture"],
      ["lab.html", "lab", "Python Lab"],
      ["reader.html", "reader", "Slides + Notes"],
    ];
    const c = Progress.count();
    const bar = document.createElement("header");
    bar.className = "topbar";
    bar.innerHTML =
      `<a class="brand" href="index.html">${WING_ICON}<span>Airflow Over a Wing</span></a>` +
      `<nav>${links.map(([h, k, t]) => `<a href="${h}" class="${k === active ? "active" : ""}">${t}</a>`).join("")}</nav>` +
      `<div class="spacer"></div>` +
      `<button type="button" class="lock-toggle" role="switch" aria-checked="false"></button>` +
      `<div class="progress-pill">Progress <b>${c.done}/${c.total}</b> stages</div>`;
    document.body.prepend(bar);
    const btn = bar.querySelector(".lock-toggle");
    const paint = () => {
      const open = Progress.unlockAll();
      btn.setAttribute("aria-checked", String(open));
      btn.classList.toggle("on", open);
      btn.innerHTML = `<span class="sw" aria-hidden="true"></span>${open ? "🔓" : "🔒"} Unlock all <b>${open ? "ON" : "OFF"}</b>`;
      btn.title = open
        ? "Every stage is open. Click to lock stages so each one opens only after the previous checkpoint quiz."
        : "Stages open one at a time as you pass each checkpoint quiz. Click to unlock every stage.";
    };
    paint();
    btn.onclick = () => {
      Progress.setUnlockAll(!Progress.unlockAll());
      paint();
      // Pages that show lock states re-render; the lab, lecture and reader keep their state.
      if (active === "path") location.reload();
    };
  }

  // ---------------------------------------------------------------- utils
  async function fetchJSON(url) {
    const r = await fetch(url, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }
  async function fetchText(url) {
    const r = await fetch(url, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.text();
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function qs(name) { return new URLSearchParams(location.search).get(name); }

  // ---------------------------------------------------------------- markdown + KaTeX + Mermaid
  /**
   * Render markdown that contains $...$ / $$...$$ LaTeX, GitHub alerts (> [!TIP]) and ```mermaid blocks.
   * Math is lifted out before markdown parsing so underscores/backslashes survive.
   */
  function renderMarkdown(md, opts = {}) {
    const math = [];
    // keep fenced code and inline code untouched
    const parts = md.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
    const processed = parts.map((part, i) => {
      if (i % 2 === 1) return part;
      part = part.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => { math.push({ tex, display: true }); return `@@MATH${math.length - 1}@@`; });
      part = part.replace(/(^|[^\\$])\$([^$\n]+?)\$/g, (_, pre, tex) => { math.push({ tex, display: false }); return `${pre}@@MATH${math.length - 1}@@`; });
      return part;
    }).join("");

    let html = window.marked.parse(processed, { gfm: true, breaks: false });
    html = html.replace(/@@MATH(\d+)@@/g, (_, n) => {
      const m = math[+n];
      try { return window.katex.renderToString(m.tex, { displayMode: m.display, throwOnError: false, strict: "ignore" }); }
      catch (e) { return `<code>${esc(m.tex)}</code>`; }
    });

    const box = document.createElement("div");
    box.className = "md";
    box.innerHTML = html;

    // GitHub alerts -> callouts
    box.querySelectorAll("blockquote").forEach(bq => {
      const first = bq.querySelector("p");
      if (!first) return;
      const m = first.innerHTML.match(/^\s*\[!(TIP|NOTE|IMPORTANT|WARNING|CAUTION)\]\s*(<br>)?/i);
      if (!m) return;
      const kind = m[1].toLowerCase();
      first.innerHTML = first.innerHTML.slice(m[0].length);
      bq.classList.add("callout", `callout-${kind === "caution" ? "warning" : kind}`);
      const t = document.createElement("div");
      t.className = "callout-title";
      t.textContent = { tip: "Tip", note: "Note", important: "Key idea", warning: "Warning", caution: "Caution" }[kind];
      bq.prepend(t);
    });

    // mermaid blocks
    box.querySelectorAll("pre > code.language-mermaid").forEach(code => {
      const div = document.createElement("div");
      div.className = "mermaid";
      // "\n" inside quoted labels -> line breaks
      div.textContent = code.textContent.replace(/\\n/g, "<br/>");
      code.parentElement.replaceWith(div);
    });

    // links to the original notebooks / launcher -> in-browser lab
    box.querySelectorAll("a[href]").forEach(a => {
      const h = decodeURIComponent(a.getAttribute("href"));
      if (/naca4_airfoil_generator\.ipynb$/i.test(h) || /launch_notebook\.bat$/i.test(h)) {
        a.href = "lab.html?nb=naca4"; a.title = "Opens the same notebook in the in-browser Python lab";
      } else if (/^aero_lab\.py$/i.test(h)) {
        a.href = "content/aero_lab.py"; a.target = "_blank";
      } else if (/graduate_aerodynamics_exercises\.ipynb$/i.test(h)) {
        a.href = "lab.html?nb=graduate";
      } else if (/^https?:/i.test(h)) {
        a.target = "_blank"; a.rel = "noopener";
      }
    });

    if (opts.headingIds) {
      box.querySelectorAll("h2, h3").forEach(h => { if (!h.id) h.id = slug(plainText(h)); });
    }
    return box;
  }

  let mermaidReady = false;
  async function runMermaid(root) {
    if (!window.mermaid) return;
    if (!mermaidReady) {
      window.mermaid.initialize({ startOnLoad: false, theme: "default", flowchart: { htmlLabels: true, useMaxWidth: true }, securityLevel: "loose" });
      mermaidReady = true;
    }
    const nodes = Array.from((root || document).querySelectorAll(".mermaid:not([data-processed])"));
    if (nodes.length) {
      try { await window.mermaid.run({ nodes }); } catch (e) { console.warn("mermaid", e); }
    }
  }

  /** Visible text of an element, with KaTeX reduced to its rendered glyphs (no MathML duplicate). */
  function plainText(el) {
    const c = el.cloneNode(true);
    c.querySelectorAll(".katex").forEach(k => {
      const vis = k.querySelector(".katex-html");
      k.replaceWith(document.createTextNode(vis ? vis.textContent : k.textContent));
    });
    return c.textContent.replace(/\s+/g, " ").trim();
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[–—]/g, "-").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  }

  /** Split the lecture markdown into "## " sections: [{heading, md}] (first entry = preamble). */
  function splitMarkdownSections(md) {
    const out = [];
    let cur = { heading: "", md: "" };
    const lines = md.split(/\r?\n/);
    let inFence = false;
    for (const line of lines) {
      if (/^```/.test(line)) inFence = !inFence;
      if (!inFence && /^## /.test(line)) {
        out.push(cur);
        cur = { heading: line.slice(3).trim(), md: line + "\n" };
      } else {
        cur.md += line + "\n";
      }
    }
    out.push(cur);
    return out;
  }

  // ---------------------------------------------------------------- lightbox
  let lb = null;
  function lightbox(items, index = 0) {
    if (!lb) {
      lb = document.createElement("div");
      lb.className = "lightbox";
      lb.innerHTML = '<img alt=""><div class="lb-bar"><button class="btn sm" data-a="prev">◀ Prev</button><span class="cap"></span><button class="btn sm" data-a="next">Next ▶</button><button class="btn sm" data-a="close">Close ✕</button></div>';
      document.body.appendChild(lb);
      lb.addEventListener("click", e => {
        const a = e.target.dataset.a;
        if (e.target === lb || a === "close") hide();
        else if (a === "prev") show(lb._i - 1);
        else if (a === "next") show(lb._i + 1);
      });
      document.addEventListener("keydown", e => {
        if (!lb.classList.contains("show")) return;
        if (e.key === "Escape") hide();
        if (e.key === "ArrowLeft") show(lb._i - 1);
        if (e.key === "ArrowRight") show(lb._i + 1);
      });
    }
    function show(i) {
      const n = lb._items.length;
      lb._i = (i + n) % n;
      const it = lb._items[lb._i];
      lb.querySelector("img").src = it.src;
      lb.querySelector(".cap").textContent = it.caption || "";
      lb.querySelectorAll("[data-a=prev],[data-a=next]").forEach(b => (b.style.visibility = n > 1 ? "visible" : "hidden"));
    }
    function hide() { lb.classList.remove("show"); }
    lb._items = items;
    show(index);
    lb.classList.add("show");
  }

  window.App = { Progress, renderTopbar, fetchJSON, fetchText, esc, qs, renderMarkdown, runMermaid, splitMarkdownSections, lightbox, slug, plainText };
})();
