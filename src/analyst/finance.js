// src/analyst/finance.js — the numbers engine behind /analyst.
//
// Everything here is deterministic and runs in the browser. The AI never
// does arithmetic: it receives the figures this file computes and writes
// commentary around them. That split is deliberate — a language model that
// "calculates" runway will eventually get it wrong in front of an investor.

export const CATEGORIES = [
  "Revenue",
  "Payroll",
  "Contractors",
  "Software",
  "Hosting",
  "Marketing",
  "Rent & office",
  "Tax",
  "Professional fees",
  "Travel",
  "Bank fees",
  "Other costs",
  "Funding",
  "Transfer",
];

// Excluded from revenue and burn: money that moves cash without being trading.
export const NON_OPERATING = new Set(["Funding", "Transfer"]);

// Keyword rules, checked in order. First match wins.
const RULES = [
  [/stripe|paddle|chargebee|gocardless.*payout|shopify payout|invoice.*paid|customer|subscription income|sales/i, "Revenue"],
  [/seed|series [a-z]|equity|share subscription|investor|enterprise ireland.*(grant|investment)|safe note|convertible/i, "Funding"],
  [/own account|transfer to|transfer from|savings|internal transfer|\btfr\b/i, "Transfer"],
  [/payroll|salary|salaries|wages|net pay|brightpay|thesaurus|pension/i, "Payroll"],
  [/revenue commissioners|\bros\b|hmrc|paye|prsi|usc|vat payment|corporation tax|\bct1\b/i, "Tax"],
  [/upwork|deel|contractor|freelance|toptal|fiverr/i, "Contractors"],
  [/aws|amazon web services|google cloud|gcp|azure|vercel|heroku|digitalocean|cloudflare|netlify|supabase|mongodb/i, "Hosting"],
  [/slack|notion|github|atlassian|jira|figma|google workspace|gsuite|microsoft 365|xero|quickbooks|hubspot|zoom|linear|openai|anthropic|intercom|canva|1password/i, "Software"],
  [/google ads|facebook|meta ads|linkedin|twitter ads|x ads|tiktok|marketing|agency|sponsorship/i, "Marketing"],
  [/rent|wework|regus|dogpatch|office|landlord|electricity|esb|bord gais|broadband|eir\b|virgin media/i, "Rent & office"],
  [/accountant|solicitor|legal|law firm|audit|cro filing|companies house|foundrbooks/i, "Professional fees"],
  [/ryanair|aer lingus|british airways|hotel|airbnb|uber|bolt|freenow|irish rail|train|booking\.com/i, "Travel"],
  [/bank fee|account fee|charges|interest charged|fx fee|stamp duty/i, "Bank fees"],
];

export function categorise(description, amount) {
  for (const [re, cat] of RULES) {
    if (re.test(description || "")) {
      // A refund from a supplier shouldn't count as revenue, and a payout
      // labelled "Stripe" that is negative is a fee or a refund.
      if (cat === "Revenue" && amount < 0) return "Other costs";
      return cat;
    }
  }
  return amount > 0 ? "Revenue" : "Other costs";
}

// ---------------------------------------------------------------- CSV import

function splitCsvLine(line, delim) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseAmount(s) {
  if (s == null) return NaN;
  let t = String(s).trim();
  if (!t) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (/(DR|CR)$/i.test(t)) { neg = /DR$/i.test(t); t = t.replace(/(DR|CR)$/i, ""); }
  t = t.replace(/[€£$\s]/g, "");
  // 1.234,56 (continental) vs 1,234.56
  if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  const n = parseFloat(t);
  return neg ? -Math.abs(n) : n;
}

function parseDate(s) {
  const t = String(s || "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/); // Irish/UK: day first
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return iso(y, +m[2], +m[1]);
  }
  m = t.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{2,4})/); // 03 Mar 2026
  if (m) {
    const mon = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[2].toLowerCase()) / 3 + 1;
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (mon > 0) return iso(y, mon, +m[1]);
  }
  return null;
}

const iso = (y, mo, d) =>
  mo >= 1 && mo <= 12 && d >= 1 && d <= 31
    ? `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`
    : null;

// Patterns are in priority order: the first pattern that matches any header
// wins, so "Posted Transactions Date" beats "Posted Account" for the date.
const find = (headers, patterns) => {
  for (const p of patterns) {
    const i = headers.findIndex((h) => p.test(h));
    if (i >= 0) return i;
  }
  return -1;
};

/**
 * Parse a bank or ledger export. Handles the common shapes from AIB, BOI,
 * Revolut, Wise, Starling, Monzo, Xero/QuickBooks account transactions:
 * a single signed Amount column, or separate money-in / money-out columns.
 * Returns { transactions, warnings, closingBalance } — closingBalance is
 * the bank's own running balance on the last day, when the file has one.
 */
export function parseCsv(text) {
  const lines = String(text).replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error("That file looks empty.");

  const delim = [",", ";", "\t"].sort(
    (a, b) => lines[0].split(b).length - lines[0].split(a).length
  )[0];

  // Some banks put a few lines of preamble above the header row.
  let headerRow = lines.findIndex((l) => /date/i.test(l));
  if (headerRow < 0) throw new Error("Couldn't find a header row with a Date column.");
  const headers = splitCsvLine(lines[headerRow], delim).map((h) => h.toLowerCase());

  const iDate = find(headers, [/^date$/, /transaction date/, /transactions date/, /completed date/, /date/]);
  const iDesc = find(headers, [/description/, /narrative/, /details/, /payee/, /merchant/, /name/, /reference/]);
  const iAmt = find(headers, [/^amount$/, /amount \(/, /^value$/, /^amount/]);
  const iIn = find(headers, [/money in/, /paid in/, /credit/, /^in$/, /receipts?/]);
  const iOut = find(headers, [/money out/, /paid out/, /debit/, /^out$/, /payments?$/]);
  const iCat = find(headers, [/^category$/, /account code/, /^account$/]);
  const iBal = find(headers, [/^balance$/, /running balance/, /balance/]);

  if (iDate < 0) throw new Error("Couldn't find a Date column.");
  if (iAmt < 0 && iIn < 0 && iOut < 0) throw new Error("Couldn't find an Amount (or Money in / Money out) column.");

  const transactions = [];
  const balances = []; // [date, balance, fileIndex]
  let skipped = 0;
  for (const [fileIndex, line] of lines.slice(headerRow + 1).entries()) {
    const cells = splitCsvLine(line, delim);
    const date = parseDate(cells[iDate]);
    if (date && iBal >= 0) {
      const b = parseAmount(cells[iBal]);
      if (!Number.isNaN(b)) balances.push([date, b, fileIndex]);
    }
    let amount;
    if (iAmt >= 0 && cells[iAmt] !== "" && !Number.isNaN(parseAmount(cells[iAmt]))) {
      amount = parseAmount(cells[iAmt]);
    } else {
      const inn = iIn >= 0 ? parseAmount(cells[iIn]) : NaN;
      const out = iOut >= 0 ? parseAmount(cells[iOut]) : NaN;
      amount = (Number.isNaN(inn) ? 0 : Math.abs(inn)) - (Number.isNaN(out) ? 0 : Math.abs(out));
    }
    if (!date || Number.isNaN(amount) || amount === 0) { skipped++; continue; }
    const description = iDesc >= 0 ? cells[iDesc] : "";
    const given = iCat >= 0 ? matchCategory(cells[iCat]) : null;
    transactions.push({ date, description, amount: round2(amount), category: given || categorise(description, amount) });
  }

  if (!transactions.length) throw new Error("No usable transactions found in that file.");
  // Banks export newest-first or oldest-first; note which before sorting so
  // the closing balance comes from the right row on the last day.
  const newestFirst = transactions[0].date > transactions[transactions.length - 1].date;
  transactions.sort((a, b) => a.date.localeCompare(b.date));

  let closingBalance = null;
  if (balances.length) {
    const lastDate = balances.reduce((d, b) => (b[0] > d ? b[0] : d), "");
    const onLast = balances.filter((b) => b[0] === lastDate);
    closingBalance = round2((newestFirst ? onLast[0] : onLast[onLast.length - 1])[1]);
  }

  const warnings = [];
  if (skipped) warnings.push(`${skipped} row${skipped === 1 ? "" : "s"} skipped (no date or amount).`);
  const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
  if (months.size < 3) warnings.push("Less than three months of data — burn and growth figures will be rough.");
  return { transactions, warnings, closingBalance };
}

function matchCategory(s) {
  if (!s) return null;
  const hit = CATEGORIES.find((c) => c.toLowerCase() === String(s).trim().toLowerCase());
  return hit || null;
}

// ------------------------------------------------------------------ metrics

export const round2 = (n) => Math.round(n * 100) / 100;
const sum = (a) => a.reduce((x, y) => x + y, 0);
const avg = (a) => (a.length ? sum(a) / a.length : 0);
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

export function monthKey(d) { return d.slice(0, 7); }

export function addMonths(key, n) {
  const [y, m] = key.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

export function monthLabel(key, long = false) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-IE", {
    month: long ? "long" : "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Roll transactions up into calendar months. A trailing partial month (data
 * ends before the 25th) is dropped from the averages but kept for cash.
 */
export function monthly(transactions) {
  if (!transactions.length) return [];
  const first = monthKey(transactions[0].date);
  const last = monthKey(transactions[transactions.length - 1].date);
  const rows = [];
  for (let k = first; k <= last; k = addMonths(k, 1)) {
    rows.push({ month: k, revenue: 0, costs: 0, funding: 0, transfers: 0, byCategory: {} });
  }
  const idx = Object.fromEntries(rows.map((r, i) => [r.month, i]));
  for (const t of transactions) {
    const r = rows[idx[monthKey(t.date)]];
    r.byCategory[t.category] = (r.byCategory[t.category] || 0) + t.amount;
    if (t.category === "Funding") r.funding += t.amount;
    else if (t.category === "Transfer") r.transfers += t.amount;
    else if (t.category === "Revenue") r.revenue += t.amount;
    else r.costs += -t.amount; // costs positive; refunds reduce them
  }
  for (const r of rows) {
    r.revenue = round2(r.revenue);
    r.costs = round2(r.costs);
    r.funding = round2(r.funding);
    r.transfers = round2(r.transfers);
    r.netBurn = round2(r.costs - r.revenue); // positive = burning
    r.netCash = round2(r.revenue - r.costs + r.funding + r.transfers);
    for (const c in r.byCategory) r.byCategory[c] = round2(r.byCategory[c]);
  }
  const lastDay = +transactions[transactions.length - 1].date.slice(8, 10);
  if (rows.length > 1 && lastDay < 25) rows[rows.length - 1].partial = true;
  return rows;
}

/**
 * Headline metrics. `cashToday` is what the founder says is in the bank now;
 * the month-end balances are worked backwards from it.
 */
export function metrics(transactions, cashToday) {
  const rows = monthly(transactions);
  const full = rows.filter((r) => !r.partial);
  const last3 = full.slice(-3);
  const prev3 = full.slice(-6, -3);
  const lastM = full[full.length - 1];
  const prevM = full[full.length - 2];

  // Month-end cash, worked back from today's balance.
  let bal = cashToday;
  for (let i = rows.length - 1; i >= 0; i--) {
    rows[i].closingCash = round2(bal);
    bal -= rows[i].netCash;
  }

  const avgBurn = avg(last3.map((r) => r.netBurn));
  const avgRevenue = avg(last3.map((r) => r.revenue));
  const avgCosts = avg(last3.map((r) => r.costs));

  // Typical monthly revenue growth: the MEDIAN month-on-month change over
  // the last six full months. A median shrugs off one-off lumps — an annual
  // upfront invoice would otherwise read as +100% then −40%.
  const changes = [];
  for (let i = Math.max(1, full.length - 6); i < full.length; i++) {
    if (full[i - 1].revenue > 0) changes.push(full[i].revenue / full[i - 1].revenue - 1);
  }
  const growth = changes.length ? median(changes) : null;

  const runwayMonths = avgBurn > 0 ? cashToday / avgBurn : Infinity;

  // Category drift: last 3 months vs the 3 before. This is what the AI uses
  // to explain *why* burn moved.
  const cats = new Set(full.flatMap((r) => Object.keys(r.byCategory)));
  const drift = [];
  for (const c of cats) {
    if (NON_OPERATING.has(c) || c === "Revenue") continue;
    const now = avg(last3.map((r) => r.byCategory[c] || 0));
    const before = prev3.length ? avg(prev3.map((r) => r.byCategory[c] || 0)) : null;
    drift.push({
      category: c,
      monthlyAvg: round2(Math.abs(now)),
      prevMonthlyAvg: before == null ? null : round2(Math.abs(before)),
      change: before == null ? null : round2(Math.abs(now) - Math.abs(before)),
    });
  }
  drift.sort((a, b) => b.monthlyAvg - a.monthlyAvg);

  const sinceStart = last3.length ? last3[0].month + "-01" : "";
  const bigOutflows = transactions
    .filter((t) => t.date >= sinceStart && t.amount < 0 && !NON_OPERATING.has(t.category))
    .sort((a, b) => a.amount - b.amount)
    .slice(0, 12)
    .map((t) => ({ date: t.date, description: t.description.slice(0, 60), amount: t.amount, category: t.category }));

  return {
    rows,
    period: rows.length ? { from: rows[0].month, to: rows[rows.length - 1].month } : null,
    lastFullMonth: lastM ? lastM.month : null,
    cashToday: round2(cashToday),
    lastMonthRevenue: lastM ? lastM.revenue : 0,
    prevMonthRevenue: prevM ? prevM.revenue : 0,
    lastMonthCosts: lastM ? lastM.costs : 0,
    avgRevenue3m: round2(avgRevenue),
    avgCosts3m: round2(avgCosts),
    avgNetBurn3m: round2(avgBurn),
    revenueGrowthMoM: growth == null ? null : Math.round(growth * 1000) / 1000,
    runwayMonths: Number.isFinite(runwayMonths) ? Math.round(runwayMonths * 10) / 10 : null,
    profitable: avgBurn <= 0,
    // Burn multiple = net burn ÷ net new ARR over the same period (the
    // Sacks definition: under 1.5 is good, over 3 is a warning). Net new
    // ARR comes from the typical growth rate rather than raw month
    // differences, for the same lumpiness reason as above.
    burnMultiple: (() => {
      if (!lastM || growth == null || growth <= 0 || avgBurn <= 0) return null;
      const added = (lastM.revenue - lastM.revenue / Math.pow(1 + growth, 3)) * 12;
      return added > 0 ? Math.round(((avgBurn * 3) / added) * 10) / 10 : null;
    })(),
    categories: drift,
    bigOutflows,
  };
}

// ----------------------------------------------------------------- forecast

// Employer social insurance on top of gross salary.
// IE: employer PRSI Class A higher rate 11.40% from 1 Oct 2026 (rising to
// 11.55% on 1 Oct 2027). UK: employer NIC 15% above the secondary threshold
// from April 2025 — 15% on the full salary overstates it slightly for lower
// salaries, which errs on the side of caution.
// REVIEW after every Budget / Autumn Statement.
export const EMPLOYER_ON_COST = { EUR: 0.114, GBP: 0.15 };

export const DEFAULT_SCENARIO = {
  hires: 0,
  salary: 70000,
  hireStartIn: 2, // months from now
  growth: null, // monthly revenue growth; null = use trailing rate
  costChange: 0, // % change to existing monthly costs, e.g. -10
  raise: 0,
  raiseIn: 6,
};

/**
 * Month-by-month cash projection from today. Revenue compounds at `growth`,
 * existing costs stay at the trailing 3-month average (adjusted by
 * costChange), and new hires layer on fully loaded.
 */
export function forecast(m, scenario, currency = "EUR", months = 24) {
  const s = { ...DEFAULT_SCENARIO, ...scenario };
  const trailing = m.revenueGrowthMoM == null ? 0 : m.revenueGrowthMoM;
  // Clamp: a lucky quarter shouldn't project 40% a month for two years.
  const g = s.growth == null ? Math.max(-0.1, Math.min(0.15, trailing)) : s.growth;
  const onCost = EMPLOYER_ON_COST[currency] ?? EMPLOYER_ON_COST.EUR;
  const hireMonthly = (s.hires * s.salary * (1 + onCost)) / 12;
  const baseCosts = m.avgCosts3m * (1 + s.costChange / 100);
  const start = m.lastFullMonth || (m.period && m.period.to);

  let cash = m.cashToday;
  let revenue = m.lastMonthRevenue || m.avgRevenue3m;
  let zeroMonth = null;
  let breakEvenMonth = null;
  const out = [];
  for (let i = 1; i <= months; i++) {
    revenue *= 1 + g;
    const costs = baseCosts + (i >= s.hireStartIn ? hireMonthly : 0);
    const funding = s.raise && i === s.raiseIn ? s.raise : 0;
    cash += revenue - costs + funding;
    const month = addMonths(start, i);
    if (zeroMonth == null && cash < 0) zeroMonth = month;
    if (breakEvenMonth == null && revenue >= costs) breakEvenMonth = month;
    out.push({ month, revenue: round2(revenue), costs: round2(costs), funding, cash: round2(cash) });
  }
  return { months: out, zeroMonth, breakEvenMonth, growthUsed: g, hireMonthlyCost: round2(hireMonthly), scenario: s };
}

// --------------------------------------------------------------- formatting

export function money(n, currency = "EUR", { compact = false } = {}) {
  if (n == null || Number.isNaN(n)) return "—";
  return new Intl.NumberFormat(currency === "GBP" ? "en-GB" : "en-IE", {
    style: "currency",
    currency,
    maximumFractionDigits: compact && Math.abs(n) >= 1000 ? 1 : 0,
    notation: compact && Math.abs(n) >= 10000 ? "compact" : "standard",
  }).format(n);
}

export const pct = (x, dp = 1) => (x == null ? "—" : `${(x * 100).toFixed(dp)}%`);

/**
 * The compact, number-only brief that goes to the AI. Raw transactions stay
 * in the browser; only monthly totals and the twelve largest recent outflows
 * leave it.
 */
export function aiContext({ company, currency, m, base, scen }) {
  return {
    company: company || "The company",
    currency,
    asOf: m.lastFullMonth ? monthLabel(m.lastFullMonth, true) : null,
    headline: {
      cashToday: m.cashToday,
      lastMonthRevenue: m.lastMonthRevenue,
      prevMonthRevenue: m.prevMonthRevenue,
      revenueGrowthMoM_median6m: m.revenueGrowthMoM,
      avgRevenue3m: m.avgRevenue3m,
      avgCosts3m: m.avgCosts3m,
      avgNetBurn3m: m.avgNetBurn3m,
      runwayMonthsAtCurrentBurn: m.runwayMonths,
      profitable: m.profitable,
      burnMultiple: m.burnMultiple,
    },
    monthly: m.rows.map((r) => ({
      month: r.month,
      partial: !!r.partial,
      revenue: r.revenue,
      costs: r.costs,
      netBurn: r.netBurn,
      funding: r.funding,
      closingCash: r.closingCash,
    })),
    costCategories3mVsPrior3m: m.categories.slice(0, 10),
    largestOutflowsLast3m: m.bigOutflows,
    forecastBaseline: summariseForecast(base),
    forecastScenario: scen ? summariseForecast(scen) : null,
  };
}

function summariseForecast(f) {
  return {
    assumptions: {
      monthlyRevenueGrowth: Math.round(f.growthUsed * 1000) / 1000,
      newHires: f.scenario.hires,
      salaryPerHire: f.scenario.salary,
      hiresStartInMonths: f.scenario.hireStartIn,
      addedMonthlyCostOfHires: f.hireMonthlyCost,
      existingCostChangePct: f.scenario.costChange,
      raise: f.scenario.raise,
      raiseInMonths: f.scenario.raiseIn,
    },
    cashRunsOut: f.zeroMonth,
    breakEven: f.breakEvenMonth,
    cashAt6m: f.months[5]?.cash,
    cashAt12m: f.months[11]?.cash,
    cashAt18m: f.months[17]?.cash,
  };
}
