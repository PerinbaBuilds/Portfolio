/*
 * A small telemetry recorder. The signal is synthetic; the detection is not.
 * Three detectors are fitted to a clean run when the page loads, then score
 * whatever is on the chart:
 *
 *   Z-score           |residual| > 3 sigma
 *   Isolation Forest  100 trees, 128 samples each
 *   One-Class SVM     RBF kernel, nu = 0.02, solved with SMO
 *
 * An event is marked on the trace when at least two of them agree.
 */
(() => {
  "use strict";

  // ---------- numbers ----------
  const N = 240, DT = 0.5, SIGMA = 0.011, LIMIT = 0.065, TOP = 1.2;

  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // Nominal pressure curve: ignition, progressive burn, tail-off.
  const nominalAt = (t) =>
    (0.1 + 0.56 * smooth(2, 13, t) + 0.17 * Math.sin((Math.PI * Math.max(0, t - 13)) / 100)) *
      (1 - smooth(96, 114, t)) + 0.1 * smooth(96, 114, t);
  const NOMINAL = Array.from({ length: N }, (_, i) => nominalAt(i * DT));

  const noise = (seed, n) => { const r = rng(seed); return Array.from({ length: n }, () => gauss(r) * SIGMA); };
  // Each sample becomes two features: how far off nominal, and how fast that is changing.
  const features = (res) => res.map((v, i) => [v / SIGMA, i ? (v - res[i - 1]) / (SIGMA * Math.SQRT2) : 0]);

  // ---------- detectors ----------
  function fitForest(X, trees = 100, size = 128, seed = 42) {
    const r = rng(seed), depthCap = Math.ceil(Math.log2(size));
    const c = (n) => (n <= 1 ? 0 : 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n);
    const grow = (rows, d) => {
      if (d >= depthCap || rows.length <= 1) return { leaf: d + c(rows.length) };
      const f = r() < 0.5 ? 0 : 1;
      let lo = Infinity, hi = -Infinity;
      for (const x of rows) { if (x[f] < lo) lo = x[f]; if (x[f] > hi) hi = x[f]; }
      if (lo === hi) return { leaf: d + c(rows.length) };
      const cut = lo + r() * (hi - lo);
      return { f, cut, l: grow(rows.filter((x) => x[f] < cut), d + 1), r: grow(rows.filter((x) => x[f] >= cut), d + 1) };
    };
    const forest = Array.from({ length: trees }, () => {
      const pool = X.slice();
      for (let i = 0; i < size; i++) { const j = i + Math.floor(r() * (pool.length - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
      return grow(pool.slice(0, size), 0);
    });
    const score = (x) => {
      let sum = 0;
      for (let n of forest) { while (n.leaf === undefined) n = x[n.f] < n.cut ? n.l : n.r; sum += n.leaf; }
      return Math.pow(2, -sum / trees / c(size));
    };
    const train = X.map(score).sort((a, b) => a - b);
    const limit = train[Math.floor(train.length * 0.995)];
    return (x) => score(x) > limit;
  }

  function fitSVM(X, nu = 0.02, gamma = 0.5) {
    const n = X.length, C = 1 / (nu * n);
    const k = (a, b) => Math.exp(-gamma * ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2));
    const K = X.map((a) => X.map((b) => k(a, b)));
    const alpha = new Float64Array(n);
    let left = 1;
    for (let i = 0; i < n && left > 0; i++) { alpha[i] = Math.min(C, left); left -= alpha[i]; }
    const g = X.map((_, i) => { let s = 0; for (let j = 0; j < n; j++) s += alpha[j] * K[i][j]; return s; });
    for (let it = 0; it < 6000; it++) {
      let up = -1, dn = -1;
      for (let i = 0; i < n; i++) {
        if (alpha[i] < C - 1e-12 && (up < 0 || g[i] < g[up])) up = i;
        if (alpha[i] > 1e-12 && (dn < 0 || g[i] > g[dn])) dn = i;
      }
      if (up < 0 || dn < 0 || g[dn] - g[up] < 1e-5) break;
      const step = Math.min((g[dn] - g[up]) / (2 - 2 * K[up][dn]), C - alpha[up], alpha[dn]);
      alpha[up] += step; alpha[dn] -= step;
      for (let i = 0; i < n; i++) g[i] += step * (K[i][up] - K[i][dn]);
    }
    let rho = 0, m = 0;
    for (let i = 0; i < n; i++) if (alpha[i] > 1e-9 && alpha[i] < C - 1e-9) { rho += g[i]; m++; }
    rho = m ? rho / m : Math.min(...g);
    const sv = X.map((x, i) => [x, alpha[i]]).filter((p) => p[1] > 1e-9);
    return (x) => sv.reduce((s, [v, a]) => s + a * k(v, x), 0) < rho * 0.98;
  }

  const clean = features(noise(11, 480));
  const detectors = [
    { name: "Z-score", test: (x) => Math.abs(x[0]) > 3 },
    { name: "Isolation Forest", test: fitForest(clean) },
    { name: "One-Class SVM", test: fitSVM(clean) },
  ];

  function detect(y) {
    const X = features(y.map((v, i) => v - NOMINAL[i]));
    const flags = detectors.map((d) => X.map(d.test));
    const agree = X.map((_, i) => flags.reduce((s, f) => s + (f[i] ? 1 : 0), 0));
    const events = [];
    for (let i = 0; i < N; i++) {
      if (agree[i] < 2) continue;
      const last = events[events.length - 1];
      if (last && i - last.end <= 4) last.end = i; else events.push({ start: i, end: i });
    }
    for (const e of events) {
      e.peak = e.start;
      for (let i = e.start; i <= e.end; i++) if (Math.abs(X[i][0]) > Math.abs(X[e.peak][0])) e.peak = i;
      e.sigma = Math.abs(X[e.peak][0]);
      e.by = flags.filter((f) => f.slice(e.start, e.end + 1).some(Boolean)).length;
    }
    return { flags, agree, events };
  }

  // ---------- signal ----------
  const base = noise(29, N).map((v, i) => NOMINAL[i] + v);
  const clamp = (v) => Math.min(1.16, Math.max(0.0, v));
  const faults = {
    spike(y, at, size = 0.17) { [0.35, 1, 0.8, 0.3].forEach((k, j) => { y[at + j] = clamp(y[at + j] + size * k); }); },
    drift(y, at) { for (let i = 0; i < 46; i++) y[at + i] = clamp(y[at + i] - 0.085 * smooth(0, 34, i) * (1 - smooth(40, 46, i))); },
    stuck(y, at) { const v = y[at]; for (let i = 0; i < 40; i++) y[at + i] = v; },
  };
  const spots = { spike: [108, 60, 172], drift: [62, 122, 88], stuck: [34, 158, 176] };
  const used = { spike: 0, drift: 0, stuck: 0 };

  // Under Node the detectors are exported for experiments/fault-delay.js.
  if (typeof document === "undefined") {
    module.exports = { N, DT, NOMINAL, noise, detect, detectors, faults };
    return;
  }

  // The page opens with three runs that each hide one fault. The visitor guesses
  // first, then the detectors show their answer. After that the chart is free to edit.
  // Each set was checked with detect(): one event per round, and all three detectors catch only the brief dip or jump.
  const dip = "a brief dip", jump = "a brief jump", slow = "a slow drift", flat = "a frozen sensor, where the noise stops and the line goes flat";
  const games = [
    [{ fault: "spike", at: 128, len: 4, seed: 11, size: -0.11, name: dip }, { fault: "drift", at: 92, len: 46, seed: 31, name: slow }, { fault: "stuck", at: 146, len: 40, seed: 11, name: flat }],
    [{ fault: "stuck", at: 66, len: 40, seed: 41, name: flat }, { fault: "spike", at: 164, len: 4, seed: 41, size: 0.11, name: jump }, { fault: "drift", at: 64, len: 46, seed: 41, name: slow }],
    [{ fault: "drift", at: 120, len: 46, seed: 41, name: slow }, { fault: "spike", at: 84, len: 4, seed: 42, size: -0.11, name: dip }, { fault: "stuck", at: 120, len: 40, seed: 54, name: flat }],
  ];
  let game = 0, rounds = games[0];
  let mode = "guess", round = 0, guess = -1, score = 0, forestScore = 0;
  const load = () => {
    const q = rounds[round], run = noise(q.seed, N).map((v, i) => NOMINAL[i] + v);
    faults[q.fault](run, q.at, q.size);
    return run;
  };

  let y = load();
  let result = detect(y);

  // ---------- drawing ----------
  const host = document.getElementById("rec");
  const readout = document.getElementById("readout");
  if (!host) return;
  const NS = "http://www.w3.org/2000/svg";
  const make = (tag, attrs, parent, text) => {
    const e = document.createElementNS(NS, tag);
    for (const a in attrs) e.setAttribute(a, attrs[a]);
    if (text) e.textContent = text;
    parent.appendChild(e);
    return e;
  };
  let W = 0, H = 0, box = null, svg = null, live = null, guide = null, trace = null, marks = null, reveal = 1, moving = 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fade = (e, from, to, ms) => { if (e && !calm) e.animate({ opacity: [from, to] }, { duration: ms, easing: "ease-out", fill: "both" }); };
  const X = (i) => box.l + (i / (N - 1)) * (box.r - box.l);
  const Y = (v) => box.b - (v / TOP) * (box.b - box.t);
  const line = (vals, from = 0) => vals.map((v, i) => (i ? "L" : "M") + X(from + i).toFixed(1) + " " + Y(v).toFixed(1)).join("");

  function layout() {
    W = Math.max(300, Math.round(host.clientWidth));
    const small = W < 700;
    const plot = small ? 200 : 216, lane = small ? 40 : 26;
    box = { l: small ? 0 : 156, r: W, t: 12, b: 12 + plot, lane, small };
    H = box.b + 30 + lane * 3 + 2;
    host.textContent = "";
    svg = make("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", "aria-label": "Simulated pressure reading against its expected curve and safe limits. Marks underneath show what each detector noticed." }, host);
    const defs = make("defs", {}, svg);
    const cp = make("clipPath", { id: "sweep" }, defs);
    make("rect", { id: "sweep-r", x: 0, y: 0, width: W, height: H }, cp);

    const grid = make("g", { stroke: "#37435a", "stroke-width": 1 }, svg);
    for (let s = 0; s <= 120; s += small ? 10 : 5) { const x = box.l + (s / 119.5) * (box.r - box.l); if (x <= W) make("line", { x1: x, x2: x, y1: box.t, y2: box.b, opacity: s % 20 ? 0.55 : 1 }, grid); }
    for (let v = 0; v <= 1.13; v += 0.125) make("line", { x1: box.l, x2: box.r, y1: Y(v), y2: Y(v), opacity: Math.round(v * 8) % 4 ? 0.55 : 1 }, grid);
    for (let s = 0; s < 120; s += small ? 40 : 20) make("text", { x: box.l + (s / 119.5) * (box.r - box.l), y: box.b + 19, "text-anchor": s ? "middle" : "start" }, svg, s + " s");

    guide = make("g", { class: "guide" }, svg);
    make("path", { d: line(NOMINAL.map((v) => v + LIMIT)), fill: "none", stroke: "#ff5f47", "stroke-width": 1.2, "stroke-dasharray": "3 5" }, guide);
    make("path", { d: line(NOMINAL.map((v) => v - LIMIT)), fill: "none", stroke: "#ff5f47", "stroke-width": 1.2, "stroke-dasharray": "3 5" }, guide);
    make("path", { d: line(NOMINAL), fill: "none", stroke: "#8f9bb3", "stroke-width": 1.4, "stroke-dasharray": "9 6" }, guide);

    if (!small) {
      const key = [["Reading", "#ddb3a3", "", 2.4], ["Expected", "#8f9bb3", "9 6", 1.6], ["Safe limits", "#ff5f47", "3 5", 1.6]];
      key.forEach(([t, c, dash, w], i) => {
        const ky = box.t + 12 + i * 25;
        make("line", { x1: 0, x2: 28, y1: ky, y2: ky, stroke: c, "stroke-width": w, "stroke-dasharray": dash }, i ? guide : svg);
        make("text", { x: 38, y: ky + 5 }, i ? guide : svg, t);
      });
    }
    detectors.forEach((d, i) => {
      const top = box.b + 30 + i * lane;
      make("line", { x1: 0, x2: W, y1: top, y2: top, stroke: "#465169", "stroke-width": 1 }, svg);
      make("text", { x: 0, y: top + 18 }, svg, d.name);
    });
    live = make("g", { "clip-path": "url(#sweep)" }, svg);
    draw();
  }

  function draw() {
    if (!live) return;
    moving++;
    live.textContent = "";
    trace = make("path", { d: line(y), fill: "none", stroke: "#ddb3a3", "stroke-width": 2, "stroke-linejoin": "round" }, live);
    marks = make("g", {}, live);
    guide.style.opacity = mode === "guess" ? 0 : 1;
    const sweep = svg.querySelector("#sweep-r");
    sweep.setAttribute("width", reveal >= 1 ? W : box.l + (box.r - box.l) * reveal);
    if (mode === "guess") return;
    if (mode === "shown" && guess >= 0) {
      const gx = X(guess), right = gx < W - 60;
      make("line", { x1: gx, x2: gx, y1: box.t, y2: box.b, stroke: "#ffffff", "stroke-width": 1.6 }, marks);
      make("text", { class: "t-you", x: gx + (right ? 7 : -7), y: box.b - 9, "text-anchor": right ? "start" : "end" }, marks, "You");
    }
    for (const e of result.events) {
      const a = Math.max(0, e.start - 1), b = Math.min(N - 1, e.end + 1);
      make("path", { d: line(y.slice(a, b + 1), a), fill: "none", stroke: "#ff5f47", "stroke-width": 3.4, "stroke-linejoin": "round", "stroke-linecap": "round" }, marks);
    }
    let lastX = -99;
    for (const e of result.events) {
      const x = X(e.peak), py = Y(y[e.peak]), above = y[e.peak] >= NOMINAL[e.peak];
      make("circle", { cx: x, cy: py, r: 6, fill: "#1f2838", stroke: "#ff5f47", "stroke-width": 2.6 }, marks);
      if (x - lastX < 62) continue;
      lastX = x;
      const beside = x < W - 70;
      make("text", { class: "t-flag", x: x + (beside ? 13 : -13), y: Math.min(box.b - 6, Math.max(box.t + 14, above ? py : py + 10)), "text-anchor": beside ? "start" : "end" }, marks, e.sigma.toFixed(1) + " σ");
    }
    const step = (box.r - box.l) / (N - 1);
    result.flags.forEach((f, k) => {
      const top = box.b + 30 + k * box.lane + (box.small ? 24 : 6);
      f.forEach((on, i) => { if (on) make("rect", { x: X(i) - step / 2, y: top, width: Math.max(2, step - 0.6), height: box.small ? 11 : 14, fill: "#ff5f47" }, marks); });
    });
  }

  // the line bends from one reading to the next, then the detectors' marks fade in
  function morph(from) {
    if (calm || !trace) { draw(); speak(); return; }
    const id = ++moving, to = y.slice(), t0 = performance.now(), MS = 560;
    fade(marks, 1, 0, 160); fade(readout, 1, 0, 160);
    guide.style.opacity = mode === "guess" ? 0 : 1;
    const frame = (t) => {
      if (id !== moving) return;
      const p = Math.min(1, Math.max(0, (t - t0) / MS)), k = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      trace.setAttribute("d", line(to.map((v, i) => from[i] + (v - from[i]) * k)));
      if (p < 1) { requestAnimationFrame(frame); return; }
      draw(); fade(marks, 0, 1, 280); speak(); fade(readout, 0, 1, 280);
    };
    requestAnimationFrame(frame);
  }

  function speak() {
    if (mode === "guess") { readout.textContent = `Round ${round + 1} of ${rounds.length}. Click the line where it looks wrong.`; return; }
    if (mode === "shown") return;
    const ev = result.events;
    if (!ev.length) { readout.textContent = result.flags.some((f) => f.some(Boolean)) ? "All clear. A mark from one detector alone is not enough: two must agree to raise an alarm." : "All clear. Small wobbles like these are normal."; return; }
    const top = ev.reduce((a, b) => (b.sigma > a.sigma ? b : a));
    const grade = top.sigma > 3 ? "critical" : top.sigma > 2 ? "high" : "warning";
    const span = top.end > top.start ? `${(top.start * DT).toFixed(1)} to ${(top.end * DT).toFixed(1)} s` : `${(top.peak * DT).toFixed(1)} s`;
    readout.textContent = `${ev.length === 1 ? "Alarm raised. The reading goes wrong" : ev.length + " alarms raised. The biggest is"} at ${span}, ${top.sigma.toFixed(1)}σ away from expected (${grade}). ${top.by === 3 ? "All three" : "Two of the three"} detectors noticed.`;
  }
  let timer = 0;
  const update = () => { result = detect(y); draw(); clearTimeout(timer); timer = setTimeout(speak, 160); };

  // ---------- input ----------
  let last = null;
  const at = (ev) => {
    const b = svg.getBoundingClientRect(), k = W / b.width;
    const px = (ev.clientX - b.left) * k, py = (ev.clientY - b.top) * k;
    return { px, py, i: Math.round(((px - box.l) / (box.r - box.l)) * (N - 1)), v: clamp(((box.b - py) / (box.b - box.t)) * TOP) };
  };
  host.addEventListener("pointerdown", (ev) => {
    if (mode !== "free") return;
    const p = at(ev);
    if (p.i < 0 || p.i >= N || p.py > box.b + 4) return;
    reveal = 1; last = p;
    try { host.setPointerCapture(ev.pointerId); } catch (_) { /* pointer already gone */ }
    if (ev.pointerType === "mouse") { ev.preventDefault(); y[p.i] = p.v; update(); }
  });
  host.addEventListener("pointermove", (ev) => {
    if (!last) return;
    const p = at(ev);
    p.i = Math.min(N - 1, Math.max(0, p.i));
    const a = Math.min(last.i, p.i), b = Math.max(last.i, p.i);
    for (let i = a; i <= b; i++) y[i] = a === b ? p.v : last.v + ((i - last.i) / (p.i - last.i)) * (p.v - last.v);
    last = p;
    update();
  });
  const stop = () => { last = null; };
  host.addEventListener("pointerup", stop);
  host.addEventListener("pointercancel", stop);

  const intro = [document.getElementById("det").textContent, document.getElementById("det-sub").textContent];
  const again = document.getElementById("again");
  if (again) again.addEventListener("click", () => {
    rounds = games[++game % games.length];
    round = 0; guess = -1; score = 0; forestScore = 0;
    y = load(); result = detect(y);
    [document.getElementById("det").textContent, document.getElementById("det-sub").textContent] = intro;
    show("guess");
    [document.getElementById("det"), document.getElementById("det-sub"), document.getElementById("quiz")].forEach((e) => fade(e, 0, 1, 360));
    play();
  });
  document.querySelectorAll("[data-fault]").forEach((b) => b.addEventListener("click", () => {
    const f = b.dataset.fault, was = y.slice();
    reveal = 1; clearTimeout(timer);
    if (f === "reset") { y = base.slice(); used.spike = used.drift = used.stuck = 0; }
    else { faults[f](y, spots[f][used[f]++ % spots[f].length]); }
    result = detect(y); morph(was);
  }));

  // ---------- the three hidden faults ----------
  const el = (id) => document.getElementById(id);
  function show(next) {
    mode = next;
    el("quiz").hidden = mode === "free";
    el("free").hidden = mode !== "free";
    el("reveal").hidden = mode !== "guess";
    el("next-run").hidden = mode !== "shown" || round === rounds.length - 1;
    el("skip").textContent = round === rounds.length - 1 && mode === "shown" ? "Now try to break it" : "Skip the game";
    el("skip").classList.toggle("go", round === rounds.length - 1 && mode === "shown");
    host.classList.toggle("guessing", mode === "guess");
    if (mode === "free") {
      [el("det"), el("det-sub"), el("free")].forEach((e) => fade(e, 0, 1, 360));
      el("det").textContent = "Your turn: break the sensor";
      el("det-sub").textContent = "Drag the line, or press a button to fake a fault. A red mark means that detector noticed. I used these methods on launch telemetry at ISRO. This data is simulated.";
    }
  }
  function answer(i) {
    const q = rounds[round], hit = i >= q.at - 5 && i <= q.at + q.len + 5;
    guess = i;
    if (hit) score++;
    const inside = result.flags.map((f) => f.slice(q.at, q.at + q.len).filter(Boolean).length >= 2);
    if (inside[1]) forestScore++;
    const missed = detectors.filter((_, k) => !inside[k]).map((d) => d.name);
    const when = `${(q.at * DT).toFixed(0)} s`;
    let text = `${i < 0 ? "" : hit ? "Correct. " : "Missed. "}It was ${q.name}, starting at ${when}.`;
    text += missed.length ? ` ${missed.join(" and ")} missed it.` : " All three detectors caught it.";
    if (round === rounds.length - 1) text += ` Score: you ${score}/${rounds.length}, Isolation Forest ${forestScore}/${rounds.length}. The next section explains why.`;
    show("shown");
    readout.textContent = text;
    draw(); fade(marks, 0, 1, 320); fade(readout, 0, 1, 320);
  }
  host.addEventListener("click", (ev) => {
    if (mode !== "guess" || reveal < 1) return;
    const p = at(ev);
    if (p.i >= 0 && p.i < N && p.py <= box.b + 4) answer(p.i);
  });
  el("reveal").addEventListener("click", () => { reveal = 1; answer(-1); });
  el("next-run").addEventListener("click", () => { round++; guess = -1; y = load(); result = detect(y); show("guess"); play(); });
  el("skip").addEventListener("click", () => {
    const was = y.slice();
    reveal = 1; guess = -1; y = base.slice(); faults.spike(y, 142); result = detect(y);
    svg.querySelector("#sweep-r").setAttribute("width", W);
    show("free"); morph(was);
  });

  // ---------- start ----------
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function play() {
    speak();
    if (still) { reveal = 1; draw(); return; }
    let t0 = 0;
    reveal = 0;
    draw();
    const tick = (t) => {
      if (reveal >= 1) return;
      t0 = t0 || t;
      reveal = Math.min(1, (t - t0) / 1700);
      svg.querySelector("#sweep-r").setAttribute("width", reveal >= 1 ? W : box.l + (box.r - box.l) * reveal);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  show("guess");
  layout();
  play();
  let rs = 0;
  new ResizeObserver(() => { if (Math.round(host.clientWidth) !== W) { cancelAnimationFrame(rs); rs = requestAnimationFrame(layout); } }).observe(host);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
})();
