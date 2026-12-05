/* Stage page: content from the course files + slides + lab links + checkpoint quiz that unlocks the next stage. */
(function () {
  "use strict";
  const { Progress, esc, qs, fetchJSON, fetchText, renderMarkdown, runMermaid, splitMarkdownSections, lightbox } = window.App;
  const STAGES = window.STAGES, TRACKS = window.TRACKS;
  const DOCX = { math: "Math_Prerequisites_Lecture_Notes.docx", physics: "Physics_Prerequisites_Lecture_Notes.docx", aero: "Aerodynamic_Airflow_Simulation_Lecture_Notes.docx" };
  const PPTX = { math: "Math_Prerequisites_Slides.pptx", physics: "Physics_Prerequisites_Slides.pptx", aero: "Aerodynamic_Airflow_Simulation_Slides.pptx" };
  const LAB_NAMES = { warmups: "Warm-ups", naca4: "NACA generator", graduate: "Graduate exercises" };

  const cache = {};
  const getJSON = (u) => (cache[u] = cache[u] || fetchJSON(u));
  const getText = (u) => (cache[u] = cache[u] || fetchText(u));

  function shuffle(n, seed) {
    const idx = [...Array(n).keys()];
    let s = seed;
    for (let i = n - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      const j = Math.floor((s / 233280) * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx;
  }

  function renderNav(current) {
    const nav = document.getElementById("stage-nav");
    let html = "", lastTrack = null;
    STAGES.forEach((s, i) => {
      if (s.track !== lastTrack) { html += `<div class="grp">${esc(TRACKS[s.track].name)}</div>`; lastTrack = s.track; }
      const st = Progress.status(s.id);
      html += `<a href="stage.html?id=${s.id}" class="${s.id === current ? "current" : ""} ${st === "locked" ? "locked" : ""}"><span class="dot ${st}"></span>${i + 1}. ${esc(s.title)}</a>`;
    });
    nav.innerHTML = html + `<div class="grp">Reference</div><a href="lecture.html">Full main lecture</a><a href="lab.html">Python lab</a><a href="reader.html">Slides + notes reader</a>`;
  }

  async function renderNotes(container, deck, ids) {
    const notes = await getJSON(`content/notes/${deck}.json`);
    for (const id of ids) {
      const sec = notes.sections.find(s => s.id === id);
      if (!sec) continue;
      const block = document.createElement("section");
      block.className = "section-block doc";
      block.innerHTML = `<h2>${esc(sec.title)} <span class="time">${esc(sec.time)} min</span></h2>
        <div class="source-note">From <i>${esc(DOCX[deck])}</i> · <a href="reader.html?deck=${deck}&sec=${sec.id}">open beside the slides</a></div>${sec.html}`;
      container.appendChild(block);
    }
  }

  async function renderLectureMd(container, prefixes) {
    const md = await getText("content/lecture_aerodynamic_airflow_simulation.md");
    const secs = splitMarkdownSections(md);
    const aeroNotes = await getJSON("content/notes/aero.json");
    for (const pre of prefixes) {
      const sec = pre === "__preamble__" ? secs[0] : secs.find(s => s.heading.startsWith(pre));
      if (!sec) continue;
      const block = document.createElement("section");
      block.className = "section-block";
      const body = renderMarkdown(sec.md);
      const h2 = body.querySelector("h2");
      if (h2) {
        const parts = h2.textContent.split("|");
        if (parts.length > 1) h2.innerHTML = `${esc(parts.slice(1).join("|").trim())} <span class="time">${esc(parts[0].trim())}</span>`;
      }
      block.appendChild(body);
      const src = document.createElement("div");
      src.className = "source-note";
      src.innerHTML = `From <i>lecture_aerodynamic_airflow_simulation.md</i> · <a href="lecture.html${sec.heading ? "#" + window.App.slug(sec.heading) : ""}">read in the full lecture</a>`;
      if (h2) h2.after(src); else body.prepend(src);
      // matching figure(s) from the Word lecture notes
      const minute = parseInt(pre, 10);
      const ns = aeroNotes.sections.find(s => s.start === minute);
      if (ns) {
        const tmp = document.createElement("div"); tmp.innerHTML = ns.html;
        const figs = tmp.querySelectorAll("figure");
        if (figs.length) {
          const h = document.createElement("h3"); h.textContent = "Figure from the lecture notes"; block.appendChild(h);
          figs.forEach(f => { f.classList.add("doc-fig"); block.appendChild(f); });
        }
      }
      container.appendChild(block);
    }
  }

  async function renderSlides(container, deck, nums) {
    const data = await getJSON(`content/slides/${deck}.json`);
    const items = nums.map(n => data.slides[n - 1]).filter(Boolean);
    const wrap = document.createElement("section");
    wrap.className = "section-block";
    wrap.innerHTML = `<h2>Slides for this step</h2><div class="source-note">From <i>${esc(PPTX[deck])}</i> · click to enlarge · <a href="reader.html?deck=${deck}&slide=${nums[0]}">open in the slides + notes reader</a></div><div class="slide-strip"></div>`;
    const strip = wrap.querySelector(".slide-strip");
    const lbItems = items.map(s => ({ src: s.img, caption: `Slide ${s.n} — ${s.title}` }));
    items.forEach((s, k) => {
      const b = document.createElement("button");
      b.innerHTML = `<img loading="lazy" src="${s.img}" alt="Slide ${s.n}"><span>${s.n}. ${esc(s.title)}</span>`;
      b.onclick = () => lightbox(lbItems, k);
      strip.appendChild(b);
    });
    container.appendChild(wrap);
  }

  function renderQuiz(container, stage, idx) {
    const color = TRACKS[stage.track].color;
    const q = document.createElement("section");
    q.className = "quiz"; q.style.setProperty("--track-color", color);
    const done = Progress.isDone(stage.id);
    const next = STAGES[idx + 1];
    q.innerHTML = `<h2>✔ Checkpoint ${idx + 1} of ${STAGES.length}</h2>
      <p class="muted small" style="margin:0">Answer all ${stage.quiz.length} questions correctly to ${Progress.unlockAll() ? "mark this stage done" : `unlock ${next ? `<b>${esc(next.title)}</b>` : "the course certificate of completion"}`}. You can retry as often as you like.</p>
      ${done ? '<p class="small" style="color:var(--green);font-weight:600">✓ You already passed this checkpoint.</p>' : ""}
      <form></form>
      <div class="result"></div>
      <div class="quiz-actions"><button class="btn primary" data-a="check">Check answers</button></div>`;
    const form = q.querySelector("form");
    stage.quiz.forEach((item, qi) => {
      const order = shuffle(item.options.length, (stage.id.charCodeAt(1) * 31 + qi * 7 + 11));
      const div = document.createElement("div");
      div.className = "q";
      div.innerHTML = `<div class="q-text">${qi + 1}. ${esc(item.q)}</div>` +
        order.map(oi => `<label class="opt"><input type="radio" name="q${qi}" value="${oi}"><span>${esc(item.options[oi])}</span></label>`).join("") +
        `<div class="explain"></div>`;
      form.appendChild(div);
    });
    q.querySelector("[data-a=check]").onclick = () => {
      let correct = 0;
      stage.quiz.forEach((item, qi) => {
        const div = form.children[qi];
        const chosen = div.querySelector("input:checked");
        div.querySelectorAll("label.opt").forEach(l => l.classList.remove("correct", "wrong"));
        const ex = div.querySelector(".explain");
        ex.className = "explain show";
        if (!chosen) { ex.classList.add("bad"); ex.textContent = "Choose an answer."; return; }
        const ok = +chosen.value === item.answer;
        chosen.closest("label").classList.add(ok ? "correct" : "wrong");
        if (ok) { correct++; ex.classList.add("ok"); ex.textContent = "Correct — " + item.explain; }
        else { ex.classList.add("bad"); ex.textContent = "Not quite. Re-read the section above and try again."; }
      });
      const res = q.querySelector(".result");
      const actions = q.querySelector(".quiz-actions");
      actions.querySelectorAll(".next-link").forEach(n => n.remove());
      if (correct === stage.quiz.length) {
        Progress.markDone(stage.id);
        res.innerHTML = `<span style="color:var(--green)">🎉 ${correct}/${stage.quiz.length} — checkpoint passed!</span>`;
        const a = document.createElement("a");
        a.className = "btn green next-link";
        a.href = next ? `stage.html?id=${next.id}` : "index.html";
        a.textContent = next ? `Continue: ${next.title} →` : "Back to the learning path 🏁";
        actions.appendChild(a);
        renderNav(stage.id);
        document.querySelector(".progress-pill b").textContent = `${Progress.count().done}/${Progress.count().total}`;
      } else {
        res.innerHTML = `<span style="color:var(--red)">${correct}/${stage.quiz.length} correct — fix the red answers ${Progress.unlockAll() ? "to pass this checkpoint" : "to unlock the next stage"}.</span>`;
      }
    };
    container.appendChild(q);
  }

  async function main() {
    window.App.renderTopbar("path");
    let id = qs("id");
    if (!STAGES.find(s => s.id === id)) id = (Progress.nextOpen() || STAGES[0]).id;
    const idx = STAGES.findIndex(s => s.id === id);
    const stage = STAGES[idx];
    const track = TRACKS[stage.track];
    document.title = `${stage.title} — Airflow Over a Wing`;
    renderNav(id);

    const main = document.getElementById("stage-main");
    main.style.setProperty("--track-color", track.color);
    const status = Progress.status(id);
    const prev = STAGES[idx - 1], next = STAGES[idx + 1];

    main.innerHTML = `<div class="stage-header">
        <div class="kicker">${esc(track.name)} · Stage ${idx + 1} of ${STAGES.length}</div>
        <h1>${esc(stage.title)}</h1>
        <p class="goal">${esc(stage.goal)}</p></div>`;

    if (status === "locked") {
      const firstOpen = Progress.nextOpen();
      main.insertAdjacentHTML("beforeend", `<div class="card locked-panel">
        <h2>🔒 This stage is still locked</h2>
        <p>Each stage builds on the one before it. Pass the checkpoint of <b>${esc(prev.title)}</b> first.</p>
        ${firstOpen ? `<p><a class="btn primary" href="stage.html?id=${firstOpen.id}">Go to your next open stage: ${esc(firstOpen.title)}</a></p>` : ""}
        <p class="small muted">Reviewing or teaching? Switch <b>Unlock all</b> ON in the top bar to open every stage.</p></div>`);
      return;
    }

    // Why now + builds on
    const bo = (stage.buildsOn || []).map(bid => STAGES.find(s => s.id === bid)).filter(Boolean);
    main.insertAdjacentHTML("beforeend", `<div class="builds-on"><b>Why this comes now:</b> ${esc(stage.why)}
      ${bo.length ? `<ul>${bo.map(s => `<li><a href="stage.html?id=${s.id}">${esc(s.title)}</a> — ${esc(s.aha)}</li>`).join("")}</ul>` : ""}</div>`);

    const content = document.createElement("div");
    main.appendChild(content);
    if (stage.source.notes) await renderNotes(content, stage.source.notes.deck, stage.source.notes.sections);
    if (stage.source.md) {
      const prefixes = stage.id === "l0" ? ["__preamble__", "Lecture Roadmap", ...stage.source.md] : stage.source.md;
      await renderLectureMd(content, prefixes);
    }
    if (stage.source.explorer) {
      const sec = document.createElement("section");
      sec.className = "section-block";
      sec.innerHTML = `<h2>Put it all together: the wing explorer</h2>
        <p>Every slider below drives the whole chain you have built — from geometry, through ideal and real physics, to the numerical precision of CFD. Watch α_L0 and C_m change with camber, the drag climb with thickness, and the lift curve break away from 2π(α − α_L0) at stall.</p>
        <div id="explorer"></div>
        <div class="aha-final"><h2>💡 The “aha”</h2>
          <p>A wing flies because it curves a river of air downward, sustained by a suction zone on top and higher pressure underneath — not equal transit time.</p>
          <p>Three knobs (M, P, XX) define the shape; the Kutta condition fixes Γ and C_l = 2π(α − α_L0); a millimetre-thin boundary layer decides drag (Cx) and stall; RANS CFD in FP64 measures it without cancellation.</p>
          <p><b>FP64 for truth, FP32 for search</b> — that's modern computational engineering.</p></div>`;
      content.appendChild(sec);
      window.WingExplorer.mount(sec.querySelector("#explorer"));
    }

    if (stage.note) content.insertAdjacentHTML("beforeend", `<div class="callout callout-note"><div class="callout-title">🔎 Check it yourself</div>${esc(stage.note)}</div>`);
    content.insertAdjacentHTML("beforeend", `<div class="callout callout-aha"><div class="callout-title">Key idea to carry forward</div>${esc(stage.aha)}</div>`);

    if (stage.slides) await renderSlides(content, stage.slides.deck, stage.slides.nums);

    if (stage.labs && stage.labs.length) {
      content.insertAdjacentHTML("beforeend", `<div class="try-box"><h3>🐍 Try it in Python (runs in your browser)</h3><ul>${stage.labs.map(l =>
        `<li><a href="lab.html?nb=${l.nb}&focus=${encodeURIComponent(l.focus)}" target="_blank" rel="noopener">${esc(l.label)}</a> <span class="small muted">(${LAB_NAMES[l.nb]})</span></li>`).join("")}</ul></div>`);
    }

    renderQuiz(content, stage, idx);

    content.insertAdjacentHTML("beforeend", `<div class="pager">
      ${prev ? `<a class="btn" href="stage.html?id=${prev.id}">← ${esc(prev.title)}</a>` : `<a class="btn" href="index.html">← Learning path</a>`}
      ${next ? `<a class="btn" href="stage.html?id=${next.id}">${esc(next.title)} →</a>` : `<a class="btn" href="index.html">Learning path →</a>`}</div>`);

    content.querySelectorAll(".doc-fig img").forEach(img => (img.onclick = () => lightbox([{ src: img.src, caption: img.closest("figure").querySelector("figcaption")?.textContent || "" }])));
    await runMermaid(content);
  }

  window.addEventListener("DOMContentLoaded", () => main().catch(e => {
    document.getElementById("stage-main").insertAdjacentHTML("beforeend", `<div class="callout callout-warn"><div class="callout-title">Could not load this stage</div>${esc(e.message)}</div>`);
    console.error(e);
  }));
})();
