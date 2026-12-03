// AI（Claude）機能: 中継サーバー（Cloudflare Workers）経由でおすすめ・紹介文を作る。
// APIキーはサーバーにだけあり、アプリは「接続先URL」と「合言葉」だけを持つ（この端末の IndexedDB に保存）。
import { getMeta, setMeta } from "./db.js";
import { lookupIsbn, fetchDescription, parseIsbn } from "./lookup.js";
import { DONE, todayLocal, toHalfWidthDigits } from "./model.js";

/** 公開済みの中継サーバー（設定画面で変更可。空なら AI 機能は使えない） */
export const DEFAULT_ENDPOINT = "https://reading-savings-ai.book-bank-pnct.workers.dev";
export const KIND_LABELS = { 傾向: "あなたの傾向から", 冒険枠: "冒険枠", 話題: "世間で話題" };
export const REC_KINDS = Object.keys(KIND_LABELS);
const PER_KIND = 2;
const TIMEOUT_MS = 120_000; // 考える時間が長いので2分待つ
const META_KEY = "ai";
const DISMISSED_KEY = "recDismissed";

/* ---------- 設定 ---------- */

export async function getAiConfig() {
  const saved = (await getMeta(META_KEY)) || {};
  return { endpoint: saved.endpoint || DEFAULT_ENDPOINT, code: saved.code || "" };
}

export async function saveAiConfig({ endpoint, code }) {
  await setMeta(META_KEY, { endpoint: String(endpoint || "").trim().replace(/\/+$/, ""), code: String(code || "") });
}

export const isAiReady = (cfg) => Boolean(cfg.endpoint && cfg.code);

/* ---------- 通信 ---------- */

export class AiError extends Error {}

async function readError(res) {
  try {
    return (await res.json()).error || `エラー（HTTP ${res.status}）`;
  } catch {
    return `エラー（HTTP ${res.status}）`;
  }
}

async function callAi(path, body) {
  const cfg = await getAiConfig();
  if (!isAiReady(cfg)) throw new AiError("AI が設定されていません。設定画面で接続先と合言葉を入れてください");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(cfg.endpoint + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // 合言葉は本文に入れる（ヘッダーはサーバー側のログにそのまま残るため）
      body: JSON.stringify({ ...body, accessCode: cfg.code }),
      signal: controller.signal,
    });
    if (!res.ok) throw new AiError(await readError(res));
    return await res.json();
  } catch (err) {
    if (err instanceof AiError) throw err;
    throw new AiError(err?.name === "AbortError" ? "AI の応答が時間内に返りませんでした" : "AI のサーバーに接続できませんでした。ネット接続を確認してください");
  } finally {
    clearTimeout(timer);
  }
}

export const pingAi = () => callAi("/ping", {});

/* ---------- おすすめ（純粋関数） ---------- */

/** AI に渡す読書の記録（読了・読書中・積読。新しい順に最後が来るよう読了日→登録日で並べる） */
export function buildHistory(books) {
  const key = (b) => `${b.status === DONE ? b.readOn || "" : "9999"}${b.createdAt || ""}`;
  return [...books]
    .sort((a, b) => key(a).localeCompare(key(b)))
    .map((b) => ({ title: b.title, author: b.author, genre: b.genre, status: b.status, rating: b.rating, review: b.review, readOn: b.readOn }));
}

/** 書名の比較用に正規化（全角→半角・空白や記号・括弧の版表記を除く） */
export function normalizeTitle(t) {
  return toHalfWidthDigits(String(t || ""))
    .normalize("NFKC")
    .replace(/[〈《（(［\[【][^〉》）)］\]】]*[〉》）)］\]】]/g, "")
    .replace(/[\s・:：、。!！?？「」『』〜~\-—–]/g, "")
    .toLowerCase();
}

/** AI が挙げた書名と、書誌データベースの書名が同じ本を指していそうか */
export function titlesMatch(a, b) {
  const x = normalizeTitle(a);
  const y = normalizeTitle(b);
  if (!x || !y) return false;
  const short = x.length <= y.length ? x : y;
  const long = short === x ? y : x;
  return long.includes(short.slice(0, Math.max(2, Math.min(6, short.length))));
}

/** 確認できた候補から、種類ごとに perKind 冊、重複なしで選ぶ */
export function pickRecommendations(verified, kinds = REC_KINDS, perKind = PER_KIND) {
  const seen = new Set();
  const out = [];
  for (const kind of kinds) {
    const list = verified.filter((v) => v.kind === kind && !seen.has(v.id)).slice(0, perKind);
    list.forEach((v) => seen.add(v.id));
    out.push(...list);
  }
  return out;
}

/* ---------- おすすめ（通信あり） ---------- */

/** AI の候補1件を openBD（予備: Google Books）で確認し、確認できればおすすめのレコードにする */
async function verifyCandidate(c, ownedIds, recOn) {
  const parsed = parseIsbn(c.isbn13);
  if (!parsed.isbn || ownedIds.has(parsed.isbn)) return null;
  let found = null;
  try {
    found = await lookupIsbn(parsed.isbn);
  } catch {
    return null; // 確認できない本は出さない
  }
  if (!found || !titlesMatch(c.title, found.title)) return null;
  return {
    id: parsed.isbn,
    isbn: parsed.isbn,
    title: found.title,
    author: found.author || c.author,
    publisher: found.publisher,
    coverUrl: found.coverUrl,
    listPrice: found.listPrice,
    pages: found.pages,
    kind: c.kind,
    reason: c.reason,
    synopsis: c.synopsis,
    pitch: c.pitch,
    recOn,
  };
}

async function getDismissed() {
  return (await getMeta(DISMISSED_KEY)) || [];
}

/** 「興味なし」にした本は次回から提案しない */
export async function dismissRec(rec) {
  const list = await getDismissed();
  await setMeta(DISMISSED_KEY, [...list.filter((t) => t !== rec.title), rec.title].slice(-300));
}

/**
 * おすすめを新しく作る。読書の記録を AI に渡し、候補を書誌データベースで確認して、種類ごとに2冊選ぶ。
 * @returns {Promise<object[]>} おすすめのレコード（確認できたものだけ）
 */
export async function requestRecommendations(books, currentRecs = []) {
  const dismissed = await getDismissed();
  const exclude = [...new Set([...books.map((b) => b.title), ...currentRecs.map((r) => r.title), ...dismissed])];
  const res = await callAi("/recommend", { history: buildHistory(books), exclude, kinds: REC_KINDS, perKind: PER_KIND });
  const ownedIds = new Set(books.map((b) => b.isbn).filter(Boolean));
  const recOn = todayLocal();
  const verified = await Promise.all((res.recommendations || []).map((c) => verifyCandidate(c, ownedIds, recOn)));
  const picked = pickRecommendations(verified.filter(Boolean));
  if (picked.length === 0) throw new AiError("おすすめの本を確認できませんでした。もう一度お試しください");
  return picked;
}

/* ---------- あらすじ・紹介文 ---------- */

/** 本のあらすじと紹介文を作る（出版社の内容紹介があればそれを根拠にする） */
export async function requestBlurb(book) {
  const description = await fetchDescription(book.isbn);
  const res = await callAi("/blurb", {
    book: { title: book.title, author: book.author, publisher: book.publisher, isbn: book.isbn, genre: book.genre, description },
  });
  return { aiSynopsis: res.synopsis, aiPitch: res.pitch, aiConfidence: res.confidence, aiAt: new Date().toISOString() };
}
