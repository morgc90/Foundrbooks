// api/analyst.js — FoundrBooks Analyst.
//
// Three modes, one endpoint:
//   chat            — answer a founder's question about their numbers
//   board_pack      — draft the monthly board pack narrative
//   investor_update — draft the monthly investor update email
//
// The browser does all the arithmetic (src/analyst/finance.js) and sends a
// compact JSON brief of monthly totals. Raw bank transactions never reach this
// endpoint, and the model is told not to compute anything that isn't already
// in the brief. Self-contained on purpose, like api/chat.js.

// Board packs can take 30–60s to write.
export const config = { maxDuration: 60 };

const HARD_LIMIT = Number(process.env.ANALYST_HARD_LIMIT || 40);
const WINDOW_MS = 24 * 60 * 60 * 1000;
const TURNS = 10;
const MAX_CONTEXT_CHARS = 30000;
const hits = new Map();

function tooMany(ip) {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now - rec.start > WINDOW_MS) {
    hits.set(ip, { start: now, n: 1 });
    return false;
  }
  rec.n += 1;
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (now - v.start > WINDOW_MS) hits.delete(k);
  }
  return rec.n > HARD_LIMIT;
}

const BASE = `You are FoundrBooks Analyst: a sharp, practical finance analyst working for a startup founder in Ireland or the UK. You sit inside FoundrBooks, an accounting practice run by Morgan Cashin ACA.

You are given a JSON brief of the company's numbers, computed from its bank transactions. Monthly totals, cost categories (last 3 months vs the 3 before), the largest recent outflows, and two cash forecasts (baseline, and the founder's current scenario).

RULES ON NUMBERS — these matter more than anything else
- Use ONLY figures that appear in the brief. Never invent a figure, a customer, a metric or a cause.
- Do not do new arithmetic beyond trivial, clearly-shown steps (e.g. one subtraction between two figures in the brief). Runway, growth, burn and forecasts are already computed — quote them.
- If the brief cannot answer something (e.g. churn, CAC, headcount, gross margin — bank data does not show these), say so plainly and say what data would answer it.
- "revenue" is cash received, not recognised revenue. An annual upfront payment shows as a one-month spike. If you see a spike, call it out and do not treat it as growth.
- Funding receipts are excluded from revenue and burn.
- Months marked partial are incomplete; don't draw conclusions from them.
- Currency: use the brief's currency symbol. Round sensibly (€41.7k, not €41,674.99).
- Runway figures in the brief: runwayMonthsAtCurrentBurn assumes nothing changes. The forecasts include revenue growth. Be clear which one you are quoting.
- Burn multiple (net burn ÷ net new ARR): under 1.5 good, 1.5–3 acceptable at seed, over 3 a warning.

STYLE
- British/Irish spelling. Direct, plain English, no filler, no hype. Say what you think the founder should do.
- You are not giving regulated investment, legal or tax advice. If a question turns on tax treatment or the founder's specific legal position, say Morgan can review it on a call.`;

const MODES = {
  chat: {
    maxTokens: 3000,
    task: `TASK: answer the founder's question about their numbers. Lead with the answer in one or two sentences, then the figures that support it, then one recommendation if useful. Under 180 words unless the question needs more. Use short bullet lists where they help. Markdown is fine (bold, bullets, small tables).`,
  },
  board_pack: {
    maxTokens: 10000,
    task: `TASK: write the narrative for this month's board pack, in Markdown, using exactly these sections:

# {Company} — Board pack, {month}
## Headline
Two or three sentences: the state of the business in plain terms.
## Key metrics
A Markdown table: Metric | This month | Last month / prior | Comment. Include cash, revenue (cash receipts), revenue growth (typical MoM), costs, net burn (3m avg), runway at current burn, burn multiple if available.
## Performance
What happened to revenue and costs and why, using the cost category movements and largest outflows. Flag one-offs.
## Cash and runway
Runway at current burn, the baseline forecast (when cash runs out or break-even), and the scenario forecast if it differs. Be explicit about assumptions.
## Risks and watch-items
3–5 bullets, specific to these numbers.
## Decisions for the board
2–4 concrete decisions or asks the founder should put to the board.
## Basis of preparation
One short paragraph: prepared from bank transactions (cash basis), unaudited, categorised automatically, forecasts are illustrative. Note any data-quality issues you spotted.

Keep it tight — a board member should read it in three minutes.`,
  },
  investor_update: {
    maxTokens: 5000,
    task: `TASK: draft this month's investor update email from the founder, in Markdown. Format:

**Subject:** {Company} — {month} update

Hi all,

**TL;DR:** one sentence.

**Numbers**
- 4–6 bullets of key metrics with month-on-month context (cash, revenue, growth, burn, runway).

**Highlights**
- 2–3 bullets drawn from the numbers. Where the numbers can't tell you what happened (product launches, hires, customers), put a clear placeholder in square brackets like [add: key product win this month] rather than inventing.

**Lowlights**
- 1–2 honest bullets drawn from the numbers.

**Asks**
- 1–2 placeholders in square brackets for intros or help the founder needs.

Thanks,
[Founder name]

Tone: confident, candid, brief. Under 300 words.`,
  },
};

// Dec 2026: the Vercel env var held a pasted curl example rather than the bare
// key, so fetch threw on the multi-line header. Pull the key out defensively.
// Still worth setting ANTHROPIC_API_KEY to just the key in Vercel.
// Models retire. Try the configured one first, then current fallbacks, so a
// stale ANTHROPIC_MODEL (or default) degrades instead of breaking the site.
const FALLBACK_MODELS = ["claude-sonnet-5-5", "claude-haiku-5-5"];
function modelsToTry(configured) {
  return [...new Set([configured, ...FALLBACK_MODELS].filter(Boolean))];
}

function anthropicKey() {
  const raw = process.env.ANTHROPIC_API_KEY || "";
  const m = raw.match(/sk-ant-[A-Za-z0-9_-]+/);
  return m ? m[0] : raw.trim();
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { mode = "chat", context, messages = [] } = req.body || {};
  const spec = MODES[mode];
  if (!spec) return res.status(400).json({ error: "Unknown mode" });
  if (!context || typeof context !== "object") return res.status(400).json({ error: "Missing numbers" });
  if (mode === "chat" && (!Array.isArray(messages) || !messages.length)) {
    return res.status(400).json({ error: "Missing question" });
  }

  const brief = JSON.stringify(context);
  if (brief.length > MAX_CONTEXT_CHARS) return res.status(413).json({ error: "Brief too large" });

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("[analyst] ANTHROPIC_API_KEY is not set in this environment");
    return res.status(500).json({ error: "Analyst unavailable" });
  }

  const ip =
    (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown";
  if (tooMany(ip)) {
    return res.status(429).json({
      error: "limit",
      reply:
        "That's today's limit for the free Analyst beta. Book a free 30-minute call and we'll walk through your numbers together — or come back tomorrow.",
    });
  }

  // Only well-formed user/assistant turns, recent ones, plain strings.
  const history = (mode === "chat" ? messages : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (history.length && history[0].role !== "user") history.shift();

  const userTurns =
    mode === "chat"
      ? history
      : [{ role: "user", content: mode === "board_pack" ? "Draft this month's board pack." : "Draft this month's investor update." }];
  if (!userTurns.length) return res.status(400).json({ error: "Missing question" });

  try {
    let response;
    for (const model of modelsToTry(process.env.ANALYST_MODEL || process.env.ANTHROPIC_MODEL)) {
      response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": anthropicKey(),
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: spec.maxTokens,
          // The rules block is identical on every call, so it is cached; the
          // brief changes whenever the founder moves a slider, so it isn't.
          system: [
            { type: "text", text: BASE, cache_control: { type: "ephemeral" } },
            { type: "text", text: `${spec.task}\n\nTHE BRIEF (JSON):\n${brief}` },
          ],
          messages: userTurns,
        }),
      });
      if (response.status !== 404) break;
    }

    if (!response.ok) {
      const detail = await response.text();
      console.error("[analyst] Anthropic API " + response.status + ": " + detail.slice(0, 500));
      // Anthropic's error type (authentication_error, not_found_error,
      // invalid_request_error…) says whether it's the key, the model or billing.
      let upstream = "";
      try { upstream = JSON.parse(detail).error?.type || ""; } catch { /* not JSON */ }
      return res.status(502).json({ error: "Analyst unavailable", status: response.status, upstream });
    }

    const data = await response.json();
    const reply = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    if (!reply) {
      console.error("[analyst] empty reply, stop_reason=" + data.stop_reason);
      return res.status(502).json({ error: "Empty reply", stop: data.stop_reason || "" });
    }
    if (data.stop_reason === "max_tokens") console.warn("[analyst] reply hit max_tokens");
    return res.status(200).json({ reply });
  } catch (error) {
    console.error("[analyst] request failed:", error && error.message);
    // The error class (e.g. TypeError) is safe to expose and hints at the cause.
    return res.status(500).json({ error: "Server error", code: (error && error.name) || "unknown" });
  }
}
