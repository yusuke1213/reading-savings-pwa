// ISBN の正規化と、openBD / Google Books からの書誌取得。
import { toHalfWidthDigits, toIntOrNull } from "./model.js";

const TIMEOUT_MS = 10_000;
const OPENBD_URL = "https://api.openbd.jp/v1/get?isbn=";
const GOOGLE_URL = "https://www.googleapis.com/books/v1/volumes?q=isbn:";

/* ---------- ISBN ---------- */

function isbn13CheckDigit(first12) {
  const sum = [...first12].reduce((acc, ch, i) => acc + Number(ch) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}

function isValidIsbn10(s) {
  const sum = [...s].reduce((acc, ch, i) => acc + (ch === "X" ? 10 : Number(ch)) * (10 - i), 0);
  return sum % 11 === 0;
}

function isbn10to13(s) {
  const first12 = "978" + s.slice(0, 9);
  return first12 + isbn13CheckDigit(first12);
}

/**
 * 入力を ISBN-13 に正規化する。
 * @returns {{ isbn: string } | { error: string }}
 */
export function parseIsbn(raw) {
  const s = toHalfWidthDigits(String(raw ?? "")).replace(/[\s\-‐－ー−]/g, "").toUpperCase();
  if (/^\d{13}$/.test(s)) {
    if (!/^97[89]/.test(s)) return { error: "ISBNは978または979で始まる13桁です（本の上段のバーコード）" };
    if (isbn13CheckDigit(s.slice(0, 12)) !== s[12]) return { error: "ISBNの番号が正しくありません。入力ミスがないか確認してください" };
    return { isbn: s };
  }
  if (/^\d{9}[\dX]$/.test(s)) {
    if (!isValidIsbn10(s)) return { error: "ISBNの番号が正しくありません。入力ミスがないか確認してください" };
    return { isbn: isbn10to13(s) };
  }
  return { error: "ISBNは13桁（または10桁）の数字で入力してください" };
}

/* ---------- 著者名 ---------- */

const KATAKANA_RE = /^[゠-ヿ・＝=\s]+$/;
const LATIN_RE = /^[A-Za-z.'\-\s]+$/;

/** "綾辻, 行人, 1960-" → "綾辻行人" / "クリスティー, アガサ" → "アガサ・クリスティー" */
export function formatPersonName(raw) {
  const parts = String(raw ?? "")
    .split(/[,，]/)
    .map((p) => p.trim())
    .filter((p) => p && !/^[\d\s?-]+$/.test(p) && !/^\d{3,4}/.test(p));
  if (parts.length < 2) return parts.join("");
  if (parts.every((p) => KATAKANA_RE.test(p))) return [...parts].reverse().join("・");
  if (parts.every((p) => LATIN_RE.test(p))) return [...parts].reverse().join(" ");
  return parts.join("");
}

function authorsFromOnix(onix) {
  const list = onix?.DescriptiveDetail?.Contributor;
  if (!Array.isArray(list)) return "";
  return list
    .map((c) => formatPersonName(c?.PersonName?.content))
    .filter(Boolean)
    .join("、");
}

function authorsFromSummary(raw) {
  return String(raw ?? "")
    .split(/\s+/)
    .map(formatPersonName)
    .filter(Boolean)
    .join("、");
}

/* ---------- openBD ---------- */

/** 税抜（01/03）を優先。税込（02/04）しかなければ ÷1.1。どちらもなければ先頭の価格 */
export function priceFromOnix(onix) {
  const prices = onix?.ProductSupply?.SupplyDetail?.Price;
  if (!Array.isArray(prices) || prices.length === 0) return null;
  const exTax = prices.find((p) => p.PriceType === "01" || p.PriceType === "03");
  if (exTax) return toIntOrNull(exTax.PriceAmount);
  const inTax = prices.find((p) => p.PriceType === "02" || p.PriceType === "04");
  if (inTax) {
    const n = toIntOrNull(inTax.PriceAmount);
    return n === null ? null : Math.round(n / 1.1);
  }
  return toIntOrNull(prices[0].PriceAmount);
}

export function pagesFromOnix(onix) {
  const extents = onix?.DescriptiveDetail?.Extent;
  if (!Array.isArray(extents)) return null;
  const pages = extents.find((e) => e.ExtentType === "11");
  return pages ? toIntOrNull(pages.ExtentValue) : null;
}

/** 出版社の内容紹介（TextType 03=内容紹介 → 02=短い紹介 → 04=目次 以外の順）。なければ "" */
export function descriptionFromOnix(onix) {
  const texts = onix?.CollateralDetail?.TextContent;
  if (!Array.isArray(texts)) return "";
  const pick = (type) => texts.find((t) => t.TextType === type && t.Text)?.Text;
  return String(pick("03") || pick("02") || "").trim();
}

/** openBD の1件分（null 可）を Book の入力形式にする */
export function parseOpenBd(entry) {
  if (!entry || !entry.summary) return null;
  const s = entry.summary;
  // 文庫など叢書に入っている本の volume は叢書の通し番号（例: 角川文庫「し57-3」）なので書名に付けない。
  // 本当の巻数は書名そのものに含まれている（例:「孟嘗君. 3」）
  const title = s.series ? s.title : [s.title, s.volume].filter(Boolean).join(" ");
  if (!title) return null;
  return {
    isbn: s.isbn,
    title,
    author: authorsFromOnix(entry.onix) || authorsFromSummary(s.author),
    publisher: s.publisher || "",
    coverUrl: s.cover || "",
    listPrice: priceFromOnix(entry.onix),
    pages: pagesFromOnix(entry.onix),
    source: "openbd",
  };
}

/* ---------- Google Books（予備） ---------- */

export function parseGoogleBooks(json, isbn) {
  const v = json?.items?.[0]?.volumeInfo;
  if (!v || !v.title) return null;
  return {
    isbn,
    title: [v.title, v.subtitle].filter(Boolean).join(" "),
    author: (v.authors || []).join("、"),
    publisher: v.publisher || "",
    coverUrl: (v.imageLinks?.thumbnail || "").replace(/^http:/, "https:"),
    listPrice: null, // Google Books の価格は定価ではないので使わない
    pages: Number.isInteger(v.pageCount) && v.pageCount > 0 ? v.pageCount : null,
    source: "googlebooks",
  };
}

/* ---------- 通信 ---------- */

export class LookupError extends Error {
  constructor(message, source) {
    super(message);
    this.source = source;
  }
}

async function fetchJson(url, source) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new LookupError(`${source} がエラーを返しました（HTTP ${res.status}）`, source);
    return await res.json();
  } catch (err) {
    if (err instanceof LookupError) throw err;
    const msg = err?.name === "AbortError" ? "通信がタイムアウトしました" : "通信できませんでした。ネット接続を確認してください";
    throw new LookupError(msg, source);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOpenBd(isbn) {
  const json = await fetchJson(OPENBD_URL + isbn, "openBD");
  return parseOpenBd(Array.isArray(json) ? json[0] : null);
}

/** 内容紹介だけを取る（AI の紹介文の根拠にする）。取れなければ "" */
export async function fetchDescription(isbn) {
  if (!isbn) return "";
  try {
    const json = await fetchJson(OPENBD_URL + isbn, "openBD");
    return descriptionFromOnix(Array.isArray(json) ? json[0]?.onix : null);
  } catch {
    return ""; // 内容紹介なしでも紹介文は作れるので、失敗は無視する
  }
}

async function fetchGoogleBooks(isbn) {
  return parseGoogleBooks(await fetchJson(GOOGLE_URL + isbn, "Google Books"), isbn);
}

async function attempt(fn, errors) {
  try {
    return await fn();
  } catch (err) {
    errors.push(err);
    return null;
  }
}

/**
 * openBD → Google Books の順に探す。
 * 見つからなければ null。openBD に繋がらず何も見つからなければ LookupError を投げる。
 */
export async function lookupIsbn(isbn) {
  const errors = [];
  const fromOpenBd = await attempt(() => fetchOpenBd(isbn), errors);
  if (fromOpenBd) return fromOpenBd;
  const fromGoogle = await attempt(() => fetchGoogleBooks(isbn), errors);
  if (fromGoogle) return fromGoogle;
  const openBdError = errors.find((e) => e.source === "openBD");
  if (openBdError) throw openBdError;
  return null;
}
