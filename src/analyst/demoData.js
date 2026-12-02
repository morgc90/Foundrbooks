// src/analyst/demoData.js — a fictional Dublin SaaS company so the Analyst
// can be tried without uploading anything. Deterministic: the same months
// always produce the same numbers, so screenshots and demos stay stable.

import { addMonths } from "./finance";

export const DEMO_COMPANY = "Tidewell Software Ltd (demo)";
export const DEMO_CASH = 505000;
export const DEMO_CURRENCY = "EUR";

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const day = (key, d) => `${key}-${String(d).padStart(2, "0")}`;

/** Twelve full months ending with the month before `today`. */
export function demoTransactions(today = new Date()) {
  const thisMonth = `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}`;
  const first = addMonths(thisMonth, -12);
  const r = rng(42);
  const tx = [];
  const add = (date, description, amount, category) =>
    tx.push({ date, description, amount: Math.round(amount * 100) / 100, category });

  for (let i = 0; i < 12; i++) {
    const k = addMonths(first, i);
    // Revenue: ~€14k MRR compounding ~7% a month, paid out by Stripe weekly,
    // plus an annual-upfront enterprise deal in month 8.
    const mrr = 14000 * Math.pow(1.06, i) * (0.97 + r() * 0.06);
    [3, 10, 17, 24].forEach((d) => add(day(k, d), "STRIPE PAYMENTS UK LTD PAYOUT", mrr / 4, "Revenue"));
    if (i === 8) add(day(k, 14), "Invoice 1042 paid - Harbourline Logistics annual", 21600, "Revenue");

    // Team: 5 people, a 6th from month 5, a 7th from month 9.
    const heads = 5 + (i >= 5 ? 1 : 0) + (i >= 9 ? 1 : 0);
    const gross = heads * 6200;
    add(day(k, 25), "BRIGHTPAY NET SALARIES", -gross * 0.72, "Payroll");
    add(day(k, 14), "REVENUE COMMISSIONERS PAYE/PRSI/USC", -(gross * 0.28 + gross * 0.114), "Tax");
    add(day(k, 26), "IRISH LIFE PENSION CONTRIBUTIONS", -heads * 310, "Payroll");

    add(day(k, 2), "AWS EMEA", -(1900 + i * 160 + r() * 300), "Hosting");
    add(day(k, 5), "VERCEL INC", -(140 + r() * 40), "Hosting");
    add(day(k, 6), "GOOGLE WORKSPACE", -(heads * 13.6), "Software");
    add(day(k, 8), "SLACK TECHNOLOGIES", -(heads * 8.75), "Software");
    add(day(k, 9), "GITHUB INC", -(heads * 21), "Software");
    add(day(k, 11), "HUBSPOT IRELAND", -820, "Software");
    add(day(k, 12), "ANTHROPIC PBC API", -(380 + i * 95 + r() * 120), "Software");
    add(day(k, 1), "DOGPATCH LABS DESK RENT", -2400, "Rent & office");
    add(day(k, 18), "GOOGLE ADS", -(2600 + (i >= 6 ? 2400 : 0) + r() * 700), "Marketing");
    add(day(k, 20), "LINKEDIN ADS", -(900 + r() * 400), "Marketing");
    add(day(k, 28), "FOUNDRBOOKS GROWTH PLAN", -249, "Professional fees");
    add(day(k, 28), "AIB ACCOUNT FEES", -(18 + r() * 12), "Bank fees");
    if (i >= 3 && i <= 6) add(day(k, 21), "DEEL CONTRACTOR - DESIGN", -5800, "Contractors");
    if (i % 3 === 1) add(day(k, 16), "AER LINGUS / HOTEL - CUSTOMER VISITS", -(1100 + r() * 900), "Travel");
    if (i === 10) add(day(k, 19), "SAASTR EUROPA SPONSORSHIP", -9500, "Marketing");

    // Seed round lands in the first month.
    if (i === 0) add(day(k, 15), "SEED ROUND - SHARE SUBSCRIPTION (FRONTLINE / ANGELS)", 900000, "Funding");
  }
  return tx.sort((a, b) => a.date.localeCompare(b.date));
}

/** The same data as a CSV, offered as a download so founders see the format. */
export function demoCsv(today) {
  const rows = demoTransactions(today).map((t) =>
    [t.date, `"${t.description}"`, t.amount.toFixed(2), t.category].join(",")
  );
  return ["Date,Description,Amount,Category", ...rows].join("\n");
}
