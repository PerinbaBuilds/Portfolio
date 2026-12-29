/*
 * The interactive parts below the detector. Each one shows the real rule or
 * recorded output of the project it belongs to:
 *   delay   medians from experiments/fault-delay.js
 *   eval    two-proportion z-test and Wilson intervals, as in EvalPipe
 *   rag     the routing rule from rag/graph.py in Semantic RAG Search
 *   aml     plans and evidence recorded from AnomalEye on its synthetic dataset, offline planner
 *   trade   output of `tradewatch bench`; precision from `tradewatch evaluate`, with the forest off and on
 */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";
  const svg = (w, h, label) => {
    const e = document.createElementNS(NS, "svg");
    e.setAttribute("viewBox", `0 0 ${w} ${h}`); e.setAttribute("role", "img"); e.setAttribute("aria-label", label);
    e.add = (tag, attrs, text) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; e.appendChild(n); return n; };
    return e;
  };
  // fade elements out, change them, fade them back in; a newer change cancels an older one
  const fades = new WeakMap();
  const swap = (els, change, then) => {
    if (still) { change(); if (then) then(); return; }
    const id = {}; els.forEach((e) => fades.set(e, id));
    Promise.all(els.map((e) => e.animate({ opacity: [getComputedStyle(e).opacity, 0] }, { duration: 130, easing: "ease-in", fill: "forwards" }).finished)).then(() => {
      if (els.some((e) => fades.get(e) !== id)) return;
      change();
      els.forEach((e) => { e.getAnimations().forEach((a) => { if (!(a instanceof CSSTransition)) a.cancel(); }); e.animate({ opacity: [0, 1] }, { duration: 240, easing: "ease-out" }); });
      if (then) then();
    }, () => {});
  };
  // tabs: the underline slides to the pressed one; fn(value, clicked)
  const picker = (box, fn) => {
    const buttons = [...box.querySelectorAll("button")];
    const place = () => {
      const b = buttons.find((x) => x.getAttribute("aria-pressed") === "true");
      if (!b || !b.offsetWidth) return;
      box.style.setProperty("--x", b.offsetLeft + "px"); box.style.setProperty("--y", b.offsetTop + b.offsetHeight + "px"); box.style.setProperty("--w", b.offsetWidth);
      if (!box.classList.contains("placed")) { void box.offsetWidth; box.classList.add("placed"); }
    };
    const pick = (v, clicked = false) => { buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === v))); place(); fn(v, clicked); };
    buttons.forEach((b) => b.addEventListener("click", () => { if (b.getAttribute("aria-pressed") !== "true" || box.id === "rag-pick" || box.id === "delay-pick") pick(b.dataset.v, true); }));
    new ResizeObserver(place).observe(box); document.fonts.ready.then(place);
    return pick;
  };
  const once = (el, fn) => {
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: 0.45 });
    io.observe(el);
  };
  const onWidth = (el, fn) => { let w = 0; new ResizeObserver(() => { if (el.clientWidth && el.clientWidth !== w) { w = el.clientWidth; fn(); } }).observe(el); };
  // keeps the room an element needs for its longest text at this width, so nothing below it moves when the text changes
  const reserve = (el, texts, fill = (t) => { el.textContent = t; }, back) => {
    const fit = () => {
      if (!el.clientWidth) return;
      const kept = [...el.childNodes]; let tall = 0;
      el.style.minHeight = "0";
      texts.forEach((t) => { fill(t); tall = Math.max(tall, el.getBoundingClientRect().height); });
      if (back) back(); else el.replaceChildren(...kept);
      el.style.minHeight = Math.ceil(tall) + "px";
    };
    onWidth(el, fit); document.fonts.ready.then(fit);
  };

  // the header shows the initials until the big name has scrolled under it
  if ($("me")) new IntersectionObserver((e) => $("me").classList.toggle("named", !e[0].isIntersecting), { rootMargin: "-80px 0px 0px" }).observe(document.querySelector(".hello h1"));

  // ---------- coffee line in the introduction ----------
  // the cup pours and empties: pressing it again brings the first line back
  const mug = $("mug");
  const pour = (full, then) => {
    $("coffee").classList.toggle("poured", full);
    $("coffee").classList.toggle("drained", !full);
    if (mug) mug.setAttribute("aria-label", full ? "Empty the cup and go back" : "Pour a coffee");
    swap([$("coffee-text")], () => { $("coffee-ask").hidden = full; $("coffee-where").hidden = !full; }, then);
  };
  // a press that slips a few pixels would start dragging the link and lose the click
  document.querySelectorAll("a").forEach((a) => { a.draggable = false; });
  $("coffee-ask").addEventListener("click", (e) => { e.preventDefault(); pour(true, () => $("coffee-where").querySelector("a").focus({ preventScroll: true })); });
  // once emptied it stays empty until the pointer or focus leaves and comes back
  ["pointerleave", "focusout"].forEach((t) => $("coffee").addEventListener(t, () => $("coffee").classList.remove("drained")));
  if (mug) mug.addEventListener("click", () => pour(!$("coffee").classList.contains("poured")));

  // ---------- booking form: it writes the invite, the visitor sends it ----------
  const book = $("book"), form = $("book-form"), said = $("book-said");
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  // the calendar, the clock and the list of time zones share one card.
  // The visitor picks a time in any zone; a slot k counts half hours from midnight there. The invite always adds India time.
  const longDay = (v, o = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) => new Date(v + "T12:00").toLocaleDateString("en-GB", o);
  const clockText = (m) => `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, "0")} ${m < 720 ? "am" : "pm"}`;   // m counts minutes from midnight
  const INDIA = "Asia/Kolkata", OPEN = 540, CLOSE = 1230;                                              // first and last start, 9 am and 8:30 pm in India
  const own = ((z) => z === "Asia/Calcutta" ? INDIA : z || INDIA)(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const zones = [[INDIA, "India"], ["UTC", "UTC"], ["America/Los_Angeles", "Los Angeles"], ["America/Chicago", "Chicago"], ["America/New_York", "New York"], ["Europe/London", "London"], ["Europe/Paris", "Paris"],
    ["Asia/Dubai", "Dubai"], ["Asia/Singapore", "Singapore"], ["Asia/Tokyo", "Tokyo"], ["Australia/Sydney", "Sydney"]];
  const mineAt = zones.findIndex(([z]) => z === own);
  zones.unshift(mineAt < 0 ? [own, ({ Katmandu: "Kathmandu", Saigon: "Ho Chi Minh City", Rangoon: "Yangon", Kiev: "Kyiv" })[own.split("/").pop()] || own.split("/").pop().replace(/_/g, " ")] : zones.splice(mineAt, 1)[0]);
  let zone = zones[0][0], slot = 34, month = null, turn = null, dial = null;
  const zoneName = () => zones.find(([z]) => z === zone)[1];
  const clocks = {};
  // minutes ahead of UTC in zone z at the moment t
  const offset = (z, t) => {
    clocks[z] = clocks[z] || new Intl.DateTimeFormat("en-US", { timeZone: z, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" });
    const p = {}; clocks[z].formatToParts(t).forEach((x) => { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 6e4 - Math.floor(t / 6e4);
  };
  const moment = (date, m, z) => { const wall = Date.parse(date + "T00:00Z") + m * 6e4, near = wall - offset(z, wall) * 6e4; return wall - offset(z, near) * 6e4; };
  const seen = (t, z) => { const w = new Date(t + offset(z, t) * 6e4); return { date: w.toISOString().slice(0, 10), m: w.getUTCHours() * 60 + w.getUTCMinutes() }; };
  const anyDay = () => { if (form.elements.date.value) return form.elements.date.value; const d = new Date(); d.setDate(d.getDate() + 1); return iso(d); };
  const free = (k) => { const { m } = seen(moment(anyDay(), k * 30, zone), INDIA); return m >= OPEN && m <= CLOSE; };
  const fromUtc = (z) => { const o = offset(z, moment(anyDay(), 720, z)), a = Math.abs(o); return `UTC${o < 0 ? "\u2212" : "+"}${Math.floor(a / 60)}${a % 60 ? ":" + String(a % 60).padStart(2, "0") : ""}`; };
  // the chosen moment on another clock, with the weekday when it falls on a different day
  const elsewhere = (z, short) => { const t = seen(moment(anyDay(), slot * 30, zone), z), day = form.elements.date.value; return clockText(t.m) + (day && t.date !== day ? (short ? " " : " on ") + longDay(t.date, { weekday: short ? "short" : "long" }) : ""); };
  const note = () => {
    const out = !free(slot), there = zone !== INDIA ? elsewhere(INDIA, true) + " in India" : own !== INDIA ? elsewhere(own, true) + " for you" : "";
    $("when-note").textContent = out ? (zone !== INDIA ? `${there}, outside my 9 am to 9 pm` : "I\u2019m usually free 9 am to 9 pm") : there ? `That is ${there}` : "";
    $("when-note").classList.remove("bad"); $("when").classList.remove("bad");
  };
  const faces = { day: "cal", time: "clock", zone: "zones" };
  const showFace = (v, then) => {
    if (!$(faces[v]).hidden) { if (then) then(); return; }
    $("face-day").setAttribute("aria-pressed", String(v === "day")); $("face-time").setAttribute("aria-pressed", String(v !== "day"));
    swap([$("face")], () => { for (const f in faces) $(faces[f]).hidden = f !== v; }, then);
  };
  const ahead = (n) => { const t = new Date(); t.setDate(t.getDate() + 1); return (month.getFullYear() - t.getFullYear()) * 12 + month.getMonth() + n - t.getMonth(); };   // months from the first free day
  const drawMonth = () => {
    const first = new Date(); first.setDate(first.getDate() + 1); const from = iso(first), box = $("cal-days"), chosen = form.elements.date.value;
    const start = new Date(month.getFullYear(), month.getMonth(), 1 - (month.getDay() + 6) % 7);
    $("cal-title").textContent = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    $("cal-back").disabled = ahead(0) <= 0; $("cal-next").disabled = ahead(0) >= 5;
    box.textContent = "";
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), v = iso(d);
      if (d < month) { box.appendChild(document.createElement("span")); continue; }
      const b = document.createElement("button"); b.type = "button"; b.textContent = d.getDate(); b.dataset.v = v; b.disabled = v < from; b.tabIndex = -1; if (d.getMonth() !== month.getMonth()) b.className = "after";
      b.setAttribute("aria-label", longDay(v)); b.setAttribute("aria-pressed", String(v === chosen)); box.appendChild(b);
    }
    const stop = box.querySelector('[aria-pressed="true"]') || box.querySelector("button:not(:disabled)"); if (stop) stop.tabIndex = 0;
  };
  const toMonth = (n, focus) => {
    if (ahead(n) < 0 || ahead(n) > 5) return;
    month = new Date(month.getFullYear(), month.getMonth() + n, 1);
    swap([$("cal-days"), $("cal-title")], drawMonth, () => { const b = focus && $("cal-days").querySelector(`[data-v="${focus}"]`); if (b) b.focus(); });
  };
  const setDay = (v) => {
    form.elements.date.value = v; $("day-text").textContent = longDay(v, { weekday: "short", day: "numeric", month: "short" });
    $("cal-days").querySelectorAll("button").forEach((b) => { const on = b.dataset.v === v; b.setAttribute("aria-pressed", String(on)); b.tabIndex = on ? 0 : -1; });
    if (said.textContent) said.textContent = "";
    if (dial) setSlot(slot);
  };
  const setSlot = (k) => {
    slot = Math.max(0, Math.min(47, k));
    const pm = slot > 23, goal = (slot % 24) * 15, mins = +form.elements.mins.value;
    turn = turn === null ? goal : turn + ((goal - turn) % 360 + 540) % 360 - 180;                       // turn the short way round
    form.elements.time.value = `${String(slot >> 1).padStart(2, "0")}:${slot % 2 ? "30" : "00"}`;
    dial.hand.style.transform = `rotate(${turn}deg)`; dial.arc.style.strokeDasharray = `${mins / 2} 360`;
    dial.hand.classList.toggle("mid", slot % 2 > 0);
    dial.nums.forEach((n, i) => { const at = i * 2 + (pm ? 24 : 0); n.classList.toggle("on", at === slot); n.classList.toggle("off", !free(at) && !free(at + 1)); });
    $("am").setAttribute("aria-pressed", String(!pm)); $("pm").setAttribute("aria-pressed", String(pm));
    $("time-text").textContent = clockText(slot * 30); $("zone-text").textContent = "Time in " + zoneName();
    $("zone-name").textContent = zone === "UTC" ? "UTC, international" : `${zoneName()}, ${fromUtc(zone)}`;
    $("dial").setAttribute("aria-valuenow", slot); $("dial").setAttribute("aria-valuetext", `${clockText(slot * 30)} in ${zoneName()}, for ${mins} minutes`);
    note();
  };
  // changing the zone keeps the same moment in India and shows it on the new clock
  const setZone = (z) => {
    const india = seen(moment(anyDay(), slot * 30, zone), INDIA).m;
    zone = z;
    setSlot(Math.round(seen(moment(anyDay(), india, INDIA), z).m / 30) % 48);
  };
  const listZones = () => {
    $("zones").replaceChildren(...zones.map(([z, name], i) => {
      const b = document.createElement("button"), n = document.createElement("b"), o = document.createElement("span");
      b.type = "button"; b.setAttribute("aria-pressed", String(z === zone));
      n.textContent = name; o.textContent = (i ? "" : "your time, ") + (z === "UTC" ? "international" : fromUtc(z));
      b.append(n, o);
      b.addEventListener("click", () => showFace("time", () => { setZone(z); $("zone-open").focus({ preventScroll: true }); }));
      return b;
    }));
  };
  const openWhen = () => {
    if (!$("when")) return;
    if (!month) { month = new Date(); month.setDate(month.getDate() + 1); month = new Date(month.getFullYear(), month.getMonth(), 1); }
    if (turn === null) slot = Math.round(seen(moment(anyDay(), 1020, INDIA), zone).m / 30) % 48;           // starts at 5 pm in India
    drawMonth(); setSlot(slot);
  };
  if ($("when")) {
    const box = $("dial"), s = svg(240, 240, ""); s.removeAttribute("role"); s.removeAttribute("aria-label"); s.setAttribute("aria-hidden", "true");
    s.add("circle", { cx: 120, cy: 120, r: 118, class: "plate" });
    for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12, r = i % 2 ? 108 : 105; s.add("line", { x1: 120 + 112 * Math.sin(a), y1: 120 - 112 * Math.cos(a), x2: 120 + r * Math.sin(a), y2: 120 - r * Math.cos(a), class: "tick" }); }
    const hand = s.add("g", { class: "hand" }), put = (tag, attrs) => { const n = s.add(tag, attrs); hand.appendChild(n); return n; };
    const arc = put("circle", { cx: 120, cy: 120, r: 112, pathLength: 360, class: "slot", transform: "rotate(-90 120 120)" });
    put("line", { x1: 120, y1: 120, x2: 120, y2: 40, class: "arm" }); put("circle", { cx: 120, cy: 36, r: 19, class: "knob" });
    const nums = [...Array(12)].map((_, i) => s.add("text", { x: 120 + 84 * Math.sin(i * Math.PI / 6), y: 126.5 - 84 * Math.cos(i * Math.PI / 6), "text-anchor": "middle" }, i || 12));
    s.add("circle", { cx: 120, cy: 120, r: 4, class: "knob" });
    box.appendChild(s); dial = { hand, arc, nums };
    const read = (e) => { const r = box.getBoundingClientRect(), a = Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180 / Math.PI; return Math.round((a + 360) / 15) % 24 + (slot > 23 ? 24 : 0); };
    box.addEventListener("pointerdown", (e) => { if (e.button) return; box.setPointerCapture(e.pointerId); setSlot(read(e)); });
    box.addEventListener("pointermove", (e) => { if (box.hasPointerCapture(e.pointerId)) { box.classList.add("held"); const k = read(e); if (k !== slot) setSlot(k); } });
    ["pointerup", "pointercancel"].forEach((t) => box.addEventListener(t, () => box.classList.remove("held")));
    box.addEventListener("keydown", (e) => {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 2, PageDown: -2, Home: -48, End: 48 }[e.key];
      if (step) { e.preventDefault(); setSlot(slot + step); }
    });
    form.querySelectorAll('[name="mins"]').forEach((r) => r.addEventListener("change", () => setSlot(slot)));
    $("am").addEventListener("click", () => setSlot(slot % 24)); $("pm").addEventListener("click", () => setSlot(slot % 24 + 24));
    $("zone-open").addEventListener("click", () => { listZones(); showFace("zone", () => { const b = $("zones").querySelector('[aria-pressed="true"]'); b.focus({ preventScroll: true }); $("zones").scrollTop = b.offsetTop - $("zones").offsetTop - 80; }); });
    $("face-day").addEventListener("click", () => showFace("day")); $("face-time").addEventListener("click", () => showFace("time"));
    $("cal-back").addEventListener("click", () => toMonth(-1)); $("cal-next").addEventListener("click", () => toMonth(1));
    $("cal-days").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { setDay(b.dataset.v); showFace("time", () => box.focus({ preventScroll: true })); } });
    $("cal-days").addEventListener("keydown", (e) => {
      const b = e.target.closest("button"), step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key]; if (!b || !step) return;
      e.preventDefault(); const d = new Date(b.dataset.v + "T12:00"); d.setDate(d.getDate() + step); const v = iso(d), to = $("cal-days").querySelector(`[data-v="${v}"]`);
      if (to) { if (!to.disabled) { b.tabIndex = -1; to.tabIndex = 0; to.focus(); } } else if (!$(step > 0 ? "cal-next" : "cal-back").disabled) toMonth(step > 0 ? 1 : -1, v);
    });
  }
  $("coffee-where").querySelectorAll("a").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    openWhen();
    form.elements.place.value = a.dataset.place; said.textContent = ""; flag("name", ""); flag("topic", "");
    book.showModal(); form.elements.name.focus();
  }));
  $("book-close").addEventListener("click", () => book.close());
  book.addEventListener("click", (e) => { if (e.target === book) book.close(); });
  // our own notes in place of the browser's "Please fill in this field"
  const flag = (k, text) => { $("err-" + k).textContent = text; form.elements[k].setAttribute("aria-invalid", String(!!text)); };
  ["name", "topic"].forEach((k) => form.elements[k].addEventListener("input", () => { if (form.elements[k].value.trim()) flag(k, ""); }));
  const tell = (text) => { said.textContent = text; said.scrollIntoView({ block: "nearest" }); };
  const invite = () => {
    const f = form.elements, name = f.name.value.trim(), org = f.org.value.trim();
    const at = `${longDay(f.date.value)} at ${clockText(slot * 30)} ${zone === "UTC" ? "UTC" : zoneName() + " time"}`;
    const india = zone === INDIA ? (own === INDIA ? "" : ` That is ${elsewhere(own)} for me.`) : ` That is ${elsewhere(INDIA)} in India.`;
    return {
      to: "perinbaathiban@gmail.com",
      subject: `Coffee ${f.place.value} with ${name}`,
      body: `Hi Perinba,\n\nI found your portfolio and would like to have a coffee with you ${f.place.value}.\n\nWhat I'd like to talk about:\n${f.topic.value.trim()}\n\nWould ${at} work for you, for ${f.mins.value === "60" ? "an hour" : f.mins.value + " minutes"}?${india}\n\nThanks,\n${name}${org ? "\n" + org : ""}`,
    };
  };
  const send = {
    gmail: (m) => ["https://mail.google.com/mail/?view=cm&fs=1&" + new URLSearchParams({ to: m.to, su: m.subject, body: m.body }), "Your invite is open in Gmail. Press Send there to book it."],
    outlook: (m) => [`https://outlook.office.com/mail/deeplink/compose?to=${m.to}&subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`, "Your invite is open in Outlook. Press Send there to book it."],
  };
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = form.elements, gaps = [["name", "Please add your name"], ["topic", "Please add a line or two"]].filter(([k, text]) => {
      const empty = !f[k].value.trim(); flag(k, empty ? text : ""); return empty;
    });
    const noDay = !f.date.value;
    if (noDay) { showFace("day"); $("when-note").textContent = "Please pick a day"; $("when-note").classList.add("bad"); $("when").classList.add("bad"); }
    if (gaps.length || noDay) {
      said.textContent = "";
      const first = gaps.length && (gaps[0][0] === "name" || !noDay) ? f[gaps[0][0]] : $("when");
      if (first.focus && first !== $("when")) first.focus(); first.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
      return;
    }
    const how = e.submitter ? e.submitter.value : "gmail", m = invite();
    if (how === "copy") {
      navigator.clipboard.writeText(`To: ${m.to}\nSubject: ${m.subject}\n\n${m.body}`).then(() => { tell(`Message copied. Paste it into any email and send it to ${m.to}.`); }, () => { tell(`Copying was blocked. Please write to ${m.to}.`); });
      return;
    }
    const [url, text] = send[how](m);
    window.open(url, "_blank", "noopener");
    tell(text);
  });

  // ---------- detection delay ----------
  const delays = {
    spike: { t: [0, 0, 0], why: "A sudden spike is easy. All three notice it straight away." },
    drift: { t: [7, null, 5.5], miss: 91, why: "Isolation Forest only knows the range it was trained on, so a slow drift past that range still looks normal to it." },
    stuck: { t: [6.5, null, 4], miss: 100, why: "The same blind spot, now every time. One-Class SVM is the quickest but raises the most false alarms, so two must agree." },
  };
  const lanes = [...document.querySelectorAll("#race .lane:not(.vote)")];
  let raceId = 0;
  const pickDelay = picker($("delay-pick"), (v, clicked) => {
    raceId++;
    if (clicked) swap([$("delay-why"), ...lanes.map((l) => l.querySelector(".track"))], () => race(v)); else race(v);
  });
  function race(v) {
    const d = delays[v], id = ++raceId, SPAN = 20;
    $("delay-why").textContent = d.why;
    lanes.forEach((l, i) => {
      l.classList.toggle("miss", d.t[i] === null);
      l.querySelector(".track").classList.remove("done");
      l.querySelector("em").textContent = d.t[i] === null ? `missed in ${d.miss}% of runs` : d.t[i] ? `${d.t[i].toFixed(1)} s` : "instantly";
    });
    const paint = (now) => lanes.forEach((l, i) => {
      const end = d.t[i] === null ? SPAN : Math.max(0.25, d.t[i]), at = Math.min(now, end), bar = l.querySelector("i"), em = l.querySelector("em");
      bar.style.width = (100 * at) / SPAN + "%";
      if (now >= end) { em.style.left = d.t[i] === null ? "0" : (100 * end) / SPAN + "%"; l.querySelector(".track").classList.add("done"); }
    });
    if (still) { paint(SPAN); return; }
    let t0 = 0;
    const tick = (t) => {
      if (id !== raceId) return;
      t0 = t0 || t;
      const now = ((t - t0) / 1400) * SPAN;
      paint(Math.min(SPAN, now));
      if (now < SPAN) requestAnimationFrame(tick);
    };
    paint(0);
    requestAnimationFrame(tick);
  }
  once($("race"), () => pickDelay("drift"));
  reserve($("delay-why"), Object.values(delays).map((d) => d.why));

  // ---------- EvalPipe ----------
  const erfc = (x) => {
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  };
  const zTest = (sa, sb, n) => {
    const pool = (sa + sb) / (2 * n), se = Math.sqrt(pool * (1 - pool) * (2 / n));
    return se === 0 ? 1 : erfc(Math.abs(sb - sa) / n / se / Math.SQRT2);
  };
  const wilson = (s, n, z = 1.959964) => {
    const p = s / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, m = (z / d) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
    return [Math.max(0, c - m), Math.min(1, c + m)];
  };
  const needed = (a, b) => {
    const p = (a + b) / 2, za = 1.959964, zb = 0.841621;
    return Math.ceil(((za * Math.sqrt(2 * p * (1 - p)) + zb * Math.sqrt(a * (1 - a) + b * (1 - b))) / (b - a)) ** 2);
  };
  // The slider is logarithmic: 40 to 4,000 questions.
  const sizeAt = (v) => { const n = 40 * Math.pow(100, v / 100); return n < 200 ? Math.round(n / 10) * 10 : n < 1000 ? Math.round(n / 50) * 50 : Math.round(n / 100) * 100; };
  function evaluate() {
    const n = sizeAt(+$("r-n").value), sa = Math.round((+$("r-a").value / 100) * n), sb = Math.round((+$("r-b").value / 100) * n);
    const a = sa / n, b = sb / n, p = zTest(sa, sb, n), pct = (x) => (100 * x).toFixed(1) + "%";
    $("o-a").textContent = pct(a); $("o-b").textContent = pct(b); $("o-n").textContent = n.toLocaleString("en");
    const yes = p < 0.05;
    $("verdict").classList.toggle("yes", yes);
    $("verdict").children[0].textContent = yes ? (b > a ? "Really better." : "Really worse.") : "Could just be luck.";
    $("verdict").children[1].textContent = `(p ${p < 0.001 ? "< 0.001" : "= " + p.toFixed(3)})`;
    const need = sa === sb ? 0 : needed(a, b);
    $("eval-note").textContent = sa === sb ? "Both models scored the same." : yes
      ? `The gap is ${(100 * Math.abs(b - a)).toFixed(1)} points. With this many questions, that is unlikely to be chance.`
      : `Ask each model ${need.toLocaleString("en")} questions to have an 80% chance of proving a gap this size.`;
    const box = $("ci"), W = box.clientWidth, L = 82, X = (v) => L + v * (W - L - 8), s = svg(W, 150, `95 percent intervals for both models, ${n} questions each`);
    const ia = wilson(sa, n), ib = wilson(sb, n), lo = Math.max(ia[0], ib[0]), hi = Math.min(ia[1], ib[1]);
    if (hi > lo) s.add("rect", { x: X(lo), y: 6, width: X(hi) - X(lo), height: 112, fill: "#f3e6df" });
    for (let v = 0; v <= 100; v += 25) { s.add("line", { x1: X(v / 100), x2: X(v / 100), y1: 6, y2: 118, stroke: "#ddd3cd" }); if (W > 330 || v % 50 === 0) s.add("text", { x: X(v / 100), y: 139, "text-anchor": v === 100 ? "end" : "middle", fill: "#5b6170" }, v + "%"); }
    [["Current", a, ia, 36, "#8b90a0"], ["New", b, ib, 88, "#171e2b"]].forEach(([name, v, [l, h], y, c]) => {
      s.add("text", { x: 0, y: y + 5, fill: "#171e2b" }, name);
      s.add("path", { d: `M${X(l)} ${y}H${X(h)}M${X(l)} ${y - 9}V${y + 9}M${X(h)} ${y - 9}V${y + 9}`, stroke: c, "stroke-width": 2, fill: "none" });
      s.add("circle", { cx: X(v), cy: y, r: 6, fill: c });
    });
    box.replaceChildren(s);
  }
  ["r-a", "r-b", "r-n"].forEach((id) => $(id).addEventListener("input", evaluate));
  onWidth($("ci"), evaluate);
  reserve($("eval-note"), ["The gap is 90.0 points. With this many questions, that is unlikely to be chance.", "Ask each model 60,000,000 questions to have an 80% chance of proving a gap this size."]);

  // ---------- Semantic RAG Search ----------
  const docs = [...document.querySelectorAll("#docs i")], nodes = Object.fromEntries([...document.querySelectorAll("#graph span")].map((n) => [n.dataset.n, n]));
  const attempt = (k, pass) => [
    { on: "query", say: k === 1 ? "query: attempt 1, unchanged" : "query: attempt 2, rewritten by the LLM" },
    { on: "retrieve", seen: true, say: "retrieve: top 8 by similarity" },
    { on: "grade", pass, say: `grade: ${pass.length || "none"} relevant` },
  ];
  const scenarios = {
    good: [...attempt(1, [0, 1, 3, 6]), { on: "generate", keep: true, say: "generate: answer from 4 posts, with sources" }],
    retry: [...attempt(1, []), { on: "", loop: true, keep: true, say: "route: nothing passed, 1 of 2 attempts used" }, ...attempt(2, [0, 2, 5]), { on: "generate", keep: true, say: "generate: answer from 3 posts, with sources" }],
    none: [...attempt(1, []), { on: "", loop: true, keep: true, say: "route: nothing passed, 1 of 2 attempts used" }, ...attempt(2, []), { on: "generate", keep: true, say: "generate: no answer. Asks for other keywords" }],
  };
  let ragTimer = 0;
  const pickRag = picker($("rag-pick"), (v, clicked) => {
    clearTimeout(ragTimer);
    const steps = scenarios[v], log = $("rag-log");
    let i = 0;
    const step = () => {
      const s = steps[i++];
      for (const n in nodes) nodes[n].classList.toggle("on", n === s.on);
      $("loop").classList.toggle("on", !!s.loop);
      if (!s.keep) docs.forEach((d, k) => { d.classList.toggle("seen", !!s.seen || !!s.pass); d.classList.toggle("pass", !!s.pass && s.pass.includes(k)); });
      const li = document.createElement("li"); li.textContent = s.say; log.appendChild(li);
      if (!still) li.animate({ opacity: [0, 1] }, { duration: 240 });
      if (log.children.length > 6) log.firstChild.remove();
      if (i < steps.length) { if (still) step(); else ragTimer = setTimeout(step, 720); }
    };
    if (clicked) swap([log], () => log.replaceChildren(), step); else { log.replaceChildren(); step(); }
  });
  reserve($("rag-log"), Object.values(scenarios).flatMap((steps) => steps.map((_, i) => steps.slice(Math.max(0, i - 5), i + 1))), (steps) => {
    $("rag-log").replaceChildren(...steps.map((s) => { const li = document.createElement("li"); li.textContent = s.say; return li; }));
  });
  $("rag").addEventListener("toggle", () => { if ($("rag").open) pickRag("retry"); });

  // ---------- LeadSure ----------
  const stages = [...document.querySelectorAll("#chain > div")].map((d) => ({ name: d.querySelector("b").textContent, b: [...d.querySelectorAll("button")], down: [false, false] }));
  const liveOf = (down) => down[0] ? (down[1] ? -1 : 1) : 0;
  const outcome = (downs) => {
    const swapped = [], dead = [];
    stages.forEach((s, i) => {
      const live = liveOf(downs[i]);
      if (live === 1) swapped.push(`${s.name} moves to ${s.b[1].textContent}`);
      if (live < 0) dead.push(s.name);
    });
    return dead.length ? `${dead.join(" and ")}: both options are down, so the agent cannot continue the call.`
      : swapped.length ? `${swapped.join(". ")}. The call continues.` : "All primaries up. The call runs normally.";
  };
  function chain() {
    stages.forEach((s) => s.b.forEach((b, k) => { b.classList.toggle("down", s.down[k]); b.classList.toggle("live", k === liveOf(s.down)); b.setAttribute("aria-pressed", String(s.down[k])); }));
    $("chain-note").textContent = outcome(stages.map((s) => s.down));
  }
  stages.forEach((s) => s.b.forEach((b, k) => b.addEventListener("click", () => { s.down[k] = !s.down[k]; chain(); })));
  chain();
  reserve($("chain-note"), [...Array(64)].map((_, n) => outcome([0, 1, 2].map((i) => [!!(n >> (2 * i) & 1), !!(n >> (2 * i + 1) & 1)]))));

  // ---------- AnomalEye ----------
  const cases = {
    cash: {
      plan: [["intent", "find_pattern"], ["filters", "30 March to 29 April"], ["typologies", "structuring"], ["scope", "9,924 transactions"]],
      note: "3 customers flagged. Customer 1794 made 9 cash deposits, $85,769 in total, each just under the $10,000 reporting line.",
      draw(s, W) {
        const d = [[0.33, 9631.56], [0.58, 9614.39], [1.42, 9715.8], [6.42, 9211.33], [7.5, 9683.9], [9.33, 9326.63], [9.71, 9334.72], [17.42, 9672.47], [19.54, 9578.14]];
        const X = (v) => 66 + (v / 21) * (W - 84), Y = (v) => 150 - ((v - 9000) / 1150) * 130;
        s.add("line", { x1: 66, x2: W, y1: Y(10000), y2: Y(10000), stroke: "#b9301c", "stroke-width": 2, "stroke-dasharray": "6 5" });
        s.add("text", { x: 0, y: Y(10000) + 5, fill: "#b9301c" }, "$10,000"); s.add("text", { x: 0, y: Y(9000) + 4, fill: "#5b6170" }, "$9,000");
        s.add("line", { x1: 66, x2: W, y1: Y(9000), y2: Y(9000), stroke: "#d3c7c1" });
        d.forEach(([x, v]) => { s.add("line", { x1: X(x), x2: X(x), y1: Y(9000), y2: Y(v), stroke: "#171e2b", "stroke-width": 2 }); s.add("circle", { cx: X(x), cy: Y(v), r: 6, fill: "#171e2b" }); });
        s.add("text", { x: 66, y: 174, fill: "#5b6170" }, "1 April"); s.add("text", { x: W, y: 174, "text-anchor": "end", fill: "#5b6170" }, "21 April");
      },
    },
    drain: {
      plan: [["intent", "single_entity"], ["customer", "1528"], ["tools", "features, typologies, classify"], ["scope", "47 transactions"]],
      note: "Flagged for review. A credit of $111,024 was 94% drained within 72 hours. It also shows 8 structured cash deposits.",
      draw(s, W) {
        const out = [[6, 15789.84], [17, 15789.84], [23, 15789.84], [34, 15789.84], [39, 15789.84], [45, 15789.84], [62.7, 369.44], [67, 9392.42]];
        const X = (h) => 66 + ((h + 6) / 80) * (W - 74), Y = (v) => 150 - (v / 118000) * 136;
        let v = 111024.41, p = `M${X(-6)} ${Y(0)}H${X(0)}V${Y(v)}`;
        out.forEach(([h, a]) => { p += `H${X(h)}`; v -= a; p += `V${Y(v)}`; });
        p += `H${X(74)}`;
        s.add("path", { d: p + `V${Y(0)}Z`, fill: "#f0ddd5" }); s.add("path", { d: p, fill: "none", stroke: "#171e2b", "stroke-width": 1.5 });
        s.add("text", { x: 0, y: Y(111024) + 6, fill: "#171e2b" }, "$111k"); s.add("text", { x: 0, y: Y(0), fill: "#5b6170" }, "$0");
        [0, 24, 48, 72].forEach((h) => s.add("text", { x: X(h), y: 174, "text-anchor": h === 72 ? "end" : "middle", fill: "#5b6170" }, h + " h"));
        s.add("text", { x: X(50), y: Y(74000), "text-anchor": "middle", fill: "#b9301c" }, W < 420 ? "94% gone" : "94% gone in 72 hours");
      },
    },
    chain: {
      plan: [["intent", "find_pattern"], ["typologies", "layering"], ["tools", "features, typologies, classify"], ["scope", "40,204 transactions"]],
      note: "20 customers flagged. This chain moved the money through five accounts in 13 hours, losing a little at each hop.",
      draw(s, W) {
        const ids = [1711, 1664, 1647, 1644, 1077], hop = [["$55.7k", "14:00"], ["$54.8k", "22:00"], ["$49.8k", "00:00"], ["$48.1k", "03:00"]];
        const small = W < 460, r = small ? 22 : 25, X = (i) => r + 2 + (i / 4) * (W - 2 * r - 4), y = 84;
        hop.forEach(([a, t], i) => {
          const x1 = X(i) + r, x2 = X(i + 1) - r, mid = (X(i) + X(i + 1)) / 2;
          s.add("path", { d: `M${x1} ${y}H${x2 - 2}M${x2 - 9} ${y - 6}L${x2 - 1} ${y}L${x2 - 9} ${y + 6}`, stroke: "#b9301c", "stroke-width": 1.5, fill: "none" });
          s.add("text", { x: mid, y: y - r - 12, "text-anchor": "middle", fill: "#171e2b", style: small ? "font-size:13px;letter-spacing:-.03em" : "" }, a);
          s.add("text", { x: mid, y: y + r + 24, "text-anchor": "middle", fill: "#5b6170", style: small ? "font-size:13px;letter-spacing:-.03em" : "" }, t);
        });
        ids.forEach((id, i) => { s.add("circle", { cx: X(i), cy: y, r, fill: "#171e2b" }); s.add("text", { x: X(i), y: y + 5, "text-anchor": "middle", fill: "#fff", style: small ? "font-size:13px;letter-spacing:-.03em" : "" }, id); });
      },
    },
  };
  let shown = "chain";
  const evidence = () => {
    const full = $("evidence").clientWidth, c = cases[shown], W = full, s = svg(W, 180, c.note);
    c.draw(s, W); $("evidence").replaceChildren(s);
  };
  const pickCase = picker($("asks"), (v, clicked) => {
    if (clicked) swap([$("evidence"), $("aml-note"), $("plan")], () => showCase(v)); else showCase(v);
  });
  function planned(plan) { $("plan").replaceChildren(...plan.flatMap(([k, x]) => { const a = document.createElement("dt"), b = document.createElement("dd"); a.textContent = k; b.textContent = x; return [a, b]; })); }
  function showCase(v) {
    shown = v;
    const c = cases[v];
    planned(c.plan);
    $("aml-note").textContent = c.note;
    evidence();
  }
  pickCase("chain");
  reserve($("aml-note"), Object.values(cases).map((c) => c.note));
  reserve($("plan"), Object.values(cases).map((c) => c.plan), planned);
  onWidth($("evidence"), evidence);

  // ---------- TradeWatch ----------
  picker($("trade-pick"), (v, clicked) => {
    const full = v === "full", numbers = () => { $("lat").textContent = full ? "10.5 ms" : "0.36 ms"; $("thr").textContent = full ? "151" : "5,290";
      if ($("trade-why")) {
        $("trade-prec").textContent = full ? "0.67" : "0.69";
        $("trade-why").textContent = full ? "A model of 100 decision trees also scores every trade, so each check takes longer." : "A few quick calculations per trade, so it keeps up with a busy market.";
      } };
    if (clicked) swap([$("lat"), $("thr"), $("trade-why"), $("trade-prec")].filter(Boolean), numbers); else numbers();
    $("thr-bar").style.width = full ? "2.9%" : "100%";
  })("rules");
  if ($("trade-why")) reserve($("trade-why"), ["A model of 100 decision trees also scores every trade, so each check takes longer.", "A few quick calculations per trade, so it keeps up with a busy market."]);

  // ---------- open problems ----------
  const problems = {
    agents: { q: "How do you let an agent act without letting it act alone?", from: "Starts from AnomalEye, where the model already returns a typed plan.",
      b: [["Typed plan", 1], ["Per-tool permissions", 0], ["Human approval", 0], ["Deterministic tools", 1], ["Replayable trace", 0], ["Rule-based fallback", 1]] },
    judge: { q: "When one model grades another, how far can you trust the grade?", from: "Starts from EvalPipe, which tests differences between runs but takes the judge at its word.",
      b: [["LLM judge", 1], ["Agreement with human labels", 0], ["Position bias check", 0], ["Variance across repeats", 0], ["Significance test", 1], ["CI gate", 1]] },
    abstain: { q: "When should a system say it does not know?", from: "Starts from Semantic RAG Search, which grades each post with a separate LLM call.",
      b: [["Retrieval", 1], ["LLM relevance grade", 1], ["Rewrite and retry", 1], ["Cross-encoder ranker", 0], ["Calibrated cut-off", 0], ["Batched scoring", 0]] },
    drift: { q: "Models spike, drift and freeze like sensors do. Who is watching?", from: "Starts from the detector at the top of this page.",
      b: [["Eval score stream", 0], ["Embedding drift", 0], ["Refusal rate", 0], ["Three detectors", 1], ["Two-of-three vote", 1], ["Alert with a reason", 1]] },
  };
  // the six boxes stay in place: each one recolours while its label changes
  const boxes = Array.from({ length: 6 }, () => { const li = document.createElement("li"); li.appendChild(document.createElement("span")); return li; });
  $("blocks").replaceChildren(...boxes);
  picker($("prob-pick"), (v, clicked) => {
    const p = problems[v], words = () => {
      $("prob-q").textContent = p.q; $("prob-from").textContent = p.from;
      boxes.forEach((li, i) => { li.firstChild.textContent = p.b[i][0]; li.setAttribute("aria-label", `${p.b[i][0]}, ${p.b[i][1] ? "built" : "not built yet"}`); });
    };
    boxes.forEach((li, i) => li.classList.toggle("gap", !p.b[i][1]));
    if (clicked) swap([$("prob-q"), $("prob-from"), ...boxes.map((li) => li.firstChild)], words); else words();
  })("agents");
  const all = Object.values(problems);
  reserve($("prob-q"), all.map((p) => p.q));
  reserve($("prob-from"), all.map((p) => p.from));
  boxes.forEach((li, i) => reserve(li.firstChild, all.map((p) => p.b[i][0])));

  // ---------- project index: one open at a time; the clicked row stays where it is ----------
  const systems = [...document.querySelectorAll("#systems details")], root = document.documentElement;
  const settle = (d, open) => { d.open = open; d.classList.remove("closing"); };
  const slide = (d, open) => {
    const body = d.querySelector(".open"), before = getComputedStyle(body);
    const from = d.open ? { height: body.offsetHeight + "px", paddingTop: before.paddingTop, paddingBottom: before.paddingBottom, opacity: before.opacity } : { height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 };
    body.getAnimations().forEach((a) => a.cancel());
    if (open) d.open = true;
    d.classList.toggle("closing", !open);
    const full = getComputedStyle(body);
    const to = open ? { height: body.offsetHeight + "px", paddingTop: full.paddingTop, paddingBottom: full.paddingBottom, opacity: 1 } : { height: "0px", paddingTop: "0px", paddingBottom: "0px", opacity: 0 };
    const a = body.animate([from, to], { duration: 340, easing: "cubic-bezier(.3, 0, .15, 1)" });
    a.onfinish = () => settle(d, open);
  };
  let holding = 0;
  const hold = (d) => {
    const id = ++holding, y = () => d.getBoundingClientRect().top + scrollY, end = performance.now() + 420;
    let was = y();
    root.style.overflowAnchor = "none";
    const frame = () => {
      if (id !== holding) return;
      const now = y();
      if (Math.abs(now - was) >= 0.5) { window.scrollBy({ top: now - was, behavior: "instant" }); was = now; }
      if (performance.now() < end) requestAnimationFrame(frame); else root.style.overflowAnchor = "";
    };
    requestAnimationFrame(frame);
  };
  systems.forEach((d) => d.querySelector("summary").addEventListener("click", (e) => {
    e.preventDefault();
    const open = !d.open || d.classList.contains("closing");
    if (still) {
      const top = d.getBoundingClientRect().top;
      systems.forEach((o) => settle(o, o === d && open));
      window.scrollBy({ top: d.getBoundingClientRect().top - top, behavior: "instant" });
      return;
    }
    hold(d);
    systems.forEach((o) => { if (o === d) slide(o, open); else if (o.open && !o.classList.contains("closing")) slide(o, false); });
  }));

  // links to a project open it before the page scrolls there
  document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener("click", () => {
    const d = document.querySelector(a.getAttribute("href"));
    if (systems.includes(d)) systems.forEach((o) => { o.querySelector(".open").getAnimations().forEach((x) => x.cancel()); settle(o, o === d); });
  }));

  // ---------- contact: on a computer the address opens Gmail, on a phone the mail app ----------
  const mail = $("mail"), copy = $("copy-mail");
  if (mail && matchMedia("(hover: hover) and (pointer: fine)").matches) {
    mail.href = "https://mail.google.com/mail/?view=cm&fs=1&" + new URLSearchParams({ to: "perinbaathiban@gmail.com", su: "Hello from your portfolio" });
    mail.target = "_blank"; mail.rel = "noopener";
  }
  if (copy) copy.addEventListener("click", () => navigator.clipboard.writeText("perinbaathiban@gmail.com").then(() => {
    copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 1800);
  }, () => { copy.textContent = "Press Ctrl+C"; getSelection().selectAllChildren(mail); }));

  // ---------- TangoEye query race ----------
  let qId = 0;
  $("q-run").addEventListener("click", () => {
    const id = ++qId, OLD = 65, NEW = 0.77;
    const paint = (s) => {
      const a = Math.min(OLD, s), b = Math.min(NEW, s);
      $("q-old").style.width = (100 * a) / OLD + "%"; $("q-new").style.width = (100 * b) / OLD + "%";
      $("q-old-t").textContent = a >= OLD ? "65 s" : a.toFixed(1) + " s"; $("q-new-t").textContent = b >= NEW ? "0.77 s" : b.toFixed(2) + " s";
    };
    if (still) { paint(OLD); return; }
    let t0 = 0;
    const tick = (t) => { if (id !== qId) return; t0 = t0 || t; const s = ((t - t0) / 1000) * 10; paint(s); if (s < OLD) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
})();
