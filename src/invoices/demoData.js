// A made-up inbox: two clean invoices and six with something to look at.
// Every company, VAT number and bank account here is invented.

import { normal, parseInvoice } from "./checks";

export const DEMO_VENDORS = [
  { id: "V1", name: "Larkfield Hosting Ltd", vatNumber: "IE1111111AA", iban: "IE64TEST00000000000101" },
  { id: "V2", name: "Copperleaf Office Supplies Ltd", vatNumber: "IE2222222BB", iban: "IE53TEST00000000000202", poRequired: true },
  { id: "V3", name: "Brightwater Design Studio", vatNumber: "IE3333333CC", iban: "IE42TEST00000000000303" },
  { id: "V4", name: "Nordhavn Cloud GmbH", vatNumber: "DE444444444", iban: "DE89000000000000000404" },
];

export const DEMO_ORDERS = [
  { po: "PO-1042", vendorId: "V2", description: "Height-adjustable desk", unitPrice: 320, received: 10 },
  { po: "PO-1042", vendorId: "V2", description: "Task chair", unitPrice: 145, received: 6 },
];

const line = (description, quantity, unitPrice, vatRate, account) => ({
  description, quantity, unitPrice, vatRate, account, net: (quantity * unitPrice).toFixed(2),
});

const INBOX = [
  { file: "hosting.pdf", vendor: 0, number: "LH-2026-0114", ago: 35, lines: [line("Managed hosting", 1, 480, 23, 463), line("Backup storage (GB)", 250, 0.12, 23, 463)] },
  { file: "desks-and-chairs.pdf", vendor: 1, number: "CL88120", ago: 32, po: "PO-1042", lines: [line("Height-adjustable desk", 10, 320, 23, 461), line("Task chair", 4, 145, 23, 461)] },
  { file: "hosting-resent.pdf", vendor: 0, number: "LH 2026 0114", ago: 35, lines: [line("Managed hosting", 1, 480, 23, 463), line("Backup storage (GB)", 250, 0.12, 23, 463)] },
  { file: "more-chairs.pdf", vendor: 1, number: "CL88197", ago: 18, po: "PO-1042", lines: [line("Task chair", 6, 159, 23, 461)] },
  { file: "brand-design.pdf", vendor: 2, number: "BW-310", ago: 25, iban: "IE48TEST00000000000777", lines: [line("Brand design, stage 2", 3, 650, 23, 412)] },
  { file: "directory-listing.pdf", supplier: "Quickserve Business Directory", number: "QBD-77120", ago: 17, iban: "IE73TEST00000000000909", lines: [line("Premium directory listing", 1, 395, 0, 429)] },
  { file: "illustrations.pdf", vendor: 2, number: "BW-314", ago: 12, total: "958.60", lines: [line("Website illustrations", 8, 90, 23, 412)] },
  { file: "monitoring-software.pdf", vendor: 3, number: "NC-5531", ago: 9, lines: [line("Monitoring platform, per seat", 12, 29, 0, 465)] },
];

const iso = (now, days) => new Date(now.getTime() + days * 86400000).toISOString().slice(0, 10);

export function demoItems(now) {
  return INBOX.map((d, i) => {
    const v = DEMO_VENDORS[d.vendor] || { name: d.supplier, vatNumber: "", iban: "" };
    const net = d.lines.reduce((s, l) => s + Math.round(Number(l.net) * 100), 0);
    const vat = Math.round(d.lines.reduce((s, l) => s + (Number(l.net) * l.vatRate), 0));
    const money = (c) => (c / 100).toFixed(2);
    const raw = {
      supplier: v.name, vatNumber: v.vatNumber, iban: d.iban || v.iban, number: d.number, po: d.po || "",
      date: iso(now, -d.ago), due: iso(now, 30 - d.ago), currency: "EUR",
      net: money(net), vat: money(vat), total: d.total || money(net + vat), lines: d.lines,
    };
    // What the PDF's text layer would say, so the demo runs through every check.
    const text = [raw.supplier, raw.number, raw.iban, raw.net, raw.vat, raw.total].join("\n");
    return { id: `demo-${i}`, file: d.file, source: "demo", status: "open", text, invoice: parseInvoice(raw) };
  });
}

export const vendorFrom = (inv) => ({ id: `new-${normal(inv.supplier)}`, name: inv.supplier, vatNumber: inv.vatNumber, iban: inv.iban });
