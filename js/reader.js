/* Slides + notes reader: each *_Slides.pptx (rendered to PNG) beside its *_Lecture_Notes.docx, kept in sync by lecture time. */
(function () {
  "use strict";
  const { renderTopbar, fetchJSON, esc, qs, lightbox } = window.App;
  const DOCX = { math: "Math_Prerequisites_Lecture_Notes.docx", physics: "Physics_Prerequisites_Lecture_Notes.docx", aero: "Aerodynamic_Airflow_Simulation_Lecture_Notes.docx" };
  const PPTX = { math: "Math_Prerequisites_Slides.pptx", physics: "Physics_Prerequisites_Slides.pptx", aero: "Aerodynamic_Airflow_Simulation_Slides.pptx" };

  let deck = "aero", slides = [], notes = null, cur = 0;
  const $ = id => document.getElementById(id);

  /** id of the notes block that matches a slide: same start minute, or the header for title/roadmap slides */
  function sectionFor(slide) {
    if (slide.start === null || slide.start === undefined) return "notes-header";
    const sec = notes.sections.find(s => s.start === slide.start) ||
      notes.sections.filter(s => s.start <= slide.start).pop();
    return sec ? "sec-" + sec.id : "notes-header";
  }

  function show(i, fromNotes = false) {
    cur = Math.max(0, Math.min(slides.length - 1, i));
    const s = slides[cur];
    $("slide-img").src = s.img;
    $("slide-img").alt = `Slide ${s.n}: ${s.title}`;
    $("counter").textContent = `${s.n} / ${slides.length}`;
    $("slide-title").textContent = s.title;
    $("speaker-text").textContent = s.notes || "—";
    document.querySelectorAll("#thumbs button").forEach((b, k) => b.classList.toggle("active", k === cur));
    document.querySelector("#thumbs button.active")?.scrollIntoView({ block: "nearest" });
    const target = sectionFor(s);
    document.querySelectorAll(".notes-sec").forEach(el => el.classList.toggle("active", el.id === target));
    if ($("sync").checked && !fromNotes) {
      const el = $(target);
      if (el) $("notes").scrollTo({ top: el.offsetTop - 12, behavior: "smooth" });
    }
    const url = new URL(location.href);
    url.searchParams.set("deck", deck); url.searchParams.set("slide", s.n); url.searchParams.delete("sec");
    history.replaceState(null, "", url);
  }

  async function load(d, slideNo, secId) {
    deck = d;
    document.querySelectorAll(".deck-tab").forEach(b => b.classList.toggle("active", b.dataset.deck === d));
    const [sj, nj] = await Promise.all([fetchJSON(`content/slides/${d}.json`), fetchJSON(`content/notes/${d}.json`)]);
    slides = sj.slides; notes = nj;

    $("thumbs").innerHTML = "";
    slides.forEach((s, k) => {
      const b = document.createElement("button");
      b.title = `${s.n}. ${s.title}`;
      b.innerHTML = `<img loading="lazy" src="${s.img}" alt=""><span>${s.n}</span>`;
      b.onclick = () => show(k);
      $("thumbs").appendChild(b);
    });

    const pane = $("notes");
    pane.innerHTML = `<div class="small muted" style="margin-bottom:10px">Notes: <i>${esc(DOCX[d])}</i> · Slides: <i>${esc(PPTX[d])}</i></div>
      <div class="notes-sec doc" id="notes-header">${nj.header_html}</div>` +
      nj.sections.map(s => `<div class="notes-sec doc" id="sec-${s.id}" data-start="${s.start}">
        <h2 title="Show the first slide for this part">${esc(s.title)} <span class="time">${esc(s.time)} min</span></h2>${s.html}</div>`).join("");
    pane.scrollTop = 0;
    pane.querySelectorAll(".notes-sec > h2").forEach(h => (h.onclick = () => {
      const start = +h.parentElement.dataset.start;
      const k = slides.findIndex(s => s.start === start);
      if (k >= 0) show(k, true);
    }));
    pane.querySelectorAll(".doc-fig img").forEach(img => (img.onclick = () => lightbox([{ src: img.src, caption: img.closest("figure").querySelector("figcaption")?.textContent || "" }])));

    let k = 0;
    if (slideNo) k = Math.max(0, Math.min(slides.length - 1, slideNo - 1));
    else if (secId) {
      const sec = nj.sections.find(s => s.id === secId);
      const f = sec ? slides.findIndex(s => s.start === sec.start) : -1;
      if (f >= 0) k = f;
    }
    show(k);
    if (secId && !slideNo) setTimeout(() => { const el = $("sec-" + secId); if (el) pane.scrollTo({ top: el.offsetTop - 12 }); }, 50);
  }

  function main() {
    renderTopbar("reader");
    document.querySelectorAll(".deck-tab").forEach(b => (b.onclick = () => load(b.dataset.deck)));
    $("prev").onclick = () => show(cur - 1);
    $("next").onclick = () => show(cur + 1);
    $("zoom").onclick = () => lightbox(slides.map(s => ({ src: s.img, caption: `Slide ${s.n} — ${s.title}` })), cur);
    $("slide-img").onclick = () => $("zoom").click();
    $("speaker").onchange = e => ($("speaker-box").style.display = e.target.checked ? "" : "none");
    document.addEventListener("keydown", e => {
      if (document.querySelector(".lightbox.show")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { show(cur + 1); e.preventDefault(); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { show(cur - 1); e.preventDefault(); }
    });
    const d = ["math", "physics", "aero"].includes(qs("deck")) ? qs("deck") : "math";
    load(d, +qs("slide") || 0, qs("sec")).catch(err => {
      $("notes").innerHTML = `<div class="callout callout-warn"><div class="callout-title">Could not load this deck</div>${esc(err.message)}</div>`;
    });
  }
  window.addEventListener("DOMContentLoaded", main);
})();
