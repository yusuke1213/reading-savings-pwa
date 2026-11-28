import test from "node:test";
import assert from "node:assert/strict";
import { buildBackup, backupFileName, parseBackup, planMerge } from "../js/backup.js";
import { normalizeRecord } from "../js/model.js";

const book = (id, updatedAt, extra = {}) => ({ id, isbn: id, title: `本${id}`, status: "読了", readOn: "2026-11-01", listPrice: 500, createdAt: "2026-01-01T00:00:00Z", updatedAt, ...extra });

test("buildBackup → parseBackup の往復で中身が変わらない", () => {
  const books = [normalizeRecord(book("9784062758574", "2026-02-01T00:00:00Z"))];
  const text = JSON.stringify(buildBackup(books, new Date("2026-11-28T03:00:00Z")));
  const { books: back, skipped } = parseBackup(text);
  assert.equal(skipped, 0);
  assert.deepEqual(back, books);
});

test("parseBackup: 不正な行はスキップ、配列だけのファイルも可、BOM 可", () => {
  const text = "﻿" + JSON.stringify([book("a", "x"), { title: "" }, "zzz", book("a", "y", { title: "後勝ち" })]);
  const { books, skipped } = parseBackup(text);
  assert.equal(skipped, 2);
  assert.equal(books.length, 1);
  assert.equal(books[0].title, "後勝ち");
});

test("parseBackup: 読めないファイルはわかりやすいエラー", () => {
  assert.throws(() => parseBackup("not json"), /JSON/);
  assert.throws(() => parseBackup('{"foo":1}'), /バックアップファイルではありません/);
  assert.throws(() => parseBackup('{"format":99,"books":[]}'), /新しいバージョン/);
});

test("normalizeRecord: id・日時・source を保持、読了以外は読了日と評価を消す", () => {
  const r = normalizeRecord({ id: "x1", title: "T", status: "積読", readOn: "2026-01-01", rating: 4, source: "mulmoclaude", createdAt: "c", updatedAt: "u" });
  assert.deepEqual([r.id, r.createdAt, r.updatedAt, r.source, r.readOn, r.rating], ["x1", "c", "u", "mulmoclaude", "", null]);
  assert.equal(normalizeRecord({ title: "T", status: "読了", rating: 9 }), null, "評価が範囲外");
  assert.equal(normalizeRecord(null), null);
});

test("planMerge: 追加・新しい方で更新・古ければそのまま", () => {
  const existing = [book("a", "2026-05-01"), book("b", "2026-05-01")];
  const incoming = [book("a", "2026-06-01"), book("b", "2026-04-01"), book("c", "2026-01-01")];
  const plan = planMerge(existing, incoming);
  assert.deepEqual([plan.added, plan.updated, plan.kept], [1, 1, 1]);
  assert.deepEqual(plan.toPut.map((b) => b.id), ["a", "c"]);
});

test("backupFileName", () => {
  assert.equal(backupFileName(new Date(2026, 10, 28, 9)), "reading-savings-backup-20261128.json");
});
