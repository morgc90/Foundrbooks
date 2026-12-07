import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import { mailto } from "../data";
import { ACCOUNTS, checkAll, euros, findVendor, parseInvoice, toCsv } from "../invoices/checks";
import { DEMO_ORDERS, DEMO_VENDORS, demoItems, vendorFrom } from "../invoices/demoData";
import { pdfText } from "../invoices/pdfText";
import "../analyst/analyst.css";
import "../invoices/invoices.css";

const MAX_BYTES = 8 * 1024 * 1024;
const COUNTRIES = { IE: "Ireland", GB: "United Kingdom" };

const stateOf = (item) => {
  if (item.status !== "open") return { key: item.status, label: item.status === "approved" ? "Approved" : "Rejected" };
  if (item.flags.some((f) => f.severity === "block")) return { key: "blocked", label: "Blocked" };
  if (item.flags.length) return { key: "check", label: "Needs a reason" };
  return { key: "ready", label: "Ready" };
};

const amount = (item) => euros(item.invoice.total, item.invoice.currency || "EUR");

async function readWithAi(text) {
  const r = await fetch("/api/invoice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  const data = await r.json().catch(() => ({}));
  if (!data.fields) throw new Error(data.error || "The reader is unavailable. Try again in a moment.");
  return data.fields;
}

export default function Invoices() {
  // The demo loads after mount: the page is prerendered at build time and the
  // demo's dates depend on today.
  const [items, setItems] = useState([]);
  const [vendors, setVendors] = useState(DEMO_VENDORS);
  const [home, setHome] = useState("IE");
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState("");
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef(null);
  const detailRef = useRef(null);
  const urls = useRef([]);

  const demo = items.length === 0 || items[0].source === "demo";
  const note = (id, action, detail = "") => setLog((l) => [...l, { id, action, detail, at: new Date() }]);

  const loadDemo = () => {
    const next = demoItems(new Date());
    setItems(next);
    setVendors(DEMO_VENDORS);
    setHome("IE");
    setSelected(next[4].id);
    setLog([]);
    setReason("");
    setNotice(null);
  };

  useEffect(() => {
    loadDemo();
    const made = urls.current;
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const queue = useMemo(
    () => checkAll(items, { vendors, orders: demo ? DEMO_ORDERS : [], home }),
    [items, vendors, home, demo]
  );
  const current = queue.find((i) => i.id === selected) || null;
  const blocked = queue.filter((i) => stateOf(i).key === "blocked");
  const approved = queue.filter((i) => i.status === "approved");
  const open = queue.filter((i) => i.status === "open");

  const choose = (id) => {
    setSelected(id);
    setReason("");
    if (window.matchMedia("(max-width: 980px)").matches) {
      setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
    }
  };

  const readFiles = async (fileList) => {
    const files = [...(fileList || [])].slice(0, 5);
    if (!files.length || busy) return;
    setBusy(true);
    const added = [];
    const problems = [];
    for (const file of files) {
      setNotice({ kind: "ok", text: `Reading ${file.name}…` });
      try {
        if (file.size > MAX_BYTES) throw new Error("That file is over 8 MB.");
        const text = await pdfText(file);
        if (text.replace(/\s/g, "").length < 40) throw new Error("There's no text in it, so it's probably a scan. Scans aren't supported yet.");
        const invoice = parseInvoice(await readWithAi(text));
        const url = URL.createObjectURL(new Blob([file], { type: "application/pdf" }));
        urls.current.push(url);
        added.push({ id: url, file: file.name, source: "upload", status: "open", text, invoice, url });
      } catch (err) {
        problems.push(`${file.name}: ${/^Not a|^No invoice/.test(err.message) ? "some fields couldn't be read reliably." : err.message}`);
      }
    }
    if (added.length) {
      // The first real invoice replaces the demo and starts an empty supplier list.
      if (demo) {
        setVendors([]);
        setLog([]);
      }
      setItems((old) => [...(demo ? [] : old), ...added]);
      added.forEach((a) => note(a.id, "Read by AI", a.file));
      choose(added[0].id);
    }
    setNotice(
      problems.length
        ? { kind: "error", text: problems.join(" ") }
        : { kind: "ok", text: `${added.length} invoice${added.length === 1 ? "" : "s"} read and checked.` }
    );
    setBusy(false);
  };

  const decide = (status) => {
    setItems((all) => all.map((i) => (i.id === current.id ? { ...i, status, note: reason.trim() } : i)));
    note(current.id, status === "approved" ? "Approved" : "Rejected", reason.trim());
    const at = queue.findIndex((i) => i.id === current.id);
    const next = [...queue.slice(at + 1), ...queue.slice(0, at)].find((i) => i.status === "open");
    if (next) choose(next.id);
    setReason("");
  };

  const trustSupplier = () => {
    setVendors((v) => [...v, vendorFrom(current.invoice)]);
    note(current.id, "Supplier added", `${current.invoice.supplier}: ${reason.trim()}`);
    setReason("");
  };

  const updateBank = () => {
    const vendor = findVendor(current.invoice, vendors);
    setVendors((v) => v.map((x) => (x.id === vendor.id ? { ...x, iban: current.invoice.iban } : x)));
    note(current.id, "Bank details updated", reason.trim());
    setReason("");
  };

  const recode = (n, account) => {
    setItems((all) =>
      all.map((i) =>
        i.id === current.id
          ? { ...i, invoice: { ...i.invoice, lines: i.invoice.lines.map((l, j) => (j === n ? { ...l, account } : l)) } }
          : i
      )
    );
    note(current.id, "Recoded", `Line ${n + 1} to ${account} ${ACCOUNTS[account]}`);
  };

  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + toCsv(approved)], { type: "text/csv" }));
    a.download = "approved-invoices.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="app an iv">
      <Nav />

      <header className="an-hero">
        <div className="an-hero-copy">
          <div className="hero-badge">
            <span className="badge-dot" />
            Invoice checker · beta
          </div>
          <h1>
            Catch the bad bill <em>before</em> you pay it.
          </h1>
          <p className="an-hero-sub">
            Drop in a supplier invoice. AI reads it, then code checks the sums, the VAT, the bank details and whether
            you&apos;ve had it before. You approve it.
          </p>
        </div>

        <div
          className={`an-drop${dragging ? " is-drag" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); readFiles(e.dataTransfer.files); }}
        >
          <div className="an-drop-top">
            <span className="an-drop-title">{demo ? "Demo inbox loaded" : "Your invoices"}</span>
            <span className="an-drop-tag">{demo ? "DEMO" : "YOUR DATA"}</span>
          </div>
          <button className="an-drop-zone" onClick={() => fileRef.current?.click()} disabled={busy}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 16V4m0 0-5 5m5-5 5 5M4 20h16" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <strong>{busy ? "Reading…" : "Drop invoice PDFs here"}</strong>
            <span>or tap to choose · up to 5 at a time</span>
          </button>
          <input ref={fileRef} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(e) => { readFiles(e.target.files); e.target.value = ""; }} />
          <div className="an-drop-fields">
            <label>
              <span>Your company is in</span>
              <select className="iv-select-d" value={home} onChange={(e) => setHome(e.target.value)}>
                {Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            {(!demo || log.length > 0) && (
              <div className="an-drop-links">
                <button onClick={loadDemo}>{demo ? "Reset demo" : "Back to demo"}</button>
              </div>
            )}
          </div>
          <div aria-live="polite">
            {notice && <p className={`an-notice an-notice-${notice.kind}`}>{notice.text}</p>}
          </div>
          <p className="an-drop-foot">
            <span className="an-lock" aria-hidden="true">●</span> The PDF stays in your browser. Its text is sent to
            Anthropic&apos;s AI to be read. FoundrBooks doesn&apos;t store it. Only use invoices you&apos;re allowed to share.
          </p>
        </div>
      </header>

      <section className="an-cockpit" aria-label="Invoice queue">
        <div className="an-wrap">
          {!queue.length ? (
            <p className="an-empty">Loading…</p>
          ) : (
            <>
              <div className="iv-kpis">
                <Kpi k="To review" v={open.length} />
                <Kpi k="Blocked" v={blocked.length} hot={blocked.length > 0} />
                <Kpi k="Value blocked" v={sumOf(blocked)} hot={blocked.length > 0} />
                <Kpi k="Approved" v={sumOf(approved)} />
              </div>

              <div className="iv-desk">
                <div className="iv-list">
                  {queue.map((i) => {
                    const s = stateOf(i);
                    return (
                      <button key={i.id} className={`iv-row${i.id === selected ? " is-on" : ""}`} aria-pressed={i.id === selected} onClick={() => choose(i.id)}>
                        <span className="iv-row-main">
                          <strong>{i.invoice.supplier || i.file}</strong>
                          <span>{i.invoice.number}</span>
                        </span>
                        <span className="iv-row-side">
                          <strong>{amount(i)}</strong>
                          <span className={`iv-state iv-${s.key}`}>{s.label}</span>
                        </span>
                      </button>
                    );
                  })}
                  {approved.length > 0 && <button className="iv-export" onClick={download}>Download approved (CSV)</button>}
                </div>

                <div className="iv-detail" ref={detailRef}>
                  {current && (
                    <Detail
                      item={current}
                      demo={demo}
                      reason={reason}
                      setReason={setReason}
                      onDecide={decide}
                      onTrust={trustSupplier}
                      onBank={updateBank}
                      onRecode={recode}
                      log={log.filter((l) => l.id === current.id)}
                    />
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="an-wrap iv-how">
        <h2 className="an-h2">AI reads. Code checks. You decide.</h2>
        <div className="h-steps">
          <div className="h-step">
            <h3>It has to be on the page</h3>
            <p>Every total, invoice number and IBAN the AI returns must be printed on the PDF. If it isn&apos;t, the invoice is blocked.</p>
          </div>
          <div className="h-step">
            <h3>Changed bank details stop dead</h3>
            <p>A new account for a known supplier is a classic scam. You can&apos;t approve it until you&apos;ve recorded how you checked.</p>
          </div>
          <div className="h-step">
            <h3>Nothing is paid or posted</h3>
            <p>You get a spreadsheet of what you approved, coded and ready for your books. Nothing is saved when you close the page.</p>
          </div>
        </div>
        <p className="an-fine">
          It&apos;s a second pair of eyes, not a guarantee. Want someone to run your payables properly?{" "}
          <a href={mailto("Accounts payable")}>Book a call</a>, or see your runway with the <Link to="/analyst">AI Analyst</Link>.
        </p>
      </section>
      <Footer />
    </div>
  );
}

function sumOf(list) {
  const byCurrency = {};
  list.forEach(({ invoice: v }) => { byCurrency[v.currency || "EUR"] = (byCurrency[v.currency || "EUR"] || 0) + v.total; });
  return Object.entries(byCurrency).map(([c, t]) => euros(t, c)).join(" + ") || euros(0);
}

function Kpi({ k, v, hot }) {
  return (
    <div className={`an-kpi${hot ? " is-hot" : ""}`}>
      <span className="an-kpi-k">{k}</span>
      <span className="an-kpi-v">{v}</span>
    </div>
  );
}

function Detail({ item, demo, reason, setReason, onDecide, onTrust, onBank, onRecode, log }) {
  const v = item.invoice;
  const s = stateOf(item);
  const has = (code) => item.flags.some((f) => f.code === code);
  const noReason = !reason.trim();
  const isBlocked = s.key === "blocked";
  const money = (c) => euros(c, v.currency || "EUR");

  return (
    <>
      <div className="iv-detail-head">
        <div>
          <p className="an-kicker">{item.file}</p>
          <h2 className="an-screen-title">{v.supplier || "Supplier not found"}</h2>
        </div>
        <span className={`iv-state iv-state-lg iv-${s.key}`}>{s.label}</span>
      </div>

      {item.flags.length ? (
        <ul className="iv-flags">
          {item.flags.map((f, i) => (
            <li key={i} className={`iv-flag iv-flag-${f.severity}`}>
              <strong>{f.severity === "block" ? "Must fix" : "Check"}</strong>
              <span>{f.message}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="iv-clear">Every check passed.</p>
      )}

      {item.status === "open" && (
        <div className="iv-decide">
          <label>
            <span>{isBlocked ? "What did you check, or why reject it?" : "Reason"}</span>
            <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={s.key === "ready" ? "Optional" : "Needed"} />
          </label>
          <div className="iv-actions">
            <button className="iv-go" disabled={isBlocked || (s.key === "check" && noReason)} onClick={() => onDecide("approved")}>Approve</button>
            <button className="iv-no" disabled={noReason} onClick={() => onDecide("rejected")}>Reject</button>
            {has("unknown_vendor") && v.supplier && <button className="iv-no" disabled={noReason} onClick={onTrust}>Add as supplier</button>}
            {has("bank_changed") && <button className="iv-no" disabled={noReason} onClick={onBank}>I&apos;ve phoned them, update it</button>}
          </div>
        </div>
      )}

      <div className="iv-sheet">
        <div className="iv-sheet-top">
          <strong>{v.supplier}</strong>
          <span>{demo ? "Sample invoice" : "What the AI read"}</span>
        </div>
        <dl>
          {[["Invoice", v.number], ["Date", v.date], ["Due", v.due], ["VAT number", v.vatNumber], ["Order", v.po], ["IBAN", v.iban]].map(([k, x]) =>
            x ? <div key={k}><dt>{k}</dt><dd>{x}</dd></div> : null
          )}
        </dl>
        <div className="an-table-wrap">
          <table className="an-table">
            <thead><tr><th>Item</th><th className="an-r">Net</th><th>Account</th></tr></thead>
            <tbody>
              {v.lines.map((l, n) => (
                <tr key={n}>
                  <td>{l.description}<small>{l.quantity} × {l.unitPrice.toFixed(2)}, VAT {l.vatRate}%</small></td>
                  <td className="an-r">{money(l.net)}</td>
                  <td>
                    <select value={l.account} disabled={item.status !== "open"} aria-label={`Account for ${l.description}`} onChange={(e) => onRecode(n, e.target.value)}>
                      {!l.account && <option value="">Choose</option>}
                      {Object.entries(ACCOUNTS).map(([c, name]) => <option key={c} value={c}>{name}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Net</td><td className="an-r">{money(v.net)}</td><td /></tr>
              <tr><td>VAT</td><td className="an-r">{money(v.vat)}</td><td /></tr>
              <tr className="iv-total"><td>Total</td><td className="an-r">{money(v.total)}</td><td /></tr>
            </tfoot>
          </table>
        </div>
        {item.url && <a className="iv-open" href={item.url} target="_blank" rel="noopener noreferrer">Open the original PDF ↗</a>}
      </div>

      {log.length > 0 && (
        <ol className="iv-log">
          {log.map((l, i) => (
            <li key={i}>
              <span>{l.at.toLocaleTimeString("en-IE", { hour: "2-digit", minute: "2-digit" })}</span>
              <strong>{l.action}</strong> {l.detail}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
