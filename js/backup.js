// バックアップ JSON の作成・解析・マージ計画。DOM に依存しない（node --test と変換スクリプトから使う）。
import { normalizeRecord, todayLocal } from "./model.js";

export const BACKUP_APP = "reading-savings-pwa";
export const BACKUP_FORMAT = 1;

/** 書き出し用のオブジェクト */
export function buildBackup(books, now = new Date()) {
  return { app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: now.toISOString(), count: books.length, books };
}

export function backupFileName(now = new Date()) {
  return `reading-savings-backup-${todayLocal(now).replace(/-/g, "")}.json`;
}

function readJson(text) {
  try {
    return JSON.parse(String(text).replace(/^﻿/, ""));
  } catch {
    throw new Error("JSON として読めないファイルです");
  }
}

function bookList(json) {
  if (Array.isArray(json)) return json; // Book の配列だけのファイルも受け付ける
  if (json && Array.isArray(json.books)) {
    if (json.format > BACKUP_FORMAT) throw new Error("新しいバージョンのアプリで作られたファイルです。アプリを更新してから読み込んでください");
    return json.books;
  }
  throw new Error("読書貯金のバックアップファイルではありません");
}

/**
 * ファイルの中身を検証する。
 * @returns {{ books: object[], skipped: number }}  同じ id が複数あれば後ろを採用
 */
export function parseBackup(text) {
  const list = bookList(readJson(text));
  const byId = new Map();
  let skipped = 0;
  for (const raw of list) {
    const book = normalizeRecord(raw);
    if (book) byId.set(book.id, book);
    else skipped += 1;
  }
  return { books: [...byId.values()], skipped };
}

/**
 * マージの計画: 新しい id は追加、同じ id は updatedAt が新しい方を残す。
 * @returns {{ toPut: object[], added: number, updated: number, kept: number }}
 */
export function planMerge(existing, incoming) {
  const current = new Map(existing.map((b) => [b.id, b]));
  const plan = { toPut: [], added: 0, updated: 0, kept: 0 };
  for (const book of incoming) {
    const old = current.get(book.id);
    if (!old) {
      plan.toPut.push(book);
      plan.added += 1;
    } else if (String(book.updatedAt) > String(old.updatedAt)) {
      plan.toPut.push(book);
      plan.updated += 1;
    } else {
      plan.kept += 1;
    }
  }
  return plan;
}
