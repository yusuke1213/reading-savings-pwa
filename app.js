// 起動処理と画面切替（#passbook / #shelf / #librarian / #dashboard / #settings / #register のハッシュルーティング）。
import { requestPersistence } from "./js/db.js";
import { icon } from "./js/icons.js";
import { setupPwa } from "./js/pwa.js";
import { esc, installCoverFallback } from "./js/ui.js";
import { BOOKS_CHANGED } from "./js/views/detail.js";
import * as bookshelfView from "./js/views/bookshelf.js";
import * as dashboardView from "./js/views/dashboard.js";
import * as librarianView from "./js/views/librarian.js";
import * as passbookView from "./js/views/passbook.js";
import * as registerView from "./js/views/register.js";
import * as settingsView from "./js/views/settings.js";

const ROUTES = {
  passbook: { title: "読書貯金", view: passbookView },
  shelf: { title: "本棚", view: bookshelfView },
  librarian: { title: "司書室", view: librarianView },
  register: { title: "本を登録", view: registerView }, // タブには出さず、通帳の「入金」から開く
  dashboard: { title: "ダッシュボード", view: dashboardView },
  settings: { title: "設定", view: settingsView },
};
const DEFAULT_ROUTE = "passbook";

const root = document.getElementById("view");
const titleEl = document.getElementById("pageTitle");

function currentRoute() {
  const name = location.hash.replace(/^#/, "");
  return name in ROUTES ? name : DEFAULT_ROUTE;
}

function navigate(name) {
  if (currentRoute() === name) show();
  else location.hash = name;
}

async function renderCurrent() {
  root.onclick = null; // 前の画面のイベントを持ち越さない
  root.onchange = null;
  try {
    await ROUTES[currentRoute()].view.render(root, { navigate });
  } catch (err) {
    root.innerHTML = `<p class="error">画面を表示できませんでした: ${esc(err.message)}</p>`;
  }
}

function show() {
  const name = currentRoute();
  titleEl.textContent = ROUTES[name].title;
  document.querySelectorAll("[data-route]").forEach((a) => a.classList.toggle("on", a.dataset.route === name));
  window.scrollTo(0, 0);
  return renderCurrent();
}

/* 詳細シートで保存・削除したら、表示中の画面だけ描き直す（スクロール位置は保つ。入力中の登録画面は除く） */
function onBooksChanged() {
  if (currentRoute() !== "register") renderCurrent();
}

/* タブバーとヘッダーのアイコンを差し込む（index.html は data-icon だけ持つ） */
document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon, 24)));

installCoverFallback();
window.addEventListener("hashchange", show);
window.addEventListener(BOOKS_CHANGED, onBooksChanged);
show();
requestPersistence();
setupPwa();
