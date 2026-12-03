// 司書室: AI（司書）が読書の記録から選んだおすすめを、種類ごとのカードで見せる。更新ボタンで選び直す。
import { KIND_LABELS, REC_KINDS, getAiConfig, isAiReady, requestRecommendations } from "../ai.js";
import { getAllBooks, getAllRecs, replaceAllRecs } from "../db.js";
import { icon } from "../icons.js";
import { coverHtml, esc, toast, yen } from "../ui.js";
import { openRecDetail } from "./rec-detail.js";

const KIND_NOTES = {
  傾向: "評価の高い本や感想から、好みの延長にある本",
  冒険枠: "普段あまり読まないジャンルから、あなたと接点のある本",
  話題: "近年話題になった本から",
};

const dotDate = (d) => (d ? d.replace(/-/g, ".") : "");

/* ---------- 表示 ---------- */

function heroHtml({ recs, ready, loading }) {
  const last = recs.map((r) => r.recOn).sort().pop();
  const meta = recs.length ? `${dotDate(last)} に選びました・${recs.length}冊` : "まだ選んでいません";
  const action = !ready
    ? `<a class="btn lib-btn wide" href="#settings">${icon("gear", 18)}設定で AI を使えるようにする</a>`
    : loading
      ? `<button type="button" class="btn lib-btn wide" disabled><span class="spinner"></span>司書が選んでいます…（約1分）</button>`
      : `<button type="button" class="btn lib-btn wide" data-act="refresh">${icon("refresh", 18)}おすすめを更新</button>`;
  return `
    <section class="lib-hero">
      <div class="lib-lamp" aria-hidden="true"></div>
      <div class="lib-kicker">${icon("sparkle", 14)}司書のおすすめ</div>
      <h2>あなたに選んだ本</h2>
      <p>読書の記録と感想をもとに、司書（AI）が本を選びます。書名・定価・表紙は書誌データベースで確認済みです。</p>
      <div class="lib-meta">${esc(meta)}</div>
      ${action}
    </section>`;
}

function cardHtml(r) {
  return `
    <li>
      <button type="button" class="lib-card" data-rec-id="${esc(r.id)}">
        <span class="lib-cover">${coverHtml(r)}</span>
        <span class="lib-body">
          <b class="lib-title">${esc(r.title)}</b>
          <span class="lib-author">${esc(r.author)}</span>
          <span class="lib-reason">${esc(r.reason)}</span>
          <span class="lib-foot"><span>${yen(r.listPrice)}</span>${icon("chevronRight", 16)}</span>
        </span>
      </button>
    </li>`;
}

function sectionsHtml(recs) {
  return REC_KINDS.map((kind) => {
    const list = recs.filter((r) => r.kind === kind);
    if (list.length === 0) return "";
    return `
      <section class="lib-section">
        <header><h3>${esc(KIND_LABELS[kind])}</h3><p>${esc(KIND_NOTES[kind])}</p></header>
        <ul class="lib-list">${list.map(cardHtml).join("")}</ul>
      </section>`;
  }).join("");
}

function emptyHtml(ready) {
  if (!ready) return "";
  return '<p class="lib-empty">「おすすめを更新」を押すと、ここに司書が選んだ本が並びます。</p>';
}

function paint(root, state) {
  const body = state.recs.length ? sectionsHtml(state.recs) : emptyHtml(state.ready);
  root.innerHTML = `<div class="lib ${state.loading ? "is-loading" : ""}">${heroHtml(state)}${body}</div>`;
}

/* ---------- 操作 ---------- */

async function refresh(root, state) {
  if (state.books.length === 0) return toast("先に本を登録してください（読書の記録をもとに選びます）");
  paint(root, { ...state, loading: true });
  try {
    const next = await requestRecommendations(state.books, state.recs);
    await replaceAllRecs(next);
    toast(`${next.length}冊のおすすめが届きました`);
  } catch (err) {
    toast(err.message);
  }
  render(root);
}

export async function render(root) {
  let state;
  try {
    const [books, recs, cfg] = await Promise.all([getAllBooks(), getAllRecs(), getAiConfig()]);
    state = { books, recs, ready: isAiReady(cfg), loading: false };
  } catch (err) {
    root.innerHTML = `<p class="error">データを読み込めませんでした: ${esc(err.message)}</p>`;
    return;
  }
  paint(root, state);
  root.onclick = (e) => {
    if (e.target.closest('[data-act="refresh"]')) return refresh(root, state);
    const card = e.target.closest("[data-rec-id]");
    if (card) openRecDetail(card.dataset.recId);
  };
}
