/*
 * Wing Explorer — a JavaScript port of the formulas in aero_lab.py / naca4_airfoil_generator.ipynb:
 *   naca4_geometry (FP64, cosine spacing, closed TE), thin_airfoil_analytical (closed-form Glauert),
 *   evaluate_airfoil_polar (reduced-order viscous model: stall + Hoerner drag),
 * plus the FP32-vs-FP64 cancellation check from the CFD layer (Math.fround = IEEE-754 single precision).
 */
(function () {
  "use strict";
  const PI = Math.PI, rad = d => d * PI / 180, deg = r => r * 180 / PI;

  function naca4Code(M, P, XX) {
    const pEff = M <= 0 ? 0 : Math.round(P);
    return `NACA ${Math.round(M)}${pEff}${String(Math.round(XX)).padStart(2, "0")}`;
  }

  function geometry(M, P, XX, n = 140, closedTE = true) {
    const m = M / 100, p = M > 0 ? P / 10 : 0, t = XX / 100, a4 = closedTE ? 0.1036 : 0.1015;
    const xu = [], yu = [], xl = [], yl = [], xc = [], yc = [];
    for (let i = 0; i < n; i++) {
      const x = 0.5 * (1 - Math.cos(PI * i / (n - 1)));
      const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x ** 3 - a4 * x ** 4);
      let c = 0, d = 0;
      if (m > 0 && p > 0 && p < 1) {
        if (x < p) { c = m / p ** 2 * (2 * p * x - x * x); d = 2 * m / p ** 2 * (p - x); }
        else { c = m / (1 - p) ** 2 * ((1 - 2 * p) + 2 * p * x - x * x); d = 2 * m / (1 - p) ** 2 * (p - x); }
      }
      const th = Math.atan(d);
      xu.push(x - yt * Math.sin(th)); yu.push(c + yt * Math.cos(th));
      xl.push(x + yt * Math.sin(th)); yl.push(c - yt * Math.cos(th));
      xc.push(x); yc.push(c);
    }
    return { name: naca4Code(M, P, XX), m, p, t, xu, yu, xl, yl, xc, yc, rLE: 1.1019 * t * t };
  }

  function glauertPrimitives(th, cp) {
    return [
      Math.sin(th) - cp * th,
      0.5 * th + 0.25 * Math.sin(2 * th) - cp * Math.sin(th),
      0.5 * Math.sin(th) + Math.sin(3 * th) / 6 - 0.5 * cp * Math.sin(2 * th),
    ];
  }

  function thinAirfoil(M, P, alphaDeg) {
    const m = M / 100, p = M > 0 ? P / 10 : 0, alpha = rad(alphaDeg);
    let a0 = alpha, a1 = 0, a2 = 0;
    if (m > 0 && p > 0 && p < 1) {
      const cp = 1 - 2 * p, thp = Math.acos(cp), cf = m / p ** 2, cb = m / (1 - p) ** 2;
      const f = glauertPrimitives(thp, cp), s = glauertPrimitives(0, cp), e = glauertPrimitives(PI, cp);
      const I = [0, 1, 2].map(k => cf * (f[k] - s[k]) + cb * (e[k] - f[k]));
      a0 = alpha - I[0] / PI; a1 = 2 / PI * I[1]; a2 = 2 / PI * I[2];
    }
    return { alphaL0: deg(alpha - (a0 + 0.5 * a1)), Cl: 2 * PI * (a0 + 0.5 * a1), Cm: -0.25 * PI * (a1 - a2) };
  }

  /** Port of aero_lab.evaluate_airfoil_polar (reduced-order viscous model). */
  function polar(M, P, XX, alphaDeg, re = 1e6) {
    const m = M / 100, p = M > 0 ? P / 10 : 0, t = XX / 100;
    const tat = thinAirfoil(M, P, alphaDeg);
    let aStall = 6.5 + 110 * t - 320 * t * t + 25 * m - 1.5 * Math.max(0, p - 0.4);
    aStall = Math.max(7.5, Math.min(17.5, aStall));
    const clSlope = 0.95 * 2 * PI * (1 + 0.77 * t);
    const clLin = clSlope * rad(alphaDeg - tat.alphaL0);
    const excess = alphaDeg - (aStall - 1.8);
    const fSep = 1 / (1 + Math.exp(Math.max(-30, Math.min(30, 0.95 * excess))));
    const clPost = 0.88 * Math.sin(2 * rad(Math.max(0, alphaDeg))) + 1.5 * m;
    const cz = fSep * clLin + (1 - fSep) * clPost;
    const cfT = 0.455 / Math.log10(re) ** 2.58, cfL = 1.328 / Math.sqrt(re);
    const xTr = Math.max(0.10, Math.min(0.55, 0.35 + 0.18 * (p - 0.3) - 0.6 * (t - 0.12)));
    const cfEff = xTr * cfL + (1 - xTr) * cfT;
    const ff = 1 + 2 * t + 60 * t ** 4;
    const cx0 = 2 * cfEff * ff;
    const clOpt = 15 * m, kB = 0.0042 + 0.015 * Math.max(0, 0.10 - t);
    const cx = cx0 + kB * (cz - clOpt) ** 2 + 0.28 * (1 - fSep) ** 1.7;
    return { Cz: cz, Cx: cx, aStall, CzCx: cz / Math.max(cx, 1e-9) };
  }

  /** Hoerner zero-lift profile drag as in naca4_airfoil_generator.ipynb (turbulent Cf). */
  function hoernerCx0(XX, re = 1e6) {
    const t = XX / 100;
    return 2 * (0.455 / Math.log10(re) ** 2.58) * (1 + 2 * t + 60 * t ** 4);
  }

  // ---------------------------------------------------------------- drawing
  function svgAirfoil(g, alphaDeg, opts = {}) {
    const W = opts.w || 560, H = opts.h || 240, sc = W * 0.7, ox = W * 0.17, oy = H * 0.52;
    const a = rad(alphaDeg);
    // rotate nose-up by alpha about the quarter chord (screen y is down)
    const tr = (x, y) => {
      const dx = x - 0.25, X = 0.25 + dx * Math.cos(a) + y * Math.sin(a), Y = -dx * Math.sin(a) + y * Math.cos(a);
      return [(ox + X * sc).toFixed(1), (oy - Y * sc).toFixed(1)];
    };
    const outline = [];
    for (let i = g.xu.length - 1; i >= 0; i--) outline.push(tr(g.xu[i], g.yu[i]).join(","));
    for (let i = 1; i < g.xl.length; i++) outline.push(tr(g.xl[i], g.yl[i]).join(","));
    const upper = g.xu.map((x, i) => tr(x, g.yu[i]).join(",")).join(" ");
    const lower = g.xl.map((x, i) => tr(x, g.yl[i]).join(",")).join(" ");
    const camber = g.xc.map((x, i) => tr(x, g.yc[i]).join(",")).join(" ");
    // simple freestream lines (decorative): horizontal flow arrows on the left
    let flow = "";
    for (let k = -2; k <= 2; k++) {
      const y = oy + k * H * 0.17;
      flow += `<line x1="8" y1="${y}" x2="${ox - 26}" y2="${y}" stroke="#94a3b8" stroke-width="1.4" marker-end="url(#arr)"/>`;
    }
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${g.name} at ${alphaDeg}°">
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#94a3b8"/></marker></defs>
      ${flow}
      <text x="10" y="${H - 10}" font-size="13" fill="#64748b">U∞ → (α = ${alphaDeg.toFixed(1)}°)</text>
      <polygon points="${outline.join(" ")}" fill="#dce8f7" stroke="none"/>
      <polyline points="${upper}" fill="none" stroke="#1f5aa6" stroke-width="2.4"/>
      <polyline points="${lower}" fill="none" stroke="#c93b2b" stroke-width="2.4"/>
      <polyline points="${camber}" fill="none" stroke="#1e8449" stroke-width="1.5" stroke-dasharray="5 4"/>
      <text x="${W - 10}" y="22" text-anchor="end" font-size="16" font-weight="700" fill="#0f2942">${g.name}</text>
    </svg>`;
  }

  function svgLiftCurve(M, P, XX, alphaNow) {
    const W = 420, H = 240, L = 44, R = 12, T = 14, B = 34;
    const aMin = -4, aMax = 20, cMin = -0.6, cMax = 2.2;
    const X = a => L + (a - aMin) / (aMax - aMin) * (W - L - R);
    const Y = c => T + (cMax - c) / (cMax - cMin) * (H - T - B);
    let ideal = "", real = "";
    for (let a = aMin; a <= aMax + 1e-9; a += 0.25) {
      const ci = thinAirfoil(M, P, a).Cl, cr = polar(M, P, XX, a).Cz;
      ideal += `${X(a).toFixed(1)},${Y(Math.min(cMax, ci)).toFixed(1)} `;
      real += `${X(a).toFixed(1)},${Y(cr).toFixed(1)} `;
    }
    const now = polar(M, P, XX, alphaNow);
    let grid = "";
    for (let a = 0; a <= aMax; a += 5) grid += `<line x1="${X(a)}" y1="${T}" x2="${X(a)}" y2="${H - B}" stroke="#eef2f7"/><text x="${X(a)}" y="${H - B + 16}" font-size="11" text-anchor="middle" fill="#64748b">${a}°</text>`;
    for (let c = 0; c <= 2; c += 0.5) grid += `<line x1="${L}" y1="${Y(c)}" x2="${W - R}" y2="${Y(c)}" stroke="#eef2f7"/><text x="${L - 6}" y="${Y(c) + 4}" font-size="11" text-anchor="end" fill="#64748b">${c.toFixed(1)}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Lift curve">
      ${grid}
      <line x1="${L}" y1="${Y(0)}" x2="${W - R}" y2="${Y(0)}" stroke="#94a3b8"/>
      <polyline points="${ideal}" fill="none" stroke="#1f6feb" stroke-width="2" stroke-dasharray="6 4"/>
      <polyline points="${real}" fill="none" stroke="#c0392b" stroke-width="2.4"/>
      <line x1="${X(now.aStall)}" y1="${T}" x2="${X(now.aStall)}" y2="${H - B}" stroke="#b45309" stroke-dasharray="3 3"/>
      <circle cx="${X(alphaNow)}" cy="${Y(now.Cz)}" r="5" fill="#0f2942"/>
      <text x="${L + 6}" y="${T + 12}" font-size="11.5" fill="#1f6feb">- - ideal: Cl = 2π(α − α_L0)</text>
      <text x="${L + 6}" y="${T + 27}" font-size="11.5" fill="#c0392b">—— real (viscous model, stall)</text>
      <text x="${X(now.aStall) + 4}" y="${H - B - 6}" font-size="11" fill="#b45309">stall ≈ ${now.aStall.toFixed(1)}°</text>
      <text x="${(L + W - R) / 2}" y="${H - 4}" font-size="11.5" text-anchor="middle" fill="#334155">angle of attack α</text>
    </svg>`;
  }

  function fp32Residual(dp) {
    const f = Math.fround;
    const p = f(101325);
    const r32 = f(f(p + f(dp)) - p);
    const r64 = (101325 + dp) - 101325;
    return { r32, r64, e32: Math.abs(r32 - dp), e64: Math.abs(r64 - dp) };
  }

  // ---------------------------------------------------------------- explorer widget
  function mount(el) {
    el.classList.add("card", "explorer");
    el.innerHTML = `
      <div>
        <div class="ctrls">
          <label><span>M — max camber: <b data-o="M">2</b>%</span><input type="range" data-i="M" min="0" max="6" step="1" value="2"></label>
          <label><span>P — camber position: <b data-o="P">4</b>0% chord</span><input type="range" data-i="P" min="1" max="9" step="1" value="4"></label>
          <label><span>XX — thickness: <b data-o="XX">12</b>%</span><input type="range" data-i="XX" min="6" max="24" step="1" value="12"></label>
          <label><span>α — angle of attack: <b data-o="A">5</b>°</span><input type="range" data-i="A" min="-4" max="18" step="0.5" value="5"></label>
        </div>
        <div data-svg="wing" style="margin-top:10px"></div>
        <div data-svg="lift" style="margin-top:10px"></div>
      </div>
      <div>
        <ol class="chain" data-chain></ol>
        <p class="small muted">Formulas: aero_lab.py (thin_airfoil_analytical, evaluate_airfoil_polar) and naca4_airfoil_generator.ipynb, at Re = 10⁶, U∞ = 30 m/s, ρ = 1.225 kg/m³.</p>
      </div>`;
    const get = k => +el.querySelector(`[data-i="${k}"]`).value;
    function update() {
      const M = get("M"), P = get("P"), XX = get("XX"), A = get("A");
      ["M", "P", "XX", "A"].forEach(k => (el.querySelector(`[data-o="${k}"]`).textContent = get(k)));
      const g = geometry(M, P, XX);
      const ta = thinAirfoil(M, P, A);
      const po = polar(M, P, XX, A);
      const q = 0.5 * 1.225 * 30 * 30;
      const dpLift = Math.abs(po.Cz) * q;
      const fp = fp32Residual(0.05);
      el.querySelector('[data-svg="wing"]').innerHTML = svgAirfoil(g, A);
      el.querySelector('[data-svg="lift"]').innerHTML = svgLiftCurve(M, P, XX, A);
      const stalled = A > po.aStall - 1.8;
      el.querySelector("[data-chain]").innerHTML = `
        <li><b>Physical intuition.</b> At α = ${A}° the wing turns the air ${po.Cz >= 0 ? "downward" : "upward"}; the suction on top is the centripetal pull that bends the streamlines.</li>
        <li><b>Geometry.</b> <b class="v">${g.name}</b>: camber ${M}% at ${M > 0 ? P * 10 : 0}% chord, thickness ${XX}% (max at 30% chord), leading-edge radius r_LE = <b class="v">${g.rLE.toFixed(4)}</b> c.</li>
        <li><b>Ideal physics (Kutta + thin airfoil).</b> α_L0 = <b class="v">${ta.alphaL0.toFixed(2)}°</b>, C_l = 2π(α − α_L0) = <b class="v">${ta.Cl.toFixed(3)}</b>, C_m,c/4 = <b class="v">${ta.Cm.toFixed(4)}</b>. Ideal drag: <b class="v">0</b> (d'Alembert).</li>
        <li><b>Real fluid.</b> Boundary-layer model: C_z = <b class="v">${po.Cz.toFixed(3)}</b>, C_x = <b class="v">${(po.Cx * 1e4).toFixed(1)}</b> counts (Hoerner C_x0 = ${(hoernerCx0(XX) * 1e4).toFixed(1)}), C_z/C_x = <b class="v">${po.CzCx.toFixed(1)}</b>, stall ≈ ${po.aStall.toFixed(1)}°. ${stalled ? "<b style='color:#c0392b'>Flow is separating — stall!</b>" : "Flow attached."}</li>
        <li><b>CFD precision.</b> Lift pressure ≈ C_z·q∞ = <b class="v">${dpLift.toFixed(0)} Pa</b> riding on 101,325 Pa — only ${(100 * dpLift / 101325).toFixed(2)}% of the stored number. Near 101,325 Pa neighbouring FP32 values are <b class="v">0.0078 Pa</b> apart, FP64 values <b class="v">1.5e-11 Pa</b>. Storing 101,325 + 0.05 in FP32 keeps <b class="v">${fp.r32.toFixed(6)}</b> Pa of the 0.05; summed over millions of cell faces this rounding noise swamps a few-Pa shape signal (graduate Ex. 3). FP64 for truth.</li>`;
    }
    el.querySelectorAll("input").forEach(i => i.addEventListener("input", update));
    update();
  }

  window.WingExplorer = { geometry, thinAirfoil, polar, hoernerCx0, svgAirfoil, svgLiftCurve, fp32Residual, mount };
})();
