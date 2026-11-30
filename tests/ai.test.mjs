import test from "node:test";
import assert from "node:assert/strict";
import { normalizeTitle, titlesMatch, pickRecommendations, buildHistory } from "../js/ai.js";
import { descriptionFromOnix } from "../js/lookup.js";
import { createBook, updateBook } from "../js/model.js";
import { parseBackup, buildBackup } from "../js/backup.js";

test("titlesMatch: 版表記・記号・全角の違いは同じ本、別の本は別", () => {
  assert.equal(normalizeTitle("十角館の殺人〈新装改訂版〉"), "十角館の殺人");
  assert.ok(titlesMatch("十角館の殺人", "十角館の殺人〈新装改訂版〉"));
  assert.ok(titlesMatch("そして誰もいなくなった", "そして誰もいなくなった〔改訳新版〕".replace("〔", "（").replace("〕", "）")));
  assert.ok(titlesMatch("カラスの親指", "カラスの親指 : by rule of CROW's thumb"));
  assert.ok(titlesMatch("ＧＯ", "GO"));
  assert.equal(titlesMatch("火車", "十角館の殺人"), false);
  assert.equal(titlesMatch("", "火車"), false);
});

test("pickRecommendations: 種類ごとに2冊、重複なし、種類の順", () => {
  const v = [
    { id: "1", kind: "話題" }, { id: "2", kind: "傾向" }, { id: "3", kind: "傾向" }, { id: "4", kind: "傾向" },
    { id: "2", kind: "冒険枠" }, { id: "5", kind: "冒険枠" },
  ];
  assert.deepEqual(pickRecommendations(v).map((x) => `${x.kind}${x.id}`), ["傾向2", "傾向3", "冒険枠5", "話題1"]);
});

test("buildHistory: 読了日順、未読は最後、余計な項目は送らない", () => {
  const h = buildHistory([
    { title: "C", status: "積読", createdAt: "1" },
    { title: "B", status: "読了", readOn: "2026-11-01", rating: 5, review: "良い", isbn: "x" },
    { title: "A", status: "読了", readOn: "2026-10-01" },
  ]);
  assert.deepEqual(h.map((b) => b.title), ["A", "B", "C"]);
  assert.equal("isbn" in h[1], false);
  assert.equal(h[1].review, "良い");
});

test("descriptionFromOnix: 内容紹介（03）→ 短い紹介（02）", () => {
  const onix = (texts) => ({ CollateralDetail: { TextContent: texts } });
  assert.equal(descriptionFromOnix(onix([{ TextType: "02", Text: "短い" }, { TextType: "03", Text: "長い紹介" }])), "長い紹介");
  assert.equal(descriptionFromOnix(onix([{ TextType: "02", Text: "短い" }, { TextType: "04", Text: "目次" }])), "短い");
  assert.equal(descriptionFromOnix(onix([{ TextType: "04", Text: "目次" }])), "");
  assert.equal(descriptionFromOnix(undefined), "");
});

test("AI の紹介文は編集・バックアップでも消えない", () => {
  const b = createBook({ title: "火車", status: "積読", aiSynopsis: "あらすじ", aiPitch: "紹介", aiConfidence: "high", aiAt: "t" });
  const edited = updateBook(b, { title: "火車", status: "読書中" });
  assert.deepEqual([edited.aiSynopsis, edited.aiPitch, edited.aiConfidence], ["あらすじ", "紹介", "high"]);
  const { books } = parseBackup(JSON.stringify(buildBackup([edited])));
  assert.equal(books[0].aiPitch, "紹介");
});
