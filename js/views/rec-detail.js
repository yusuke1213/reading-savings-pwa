// おすすめ（AI の提案）の詳細シート。理由・あらすじ・紹介文を見せ、積読／読了として登録するか「興味なし」にする。
import { KIND_LABELS, dismissRec } from "../ai.js";
import { deleteRec, getBook, getRec, putBook } from "../db.js";
import { icon } from "../icons.js";
import { DONE, createBook } from "../model.js";
import { esc, toast } from "../ui.js";
import { changed, close, factsHtml, heroHtml, mountSheet, openDetail } from "./detail.js";

const dotDate = (d) => (d ? d.replace(/-/g, ".") : "");

function blockHtml(caption, text, cls = "") {
  return text ? `<figure class="bk-review ${cls}"><figcaption>${caption}</figcaption><blockquote>${esc(text)}</blockquote></figure>` : "";
}

function recViewHtml(rec) {
  const meta = [["出版社", rec.publisher], ["ISBN", rec.isbn]].filter(([, v]) => v);
  return `
    ${heroHtml(rec)}
    <div class="bk-body">
      <div class="bk-status"><span class="badge s-rec">おすすめ</span><span>${esc(KIND_LABELS[rec.kind] || rec.kind)}</span><span>${dotDate(rec.recOn)} 提案</span></div>
      <h2 class="bk-title">${esc(rec.title)}</h2>
      ${rec.author ? `<p class="bk-author">${esc(rec.author)}</p>` : ""}
      ${factsHtml(rec)}
      ${blockHtml("おすすめの理由", rec.reason, "rec-reason")}
      <section class="ai-card">
        <header>${icon("sparkle", 16)}<span>AIによる紹介</span></header>
        ${rec.synopsis ? `<h4>あらすじ</h4><p>${esc(rec.synopsis)}</p>` : ""}
        ${rec.pitch ? `<h4>紹介</h4><p class="ai-pitch">${esc(rec.pitch)}</p>` : ""}
        <p class="ai-note">AIが作成した文章です。書誌（書名・定価・表紙）は書誌データベースで確認済みです。</p>
      </section>
      <dl class="bk-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      <div class="bk-actions">
        <button type="button" class="btn primary wide" data-act="stack">${icon("bookPlus", 20)}積読に追加</button>
        <button type="button" class="btn wide" data-act="done">${icon("check", 20)}読了として登録</button>
      </div>
      <button type="button" class="bk-delete muted-act" data-act="dismiss">興味なし（次から提案しない）</button>
    </div>`;
}

/** おすすめを本棚の本として登録し、おすすめからは外す */
async function adopt(overlay, rec, status) {
  if (await getBook(rec.id)) {
    await deleteRec(rec.id);
    close(overlay);
    changed("この本はすでに登録されています");
    return;
  }
  const book = createBook({
    ...rec,
    status,
    source: "ai",
    aiSynopsis: rec.synopsis,
    aiPitch: rec.pitch,
    aiConfidence: "high",
    aiAt: new Date().toISOString(),
  });
  await putBook(book);
  await deleteRec(rec.id);
  close(overlay);
  changed(status === DONE ? `「${book.title}」を入金しました` : `「${book.title}」を積読に追加しました`);
  if (status === DONE) openDetail(book.id); // 評価や感想をすぐ書けるように
}

async function dismiss(overlay, rec) {
  await dismissRec(rec);
  await deleteRec(rec.id);
  close(overlay);
  changed("次からこの本は提案しません");
}

export async function openRecDetail(id) {
  let rec;
  try {
    rec = await getRec(id);
  } catch (err) {
    return toast(`読み込めませんでした: ${err.message}`);
  }
  if (!rec) return toast("このおすすめは見つかりませんでした");
  const overlay = mountSheet(rec.title);
  overlay.querySelector(".sheet").innerHTML = recViewHtml(rec);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) return close(overlay);
    const act = e.target.closest("[data-act]")?.dataset.act;
    const run = { close: () => close(overlay), stack: () => adopt(overlay, rec, "積読"), done: () => adopt(overlay, rec, DONE), dismiss: () => dismiss(overlay, rec) }[act];
    run?.()?.catch?.((err) => toast(`保存できませんでした: ${err.message}`));
  });
  overlay.querySelector(".sheet").focus({ preventScroll: true });
}
