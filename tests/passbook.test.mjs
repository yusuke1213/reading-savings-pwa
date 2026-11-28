import test from "node:test";
import assert from "node:assert/strict";
import { buildLedger, passbookSummary, ledgerEntries, updateBook, createBook } from "../js/model.js";

const books = [
  { id: "b", status: "読了", readOn: "2026-11-16", listPrice: 695, pages: 512, createdAt: "2" },
  { id: "a", status: "読了", readOn: "2025-12-31", listPrice: 1000, pages: null, createdAt: "1" },
  { id: "c", status: "読了", readOn: "2026-11-16", listPrice: null, pages: 300, createdAt: "3" },
  { id: "d", status: "積読", listPrice: 800, pages: 200 },
  { id: "e", status: "読書中", listPrice: 1200, pages: null },
];

test("ledgerEntries: 読了のみ・読了日→登録順", () => {
  assert.deepEqual(ledgerEntries(books).map((b) => b.id), ["a", "b", "c"]);
});

test("buildLedger: ¥ の累計残高、未登録は加算しない", () => {
  assert.deepEqual(buildLedger(books, "yen").map((r) => [r.no, r.amount, r.balance]), [[1, 1000, 1000], [2, 695, 1695], [3, null, 1695]]);
  assert.deepEqual(buildLedger(books, "pages").map((r) => r.balance), [0, 512, 812]);
});

test("passbookSummary", () => {
  const s = passbookSummary(books, "yen", "2026");
  assert.equal(s.count, 3);
  assert.equal(s.balance, 1695);
  assert.equal(s.yearSum, 695);
  assert.equal(s.pendingSum, 2000);
  assert.equal(s.missing, 1);
  const p = passbookSummary(books, "pages", "2026");
  assert.equal(p.balance, 812);
  assert.equal(p.missing, 1);
  assert.equal(p.pendingSum, 200);
});

test("updateBook: id・登録日時・ISBN は保持、読了で読了日補完", () => {
  const orig = createBook({ isbn: "9784062758574", title: "X", status: "積読", source: "openbd" }, "2026-01-01T00:00:00Z");
  const next = updateBook(orig, { title: "Y", status: "読了", readOn: "", isbn: "999" }, "2026-02-01T00:00:00Z");
  assert.equal(next.id, orig.id);
  assert.equal(next.isbn, "9784062758574");
  assert.equal(next.createdAt, "2026-01-01T00:00:00Z");
  assert.equal(next.updatedAt, "2026-02-01T00:00:00Z");
  assert.equal(next.source, "openbd");
  assert.equal(next.title, "Y");
  assert.match(next.readOn, /^\d{4}-\d{2}-\d{2}$/);
});

import { shelfBooks, sumPrice } from "../js/model.js";

test("shelfBooks: 読了は読了日の新しい順、ほかは書名順", () => {
  const list = [
    { id: "1", status: "読了", readOn: "2026-01-01", title: "い" },
    { id: "2", status: "読了", readOn: "2026-03-01", title: "あ" },
    { id: "3", status: "積読", title: "さ" },
    { id: "4", status: "積読", title: "か" },
  ];
  assert.deepEqual(shelfBooks(list, "読了").map((b) => b.id), ["2", "1"]);
  assert.deepEqual(shelfBooks(list, "積読").map((b) => b.id), ["4", "3"]);
  assert.deepEqual(shelfBooks(list, "読書中"), []);
  assert.equal(sumPrice([{ listPrice: 100 }, { listPrice: null }, { listPrice: 50 }]), 150);
});
