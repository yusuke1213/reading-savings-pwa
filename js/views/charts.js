// ダッシュボードのグラフ部品（ライブラリなし・SVG/HTML 直書き）。
// 方針: 細いマーク、角丸 4px（基線側は四角）、目盛り線は 1px の実線、タップ/ホバーで吹き出し、
// 吹き出しの文字は textContent で入れる。値は「表で見る」からも必ず読めるようにする。
import { daysBetween, heatLevel } from "../stats.js";
import { esc } from "../ui.js";

const NS = "http://www.w3.org/2000/svg";
const BAR_MAX = 24;
const RADIUS = 4;

export function svgEl(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

/* ---------- 数値 ---------- */

export const yen = (n) => `¥${Math.round(n).toLocaleString("ja-JP")}`;

/** 軸用の短い表記: ¥2,000 / ¥1.5万 */
export function yenAxis(n) {
  if (n >= 10_000) return `¥${Number((n / 10_000).toFixed(1))}万`;
  return yen(n);
}

/** 0 から max を覆うきりのよい目盛り（3本） */
export function niceTicks(max) {
  if (!(max > 0)) return [0, 1, 2];
  const raw = max / 2;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return [0, step, step * 2];
}

/* ---------- 吹き出し ---------- */

/** card 内に吹き出しを1つ作る。show({ value, label, lines }, x, y) は card 基準の座標 */
export function createTip(card) {
  const tip = document.createElement("div");
  tip.className = "chart-tip";
  tip.hidden = true;
  card.append(tip);
  return {
    show({ value, label, lines = [] }, x, y) {
      tip.replaceChildren();
      const v = document.createElement("b");
      v.textContent = value;
      const l = document.createElement("span");
      l.textContent = label;
      tip.append(v, l, ...lines.map((t) => Object.assign(document.createElement("small"), { textContent: t })));
      tip.hidden = false;
      const w = tip.offsetWidth;
      tip.style.left = `${Math.max(4, Math.min(card.clientWidth - w - 4, x - w / 2))}px`;
      tip.style.top = `${tipTop(card, tip, y)}px`;
    },
    hide() {
      tip.hidden = true;
    },
  };
}

/** 基本は点の上。上部の固定バー（期間の切替）に隠れるときは点の下に出す */
function tipTop(card, tip, y) {
  const above = y - tip.offsetHeight - 10;
  const stickyBottom = document.querySelector(".period-bar")?.getBoundingClientRect().bottom ?? 0;
  const hidden = card.getBoundingClientRect().top + above < stickyBottom + 4;
  return hidden ? y + 14 : Math.max(4, above);
}

/** SVG 内の座標 → card 基準の座標 */
function toCard(svg, card, x, y) {
  const s = svg.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  return [s.left - c.left + x, s.top - c.top + y];
}

const titles = (books, max = 3) => {
  const list = books.slice(0, max).map((b) => `・${b.title}`);
  if (books.length > max) list.push(`ほか ${books.length - max} 冊`);
  return list;
};

/** タップ・ホバー・キーボードのどれでも同じ吹き出しを出す */
function bindTip(target, onShow, onHide) {
  target.setAttribute("tabindex", "0");
  target.addEventListener("pointerenter", onShow);
  target.addEventListener("pointerdown", onShow);
  target.addEventListener("focus", onShow);
  target.addEventListener("pointerleave", onHide);
  target.addEventListener("blur", onHide);
}

/* ---------- 棒グラフ ---------- */

/** 上だけ角丸の棒（基線側は四角） */
function barPath(x, y, w, h) {
  const r = Math.min(RADIUS, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function yGrid(svg, m, iw, ih, ticks, fmt) {
  const top = ticks[ticks.length - 1];
  for (const t of ticks) {
    const y = m.top + ih - (t / top) * ih;
    svg.append(svgEl("line", { x1: m.left, x2: m.left + iw, y1: y, y2: y, class: t === 0 ? "axis" : "grid" }));
    svg.append(svgEl("text", { x: m.left - 6, y: y + 4, "text-anchor": "end", class: "tick" }, fmt(t)));
  }
}

function xLabels(svg, buckets, m, band, ih) {
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor((band * buckets.length) / 30))));
  buckets.forEach((b, i) => {
    const cx = m.left + i * band + band / 2;
    if (i % every === 0) svg.append(svgEl("text", { x: cx, y: m.top + ih + 16, "text-anchor": "middle", class: "tick" }, b.label));
    if (b.sub) svg.append(svgEl("text", { x: cx, y: m.top + ih + 30, "text-anchor": "middle", class: "tick-sub" }, b.sub));
  });
}

/** 入金額の棒グラフ。buckets は stats.buildBuckets の結果 */
export function barChart(card, buckets, width) {
  const m = { top: 22, right: 8, bottom: 36, left: 46 };
  const height = 200;
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const ticks = niceTicks(Math.max(...buckets.map((b) => b.amount)));
  const top = ticks[2];
  const band = iw / buckets.length;
  const bw = Math.max(2, Math.min(BAR_MAX, band * 0.62));
  const svg = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "chart", role: "img", "aria-label": "入金額の棒グラフ" });
  yGrid(svg, m, iw, ih, ticks, yenAxis);
  const tip = createTip(card);
  const maxIdx = buckets.reduce((best, b, i) => (b.amount > buckets[best].amount ? i : best), 0);
  buckets.forEach((b, i) => {
    const h = (b.amount / top) * ih;
    const x = m.left + i * band + (band - bw) / 2;
    const bar = b.amount > 0 ? svg.appendChild(svgEl("path", { d: barPath(x, m.top + ih - h, bw, h), class: "bar" })) : null;
    if (i === maxIdx && b.amount > 0) svg.append(svgEl("text", { x: x + bw / 2, y: m.top + ih - h - 6, "text-anchor": "middle", class: "value" }, yenAxis(b.amount)));
    const hit = svg.appendChild(svgEl("rect", { x: m.left + i * band, y: m.top, width: band, height: ih, class: "hit", "aria-label": `${b.start} ${yen(b.amount)}` }));
    bindTip(
      hit,
      () => {
        bar?.classList.add("on");
        const label = b.start === b.end ? b.start.replace(/-/g, "/") : `${b.start.replace(/-/g, "/")} – ${b.end.slice(5).replace("-", "/")}`;
        tip.show({ value: yen(b.amount), label: `${label}・${b.count}冊`, lines: titles(b.books) }, ...toCard(svg, card, x + bw / 2, m.top + ih - h));
      },
      () => {
        bar?.classList.remove("on");
        tip.hide();
      },
    );
  });
  xLabels(svg, buckets, m, band, ih);
  return svg;
}

export function bucketTableHtml(buckets) {
  const rows = buckets
    .filter((b) => b.count > 0)
    .map((b) => `<tr><td>${esc(b.start === b.end ? b.start : `${b.start} – ${b.end}`)}</td><td class="n">${b.count}冊</td><td class="n">${yen(b.amount)}</td></tr>`)
    .join("");
  return tableView(["期間", "冊数", "入金額"], rows);
}

/* ---------- 残高の推移（階段状の折れ線） ---------- */

export function lineChart(card, series, width) {
  const m = { top: 24, right: 14, bottom: 26, left: 52 };
  const height = 190;
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const { points, start, end } = series;
  const span = Math.max(1, daysBetween(start, end));
  const ticks = niceTicks(Math.max(...points.map((p) => p.balance)));
  const X = (d) => m.left + (daysBetween(start, d) / span) * iw;
  const Y = (v) => m.top + ih - (v / ticks[2]) * ih;
  const svg = svgEl("svg", { width, height, viewBox: `0 0 ${width} ${height}`, class: "chart", role: "img", "aria-label": "貯金残高の推移" });
  yGrid(svg, m, iw, ih, ticks, yenAxis);
  let d = `M${X(points[0].date)},${Y(points[0].balance)}`;
  for (const p of points.slice(1)) d += `H${X(p.date)}V${Y(p.balance)}`;
  const last = points[points.length - 1];
  svg.append(svgEl("path", { d: `${d}V${m.top + ih}H${X(points[0].date)}Z`, class: "area" }));
  svg.append(svgEl("path", { d, class: "line" }));
  svg.append(svgEl("circle", { cx: X(last.date), cy: Y(last.balance), r: 4, class: "dot" }));
  svg.append(svgEl("text", { x: X(last.date) - 8, y: Y(last.balance) - 10, "text-anchor": "end", class: "value" }, yen(last.balance)));
  for (const [date, anchor] of [[start, "start"], [end, "end"]]) {
    svg.append(svgEl("text", { x: X(date), y: m.top + ih + 18, "text-anchor": anchor, class: "tick" }, date.slice(2).replace(/-/g, "/")));
  }
  bindCrosshair(card, svg, points, { X, Y, m, ih, iw });
  return svg;
}

/** 縦のヘアラインが一番近い点に吸い付く */
function bindCrosshair(card, svg, points, { X, Y, m, ih, iw }) {
  const tip = createTip(card);
  const hair = svg.appendChild(svgEl("line", { y1: m.top, y2: m.top + ih, class: "crosshair", visibility: "hidden" }));
  const overlay = svg.appendChild(svgEl("rect", { x: m.left, y: m.top, width: iw, height: ih, class: "hit", "aria-label": "残高の推移（左右に動かすと各時点の残高）" }));
  const show = (clientX) => {
    const x = clientX - svg.getBoundingClientRect().left;
    const p = points.reduce((best, q) => (Math.abs(X(q.date) - x) < Math.abs(X(best.date) - x) ? q : best), points[0]);
    hair.setAttribute("x1", X(p.date));
    hair.setAttribute("x2", X(p.date));
    hair.setAttribute("visibility", "visible");
    const gain = p.books.reduce((s, b) => s + (b.listPrice || 0), 0);
    const label = `${p.date.replace(/-/g, "/")}${gain ? `（+${yen(gain)}）` : ""}`;
    tip.show({ value: yen(p.balance), label, lines: titles(p.books) }, ...toCard(svg, card, X(p.date), Y(p.balance)));
  };
  overlay.addEventListener("pointermove", (e) => show(e.clientX));
  overlay.addEventListener("pointerdown", (e) => show(e.clientX));
  overlay.addEventListener("pointerleave", () => {
    hair.setAttribute("visibility", "hidden");
    tip.hide();
  });
}

export function balanceTableHtml(series) {
  const rows = series.points
    .filter((p) => p.books.length)
    .map((p) => `<tr><td>${esc(p.date)}</td><td>${esc(p.books.map((b) => b.title).join("、"))}</td><td class="n">${yen(p.balance)}</td></tr>`)
    .join("");
  return tableView(["読了日", "本", "残高"], rows);
}

/* ---------- 読書カレンダー ---------- */

const CELL_MIN = 13;
const CELL_MAX = 26;
const GAP = 2;
const WEEKDAY_LABELS = ["月", "", "水", "", "金", "", ""];

function heatCellClass(c) {
  if (c.future) return "heat heat-future";
  return `heat heat-${heatLevel(c.count)}`;
}

/** 月の見出し: その週に期間内の1日があれば、その列に「◯月」 */
function heatMonthLabels(svg, weeks, left, step) {
  weeks.forEach((w, i) => {
    const first = w.find((c) => c.inRange && c.date.endsWith("-01")) || (i === 0 ? w.find((c) => c.inRange) : null);
    if (first) svg.append(svgEl("text", { x: left + i * step, y: 10, class: "tick" }, `${Number(first.date.slice(5, 7))}月`));
  });
}

/** 週が少ないときはマスを大きく（最大26px）、多いときは13pxで横スクロール */
export function heatmap(card, weeks, width) {
  const left = 18;
  const top = 18;
  const cell = Math.max(CELL_MIN, Math.min(CELL_MAX, Math.floor((width - left) / weeks.length) - GAP));
  const step = cell + GAP;
  const w = left + weeks.length * step;
  const h = top + 7 * step;
  const svg = svgEl("svg", { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: "chart heatmap", role: "img", "aria-label": "読書カレンダー" });
  WEEKDAY_LABELS.forEach((t, r) => t && svg.append(svgEl("text", { x: 0, y: top + r * step + cell / 2 + 4, class: "tick" }, t)));
  heatMonthLabels(svg, weeks, left, step);
  const tip = createTip(card);
  weeks.forEach((week, i) =>
    week.forEach((c, r) => {
      if (!c.inRange) return;
      const x = left + i * step;
      const y = top + r * step;
      const rect = svg.appendChild(svgEl("rect", { x, y, width: cell, height: cell, rx: cell > 18 ? 4 : 2, class: heatCellClass(c), "aria-label": `${c.date} ${c.count}冊` }));
      bindTip(
        rect,
        () => tip.show({ value: c.count ? `${c.count}冊・${yen(c.amount)}` : "読了なし", label: c.date.replace(/-/g, "/"), lines: titles(c.books) }, ...toCard(svg, card, x + cell / 2, y)),
        () => tip.hide(),
      );
    }),
  );
  return { svg, step, left };
}

export function heatLegendHtml() {
  const cells = [0, 1, 2, 3, 4].map((l) => `<span class="sw heat-${l}" title="${l === 4 ? "4冊以上" : `${l}冊`}"></span>`).join("");
  return `<div class="heat-legend"><span>少</span>${cells}<span>多</span></div>`;
}

/* ---------- 内訳 ---------- */

const STATUS_COLOR = { 読了: "var(--st-done)", 読書中: "var(--st-reading)", 積読: "var(--st-stack)" };
const STATUS_TEXT = { 読了: "#fff", 読書中: "#1f2a44", 積読: "#fff" }; // 塗りの明るさに合わせた文字色
const MIN_LABEL_PCT = 14; // これより細い区切りには数字を入れない（凡例と表で読める）

/** ステータス構成: 高さ28pxの区切り棒＋凡例 */
export function statusBarHtml(parts) {
  const total = parts.reduce((s, p) => s + p.count, 0);
  if (!total) return '<p class="muted small">本がまだありません</p>';
  const blocks = parts
    .filter((p) => p.count > 0)
    .map((p) => {
      const pct = (p.count / total) * 100;
      const label = pct >= MIN_LABEL_PCT ? `${Math.round(pct)}%` : "";
      return `<span class="seg-part" style="flex:${p.count};background:${STATUS_COLOR[p.status]};color:${STATUS_TEXT[p.status]}" title="${p.status} ${p.count}冊">${label}</span>`;
    })
    .join("");
  const legend = parts
    .map((p) => `<li><span class="sw" style="background:${STATUS_COLOR[p.status]}"></span>${p.status}<b>${p.count}冊</b><span class="muted">${yen(p.amount)}</span></li>`)
    .join("");
  return `<div class="seg-bar" role="img" aria-label="${esc(parts.map((p) => `${p.status}${p.count}冊`).join("、"))}">${blocks}</div><ul class="legend">${legend}</ul>`;
}

/** 横棒の一覧（ジャンル・評価）。rows: [{ label, value, text }] */
export function hbarsHtml(rows) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return `<div class="hbars">${rows
    .map(
      (r) => `
      <div class="hbar-row">
        <span class="hbar-label">${esc(r.label)}</span>
        <span class="hbar-track">${r.value > 0 ? `<span class="hbar" style="width:${(r.value / max) * 100}%"></span>` : ""}</span>
        <span class="hbar-value">${esc(r.text)}</span>
      </div>`,
    )
    .join("")}</div>`;
}

/* ---------- 表で見る ---------- */

function tableView(heads, rowsHtml) {
  if (!rowsHtml) return "";
  return `<details class="table-view"><summary>表で見る</summary><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rowsHtml}</tbody></table></details>`;
}
