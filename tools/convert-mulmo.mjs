#!/usr/bin/env node
// MulmoClaude の読書貯金（data/reading-savings/items/*.json）を、このアプリのバックアップ形式に変換する。
//
//   node tools/convert-mulmo.mjs <items のフォルダ> [-o backup-initial.json] [--exclude-recommended] [--offline]
//
// - 表紙はローカル画像（cover）を使わず、表紙 URL（openBD → 版元ドットコム → Google Books）を調べて coverUrl に入れる
// - status「おすすめ」はこのアプリにないので「積読」として取り込む（--exclude-recommended で除外）
// - rec*（おすすめ理由など）と done は捨てる
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildBackup } from "../js/backup.js";
import { normalizeRecord } from "../js/model.js";

const TIMEOUT_MS = 10_000;
const KEEP = ["id", "isbn", "title", "author", "publisher", "listPrice", "pages", "genre", "status", "readOn", "rating", "review"];

function parseArgs(argv) {
  const args = { dir: null, out: null, excludeRecommended: false, offline: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o" || a === "--out") args.out = argv[++i];
    else if (a === "--exclude-recommended") args.excludeRecommended = true;
    else if (a === "--offline") args.offline = true;
    else args.dir = a;
  }
  if (!args.dir) throw new Error("使い方: node tools/convert-mulmo.mjs <items のフォルダ> [-o 出力.json] [--exclude-recommended] [--offline]");
  return args;
}

async function fetchWithTimeout(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, headers: { "User-Agent": "Mozilla/5.0 reading-savings-pwa" } });
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- 表紙 URL ---------- */

async function openBdCovers(isbns) {
  const res = await fetchWithTimeout(`https://api.openbd.jp/v1/get?isbn=${isbns.join(",")}`);
  if (!res.ok) throw new Error(`openBD HTTP ${res.status}`);
  const list = await res.json();
  return new Map(isbns.map((isbn, i) => [isbn, list[i]?.summary?.cover || ""]));
}

async function isImage(url) {
  const res = await fetchWithTimeout(url, { method: "HEAD", redirect: "follow" });
  return res.ok && (res.headers.get("content-type") || "").startsWith("image/");
}

async function googleCover(isbn) {
  const res = await fetchWithTimeout(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`);
  if (!res.ok) return "";
  const json = await res.json();
  return (json.items?.[0]?.volumeInfo?.imageLinks?.thumbnail || "").replace(/^http:/, "https:");
}

async function findCover(isbn, fromOpenBd) {
  if (fromOpenBd) return { url: fromOpenBd, from: "openBD" };
  const hanmoto = `https://img.hanmoto.com/bd/img/${isbn}.jpg`;
  if (await isImage(hanmoto)) return { url: hanmoto, from: "版元ドットコム" };
  const google = await googleCover(isbn);
  return google ? { url: google, from: "Google Books" } : { url: "", from: "なし" };
}

async function resolveCovers(isbns) {
  let openBd = new Map();
  try {
    openBd = await openBdCovers(isbns);
  } catch (err) {
    console.error(`  openBD に接続できませんでした（${err.message}）。版元ドットコム以降で探します`);
  }
  const result = new Map();
  for (const isbn of isbns) {
    try {
      result.set(isbn, await findCover(isbn, openBd.get(isbn)));
    } catch (err) {
      result.set(isbn, { url: "", from: `取得失敗: ${err.message}` });
    }
  }
  return result;
}

/* ---------- 変換 ---------- */

async function readItems(dir) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (f) => {
      const full = path.join(dir, f);
      const [text, info] = await Promise.all([readFile(full, "utf8"), stat(full)]);
      return { file: f, raw: JSON.parse(text), mtime: info.mtime.toISOString() };
    }),
  );
}

function toRecord({ raw, mtime }, coverUrl) {
  const picked = Object.fromEntries(KEEP.map((k) => [k, raw[k]]));
  const status = raw.status === "おすすめ" ? "積読" : raw.status;
  return { ...picked, status, coverUrl, library: false, source: "mulmoclaude", createdAt: mtime, updatedAt: mtime };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const items = (await readItems(args.dir)).filter((it) => !(args.excludeRecommended && it.raw.status === "おすすめ"));
  const isbns = [...new Set(items.map((it) => it.raw.isbn).filter(Boolean))];
  console.error(`${items.length} 件を変換します${args.offline ? "（オフライン: 表紙 URL は調べません）" : "。表紙 URL を調べています…"}`);
  const covers = args.offline ? new Map() : await resolveCovers(isbns);

  const books = [];
  for (const it of items) {
    const cover = covers.get(it.raw.isbn) || { url: "", from: "未調査" };
    const book = normalizeRecord(toRecord(it, cover.url));
    const label = it.raw.status === "おすすめ" ? "おすすめ→積読" : it.raw.status;
    if (book) books.push(book);
    console.error(`  ${book ? "✓" : "✗ スキップ"} [${label}] ${it.raw.title}  表紙: ${cover.from}`);
  }
  const json = JSON.stringify(buildBackup(books), null, 2) + "\n";
  if (args.out) await writeFile(args.out, json, "utf8");
  else process.stdout.write(json);
  console.error(`${books.length} 件を書き出しました${args.out ? ` → ${args.out}` : ""}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
