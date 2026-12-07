import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import { mailto } from "../data";
import {
  CATEGORIES,
  DEFAULT_SCENARIO,
  aiContext,
  forecast,
  metrics,
  money,
  monthLabel,
  parseCsv,
  pct,
} from "../analyst/finance";
import { DEMO_CASH, DEMO_COMPANY, DEMO_CURRENCY, demoCsv, demoTransactions } from "../analyst/demoData";
import FutureChart from "../analyst/FutureChart";
import Markdown from "../analyst/Markdown";
import "../analyst/analyst.css";

const SUGGESTIONS = [
  "What's my real runway?",
  "Why did burn go up?",
  "Can I afford two engineers in March?",
  "Am I default alive?",
];

const BAND = 0.03; // ± monthly growth for the range of outcomes

async function callAnalyst(body) {
  const r = await fetch("/api/analyst", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (data.reply) return data.reply;
  throw new Error(data.error || `Request failed (${r.status})`);
}

export default function Analyst() {
  // Data loads after mount: the page is prerendered at build time, and the
  // demo company's months depend on today's date.
  const [ready, setReady] = useState(false);
  const [tx, setTx] = useState([]);
  const [company, setCompany] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [cash, setCash] = useState("");
  const [source, setSource] = useState("demo");
  const [notice, setNotice] = useState(null);
  const [scenario, setScenario] = useState(DEFAULT_SCENARIO);
  const [dragging, setDragging] = useState(false);

  const [chat, setChat] = useState([]);
  const [question, setQuestion] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [doc, setDoc] = useState(null); // { mode, text, busy, error }
  const [copied, setCopied] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const fileRef = useRef(null);
  const chatLog = useRef(null);
  const docRef = useRef(null);

  const resetOutputs = () => {
    setChat([]);
    setDoc(null);
    setScenario(DEFAULT_SCENARIO);
  };

  const loadDemo = () => {
    setTx(demoTransactions(new Date()));
    setCompany(DEMO_COMPANY);
    setCurrency(DEMO_CURRENCY);
    setCash(String(DEMO_CASH));
    setSource("demo");
    setNotice(null);
    resetOutputs();
  };

  useEffect(() => {
    loadDemo();
    setReady(true);
  }, []);

  useEffect(() => {
    if (chatLog.current) chatLog.current.scrollTop = chatLog.current.scrollHeight;
  }, [chat, chatBusy]);

  const readFile = async (file) => {
    if (!file) return;
    try {
      const { transactions, warnings, closingBalance } = parseCsv(await file.text());
      setTx(transactions);
      setCompany(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
      setSource("upload");
      resetOutputs();
      setCash(closingBalance != null ? String(closingBalance) : "");
      setNotice({
        kind: "ok",
        text:
          `${transactions.length} transactions, ${monthLabel(transactions[0].date.slice(0, 7))} – ${monthLabel(transactions[transactions.length - 1].date.slice(0, 7))}.` +
          (closingBalance != null ? " Cash taken from your running balance." : " Add your cash in bank.") +
          (warnings.length ? " " + warnings.join(" ") : ""),
      });
    } catch (err) {
      setNotice({ kind: "error", text: err.message });
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([demoCsv(new Date())], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "foundrbooks-analyst-example.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const cashNum = parseFloat(String(cash).replace(/[^\d.-]/g, ""));
  const hasCash = Number.isFinite(cashNum);

  const m = useMemo(() => (tx.length && hasCash ? metrics(tx, cashNum) : null), [tx, cashNum, hasCash]);
  const base = useMemo(() => (m ? forecast(m, {}, currency) : null), [m, currency]);
  const scen = useMemo(() => (m ? forecast(m, scenario, currency) : null), [m, scenario, currency]);
  const low = useMemo(() => (scen ? forecast(m, { ...scenario, growth: scen.growthUsed - BAND }, currency) : null), [m, scen, scenario, currency]);
  const high = useMemo(() => (scen ? forecast(m, { ...scenario, growth: scen.growthUsed + BAND }, currency) : null), [m, scen, scenario, currency]);
  const scenarioOn =
    scenario.hires > 0 || scenario.raise > 0 || scenario.costChange !== 0 || scenario.growth != null;

  const context = () => aiContext({ company, currency, m, base, scen: scenarioOn ? scen : null });
  const sym = currency === "GBP" ? "£" : "€";
  const set = (k, v) => setScenario((s) => ({ ...s, [k]: v }));

  const presets = [
    { label: "Hire 2 engineers", apply: { hires: 2, salary: 75000, hireStartIn: 3 } },
    { label: `Raise ${sym}1.5m`, apply: { raise: 1500000, raiseIn: 6 } },
    { label: "Cut costs 15%", apply: { costChange: -15 } },
    { label: "Growth stalls", apply: { growth: 0 } },
  ];

  const ask = async (q) => {
    const text = (q ?? question).trim();
    if (!text || chatBusy || !m) return;
    const next = [...chat, { role: "user", content: text }];
    setChat(next);
    setQuestion("");
    setChatBusy(true);
    try {
      const reply = await callAnalyst({ mode: "chat", context: context(), messages: next });
      setChat([...next, { role: "assistant", content: reply }]);
    } catch {
      setChat([...next, { role: "assistant", content: "Couldn't answer just now. Try again in a moment.", error: true }]);
    } finally {
      setChatBusy(false);
    }
  };

  const draft = async (mode) => {
    if (!m || doc?.busy) return;
    setDoc({ mode, text: "", busy: true });
    setTimeout(() => docRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    try {
      setDoc({ mode, text: await callAnalyst({ mode, context: context() }), busy: false });
    } catch {
      setDoc({ mode, text: "", busy: false, error: "Couldn't draft that just now. Try again." });
    }
  };

  const copyDoc = async () => {
    try {
      await navigator.clipboard.writeText(doc.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the text is on screen */
    }
  };
  const printDoc = () => {
    document.body.classList.add("an-printing");
    const done = () => {
      document.body.classList.remove("an-printing");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  };

  const review = useMemo(
    () =>
      tx
        .map((t, i) => ({ ...t, i }))
        .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
        .slice(0, showAll ? 60 : 12),
    [tx, showAll]
  );
  const recategorise = (i, category) => setTx((all) => all.map((t, j) => (j === i ? { ...t, category } : t)));

  // Months from today until cash runs out under the scenario (24+ = safe).
  const runwayMo = scen ? (scen.zeroMonth ? scen.months.findIndex((f) => f.month === scen.zeroMonth) + 1 : 25) : 0;
  const tone = runwayMo < 9 ? "red" : runwayMo < 15 ? "amber" : "lime";

  return (
    <div className="app an">
      <Nav />

      {/* ------------------------------------------------------------ hero */}
      <header className="an-hero">
        <div className="an-hero-copy">
          <div className="hero-badge">
            <span className="badge-dot" />
            AI Analyst · beta
          </div>
          <h1>
            See your runway <em>before</em> it sees you.
          </h1>
          <p className="an-hero-sub">
            Drop in a bank export. Get burn, runway and a 24-month cash forecast in seconds, then ask questions and
            have your board pack written for you.
          </p>
        </div>

        <div
          className={`an-drop${dragging ? " is-drag" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            readFile(e.dataTransfer.files?.[0]);
          }}
        >
          <div className="an-drop-top">
            <span className="an-drop-title">{source === "demo" ? "Demo company loaded" : company}</span>
            <span className="an-drop-tag">{source === "demo" ? "DEMO" : "YOUR DATA"}</span>
          </div>
          <button className="an-drop-zone" onClick={() => fileRef.current?.click()}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 16V4m0 0-5 5m5-5 5 5M4 20h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <strong>Drop a bank CSV here</strong>
            <span>or tap to choose · AIB, BOI, Revolut, Wise, Starling, Monzo, Xero</span>
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} />
          <div className="an-drop-fields">
            <label>
              <span>Cash in bank</span>
              <div className="an-money">
                <select value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency">
                  <option value="EUR">€</option>
                  <option value="GBP">£</option>
                </select>
                <input inputMode="decimal" value={cash} placeholder="250000" onChange={(e) => setCash(e.target.value)} />
              </div>
            </label>
            <div className="an-drop-links">
              {source !== "demo" && <button onClick={loadDemo}>Back to demo</button>}
              <button onClick={downloadTemplate}>Example CSV</button>
            </div>
          </div>
          {notice && <p className={`an-notice an-notice-${notice.kind}`}>{notice.text}</p>}
          <p className="an-drop-foot">
            <span className="an-lock" aria-hidden="true">●</span> Processed in your browser. Only monthly totals reach the AI. Nothing stored.
          </p>
        </div>
      </header>

      {!ready || !m ? (
        <section className="an-cockpit">
          <div className="an-wrap an-empty">{ready ? "Add your cash in bank to light up the forecast." : "Loading…"}</div>
        </section>
      ) : (
        <>
          {/* ------------------------------------------------------ cockpit */}
          <section className="an-cockpit" aria-label="Runway and forecast">
            <div className="an-wrap">
              <div className="an-kpis">
                <Kpi k="Cash" v={money(m.cashToday, currency, { compact: true })} />
                <Kpi k="Net burn / mo" v={m.profitable ? "Positive" : money(m.avgNetBurn3m, currency, { compact: true })} sub="3-month avg" />
                <Kpi k={`Revenue ${m.lastFullMonth ? monthLabel(m.lastFullMonth) : ""}`} v={money(m.lastMonthRevenue, currency, { compact: true })} sub="cash received" />
                <Kpi k="Growth / mo" v={pct(m.revenueGrowthMoM)} sub="median, 6 mo" />
                <Kpi
                  k="Burn multiple"
                  v={m.burnMultiple == null ? "—" : `${m.burnMultiple}×`}
                  sub={m.burnMultiple == null ? "n/a" : m.burnMultiple > 3 ? "above 3× warning" : m.burnMultiple > 1.5 ? "acceptable" : "efficient"}
                  hot={m.burnMultiple != null && m.burnMultiple > 3}
                />
              </div>

              <div className="an-deck">
                <div className="an-screen">
                  <div className="an-screen-head">
                    <div>
                      <p className="an-kicker">CASH FORECAST · NEXT 24 MONTHS</p>
                      <h2 className="an-screen-title">
                        {scen.zeroMonth ? (
                          <>Cash runs out <span className={`an-t-${tone}`}>{monthLabel(scen.zeroMonth, true)}</span></>
                        ) : (
                          <>Cash lasts <span className="an-t-lime">beyond 24 months</span></>
                        )}
                      </h2>
                    </div>
                    {scenarioOn && base && (
                      <div className="an-delta">
                        Before changes: {base.zeroMonth ? monthLabel(base.zeroMonth) : "24 mo+"}
                      </div>
                    )}
                  </div>
                  <FutureChart rows={m.rows} scen={scen} low={low} high={high} base={base} showBase={scenarioOn} currency={currency} />
                  <div className="an-checkpoints">
                    {[6, 12, 18, 24].map((mo) => {
                      const c = scen.months[mo - 1].cash;
                      return (
                        <div key={mo} className={`an-cp${c < 0 ? " is-neg" : ""}`}>
                          <span>+{mo} mo · {monthLabel(scen.months[mo - 1].month)}</span>
                          <strong>{money(c, currency, { compact: true })}</strong>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <aside className="an-controls">
                  <RunwayRing months={runwayMo} tone={tone} atBurn={m.runwayMonths} />

                  <p className="an-kicker">WHAT IF…</p>
                  <div className="an-presets">
                    {presets.map((p) => (
                      <button key={p.label} className="an-preset" onClick={() => setScenario((s) => ({ ...s, ...p.apply }))}>
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <Slider label="New hires" value={scenario.hires} min={0} max={10} step={1} show={`${scenario.hires}`} onChange={(v) => set("hires", v)} />
                  {scenario.hires > 0 && (
                    <>
                      <Slider label="Salary each" value={scenario.salary} min={30000} max={160000} step={5000} show={money(scenario.salary, currency, { compact: true })} onChange={(v) => set("salary", v)} />
                      <Slider label="Starting in" value={scenario.hireStartIn} min={1} max={12} step={1} show={`${scenario.hireStartIn} mo`} onChange={(v) => set("hireStartIn", v)} />
                    </>
                  )}
                  <Slider
                    label="Revenue growth / mo"
                    value={scenario.growth == null ? Math.round(base.growthUsed * 1000) / 10 : scenario.growth * 100}
                    min={-5}
                    max={20}
                    step={0.5}
                    show={scenario.growth == null ? `${(base.growthUsed * 100).toFixed(1)}% trend` : `${(scenario.growth * 100).toFixed(1)}%`}
                    onChange={(v) => set("growth", v / 100)}
                  />
                  <Slider label="Existing costs" value={scenario.costChange} min={-40} max={40} step={5} show={`${scenario.costChange > 0 ? "+" : ""}${scenario.costChange}%`} onChange={(v) => set("costChange", v)} />
                  <Slider label="Raise" value={scenario.raise} min={0} max={5000000} step={100000} show={scenario.raise ? money(scenario.raise, currency, { compact: true }) : "none"} onChange={(v) => set("raise", v)} />
                  {scenario.raise > 0 && (
                    <Slider label="Lands in" value={scenario.raiseIn} min={1} max={18} step={1} show={`${scenario.raiseIn} mo`} onChange={(v) => set("raiseIn", v)} />
                  )}

                  {scenarioOn && (
                    <button className="an-reset" onClick={() => setScenario(DEFAULT_SCENARIO)}>
                      Reset scenario
                    </button>
                  )}
                  <p className="an-fine-d">
                    Hires fully loaded with employer {currency === "GBP" ? "NIC 15%" : "PRSI 11.4%"}
                    {scenario.hires > 0 && ` (+${money(scen.hireMonthlyCost, currency, { compact: true })}/mo)`}. Costs held at
                    3-month average.
                  </p>
                </aside>
              </div>
            </div>
          </section>

          {/* ------------------------------------------------- ask + draft */}
          <section className="an-wrap an-work">
            <div className="an-chat">
              <div className="an-chat-top">
                <span className="an-chat-dot" />
                <span className="an-chat-title">Ask the Analyst</span>
                <span className="an-chat-badge">sees your forecast</span>
              </div>
              <div className="an-chat-log" ref={chatLog} aria-live="polite">
                {!chat.length && (
                  <p className="an-chat-empty">
                    Ask anything about {company || "your numbers"}. Answers use the figures above, including your scenario.
                  </p>
                )}
                {chat.map((c, i) => (
                  <div key={i} className={`an-msg an-msg-${c.role}${c.error ? " an-msg-error" : ""}`}>
                    {c.role === "assistant" ? <Markdown text={c.content} /> : c.content}
                  </div>
                ))}
                {chatBusy && (
                  <div className="an-msg an-msg-assistant an-typing"><span /><span /><span /></div>
                )}
              </div>
              {!chat.length && (
                <div className="an-chips">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} className="an-chip" onClick={() => ask(s)}>{s}</button>
                  ))}
                </div>
              )}
              <form className="an-ask" onSubmit={(e) => { e.preventDefault(); ask(); }}>
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="What happens if we lose our biggest customer?"
                  aria-label="Ask a question about your numbers"
                />
                <button aria-label="Send" disabled={chatBusy || !question.trim()}>→</button>
              </form>
            </div>

            <div className="an-agents">
              <p className="an-kicker an-kicker-ink">DRAFT IT FOR ME</p>
              <h2 className="an-h2">Done-for-you reporting.</h2>
              <button className="an-agent" onClick={() => draft("board_pack")} disabled={doc?.busy}>
                <span className="an-agent-n">01</span>
                <strong>Monthly board pack</strong>
                <span>Headline, KPI table, performance, cash and runway, risks, and the decisions to put to the board.</span>
                <em>Generate →</em>
              </button>
              <button className="an-agent an-agent-dark" onClick={() => draft("investor_update")} disabled={doc?.busy}>
                <span className="an-agent-n">02</span>
                <strong>Investor update email</strong>
                <span>TL;DR, numbers, highlights, lowlights and asks. Ready to paste.</span>
                <em>Generate →</em>
              </button>
              <p className="an-fine">
                Want a chartered accountant to check it before it goes out? <a href={mailto("Board pack review")}>Book a call</a>. Paying
                suppliers too? Try the <Link to="/invoices">invoice checker</Link>.
              </p>
            </div>
          </section>

          {doc && (
            <section className="an-wrap" ref={docRef}>
              <div className="an-paper">
                <div className="an-paper-bar an-noprint">
                  <span className="an-kicker an-kicker-ink">{doc.mode === "board_pack" ? "BOARD PACK" : "INVESTOR UPDATE"}</span>
                  {!doc.busy && doc.text && (
                    <div className="an-paper-actions">
                      <button className="btn-ghost" onClick={copyDoc}>{copied ? "Copied ✓" : "Copy"}</button>
                      <button className="btn-primary" onClick={printDoc}>Save PDF</button>
                    </div>
                  )}
                </div>
                {doc.busy && (
                  <div className="an-skeleton" aria-label="Drafting">
                    <i style={{ width: "62%" }} /><i /><i style={{ width: "88%" }} /><i style={{ width: "74%" }} /><i style={{ width: "40%" }} />
                    <p>Writing your {doc.mode === "board_pack" ? "board pack" : "update"}… about 20 seconds.</p>
                  </div>
                )}
                {doc.error && <p className="an-notice an-notice-error">{doc.error}</p>}
                {doc.text && (
                  <article className="an-doc">
                    <Markdown text={doc.text} />
                    <p className="an-doc-foot">
                      Prepared with FoundrBooks Analyst from bank data · cash basis · unaudited ·{" "}
                      {new Date().toLocaleDateString("en-IE", { day: "numeric", month: "long", year: "numeric" })}
                    </p>
                  </article>
                )}
              </div>
            </section>
          )}

          {/* ---------------------------------------------- data check */}
          <section className="an-wrap an-data">
            <details>
              <summary>
                <span>
                  <strong>Under the hood</strong> · monthly figures and category check
                </span>
              </summary>
              <div className="an-table-wrap">
                <table className="an-table an-num">
                  <thead>
                    <tr><th>Month</th><th>Revenue</th><th>Costs</th><th>Net burn</th><th>Funding</th><th>Closing cash</th></tr>
                  </thead>
                  <tbody>
                    {m.rows.map((r) => (
                      <tr key={r.month}>
                        <td>{monthLabel(r.month)}{r.partial ? " (part)" : ""}</td>
                        <td>{money(r.revenue, currency)}</td>
                        <td>{money(r.costs, currency)}</td>
                        <td>{money(r.netBurn, currency)}</td>
                        <td>{r.funding ? money(r.funding, currency) : "—"}</td>
                        <td>{money(r.closingCash, currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="an-fine">
                Categories are guessed from descriptions. Fix any that are wrong, especially funding (never revenue) and
                transfers between your own accounts.
              </p>
              <div className="an-table-wrap">
                <table className="an-table">
                  <thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Category</th></tr></thead>
                  <tbody>
                    {review.map((t) => (
                      <tr key={t.i}>
                        <td>{t.date}</td>
                        <td>{t.description}</td>
                        <td className="an-r">{money(t.amount, currency)}</td>
                        <td>
                          <select value={t.category} onChange={(e) => recategorise(t.i, e.target.value)}>
                            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!showAll && tx.length > 12 && (
                <button className="an-more" onClick={() => setShowAll(true)}>Show more</button>
              )}
            </details>
          </section>
        </>
      )}
      <Footer />
    </div>
  );
}

function Kpi({ k, v, sub, hot }) {
  return (
    <div className={`an-kpi${hot ? " is-hot" : ""}`}>
      <span className="an-kpi-k">{k}</span>
      <span className="an-kpi-v">{v}</span>
      {sub && <span className="an-kpi-s">{sub}</span>}
    </div>
  );
}

function Slider({ label, value, min, max, step, show, onChange }) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <label className="an-slider">
      <span className="an-slider-top">
        <span>{label}</span>
        <output>{show}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": `${Math.max(0, Math.min(100, fill))}%` }}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  );
}

function RunwayRing({ months, tone, atBurn }) {
  const R = 54;
  const C = 2 * Math.PI * R;
  const frac = Math.min(months, 24) / 24;
  return (
    <div className={`an-ring an-ring-${tone}`}>
      <svg viewBox="0 0 140 140" aria-hidden="true">
        <circle cx="70" cy="70" r={R} className="an-ring-track" />
        <circle
          cx="70"
          cy="70"
          r={R}
          className="an-ring-arc"
          strokeDasharray={`${C * frac} ${C}`}
          transform="rotate(-90 70 70)"
        />
      </svg>
      <div className="an-ring-mid">
        <strong>{months > 24 ? "24+" : months}</strong>
        <span>months</span>
      </div>
      <div className="an-ring-copy">
        <strong>Runway with growth</strong>
        <span>{atBurn == null ? "Cash positive today" : `${atBurn} mo if revenue stood still`}</span>
      </div>
    </div>
  );
}
