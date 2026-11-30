import test from "node:test";
import assert from "node:assert/strict";
import {
  periodRange, shiftAnchor, previousRange, startOfWeek, bucketUnit, buildBuckets, summarize,
  balanceSeries, heatmapWeeks, statusBreakdown, genreBreakdown, ratingDistribution,
} from "../js/stats.js";

const b = (id, readOn, listPrice, extra = {}) => ({ id, title: id, status: "読了", readOn, listPrice, pages: 100, rating: 4, genre: "小説", ...extra });
const BOOKS = [
  b("a", "2025-12-31", 1000),
  b("b", "2026-11-03", 500, { rating: 5 }),
  b("c", "2026-11-16", 695, { pages: null, rating: null, genre: "" }),
  b("d", "2026-11-16", 300),
  { id: "e", title: "e", status: "積読", listPrice: 800 },
  { id: "f", title: "f", status: "読書中", listPrice: 1200 },
];
const TODAY = "2026-11-30";

test("periodRange: 週（月曜始まり）・月・年・全期間・期間指定", () => {
  assert.equal(startOfWeek("2026-11-30"), "2026-11-30"); // 月曜
  assert.equal(startOfWeek("2026-11-29"), "2026-11-23"); // 日曜 → 前の月曜
  assert.deepEqual(periodRange("week", "2026-11-26"), { kind: "week", start: "2026-11-23", end: "2026-11-29", label: "2026/11/23 – 11/29" });
  assert.deepEqual(periodRange("month", "2026-02-10"), { kind: "month", start: "2026-02-01", end: "2026-02-28", label: "2026年2月" });
  assert.equal(periodRange("year", "2026-05-05").end, "2026-12-31");
  assert.deepEqual(periodRange("all", TODAY, { books: BOOKS, today: TODAY }), { kind: "all", start: "2025-12-31", end: TODAY, label: "全期間" });
  assert.equal(periodRange("custom", TODAY, { custom: { start: "2026-11-20", end: "2026-11-01" } }).start, "2026-11-01", "逆順は入れ替え");
});

test("shiftAnchor / previousRange: 月末・年またぎ", () => {
  assert.equal(shiftAnchor("month", "2026-01-31", 1), "2026-02-01");
  assert.equal(shiftAnchor("month", "2026-01-15", -1), "2025-12-01");
  assert.equal(shiftAnchor("week", "2026-11-30", -1), "2026-11-23");
  assert.equal(shiftAnchor("year", "2026-06-01", 1), "2027-01-01");
  assert.equal(previousRange(periodRange("month", "2026-01-10")).label, "2025年12月");
  assert.equal(previousRange(periodRange("all", TODAY, { books: BOOKS })), null);
});

test("summarize: 期間内だけを集計、総残高・未入金・前期間は別", () => {
  const s = summarize(BOOKS, periodRange("month", TODAY), TODAY);
  assert.equal(s.amount, 1495);
  assert.equal(s.count, 3);
  assert.equal(s.pages, 200);
  assert.equal(s.pagesMissing, 1);
  assert.equal(s.avgRating, 4.5);
  assert.equal(s.ratedCount, 2);
  assert.equal(s.avgPrice, 498);
  assert.equal(s.totalBalance, 2495);
  assert.equal(s.thisMonth, 1495);
  assert.deepEqual([s.pendingAmount, s.pendingCount], [2000, 2]);
  assert.equal(s.prevAmount, 0);
});

test("bucketUnit / buildBuckets", () => {
  assert.equal(bucketUnit(periodRange("month", TODAY)), "day");
  assert.equal(bucketUnit(periodRange("year", TODAY)), "month");
  assert.equal(bucketUnit({ kind: "custom", start: "2026-01-01", end: "2026-05-01" }), "week");
  assert.equal(bucketUnit({ kind: "all", start: "2020-01-01", end: TODAY }), "year");
  const month = buildBuckets(BOOKS, periodRange("month", TODAY));
  assert.equal(month.length, 30);
  assert.deepEqual(month.filter((x) => x.amount).map((x) => [x.label, x.amount, x.count]), [["3", 500, 1], ["16", 995, 2]]);
  assert.equal(month[0].sub, "11月");
  const year = buildBuckets(BOOKS, periodRange("year", TODAY));
  assert.equal(year.length, 12);
  assert.equal(year[10].amount, 1495);
});

test("balanceSeries: 期間開始時の残高から階段状に、同じ日はまとめる、未来は描かない", () => {
  const { points, end } = balanceSeries(BOOKS, periodRange("month", TODAY), "2026-11-20");
  assert.deepEqual(points.map((p) => [p.date, p.balance]), [["2026-11-01", 1000], ["2026-11-03", 1500], ["2026-11-16", 2495], ["2026-11-20", 2495]]);
  assert.equal(end, "2026-11-20");
  assert.equal(points[2].books.length, 2);
});

test("heatmapWeeks: 月曜始まり・最大53週・期間外と未来の印", () => {
  const weeks = heatmapWeeks(BOOKS, periodRange("month", TODAY), "2026-11-20");
  assert.equal(weeks[0][0].date, "2026-10-26");
  assert.equal(weeks.every((w) => w.length === 7), true);
  const cell = weeks.flat().find((c) => c.date === "2026-11-16");
  assert.deepEqual([cell.count, cell.amount, cell.inRange, cell.future], [2, 995, true, false]);
  assert.equal(weeks.flat().find((c) => c.date === "2026-10-31").inRange, false);
  assert.equal(weeks.flat().find((c) => c.date === "2026-11-25").future, true);
  assert.ok(heatmapWeeks(BOOKS, { kind: "all", start: "2010-01-01", end: TODAY }, TODAY).length <= 53);
});

test("内訳: ステータス・ジャンル・評価", () => {
  assert.deepEqual(statusBreakdown(BOOKS).map((s) => [s.status, s.count]), [["積読", 1], ["読書中", 1], ["読了", 4]]);
  const done = BOOKS.filter((x) => x.status === "読了" && x.readOn >= "2026-11-01");
  assert.deepEqual(genreBreakdown(done).map((g) => [g.genre, g.amount]), [["小説", 800], ["未設定", 695]]);
  const r = ratingDistribution(done);
  assert.deepEqual(r.rows.map((x) => x.count), [1, 1, 0, 0, 0]);
  assert.equal(r.unrated, 1);
});
