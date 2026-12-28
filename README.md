# Portfolio

Personal site of Perinba Athiban. Plain HTML, CSS and JavaScript, with no build step and no dependencies.

| Page | For |
|---|---|
| [`index.html`](index.html) | Recruiters, research groups and engineering teams |
| [`studio/index.html`](studio/index.html) | Clients. Not linked from the main page |

## The detector on the home page

[`assets/recorder.js`](assets/recorder.js) draws a synthetic telemetry trace that visitors can bend. Three detectors are fitted to a clean run in the browser and score every change:

- Z-score at 3σ
- Isolation Forest, 100 trees
- One-Class SVM with an RBF kernel, solved with SMO

An event is marked when at least two agree.

Below it, [`assets/systems.js`](assets/systems.js) runs one part of each project: EvalPipe's significance test, the retry rule from Semantic RAG Search, LeadSure's provider fallbacks, and recorded AnomalEye and TradeWatch output.

The page opens with three runs that each hide a fault, so visitors can guess before the detectors answer. [`assets/page-trace.js`](assets/page-trace.js) draws the scroll trace under the header.

[`experiments/fault-delay.js`](experiments/fault-delay.js) reproduces the table on the page: 500 simulated runs per fault, timing how long each detector takes to notice.

```bash
node experiments/fault-delay.js
```

## Run it locally

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Deploy

Live at <https://perinbaathiban.vercel.app>. Vercel publishes every push to `main`. After changing a style or script file, run `python3 scripts/stamp.py` so browsers fetch the new version. If the address changes, update the `canonical` and `og:` tags in both pages.

Typefaces: [Frank Ruhl Libre](https://github.com/fontef/frankruhllibre), [Anek Latin](https://github.com/EkType/Anek) and [Commit Mono](https://github.com/eigilnikolajsen/commit-mono), all under the SIL Open Font License.
