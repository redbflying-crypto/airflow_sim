/*
 * Warm-up notebook for the maths & physics prerequisite stages.
 * Each exercise is taken from the course material:
 *   W1, W2, W4 — "3-Problem Readiness Check" in Math_Prerequisites_Lecture_Notes.docx (+ slide 4 of the maths deck)
 *   W3        — Layer 3 of the maths notes (integrals, cosine clustering) using aero_lab.analytical_cp_field
 *   W5        — "3-Question Physics Readiness Check" in Physics_Prerequisites_Lecture_Notes.docx (+ slide 3 notes)
 *   W6        — "Step 1: Generate any shape in Python" from Airflow Sim.txt
 */
window.WARMUPS = {
  source: "Readiness checks of the maths & physics lecture notes, Airflow Sim.txt and aero_lab.py",
  needsAeroLab: true,
  cells: [
    { type: "md", src: String.raw`# Warm-ups: Maths & Physics in Python

Short, runnable versions of the readiness checks at the end of the two prerequisite lectures, plus the first airfoil script from *Airflow Sim.txt*. Run the cells in order (**Shift + Enter** inside a cell, or the ▶ button). Everything runs in your browser with NumPy and Matplotlib.` },

    { type: "md", src: String.raw`## W1 — Radians & the OpenFOAM inlet vector
*Maths readiness problem 1.* Convert $\alpha = 8^\circ$ to radians and compute the inlet velocity vector for $U_\infty = 40$ m/s:
$\mathbf{U} = (U_\infty\cos\alpha,\ U_\infty\sin\alpha,\ 0)$. Then check the small-angle approximation $\sin\theta \approx \theta$ for the whole pre-stall range.` },
    { type: "code", src: String.raw`import numpy as np
import matplotlib.pyplot as plt

alpha_deg = 8.0
U_inf = 40.0
alpha = np.deg2rad(alpha_deg)                 # = alpha_deg * pi / 180
U = (U_inf * np.cos(alpha), U_inf * np.sin(alpha), 0.0)
print(f"alpha = {alpha_deg} deg = {alpha:.4f} rad")
print(f"OpenFOAM 0/U: uniform ({U[0]:.2f} {U[1]:.2f} {U[2]:.0f})")

# The lecture's 30 m/s, 5 deg case:
a5 = np.deg2rad(5.0)
print(f"30 m/s at 5 deg -> ({30*np.cos(a5):.3f} {30*np.sin(a5):.3f} 0)   (the lecture quotes 29.88, 2.61)")

# Small-angle approximation: sin(theta) vs theta (radians)
th_deg = np.linspace(0, 30, 301)
th = np.deg2rad(th_deg)
err = 100 * (th - np.sin(th)) / np.sin(np.maximum(th, 1e-12))
fig, ax = plt.subplots(figsize=(7, 3.4))
ax.plot(th_deg, th, label=r"$\theta$ (rad)")
ax.plot(th_deg, np.sin(th), "--", label=r"$\sin\theta$")
ax.axvspan(0, 15, color="#1e8449", alpha=0.08, label="pre-stall range (< 15°)")
ax.set_xlabel("angle (deg)"); ax.legend(); ax.set_title("Only in radians: sin θ ≈ θ")
plt.show()
print(f"Relative error of sin(theta) ~ theta at 15 deg: {err[150]:.2f} %")` },

    { type: "md", src: String.raw`## W2 — Camber smoothness at $\bar{x} = p$
*Maths readiness problem 2.* Plug $\bar{x} = p = 0.4$ into **both** branches of NACA 2412's camber line $y_c$ and its slope $dy_c/d\bar{x}$, and verify that height (0.02) and slope (0) match — no kink.` },
    { type: "code", src: String.raw`m, p = 0.02, 0.4     # NACA 2412

def yc_front(x):  return m / p**2 * (2*p*x - x**2)
def yc_back(x):   return m / (1 - p)**2 * ((1 - 2*p) + 2*p*x - x**2)
def dyc_front(x): return 2*m / p**2 * (p - x)
def dyc_back(x):  return 2*m / (1 - p)**2 * (p - x)

x = p
print(f"front branch: y_c = {yc_front(x):.6f}, slope = {dyc_front(x):.6f}")
print(f"back  branch: y_c = {yc_back(x):.6f}, slope = {dyc_back(x):.6f}")

xs = np.linspace(0, 1, 400)
yc = np.where(xs < p, yc_front(xs), yc_back(xs))
dyc = np.where(xs < p, dyc_front(xs), dyc_back(xs))
fig, ax = plt.subplots(figsize=(7, 3.2))
ax.plot(xs, yc * 100, label=r"$y_c$ (% chord)")
ax2 = ax.twinx(); ax2.plot(xs, dyc, color="#c0392b", ls="--", label=r"$dy_c/d\bar{x}$")
ax2.axhline(0, color="gray", lw=0.8); ax.axvline(p, color="gray", ls=":")
ax.set_xlabel(r"$\bar{x} = x/c$"); ax.set_title("NACA 2412 camber line and its slope (smooth at x = p)")
ax.legend(loc="upper left"); ax2.legend(loc="upper right"); ax2.grid(False)
plt.show()` },

    { type: "md", src: String.raw`## W3 — Lift as the area between $C_p$ curves & cosine spacing
*Maths Layer 3.* $C_l \approx \int_0^1 \left(C_{p,L} - C_{p,U}\right) d\bar{x}$ just adds up strips. We use the smooth NACA 2412 pressure model from **aero_lab.py** (the same one the graduate Exercise 3 integrates), plot it the way aerodynamicists do (suction upward), and integrate the gap. Then compare 21 uniform points with 21 cosine-spaced points $\bar{x} = \tfrac12(1-\cos\vartheta)$.` },
    { type: "code", src: String.raw`import aero_lab as al

x = np.linspace(0.0, 1.0, 801)
cp_u = al.analytical_cp_field(x, np.ones_like(x, dtype=bool))    # upper surface
cp_l = al.analytical_cp_field(x, np.zeros_like(x, dtype=bool))   # lower surface
Cl_area = np.trapezoid(cp_l - cp_u, x)
print(f"Area between the curves: C_l = integral (Cp_L - Cp_U) dx = {Cl_area:.3f}")

fig, (a1, a2) = plt.subplots(1, 2, figsize=(11, 3.6), constrained_layout=True)
a1.plot(x, cp_u, color="#1f5aa6", label="upper surface (suction)")
a1.plot(x, cp_l, color="#c93b2b", label="lower surface (pressure)")
a1.fill_between(x, cp_u, cp_l, color="#f5b041", alpha=0.25, label="gap = lift")
a1.invert_yaxis(); a1.set_xlabel("x/c"); a1.set_ylabel(r"$C_p$ (suction up)")
a1.set_title("The C_p gap IS the lift"); a1.legend(fontsize=8)

n = 21
x_uni = np.linspace(0, 1, n)
x_cos = 0.5 * (1 - np.cos(np.linspace(0, np.pi, n)))
a2.plot(x_uni, np.zeros(n) + 0.1, "s", color="gray", label="uniform")
a2.plot(x_cos, np.zeros(n) - 0.1, "o", color="#c0392b", label="cosine")
a2.set_ylim(-0.5, 0.5); a2.set_yticks([]); a2.set_xlabel("x/c")
a2.set_title("Same 21 points — cosine packs the nose & tail"); a2.legend()
plt.show()` },

    { type: "md", src: String.raw`## W4 — FP32 vs FP64: catastrophic cancellation
*Maths readiness problem 3* and the *Airflow Sim.txt* FP64 discussion: evaluate $(101325 + \Delta p) - 101325$ in float32 and float64 for small pressure differences $\Delta p$.` },
    { type: "code", src: String.raw`p_atm = 101325.0
print("(np.float32(101325.0) + np.float32(0.05)) - np.float32(101325.0) =",
      (np.float32(p_atm) + np.float32(0.05)) - np.float32(p_atm))
print("(101325.0 + 0.05) - 101325.0 in float64                     =",
      (np.float64(p_atm) + np.float64(0.05)) - np.float64(p_atm))
print()
print(f"{'dp (Pa)':>10s} | {'FP32 result':>14s} | {'FP32 rel. err':>13s} | {'FP64 rel. err':>13s}")
for dp in [500.0, 5.0, 1.3, 0.05, 0.003]:
    r32 = (np.float32(p_atm) + np.float32(dp)) - np.float32(p_atm)
    r64 = (np.float64(p_atm) + np.float64(dp)) - np.float64(p_atm)
    print(f"{dp:10.3f} | {float(r32):14.6f} | {abs(float(r32) - dp) / dp:13.2e} | {abs(float(r64) - dp) / dp:13.2e}")

print("\nSpacing between neighbouring numbers near 101,325 Pa:")
print("  float32:", np.spacing(np.float32(p_atm)), "Pa")
print("  float64:", np.spacing(np.float64(p_atm)), "Pa")` },

    { type: "md", src: String.raw`## W5 — Physics readiness numbers
*Physics readiness questions 1–2* and the slide-3 speaker note: how much air a wing handles, the dynamic pressure $q_\infty = \tfrac12\rho U_\infty^2$ and the Reynolds number $Re = U_\infty c/\nu$ of the NASA NACA 0012 benchmark.` },
    { type: "code", src: String.raw`rho, U_inf, c, nu = 1.225, 30.0, 0.50, 1.5e-5
p_atm = 101325.0

m_dot = rho * 1.0 * U_inf          # kg/s through a 1 m x 1 m swath
q_inf = 0.5 * rho * U_inf**2
Re = U_inf * c / nu

print(f"Mass flow through a 1 m x 1 m window at 30 m/s: {m_dot:.2f} kg/s")
print(f"Dynamic pressure q_inf = {q_inf:.2f} Pa  ({100*q_inf/p_atm:.2f} % of atmospheric)")
print(f"Reynolds number Re = {Re:,.0f}")

# Bernoulli energy trade (physics Layer 3): speeding up to 1.4 U_inf over the top
for V_ratio in [0.0, 1.0, 1.4]:
    Cp = 1 - V_ratio**2
    print(f"V = {V_ratio:.1f} U_inf -> Cp = {Cp:+.2f}, p - p_inf = {Cp*q_inf:+8.1f} Pa")` },

    { type: "md", src: String.raw`## W6 — Your first airfoil in 15 lines
From *Airflow Sim.txt* — "Step 1: Generate any shape in Python". This is the original quick function; it writes Selig-style **.dat** files you can download below the output. One line is added (marked <code># FIX</code>): as published, the snippet raises **ZeroDivisionError** for the symmetric NACA 0012 because Python evaluates <code>m/p**2</code> with $p = 0$ *before* <code>np.where</code> can pick a branch. Delete the FIX line and run it to see the error. The full NACA generator in the lab avoids the problem by masking (<code>if m > 0 and 0 < p < 1</code>). Also look at the file names: the third one comes out as **naca_248.dat**, because the quick f-string does not zero-pad the thickness — the notebook's exporter uses <code>{XX:02d}</code> to get naca_2408.dat.` },
    { type: "code", src: String.raw`import numpy as np

def naca4(m, p, t, n=200):
    # m=camber, p=pos, t=thickness - e.g. 0.02, 0.4, 0.12 for NACA 2412
    x = np.linspace(0, 1, n)
    yt = 5*t*(0.2969*np.sqrt(x) - 0.1260*x - 0.3516*x**2 + 0.2843*x**3 - 0.1036*x**4)
    if p == 0: p = 1e-9  # FIX: symmetric case (m = 0) would divide by zero below
    yc = np.where(x < p, m/p**2*(2*p*x - x**2), m/(1-p)**2*((1-2*p)+2*p*x - x**2))
    upper = yc + yt
    lower = yc - yt
    # Save for XFOIL / OpenFOAM
    coords = np.vstack([np.column_stack([x[::-1], upper[::-1]]),
                        np.column_stack([x[1:], lower[1:]])])
    np.savetxt(f"naca_{int(m*100)}{int(p*10)}{int(t*100)}.dat", coords)
    return coords

# Try these 3:
shapes = {
    "NACA 0012 - baseline": naca4(0.00, 0.0, 0.12),
    "NACA 2412 - more lift": naca4(0.02, 0.4, 0.12),
    "NACA 2408 - thinner, best for speed": naca4(0.02, 0.4, 0.08),
}

import matplotlib.pyplot as plt
fig, ax = plt.subplots(figsize=(9, 3))
for name, xy in shapes.items():
    ax.plot(xy[:, 0], xy[:, 1], label=name)
ax.set_aspect("equal"); ax.legend(fontsize=8); ax.set_title("Three wings from three knobs")
plt.show()` },
  ],
};
