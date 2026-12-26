/*
 * How long does each detector take to notice a fault?
 * Run with: node experiments/fault-delay.js
 *
 * 500 clean runs with different noise, and the same three faults added to each.
 * A fault counts as noticed at the first flagged sample that is flagged again
 * within the next second. A spike counts at its first flagged sample.
 */
const { N, DT, NOMINAL, noise, detect, detectors, faults } = require("../assets/recorder.js");

const RUNS = 500;
const cases = { spike: { at: 108, len: 4 }, drift: { at: 62, len: 46 }, stuck: { at: 34, len: 40 } };
const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

const falseFlags = detectors.map(() => 0);
let falseEvents = 0;
const delays = Object.fromEntries(Object.keys(cases).map((c) => [c, detectors.map(() => [])]));

for (let seed = 100; seed < 100 + RUNS; seed++) {
  const clean = noise(seed, N).map((v, i) => NOMINAL[i] + v);
  const base = detect(clean);
  base.flags.forEach((f, k) => { falseFlags[k] += f.filter(Boolean).length; });
  falseEvents += base.agree.filter((n) => n >= 2).length;

  for (const [name, { at, len }] of Object.entries(cases)) {
    const run = clean.slice();
    faults[name](run, at);
    detect(run).flags.forEach((f, k) => {
      for (let i = at; i < at + len; i++) {
        if (f[i] && (name === "spike" || f[i + 1] || f[i + 2])) { delays[name][k].push((i - at) * DT); break; }
      }
    });
  }
}

const table = {};
detectors.forEach((d, k) => {
  table[d.name] = {};
  for (const name of Object.keys(cases)) {
    const got = delays[name][k];
    table[d.name][name] = got.length > RUNS / 2 ? `${median(got)} s` : `missed ${Math.round(100 * (1 - got.length / RUNS))}%`;
  }
  table[d.name]["false flags"] = `${((100 * falseFlags[k]) / (RUNS * N)).toFixed(1)}%`;
});
console.table(table);
console.log(`Samples where two or more agree on a clean run: ${((100 * falseEvents) / (RUNS * N)).toFixed(2)}%`);
