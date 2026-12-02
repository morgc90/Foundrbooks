# FoundrBooks — update: AI Analyst (beta) at /analyst

Upload these files the usual way (GitHub → Add file → Upload files → drag the
*contents* of this folder in, keeping the folder structure). No new npm
packages. Built and verified with `CI=true npm run build`.

## Look and feel (v2)

Restyled to match the homepage: a big display hero with an ink "drop your CSV"
card (lime offset shadow, drag-and-drop), then a dark **runway cockpit**:

- KPI strip, a glowing lime forecast line with a **range of outcomes** band
  (growth ±3 pts), a TODAY marker, a red **CASH OUT** marker, and a **hover
  scrubber** that reads cash for any month (drag on mobile).
- **Future checkpoints** at +6/12/18/24 months, and a **runway ring** that
  turns lime / amber / red.
- What-if **sliders and one-tap presets** (Hire 2 engineers, Raise €1.5m,
  Cut costs 15%, Growth stalls) instead of number boxes. Everything animates
  as you drag.
- Chat styled like the homepage AI panel, report agents as lift-on-hover
  cards, and the drafted pack on a clean "paper" sheet with Copy / Save PDF.

## What it is

A Rogo-style AI finance analyst for founders, at **foundrbooks.com/analyst**:

1. **Your numbers.** Upload a bank CSV (AIB, BOI, Revolut, Wise, Starling,
   Monzo, Xero exports), or try the built-in demo company. Transactions are
   auto-categorised, and the founder can fix the biggest ones. Cash in bank
   is read from the file's running balance where there is one.
2. **KPIs.** Cash, 3-month net burn, runway, last month's revenue, typical
   monthly growth (median of the last 6 months, so annual upfront deals
   don't distort it), and burn multiple.
3. **Runway & forecast.** 24-month cash chart with a what-if panel covering
   new hires (fully loaded with employer PRSI 11.4% / UK NIC 15%), salary,
   start month, growth, cost changes, and a raise and when it lands.
4. **Ask the Analyst.** Plain-English chat about their numbers.
5. **Draft it for me.** Monthly board pack and investor update email, with
   Copy and Print / Save as PDF.

## How it's built (and why)

- `src/analyst/finance.js` does **all the arithmetic** in the browser. The AI
  never calculates. It gets a JSON brief of the computed figures and writes
  the commentary. That keeps runway numbers right in front of investors.
- **Privacy:** raw transactions never leave the browser. Only monthly totals
  and the 12 largest recent payments go to `/api/analyst`. Nothing is stored.
- `api/analyst.js` is one self-contained endpoint with three modes (chat /
  board_pack / investor_update) and the same pattern as `api/chat.js`:
  cached system prompt, a per-IP daily limit (`ANALYST_HARD_LIMIT`, default
  40), and logged API errors.
- It uses your existing `ANTHROPIC_API_KEY`. Set `ANALYST_MODEL` to use a
  different model from the site chat.

## Files

New: `api/analyst.js`, `src/pages/Analyst.jsx`, `src/analyst/finance.js`,
`src/analyst/demoData.js`, `src/analyst/FutureChart.jsx`,
`src/analyst/Markdown.jsx`, `src/analyst/analyst.css`

Changed: `src/App.jsx` (route), `src/seo.js` (/analyst, **noindex** while in
beta), `src/components/Nav.jsx` ("AI Analyst" link)

## Review before relying on it

- Employer PRSI 11.4% (from 1 Oct 2026) and UK NIC 15% are in
  `EMPLOYER_ON_COST` in finance.js. Re-check them after each Budget.
- To make it public, remove `noindex: true` from `/analyst` in seo.js.
- Next steps: Xero / Stripe / Open Banking connections instead of CSV, and
  gating behind the Growth/Scale plans.
