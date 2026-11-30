// ダッシュボード: 期間（週・月・年・全期間・期間指定）を選び、その期間の入金・読書量をまとめて見る。
// 期間の切替は画面上部に1列。下のすべての数字とグラフが同じ期間で描き直される。
import { getAllBooks, getMeta, setMeta } from "../db.js";
import { todayLocal } from "../model.js";
import {
  PERIOD_KINDS, PERIOD_LABELS, PREVIOUS_LABEL, UNIT_TITLE, balanceSeries, bucketUnit, buildBuckets, canShift,
  doneInRange, genreBreakdown, heatmapWeeks, periodRange, ratingDistribution, shiftAnchor, statusBreakdown, summarize,
} from "../stats.js";
import { icon } from "../icons.js";
import { esc } from "../ui.js";
import {
  balanceTableHtml, barChart, bucketTableHtml, hbarsHtml, heatLegendHtml, heatmap, lineChart, statusBarHtml, yen,
} from "./charts.js";

const META_KEY = "dashPeriod";
const state = { kind: "month", anchor: todayLocal(), custom: null };
let current = null; // { root, books } 再描画用

/* ---------- 期間の切替 ---------- */

function periodTabsHtml() {
  return `<div class="period-tabs" role="tablist" aria-label="期間">${PERIOD_KINDS.map(
    (k) => `<button type="button" role="tab" data-kind="${k}" aria-selected="${k === state.kind}" class="${k === state.kind ? "on" : ""}">${PERIOD_LABELS[k]}</button>`,
  ).join("")}</div>`;
}

function periodNavHtml(range) {
  if (state.kind === "custom") {
    return `
      <div class="period-nav custom">
        <input type="date" data-role="from" value="${range.start}" aria-label="開始日">
        <span>〜</span>
        <input type="date" data-role="to" value="${range.end}" aria-label="終了日">
      </div>`;
  }
  if (!canShift(state.kind)) return `<div class="period-nav"><span class="period-label">${esc(range.label)}<small>${range.start.replace(/-/g, "/")} 〜</small></span></div>`;
  const nextDisabled = shiftAnchor(state.kind, range.start, 1) > todayLocal();
  return `
    <div class="period-nav">
      <button type="button" class="icon-btn" data-shift="-1" aria-label="前の期間">${icon("chevronLeft", 20)}</button>
      <span class="period-label">${esc(range.label)}</span>
      <button type="button" class="icon-btn" data-shift="1" aria-label="次の期間" ${nextDisabled ? "disabled" : ""}>${icon("chevronRight", 20)}</button>
    </div>`;
}

/* ---------- 数字 ---------- */

function heroLabel(range) {
  if (state.kind === "all") return "これまでの入金";
  if (state.kind === "custom") return "期間中の入金";
  return `${range.label}の入金`;
}

function deltaHtml(s, range) {
  if (s.prevAmount === null) return "";
  const diff = s.amount - s.prevAmount;
  if (diff === 0) return `<span class="delta flat">${PREVIOUS_LABEL[range.kind]} ±¥0</span>`;
  const up = diff > 0;
  return `<span class="delta ${up ? "up" : "down"}">${up ? "▲" : "▼"} ${PREVIOUS_LABEL[range.kind]} ${up ? "+" : "−"}${yen(Math.abs(diff))}</span>`;
}

function heroHtml(s, range) {
  return `
    <section class="card hero-card">
      <div class="hero-label">${esc(heroLabel(range))}</div>
      <div class="hero-value">${yen(s.amount)}</div>
      ${deltaHtml(s, range)}
      <div class="hero-sub"><span>総残高 <b>${yen(s.totalBalance)}</b></span><span>今月 <b>+${yen(s.thisMonth)}</b></span><span>1冊平均 <b>${yen(s.avgPrice)}</b></span></div>
    </section>`;
}

function tile(label, value, sub) {
  return `<div class="tile"><div class="tile-label">${label}</div><div class="tile-value">${value}</div><div class="tile-sub">${sub}</div></div>`;
}

function tilesHtml(s) {
  const pagesSub = s.pagesMissing ? `ページ数未登録 ${s.pagesMissing} 冊` : "期間中";
  const rating = s.avgRating === null ? "—" : `${s.avgRating.toFixed(1)}<small class="star-mark">★</small>`;
  return `
    <section class="tiles">
      ${tile("読了", `${s.count}<small>冊</small>`, "期間中")}
      ${tile("読んだページ", `${s.pages.toLocaleString("ja-JP")}<small>p</small>`, pagesSub)}
      ${tile("平均評価", rating, `${s.ratedCount} 冊を評価`)}
      ${tile("未入金", yen(s.pendingAmount), `積読・読書中 ${s.pendingCount} 冊（現在）`)}
    </section>`;
}

/* ---------- グラフのカード ---------- */

function chartCard(id, title, note = "") {
  return `<section class="card chart-card" data-chart="${id}"><h2>${title}</h2>${note ? `<p class="chart-note">${note}</p>` : ""}<div class="chart-box"></div><div class="chart-extra"></div></section>`;
}

function emptyNote(box) {
  box.innerHTML = '<p class="chart-empty">この期間に読了した本はありません</p>';
}

function drawBars(root, range) {
  const card = root.querySelector('[data-chart="bars"]');
  const box = card.querySelector(".chart-box");
  const buckets = buildBuckets(current.books, range);
  if (!buckets.some((b) => b.count)) return emptyNote(box);
  box.append(barChart(card, buckets, box.clientWidth));
  card.querySelector(".chart-extra").innerHTML = bucketTableHtml(buckets);
}

function drawLine(root, range) {
  const card = root.querySelector('[data-chart="line"]');
  const box = card.querySelector(".chart-box");
  const series = balanceSeries(current.books, range);
  if (range.start > todayLocal()) return emptyNote(box);
  box.append(lineChart(card, series, box.clientWidth));
  card.querySelector(".chart-extra").innerHTML = balanceTableHtml(series);
}

function drawHeat(root, range) {
  const card = root.querySelector('[data-chart="heat"]');
  const box = card.querySelector(".chart-box");
  box.classList.add("scroll-x");
  const weeks = heatmapWeeks(current.books, range);
  const { svg, step, left } = heatmap(card, weeks, box.clientWidth);
  box.append(svg);
  // 今日の週が右端に見えるようにスクロール（未来の週は右に隠れる）
  const today = todayLocal();
  const idx = weeks.findIndex((w) => w.some((c) => c.date === today));
  const col = idx < 0 ? weeks.length - 1 : idx;
  box.scrollLeft = Math.max(0, left + (col + 1) * step - box.clientWidth + 8);
  card.querySelector(".chart-extra").innerHTML = heatLegendHtml();
}

function breakdownHtml(done) {
  const genres = genreBreakdown(done).map((g) => ({ label: g.genre, value: g.amount, text: `${yen(g.amount)}・${g.count}冊` }));
  const rating = ratingDistribution(done);
  const ratingRows = rating.rows.map((r) => ({ label: "★".repeat(r.rating), value: r.count, text: `${r.count}冊` }));
  const unrated = rating.unrated ? `<p class="chart-note">未評価 ${rating.unrated} 冊</p>` : "";
  return `
    <section class="card">
      <h2>内訳</h2>
      <h3>現在の本棚</h3>
      ${statusBarHtml(statusBreakdown(current.books))}
      <h3>ジャンル別の入金（期間中）</h3>
      ${genres.length ? hbarsHtml(genres) : '<p class="chart-empty">この期間に読了した本はありません</p>'}
      <h3>評価の分布（期間中）</h3>
      ${done.length ? hbarsHtml(ratingRows) + unrated : '<p class="chart-empty">この期間に読了した本はありません</p>'}
    </section>`;
}

/* ---------- 描画 ---------- */

function paint() {
  const { root, books } = current;
  const range = periodRange(state.kind, state.anchor, { books, custom: state.custom });
  const s = summarize(books, range);
  const unit = bucketUnit(range);
  root.innerHTML = `
    <div class="dash">
      <div class="period-bar">${periodTabsHtml()}${periodNavHtml(range)}</div>
      ${heroHtml(s, range)}
      ${tilesHtml(s)}
      ${chartCard("bars", `${UNIT_TITLE[unit]}の入金額`)}
      ${chartCard("line", "貯金残高の推移", "左右になぞると各時点の残高")}
      ${chartCard("heat", "読書カレンダー", "1マス＝1日。色が濃いほど多く読了")}
      ${breakdownHtml(doneInRange(books, range))}
    </div>`;
  drawBars(root, range);
  drawLine(root, range);
  drawHeat(root, range);
}

function savePeriod() {
  setMeta(META_KEY, { kind: state.kind, custom: state.custom }).catch(() => {}); // 記憶できなくても表示は続ける
}

function onClick(e) {
  const kindBtn = e.target.closest("[data-kind]");
  if (kindBtn) {
    state.kind = kindBtn.dataset.kind;
    state.anchor = todayLocal();
    savePeriod();
    return paint();
  }
  const shift = e.target.closest("[data-shift]");
  if (shift && !shift.disabled) {
    state.anchor = shiftAnchor(state.kind, periodRange(state.kind, state.anchor).start, Number(shift.dataset.shift));
    paint();
  }
}

function onChange(e) {
  const role = e.target.dataset.role;
  if (role !== "from" && role !== "to") return;
  const range = periodRange("custom", todayLocal(), { custom: state.custom });
  state.custom = { start: range.start, end: range.end, [role === "from" ? "start" : "end"]: e.target.value };
  savePeriod();
  paint();
}

let resizeTimer = null;
function onResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => current?.root.querySelector(".dash") && paint(), 200);
}
window.addEventListener("resize", onResize);

export async function render(root) {
  let books, saved;
  try {
    [books, saved] = await Promise.all([getAllBooks(), getMeta(META_KEY)]);
  } catch (err) {
    root.innerHTML = `<p class="error">データを読み込めませんでした: ${esc(err.message)}</p>`;
    return;
  }
  if (saved && PERIOD_KINDS.includes(saved.kind)) Object.assign(state, { kind: saved.kind, custom: saved.custom || null });
  state.anchor = todayLocal();
  current = { root, books };
  root.onclick = onClick;
  root.onchange = onChange;
  paint();
}
