import { checkAll, ibanValid, parseInvoice, toCents, toCsv } from "./checks";
import { DEMO_ORDERS, DEMO_VENDORS, demoItems, vendorFrom } from "./demoData";

const NOW = new Date("2026-12-07T12:00:00Z");
const context = { vendors: DEMO_VENDORS, orders: DEMO_ORDERS, home: "IE", today: NOW.getTime() };
const codes = (items, ctx = context) => checkAll(items, ctx).map((i) => i.flags.map((f) => f.code));

test("the demo inbox raises exactly the expected flags", () => {
  expect(codes(demoItems(NOW))).toEqual([
    [], [], ["duplicate"], ["po_price", "po_quantity"], ["bank_changed"], ["unknown_vendor"], ["gross_total"], ["reverse_charge"],
  ]);
});

test("a duplicate is released once the original is rejected, and not before", () => {
  const items = demoItems(NOW);
  items[0].status = "approved";
  expect(codes(items)[2]).toEqual(["duplicate"]);
  items[0].status = "rejected";
  expect(codes(items)[2]).toEqual([]);
});

test("approving the copy blocks the original", () => {
  const items = demoItems(NOW);
  items[2].status = "approved";
  expect(codes(items)[0]).toEqual(["duplicate"]);
});

test("figures the AI made up are blocked even when they add up", () => {
  const [item] = demoItems(NOW);
  const invoice = parseInvoice({ ...item.invoice, net: "100", vat: "23", total: "123", lines: [{ description: "Hosting", quantity: "1", unitPrice: "100", vatRate: "23", net: "100", account: "463" }] });
  expect(codes([{ ...item, invoice }])[0]).toEqual(["not_on_page", "not_on_page", "not_on_page"]);
});

test("continental figures on the page are recognised", () => {
  const [item] = demoItems(NOW);
  const invoice = parseInvoice({ ...item.invoice, net: "1234.56", vat: "0", total: "1234.56", lines: [{ description: "x", quantity: "1", unitPrice: "1234.56", vatRate: "0", net: "1234.56", account: "463" }] });
  expect(codes([{ ...item, invoice, text: `${item.text} Summe 1.234,56` }])[0]).toEqual([]);
});

test("adding a supplier clears the block, and a later change of bank account is caught", () => {
  const items = demoItems(NOW);
  const vendors = [...DEMO_VENDORS, vendorFrom(items[5].invoice)];
  expect(codes(items, { ...context, vendors })[5]).toEqual([]);
  items[5].invoice.iban = "IE48TEST00000000000777";
  expect(codes(items, { ...context, vendors })[5]).toContain("bank_changed");
});

test("the reverse charge follows the customer's country", () => {
  const items = demoItems(NOW);
  expect(codes(items, { ...context, home: "GB" })[0]).toEqual(["foreign_vat"]);
});

test("malformed answers are refused", () => {
  const good = { currency: "EUR", date: "2026-11-01", net: "1", vat: "0", total: "1", lines: [] };
  for (const bad of [{ total: "NaN" }, { total: "1e9" }, { date: "2026-02-31" }, { date: "last week" }, { lines: "none" }]) {
    expect(() => parseInvoice({ ...good, ...bad })).toThrow();
  }
});

test("amounts become exact cents", () => {
  expect([toCents("1,234.5"), toCents("0.07"), toCents("-3"), toCents("19.990")]).toEqual([123450, 7, -300, 1999]);
});

test("IBAN check digits", () => {
  expect([ibanValid("IE64TEST00000000000101"), ibanValid("IE64TEST00000000000102"), ibanValid("")]).toEqual([true, false, false]);
});

test("the export cannot smuggle in a spreadsheet formula", () => {
  const [item] = demoItems(NOW);
  item.invoice.lines[0].description = '=HYPERLINK("http://x")';
  expect(toCsv([item])).toContain(`"'=HYPERLINK(""http://x"")"`);
});
