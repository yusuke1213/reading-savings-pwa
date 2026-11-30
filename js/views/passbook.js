// 通帳画面（銀行アプリ風）: 口座カード・クイック操作・今月のまとめ・入出金明細（新しい順・月ごと）。
// ¥（定価）/ ページ数 の単位切替。明細や入金予定をタップすると詳細シート。
import { getAllBooks, getMeta, setMeta } from "../db.js";
import { icon } from "../icons.js";
import { UNITS, buildLedger, passbookSummary, todayLocal, unitValue } from "../model.js";
import { esc, stars } from "../ui.js";
import { openDetail } from "./detail.js";

let unit = "yen";
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/* ---------- 表記 ---------- */

const suffix = () => (unit === "pages" ? "ページ" : "円");
const num = (n) => n.toLocaleString("ja-JP");
/** 大きな数字: 数字＋小さな単位（銀行アプリの「6,538 円」） */
const big = (n) => `${num(n)}<span class="yen-unit">${suffix()}</span>`;
const plain = (n) => `${num(n)}${suffix()}`;

function dayLabel(date) {
  const [y, m, d] = date.split("-").map(Number);
  return { md: `${m}/${d}`, wd: WEEKDAYS[new Date(y, m - 1, d).getDay()] };
}

function nowLabel(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())} 現在`;
}

/* ---------- 口座カード ---------- */

const BANK_LOGO = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18.5V5.5A1.5 1.5 0 0 1 5.5 4H11v14H5.5A1.5 1.5 0 0 0 4 19.5 1.5 1.5 0 0 0 5.5 21H11"/><circle cx="16.5" cy="15.5" r="4.5"/><path d="M14.8 13.6l1.7 2 1.7-2M16.5 15.6V18M15 16.4h3"/></svg>`;

function accountCardHtml(s) {
  return `
    <section class="account-card">
      <div class="ac-top">
        <div class="ac-bank">${BANK_LOGO}<span>読書銀行</span></div>
        <div class="unit-toggle" role="group" aria-label="表示の単位">
          <button type="button" data-unit="yen" class="${unit === "yen" ? "on" : ""}">金額</button>
          <button type="button" data-unit="pages" class="${unit === "pages" ? "on" : ""}">ページ</button>
        </div>
      </div>
      <div class="ac-account">普通預金<span>読書貯金口座</span></div>
      <div class="ac-label">${unit === "pages" ? "読んだページ" : "残高"}</div>
      <div class="ac-balance">${big(s.balance)}</div>
      <div class="ac-time">${nowLabel()}</div>
    </section>`;
}

/* ---------- クイック操作 ---------- */

function quickActionsHtml() {
  const items = [
    ["#register", "bookPlus", "入金"],
    ["#shelf", "shelf", "本棚"],
    ["#dashboard", "chart", "分析"],
    ["#settings", "download", "バックアップ"],
  ];
  return `<nav class="quick-actions" aria-label="クイック操作">${items
    .map(([href, ico, label]) => `<a href="${href}"><span class="qa-ico">${icon(ico, 22)}</span><span>${label}</span></a>`)
    .join("")}</nav>`;
}

/* ---------- 今月のまとめ ---------- */

function monthSummaryHtml(books, s) {
  const month = todayLocal().slice(0, 7);
  const thisMonth = buildLedger(books, unit).filter((r) => (r.book.readOn || "").startsWith(month));
  const sum = thisMonth.reduce((t, r) => t + (r.amount ?? 0), 0);
  return `
    <section class="bank-panel month-panel">
      <div class="mp-main">
        <span class="mp-label">${Number(month.slice(5))}月の入金</span>
        <span class="mp-value plus">+${big(sum)}</span>
      </div>
      <div class="mp-sub">
        <div><span>入金予定</span><b>${plain(s.pendingSum)}</b></div>
        <div><span>入金回数（累計）</span><b>${s.count}回</b></div>
      </div>
    </section>`;
}

/* ---------- 入出金明細 ---------- */

function entryHtml({ book, amount, balance }) {
  const { md, wd } = dayLabel(book.readOn || "0000-00-00");
  const amt = amount === null ? `<span class="tx-missing">${unit === "pages" ? "ページ数" : "定価"}未登録</span>` : `+${plain(amount)}`;
  const meta = [stars(book.rating), book.author].filter(Boolean).join("　");
  return `
    <li class="tx" data-id="${esc(book.id)}">
      <div class="tx-date"><b>${md}</b><span>${wd}</span></div>
      <div class="tx-body">
        <div class="tx-title">${esc(book.title)}</div>
        <div class="tx-meta">${esc(meta)}</div>
      </div>
      <div class="tx-amt">
        <b class="${amount === null ? "" : "plus"}">${amt}</b>
        <span>残高 ${plain(balance)}</span>
      </div>
    </li>`;
}

/** 新しい順に並べ、月ごとに見出し（その月の合計つき）を入れる */
function groupByMonth(rows) {
  const groups = new Map();
  for (const r of [...rows].reverse()) {
    const key = (r.book.readOn || "").slice(0, 7) || "日付なし";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.entries()];
}

function monthHeading(key, rows) {
  const total = rows.reduce((t, r) => t + (r.amount ?? 0), 0);
  const label = key.includes("-") ? `${key.slice(0, 4)}年${Number(key.slice(5))}月` : key;
  return `<li class="tx-month"><span>${label}</span><span>+${plain(total)}</span></li>`;
}

function historyHtml(rows) {
  const body = rows.length
    ? `<ul class="tx-list">${groupByMonth(rows)
        .map(([key, list]) => monthHeading(key, list) + list.map(entryHtml).join(""))
        .join("")}</ul>`
    : `<div class="pb-empty">まだ入金がありません。<br>「入金」から最初の一冊を記帳しましょう。</div>`;
  return `
    <section class="bank-panel" id="history">
      <header class="panel-head"><h2>入出金明細</h2><span>${rows.length}件</span></header>
      ${body}
    </section>`;
}

function missingHtml(missing) {
  if (!missing) return "";
  const what = unit === "pages" ? "ページ数" : "定価";
  return `<p class="pb-note">※ ${what}が未登録の本 ${missing} 冊は残高に含まれていません。明細をタップして登録できます。</p>`;
}

function pendingHtml(pending) {
  if (pending.length === 0) return "";
  const rows = pending
    .map((b) => {
      const v = unitValue(b, unit);
      return `<button type="button" class="chip" data-id="${esc(b.id)}"><span class="badge s-${esc(b.status)}">${esc(b.status)}</span><span class="chip-title">${esc(b.title)}</span><span class="chip-amt">${v === null ? "—" : `+${plain(v)}`}</span></button>`;
    })
    .join("");
  return `
    <section class="bank-panel">
      <header class="panel-head"><h2>入金予定</h2><span>積読・読書中</span></header>
      <div class="pending-list">${rows}</div>
    </section>`;
}

/* ---------- 描画 ---------- */

function paint(root, books) {
  const s = passbookSummary(books, unit);
  root.innerHTML = `
    <div class="bank">
      ${accountCardHtml(s)}
      ${quickActionsHtml()}
      ${monthSummaryHtml(books, s)}
      ${historyHtml(buildLedger(books, unit))}
      ${missingHtml(s.missing)}
      ${pendingHtml(s.pending)}
    </div>`;
}

function wire(root, books) {
  root.onclick = (e) => {
    const unitBtn = e.target.closest("button[data-unit]");
    if (unitBtn && unitBtn.dataset.unit !== unit) {
      unit = unitBtn.dataset.unit;
      setMeta("unit", unit).catch(() => {}); // 単位の記憶に失敗しても表示は続ける
      return paint(root, books);
    }
    const row = e.target.closest("[data-id]");
    if (row) openDetail(row.dataset.id);
  };
}

export async function render(root) {
  let books;
  try {
    [books, unit] = await Promise.all([getAllBooks(), getMeta("unit").then((u) => (u in UNITS ? u : "yen"))]);
  } catch (err) {
    root.innerHTML = `<p class="error">データを読み込めませんでした: ${esc(err.message)}</p>`;
    return;
  }
  paint(root, books);
  wire(root, books);
}
