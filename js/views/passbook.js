// 通帳画面: 読了日順の入金明細と残高。¥（定価）/ ページ数 の単位切替。行タップで詳細シート。
import { getAllBooks, getMeta, setMeta } from "../db.js";
import { UNITS, buildLedger, passbookSummary, unitValue } from "../model.js";
import { icon } from "../icons.js";
import { esc, stars } from "../ui.js";
import { openDetail } from "./detail.js";

const ROWS_PER_PAGE = 12; // 通帳の1ページ分。区切り線を入れる
let unit = "yen";

/** 残高などの大きな数字: 「¥」や「ページ」を小さく添える */
const bigTotal = (n) => (unit === "pages" ? `${n.toLocaleString("ja-JP")}<span class="unit-suffix">ページ</span>` : `<span class="unit-prefix">¥</span>${n.toLocaleString("ja-JP")}`);
const fmtTotal = (n) => (unit === "pages" ? `${n.toLocaleString("ja-JP")} ページ` : `¥${n.toLocaleString("ja-JP")}`);
const fmtCell = (n) => (n === null ? '<span class="unknown">—</span>' : unit === "pages" ? n.toLocaleString("ja-JP") : `¥${n.toLocaleString("ja-JP")}`);
const dotDate = (d) => (d || "----.--.--").replace(/-/g, ".");

function coverHtml(s) {
  return `
    <div class="pb-cover">
      <div class="pb-head">
        <div>
          <div class="pb-bank">普通預金</div>
          <h2>読書貯金通帳</h2>
        </div>
        <div class="unit-toggle" role="group" aria-label="残高の単位">
          <button type="button" data-unit="yen" class="${unit === "yen" ? "on" : ""}">金額</button>
          <button type="button" data-unit="pages" class="${unit === "pages" ? "on" : ""}">ページ</button>
        </div>
      </div>
      <div class="pb-balance">
        <div class="lbl">${UNITS[unit].total}</div>
        <div class="amt">${bigTotal(s.balance)}</div>
      </div>
    </div>`;
}

function summaryHtml(s) {
  return `
    <div class="pb-summary">
      <div><span>入金回数</span><b>${s.count}<small>回</small></b></div>
      <div><span>今年の入金</span><b>${fmtTotal(s.yearSum)}</b></div>
      <div><span>入金予定</span><b>${fmtTotal(s.pendingSum)}</b></div>
    </div>
    <div class="pb-deposit"><a class="btn primary wide deposit-btn" href="#register">${icon("bookPlus", 20)}読書入金</a></div>`;
}

function rowHtml({ book, no, amount, balance }) {
  return `
    <tr class="entry" data-id="${esc(book.id)}">
      <td class="no">${no}</td>
      <td class="desc">
        <div class="date">${dotDate(book.readOn)} <span class="stars">${stars(book.rating)}</span></div>
        <div class="title">${esc(book.title)}</div>
      </td>
      <td class="num deposit">${fmtCell(amount)}</td>
      <td class="num balance">${fmtCell(balance)}</td>
    </tr>`;
}

function pageBreak(i) {
  return `<tr class="pagebreak"><td colspan="4">— ${i / ROWS_PER_PAGE + 1} ページ —</td></tr>`;
}

function ledgerHtml(rows) {
  if (rows.length === 0) return '<div class="pb-empty">まだ入金がありません。<br>「読書入金」から最初の一冊を記帳しましょう。</div>';
  const body = rows.map((r, i) => (i > 0 && i % ROWS_PER_PAGE === 0 ? pageBreak(i) : "") + rowHtml(r)).join("");
  const u = UNITS[unit];
  return `
    <table class="ledger">
      <thead><tr><th class="no">No.</th><th class="desc-h">日付・摘要</th><th>${u.deposit}</th><th>${u.balance}</th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

function missingHtml(missing) {
  if (!missing) return "";
  const what = unit === "pages" ? "ページ数" : "定価";
  return `<p class="pb-note">※ ${what}が未登録の本が ${missing} 冊あり、残高に含まれていません（行をタップして登録できます）。</p>`;
}

function pendingHtml(pending) {
  if (pending.length === 0) return "";
  const chips = pending
    .map((b) => {
      const v = unitValue(b, unit);
      return `<button type="button" class="chip" data-id="${esc(b.id)}"><span class="badge s-${esc(b.status)}">${esc(b.status)}</span><span class="chip-title">${esc(b.title)}</span><span class="chip-amt">${v === null ? "—" : fmtCell(v)}</span></button>`;
    })
    .join("");
  return `<div class="pb-pending"><h3>入金予定<small>積読・読書中</small></h3>${chips}</div>`;
}

function paint(root, books) {
  const s = passbookSummary(books, unit);
  root.innerHTML = `
    <section class="passbook">
      ${coverHtml(s)}
      ${summaryHtml(s)}
      ${ledgerHtml(buildLedger(books, unit))}
      ${missingHtml(s.missing)}
      ${pendingHtml(s.pending)}
    </section>`;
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
