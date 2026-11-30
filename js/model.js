// Book データの正規化・検証・集計。DOM に依存しない純粋関数だけを置く（node --test でテスト可能）。

export const STATUSES = ["積読", "読書中", "読了"];
export const GENRES = ["小説", "ビジネス", "実用・趣味", "教養・学術", "エッセイ", "マンガ", "その他"];
export const DONE = "読了";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 端末のローカル日付を YYYY-MM-DD で返す */
export function todayLocal(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "1,200" / "¥1200" / "１２００" などを整数に。空や数値でないものは null */
export function toIntOrNull(value) {
  if (value === null || value === undefined) return null;
  const s = toHalfWidthDigits(String(value)).replace(/[,，円¥￥\s]/g, "");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function toHalfWidthDigits(s) {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

function str(v) {
  return typeof v === "string" ? v.trim() : "";
}

function newId(isbn) {
  return isbn || `manual-${crypto.randomUUID()}`;
}

/** 入力（フォームや API 結果）から保存用の Book を作る */
export function createBook(input, now = new Date().toISOString()) {
  const isbn = str(input.isbn);
  const book = {
    id: newId(isbn),
    isbn,
    title: str(input.title),
    author: str(input.author),
    publisher: str(input.publisher),
    coverUrl: str(input.coverUrl),
    listPrice: toIntOrNull(input.listPrice),
    pages: toIntOrNull(input.pages),
    genre: str(input.genre),
    status: STATUSES.includes(input.status) ? input.status : "積読",
    readOn: str(input.readOn),
    rating: toIntOrNull(input.rating),
    review: str(input.review),
    library: Boolean(input.library),
    aiSynopsis: str(input.aiSynopsis), // AI が作ったあらすじ（ネタバレなし）
    aiPitch: str(input.aiPitch), // AI が作った紹介文
    aiConfidence: str(input.aiConfidence), // "high" | "low"（中身を確かに知らないときは low）
    aiAt: str(input.aiAt), // 作成日時
    source: str(input.source) || "manual",
    createdAt: now,
    updatedAt: now,
  };
  return applyStatusRules(book);
}

/** 既存の本をフォーム入力で更新する（id・ISBN・登録日時・取得元は保つ） */
export function updateBook(existing, input, now = new Date().toISOString()) {
  const merged = createBook({ ...existing, ...input, isbn: existing.isbn }, existing.createdAt);
  return { ...merged, id: existing.id, createdAt: existing.createdAt, updatedAt: now };
}

/**
 * バックアップなど外部から来た1件を正規化する。id・登録/更新日時・取得元は保つ。
 * 読み込めない（書名がない等）ときは null
 */
export function normalizeRecord(raw, now = new Date().toISOString()) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const createdAt = str(raw.createdAt) || now;
  const base = createBook(raw, createdAt);
  const book = { ...base, id: str(raw.id) || base.id, createdAt, updatedAt: str(raw.updatedAt) || createdAt };
  if (book.status !== DONE) Object.assign(book, { readOn: "", rating: null });
  return validateBook(book).length === 0 ? book : null;
}

/** 読了なのに読了日が空なら今日を入れる */
export function applyStatusRules(book, today = todayLocal()) {
  if (book.status === DONE && !book.readOn) return { ...book, readOn: today };
  return book;
}

/** 問題があればエラーメッセージの配列を返す（空配列なら OK） */
export function validateBook(b) {
  const errors = [];
  if (!b.title) errors.push("書名を入力してください");
  if (!STATUSES.includes(b.status)) errors.push("ステータスが不正です");
  if (b.listPrice !== null && !(Number.isInteger(b.listPrice) && b.listPrice >= 0)) errors.push("定価は0以上の数値で入力してください");
  if (b.pages !== null && !(Number.isInteger(b.pages) && b.pages > 0)) errors.push("ページ数は1以上の数値で入力してください");
  if (b.rating !== null && !(b.rating >= 1 && b.rating <= 5)) errors.push("評価は1〜5です");
  if (b.readOn && !DATE_RE.test(b.readOn)) errors.push("読了日の形式が不正です");
  return errors;
}

/** 貯金額 = 読了本の定価（税抜）合計 */
export function totalSavings(books) {
  return books.reduce((sum, b) => (b.status === DONE && Number.isInteger(b.listPrice) ? sum + b.listPrice : sum), 0);
}

export function countByStatus(books) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const b of books) if (b.status in counts) counts[b.status] += 1;
  return counts;
}

/** 本棚の1段分: 読了は読了日の新しい順、ほかは書名順 */
export function shelfBooks(books, status) {
  const list = books.filter((b) => b.status === status);
  if (status === DONE) return list.sort((a, b) => (b.readOn || "").localeCompare(a.readOn || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
  return list.sort((a, b) => (a.title || "").localeCompare(b.title || "", "ja"));
}

export function sumPrice(books) {
  return books.reduce((sum, b) => (Number.isInteger(b.listPrice) ? sum + b.listPrice : sum), 0);
}

/* ---------- 通帳 ---------- */

/** 通帳の単位。field の値が正の整数の本だけが残高に入る */
export const UNITS = {
  yen: { field: "listPrice", deposit: "お預り金額", balance: "差引残高", total: "現在残高" },
  pages: { field: "pages", deposit: "お預りページ", balance: "累計ページ", total: "読んだページ残高" },
};

export function unitValue(book, unit) {
  const v = book[UNITS[unit].field];
  return Number.isInteger(v) && v > 0 ? v : null;
}

/** 読了本を読了日の古い順に（同日は登録順、最後に id）並べる */
export function ledgerEntries(books) {
  const key = (b) => [b.readOn || "", b.createdAt || "", b.id].join("\u0000");
  return books.filter((b) => b.status === DONE).sort((a, b) => key(a).localeCompare(key(b)));
}

/** 通帳の明細行: { book, no, amount(null 可), balance } */
export function buildLedger(books, unit) {
  let balance = 0;
  return ledgerEntries(books).map((book, i) => {
    const amount = unitValue(book, unit);
    balance += amount ?? 0;
    return { book, no: i + 1, amount, balance };
  });
}

export function sumUnit(books, unit) {
  return books.reduce((sum, b) => sum + (unitValue(b, unit) ?? 0), 0);
}

/** 通帳のサマリー（今年 = 引数 year の YYYY） */
export function passbookSummary(books, unit, year = todayLocal().slice(0, 4)) {
  const entries = ledgerEntries(books);
  const pending = books.filter((b) => b.status === "積読" || b.status === "読書中");
  return {
    count: entries.length,
    balance: sumUnit(entries, unit),
    yearSum: sumUnit(entries.filter((b) => (b.readOn || "").startsWith(year)), unit),
    pendingSum: sumUnit(pending, unit),
    missing: entries.filter((b) => unitValue(b, unit) === null).length,
    pending,
  };
}

/** 表紙 URL の候補（先頭から順に試す） */
export function coverCandidates(book) {
  const list = [book.coverUrl];
  // www.hanmoto.com/bd/img/… は img.hanmoto.com へ 301 転送されるので、最初から転送先を使う（表紙がなければ 404）
  if (book.isbn) list.push(`https://img.hanmoto.com/bd/img/${book.isbn}.jpg`);
  return [...new Set(list.filter(Boolean))];
}
