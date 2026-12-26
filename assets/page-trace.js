/* The line under the header is a trace of this page: it draws as you scroll, with one peak per section. */
(() => {
  "use strict";
  const host = document.getElementById("page-trace");
  if (!host) return;
  const NS = "http://www.w3.org/2000/svg", H = 20;
  const make = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const a in attrs) e.setAttribute(a, attrs[a]);
    parent.appendChild(e);
    return e;
  };
  const targets = [...document.querySelectorAll("[data-peak]")];
  let clip = null, dots = [], W = 0;

  const range = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const place = (el) => Math.min(0.985, Math.max(0.02, (el.getBoundingClientRect().top + scrollY - 120) / range()));

  function build() {
    W = host.clientWidth;
    host.textContent = "";
    const svg = make("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H }, host);
    const peaks = targets.map((t) => place(t) * W);
    let d = "";
    for (let x = 0; x <= W; x += 3) {
      let y = 14 + Math.sin(x * 0.9) * 0.7 + Math.sin(x * 0.37 + 2) * 0.7;
      for (const p of peaks) y -= 9.5 * Math.exp(-(((x - p) / 4.5) ** 2));
      d += (x ? "L" : "M") + x + " " + y.toFixed(1);
    }
    make("path", { d, fill: "none", stroke: "#465169", "stroke-width": 1.4 }, svg);
    clip = make("rect", { x: 0, y: 0, width: 0, height: H }, make("clipPath", { id: "seen" }, make("defs", {}, svg)));
    make("path", { d, fill: "none", stroke: "#ddb3a3", "stroke-width": 2, "clip-path": "url(#seen)" }, svg);
    dots = peaks.map((x) => [x, make("circle", { cx: x, cy: 4.6, r: 3.4, fill: "#ff5f47", opacity: 0 }, svg)]);
    update();
  }
  function update() {
    const x = Math.min(1, scrollY / range()) * W;
    clip.setAttribute("width", x);
    for (const [at, dot] of dots) dot.setAttribute("opacity", x >= at - 1 ? 1 : 0);
  }
  let queued = false;
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } }, { passive: true });
  new ResizeObserver(build).observe(document.body);
  build();
})();
