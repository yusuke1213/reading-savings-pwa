// ダッシュボード用の期間計算と集計。DOM に依存しない純粋関数（node --test でテスト）。
// 日付はすべて端末ローカルの "YYYY-MM-DD" 文字列で扱う（タイムゾーンのずれを避けるため）。
import { DONE, STATUSES, todayLocal } from "./model.js";

export const PERIOD_KINDS = ["week", "month", "year", "all", "custom"];
export const PERIOD_LABELS = { week: "週", month: "月", year: "年", all: "全期間", custom: "期間指定" };
const SHIFTABLE = new Set(["week", "month", "year"]);
const WEEKDAY_MON = 1;

/* ---------- 日付 ---------- */

export function parseDate(s) {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(y, m - 1, d);
}

export const fmtDate = (d) => todayLocal(d);

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}

export function daysBetween(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / 86_400_000);
}

/** その日を含む週の月曜日 */
export function startOfWeek(s) {
  const d = parseDate(s);
  const diff = (d.getDay() - WEEKDAY_MON + 7) % 7;
  return addDays(s, -diff);
}

const slash = (s) => s.replace(/-/g, "/");
const md = (s) => `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}`;

/* ---------- 期間 ---------- */

function earliestReadOn(books, fallback) {
  const dates = books.filter((b) => b.status === DONE && b.readOn).map((b) => b.readOn);
  return dates.length ? dates.sort()[0] : fallback;
}

function weekRange(anchor) {
  const start = startOfWeek(anchor);
  const end = addDays(start, 6);
  return { start, end, label: `${slash(start)} – ${md(end)}` };
}

function monthRange(anchor) {
  const d = parseDate(anchor);
  const start = fmtDate(new Date(d.getFullYear(), d.getMonth(), 1));
  const end = fmtDate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  return { start, end, label: `${d.getFullYear()}年${d.getMonth() + 1}月` };
}

function yearRange(anchor) {
  const y = parseDate(anchor).getFullYear();
  return { start: `${y}-01-01`, end: `${y}-12-31`, label: `${y}年` };
}

function customRange(custom, today) {
  let { start, end } = custom || {};
  start ||= addDays(today, -29);
  end ||= today;
  if (start > end) [start, end] = [end, start];
  return { start, end, label: `${slash(start)} – ${slash(end)}` };
}

/**
 * 期間の範囲（両端を含む）。
 * @param {"week"|"month"|"year"|"all"|"custom"} kind
 * @param {string} anchor その期間に含まれる日（週・月・年）
 */
export function periodRange(kind, anchor, { books = [], custom = null, today = todayLocal() } = {}) {
  const builders = {
    week: () => weekRange(anchor),
    month: () => monthRange(anchor),
    year: () => yearRange(anchor),
    all: () => ({ start: earliestReadOn(books, today), end: today, label: "全期間" }),
    custom: () => customRange(custom, today),
  };
  return { kind, ...(builders[kind] || builders.month)() };
}

export const canShift = (kind) => SHIFTABLE.has(kind);

/** 週・月・年を delta 個ずらした基準日 */
export function shiftAnchor(kind, anchor, delta) {
  if (kind === "week") return addDays(anchor, 7 * delta);
  const d = parseDate(anchor);
  if (kind === "month") return fmtDate(new Date(d.getFullYear(), d.getMonth() + delta, 1));
  if (kind === "year") return fmtDate(new Date(d.getFullYear() + delta, 0, 1));
  return anchor;
}

/** 比較用の「ひとつ前の期間」（週・月・年のみ） */
export function previousRange(range) {
  if (!canShift(range.kind)) return null;
  return periodRange(range.kind, shiftAnchor(range.kind, range.start, -1));
}

export const PREVIOUS_LABEL = { week: "前週比", month: "前月比", year: "前年比" };

/* ---------- 集計 ---------- */

const price = (b) => (Number.isInteger(b.listPrice) ? b.listPrice : 0);
const pages = (b) => (Number.isInteger(b.pages) && b.pages > 0 ? b.pages : 0);
const sum = (list, f) => list.reduce((s, b) => s + f(b), 0);

export function doneInRange(books, range) {
  return books.filter((b) => b.status === DONE && b.readOn && b.readOn >= range.start && b.readOn <= range.end);
}

/** 主な数字 */
export function summarize(books, range, today = todayLocal()) {
  const done = doneInRange(books, range);
  const rated = done.filter((b) => b.rating >= 1);
  const pending = books.filter((b) => b.status !== DONE);
  const prev = previousRange(range);
  const allDone = books.filter((b) => b.status === DONE);
  return {
    amount: sum(done, price),
    count: done.length,
    pages: sum(done, pages),
    pagesMissing: done.filter((b) => !pages(b)).length,
    avgRating: rated.length ? sum(rated, (b) => b.rating) / rated.length : null,
    ratedCount: rated.length,
    avgPrice: done.length ? Math.round(sum(done, price) / done.length) : 0,
    totalBalance: sum(allDone, price),
    thisMonth: sum(doneInRange(books, periodRange("month", today)), price),
    pendingAmount: sum(pending, price),
    pendingCount: pending.length,
    prevAmount: prev ? sum(doneInRange(books, prev), price) : null,
  };
}

/* ---------- 棒グラフの区切り ---------- */

/** 期間の長さに応じた棒の単位 */
export function bucketUnit(range) {
  const days = daysBetween(range.start, range.end) + 1;
  if (range.kind === "week" || range.kind === "month" || days <= 45) return "day";
  if (range.kind === "year") return "month";
  if (days <= 200) return "week";
  if (days <= 1100) return "month";
  return "year";
}

export const UNIT_TITLE = { day: "日別", week: "週別", month: "月別", year: "年別" };

function bucketStart(date, unit) {
  if (unit === "day") return date;
  if (unit === "week") return startOfWeek(date);
  if (unit === "month") return `${date.slice(0, 7)}-01`;
  return `${date.slice(0, 4)}-01-01`;
}

function nextBucket(start, unit) {
  if (unit === "day") return addDays(start, 1);
  if (unit === "week") return addDays(start, 7);
  const d = parseDate(start);
  if (unit === "month") return fmtDate(new Date(d.getFullYear(), d.getMonth() + 1, 1));
  return fmtDate(new Date(d.getFullYear() + 1, 0, 1));
}

function bucketLabels(start, unit, isFirst) {
  const d = parseDate(start);
  const m = d.getMonth() + 1;
  if (unit === "day") return { label: String(d.getDate()), sub: isFirst || d.getDate() === 1 ? `${m}月` : "" };
  if (unit === "week") return { label: md(start), sub: "" }; // 「11/24」のように月を含むので補助ラベルなし
  if (unit === "month") return { label: `${m}月`, sub: isFirst || m === 1 ? `${d.getFullYear()}年` : "" };
  return { label: `${d.getFullYear()}`, sub: "" };
}

/** 期間を unit ごとに区切り、各区切りの入金額・冊数・本を集計する */
export function buildBuckets(books, range, unit = bucketUnit(range)) {
  const out = [];
  for (let s = bucketStart(range.start, unit); s <= range.end; s = nextBucket(s, unit)) {
    out.push({ start: s, end: addDays(nextBucket(s, unit), -1), amount: 0, count: 0, books: [], ...bucketLabels(s, unit, out.length === 0) });
  }
  for (const b of doneInRange(books, range)) {
    const bucket = out.find((x) => b.readOn >= x.start && b.readOn <= x.end);
    if (!bucket) continue;
    bucket.amount += price(b);
    bucket.count += 1;
    bucket.books.push(b);
  }
  return out;
}

/* ---------- 残高の推移 ---------- */

/**
 * 残高の階段グラフ用の点。期間開始時点の残高から始まり、読了日ごとに増える。
 * 未来の日付は描かない（終点 = min(期間の終わり, 今日)）
 */
export function balanceSeries(books, range, today = todayLocal()) {
  const allDone = books.filter((b) => b.status === DONE && b.readOn).sort((a, b) => a.readOn.localeCompare(b.readOn));
  const before = sum(allDone.filter((b) => b.readOn < range.start), price);
  const end = range.end < today ? range.end : today;
  const points = [{ date: range.start, balance: before, books: [] }];
  let balance = before;
  for (const b of allDone.filter((x) => x.readOn >= range.start && x.readOn <= end)) {
    balance += price(b);
    const last = points[points.length - 1];
    if (last.date === b.readOn) Object.assign(last, { balance, books: [...last.books, b] });
    else points.push({ date: b.readOn, balance, books: [b] });
  }
  if (end > points[points.length - 1].date) points.push({ date: end, balance, books: [] });
  return { points, start: range.start, end: end < range.start ? range.start : end };
}

/* ---------- 読書カレンダー ---------- */

export const HEAT_MAX_WEEKS = 53;

/** 月曜始まりの週ごとの列。各セルは {date, count, amount, books, inRange, future} */
export function heatmapWeeks(books, range, today = todayLocal()) {
  const lastDay = range.end;
  let first = startOfWeek(range.start);
  const minFirst = addDays(startOfWeek(lastDay), -7 * (HEAT_MAX_WEEKS - 1));
  if (first < minFirst) first = minFirst;
  const byDate = new Map();
  for (const b of doneInRange(books, range)) {
    const cell = byDate.get(b.readOn) || { count: 0, amount: 0, books: [] };
    cell.count += 1;
    cell.amount += price(b);
    cell.books.push(b);
    byDate.set(b.readOn, cell);
  }
  const weeks = [];
  for (let w = first; w <= lastDay; w = addDays(w, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const date = addDays(w, i);
      const hit = byDate.get(date) || { count: 0, amount: 0, books: [] };
      return { date, ...hit, inRange: date >= range.start && date <= range.end, future: date > today };
    }));
  }
  return weeks;
}

/** 冊数 → 濃さ 0〜4 */
export const heatLevel = (count) => Math.min(count, 4);

/* ---------- 内訳 ---------- */

/** 現在の本棚のステータス構成（期間に関係なく今の状態） */
export function statusBreakdown(books) {
  return STATUSES.map((status) => {
    const list = books.filter((b) => b.status === status);
    return { status, count: list.length, amount: sum(list, price) };
  });
}

/** 期間中に読了した本のジャンル別（金額の大きい順） */
export function genreBreakdown(done) {
  const map = new Map();
  for (const b of done) {
    const key = b.genre || "未設定";
    const g = map.get(key) || { genre: key, count: 0, amount: 0 };
    g.count += 1;
    g.amount += price(b);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || b.count - a.count);
}

/** 期間中に読了した本の評価分布（★5 → ★1）と未評価の数 */
export function ratingDistribution(done) {
  const rows = [5, 4, 3, 2, 1].map((rating) => ({ rating, count: done.filter((b) => b.rating === rating).length }));
  return { rows, unrated: done.filter((b) => !(b.rating >= 1)).length };
}
