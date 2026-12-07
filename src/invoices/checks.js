// The controls behind /invoices. Plain arithmetic and lookups, no AI.
//
// The AI copies what is printed on an invoice. This file decides whether to
// believe it. Each check returns flags:
//   block — cannot be approved until it is fixed
//   warn  — a person can approve it, but has to say why

export const ACCOUNTS = {
  412: "Consulting and contractors",
  461: "Office supplies",
  463: "Hosting and infrastructure",
  465: "Software subscriptions",
  493: "Travel",
  429: "Other costs",
};

const ROUNDING = 2; // cents: suppliers round VAT per line or per invoice
const PRICE_TOLERANCE = 1.02;
const DAY = 24 * 60 * 60 * 1000;

// Rates that can appear on a domestic invoice. REVIEW after every Budget.
const VAT_RATES = { IE: [23, 13.5, 9, 4.8, 0], GB: [20, 5, 0] };

const flag = (severity, code, message) => ({ severity, code, message });

/** "LH-2026-0114", "lh 2026 0114" and "LH2026/0114" are the same invoice. */
export const normal = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

const supplierKey = (s) =>
  String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
    .filter((w) => w && !["ltd", "limited", "gmbh", "plc", "dac"].includes(w)).join(" ");

/** Exact cents from a printed decimal such as "1234.5". Throws on anything else. */
export function toCents(value) {
  const m = String(value).replace(/,/g, "").trim().match(/^(-?)(\d{1,10})(?:\.(\d{1,2})0*)?$/);
  if (!m) throw new Error(`Not an amount: ${value}`);
  const cents = Number(m[2]) * 100 + Number((m[3] || "").padEnd(2, "0"));
  return m[1] && cents ? -cents : cents;
}

const toNumber = (value, name) => {
  const text = String(value).replace(/,/g, "").replace(/%$/, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw new Error(`Not a number (${name}): ${value}`);
  return Number(text);
};

export const euros = (cents, currency = "EUR") =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency }).format(cents / 100);

/** Turn the reader's strings into an invoice, refusing anything malformed. */
export function parseInvoice(raw) {
  const text = (k) => String(raw[k] ?? "").trim();
  const day = (k) => {
    const v = text(k);
    const t = Date.parse(`${v}T00:00:00Z`);
    if (v && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v)) {
      throw new Error(`Not a date: ${v}`);
    }
    return v;
  };
  if (!Array.isArray(raw.lines)) throw new Error("No invoice lines");
  const currency = text("currency").toUpperCase();
  return {
    supplier: text("supplier"),
    vatNumber: normal(text("vatNumber")),
    iban: normal(text("iban")),
    number: text("number"),
    po: text("po").toUpperCase(),
    date: day("date"),
    due: day("due"),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : "",
    net: toCents(raw.net),
    vat: toCents(raw.vat),
    total: toCents(raw.total),
    lines: raw.lines.map((l) => ({
      description: String(l.description ?? "").trim(),
      quantity: toNumber(l.quantity, "quantity"),
      unitPrice: toNumber(l.unitPrice, "price"),
      vatRate: toNumber(l.vatRate, "VAT rate"),
      net: toCents(l.net),
      account: ACCOUNTS[l.account] ? String(l.account) : "",
    })),
  };
}

export function findVendor(inv, vendors) {
  return (
    (inv.vatNumber && vendors.find((v) => v.vatNumber === inv.vatNumber)) ||
    vendors.find((v) => supplierKey(v.name) && supplierKey(v.name) === supplierKey(inv.supplier)) ||
    null
  );
}

/** IBAN check digits (ISO 7064, mod 97). Catches most typing and reading errors. */
export function ibanValid(iban) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  let rest = 0;
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

const countryOf = (inv, vendor) => {
  const prefix = (inv.vatNumber || vendor?.vatNumber || "").match(/^[A-Z]{2}(?=.*\d)/)?.[0];
  return { XI: "GB", EL: "GR" }[prefix] || prefix || null;
};

function checkArithmetic(inv) {
  const out = [];
  const eur = (c) => euros(c, inv.currency || "EUR");
  if (inv.total <= 0) out.push(flag("block", "not_a_bill", "The total is zero or negative. Credit notes need handling by hand."));
  if (!inv.lines.length) return [...out, flag("block", "no_lines", "No invoice lines were read.")];
  inv.lines.forEach((l, i) => {
    const expected = Math.round(l.quantity * l.unitPrice * 100 + 1e-6);
    if (Math.abs(expected - l.net) > ROUNDING) {
      out.push(flag("block", "line_total", `Line ${i + 1}: ${l.quantity} × ${l.unitPrice} is ${eur(expected)}, but the invoice says ${eur(l.net)}.`));
    }
  });
  const net = inv.lines.reduce((s, l) => s + l.net, 0);
  if (Math.abs(net - inv.net) > ROUNDING) out.push(flag("block", "net_total", `The lines add up to ${eur(net)}, but the net total says ${eur(inv.net)}.`));
  const vat = Math.round(inv.lines.reduce((s, l) => s + (l.net * l.vatRate) / 100, 0));
  if (Math.abs(vat - inv.vat) > ROUNDING * inv.lines.length) {
    out.push(flag("block", "vat_total", `VAT works out at ${eur(vat)}, but the invoice says ${eur(inv.vat)}.`));
  }
  if (inv.net + inv.vat !== inv.total) {
    out.push(flag("block", "gross_total", `Net plus VAT is ${eur(inv.net + inv.vat)}, but the total says ${eur(inv.total)}.`));
  }
  return out;
}

function checkSupplier(inv, vendor, home, today) {
  const out = [];
  if (!vendor) {
    out.push(flag("block", "unknown_vendor", `${inv.supplier || "This supplier"} isn't on your supplier list. Check they're genuine before you add them.`));
  } else if (inv.iban && vendor.iban && inv.iban !== vendor.iban) {
    out.push(flag("block", "bank_changed", `The bank account ends ${inv.iban.slice(-4)}. The one on file for ${vendor.name} ends ${vendor.iban.slice(-4)}. Phone them on a number you already have, not one from this invoice.`));
  }
  if (inv.iban && !ibanValid(inv.iban)) out.push(flag("warn", "iban_invalid", "The IBAN fails its own check digits. It may be mistyped."));
  if (!normal(inv.number)) out.push(flag("block", "no_number", "There's no invoice number, so duplicates can't be spotted."));
  if (!inv.currency) out.push(flag("block", "no_currency", "The currency isn't clear."));
  if (!inv.date) out.push(flag("block", "no_date", "There's no invoice date."));
  else if (Date.parse(inv.date) > today) out.push(flag("warn", "future_date", `It's dated in the future (${inv.date}).`));
  else if (Date.parse(inv.date) < today - 365 * DAY) out.push(flag("warn", "old_date", `It's more than a year old (${inv.date}).`));

  const country = countryOf(inv, vendor);
  if (inv.vat > 0 && !inv.vatNumber) out.push(flag("warn", "no_vat_number", "VAT is charged but there's no supplier VAT number, so you may not be able to reclaim it."));
  if (country && country !== home) {
    out.push(
      inv.vat === 0
        ? flag("warn", "reverse_charge", "A foreign supplier charged no VAT. Check whether you need to account for it under the reverse charge.")
        : flag("warn", "foreign_vat", "A foreign supplier charged VAT. You usually can't reclaim that on your normal VAT return.")
    );
  } else if (country === home) {
    const odd = [...new Set(inv.lines.map((l) => l.vatRate))].filter((r) => !VAT_RATES[home].includes(r));
    if (odd.length) out.push(flag("warn", "vat_rate", `VAT at ${odd.join("%, ")}% isn't a usual rate.`));
  }
  return out;
}

function checkDuplicates(inv, vendor, others) {
  const out = [];
  for (const o of others) {
    const same = vendor ? findVendor(o.invoice, [vendor]) : supplierKey(o.invoice.supplier) === supplierKey(inv.supplier);
    if (!same) continue;
    if (normal(inv.number) && normal(inv.number) === normal(o.invoice.number)) {
      out.push(flag("block", "duplicate", `You already have this one: same supplier and number as ${o.invoice.number} (${o.file}).`));
    } else if (inv.total === o.invoice.total && Math.abs(Date.parse(inv.date) - Date.parse(o.invoice.date)) <= 45 * DAY) {
      out.push(flag("warn", "possible_duplicate", `Same supplier and amount as ${o.invoice.number}. Make sure it isn't the same bill.`));
    }
  }
  return out;
}

/**
 * Three-way match: invoice against order (price) and goods received (quantity).
 * Quantities are cumulative, because two invoices that each look fine can still
 * bill for more than arrived.
 */
function checkOrder(inv, vendor, orders, others) {
  if (!vendor) return [];
  if (!inv.po) return vendor.poRequired ? [flag("block", "po_missing", `${vendor.name} needs a purchase order and none is quoted.`)] : [];
  const lines = orders.filter((o) => o.po === inv.po && o.vendorId === vendor.id);
  // No order list for this supplier (an uploaded invoice): nothing to match against.
  if (!lines.length) return vendor.poRequired ? [flag("block", "po_unknown", `${inv.po} isn't an open order for ${vendor.name}.`)] : [];

  const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const billed = (invoice, o) => invoice.lines.filter((l) => key(l.description) === key(o.description)).reduce((s, l) => s + l.quantity, 0);
  const out = [];
  for (const l of inv.lines) {
    const o = lines.find((x) => key(x.description) === key(l.description));
    if (!o) out.push(flag("block", "po_line", `“${l.description}” isn't on ${inv.po}.`));
    else if (l.unitPrice > o.unitPrice * PRICE_TOLERANCE) {
      out.push(flag("block", "po_price", `${l.description}: billed at ${euros(l.unitPrice * 100, inv.currency)} each, but you ordered at ${euros(o.unitPrice * 100, inv.currency)}.`));
    }
  }
  for (const o of lines) {
    const now = billed(inv, o);
    const before = others.filter((x) => x.invoice.po === inv.po).reduce((s, x) => s + billed(x.invoice, o), 0);
    if (now && now + before > o.received) {
      out.push(flag("block", "po_quantity", `${o.description}: billed for ${now}${before ? `, plus ${before} already billed` : ""}, but only ${o.received} arrived.`));
    }
  }
  return out;
}

/**
 * The control on the AI. Every key figure it returns must be printed in the
 * PDF's own text, so a made-up amount is stopped even if it adds up.
 */
function checkOnPage(inv, pageText) {
  const printed = new Set();
  for (const raw of pageText.match(/\d[\d.,]*/g) || []) {
    let t = raw.replace(/[.,]+$/, "");
    if (/,\d{2}$/.test(t)) t = t.replace(/\./g, "").replace(",", "."); // 1.234,56
    t = t.replace(/,/g, "");
    if (/^\d{1,10}(\.\d{1,2})?$/.test(t)) printed.add(toCents(t));
  }
  const out = [];
  for (const [name, cents] of [["net total", inv.net], ["VAT total", inv.vat], ["total", inv.total]]) {
    if (cents !== 0 && !printed.has(Math.abs(cents))) out.push(flag("block", "not_on_page", `The ${name} (${euros(cents, inv.currency || "EUR")}) isn't printed on the invoice.`));
  }
  const page = normal(pageText);
  for (const [name, value] of [["invoice number", inv.number], ["IBAN", inv.iban]]) {
    if (value && !page.includes(normal(value))) out.push(flag("block", "not_on_page", `The ${name} (${value}) isn't printed on the invoice.`));
  }
  return out;
}

/**
 * Run every check on one invoice.
 * `others` is everything that arrived earlier and wasn't rejected, so the
 * original stays clean and the copy is the one that gets stopped.
 */
export function runChecks(item, { vendors, orders, others, home = "IE", today = Date.now() }) {
  const inv = item.invoice;
  const vendor = findVendor(inv, vendors);
  return [
    ...checkSupplier(inv, vendor, home, today),
    ...checkArithmetic(inv),
    ...checkDuplicates(inv, vendor, others),
    ...checkOrder(inv, vendor, orders, others),
    ...checkOnPage(inv, item.text),
    ...inv.lines.flatMap((l, i) => (l.account ? [] : [flag("block", "uncoded", `Line ${i + 1} needs an account.`)])),
  ];
}

/** Check the whole queue. An approved invoice counts whatever order it arrived in. */
export function checkAll(items, context) {
  return items.map((item, i) => ({
    ...item,
    flags: runChecks(item, {
      ...context,
      others: items.filter((o, j) => j !== i && o.status !== "rejected" && (j < i || o.status === "approved")),
    }),
  }));
}

const cell = (v) => {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // stop spreadsheets running it as a formula
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(items) {
  const head = ["Supplier", "Invoice number", "Date", "Due", "Currency", "Description", "Quantity", "Unit price", "VAT rate %", "Net", "Account code", "Account", "Approval note"];
  const rows = items.flatMap(({ invoice: v, note }) =>
    v.lines.map((l) => [v.supplier, v.number, v.date, v.due, v.currency, l.description, l.quantity, l.unitPrice, l.vatRate, (l.net / 100).toFixed(2), l.account, ACCOUNTS[l.account], note || ""])
  );
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}
