// Service Worker の登録、更新バナー、iPhone 向け「ホーム画面に追加」の案内。
import { icon } from "./icons.js";

const HINT_DISMISSED_KEY = "rs-install-hint-dismissed";

let userRequestedUpdate = false;

/** localhost では開発中の変更がキャッシュで隠れないよう、?sw=1 のときだけ登録する */
function shouldRegister() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return false;
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  return !local || new URLSearchParams(location.search).has("sw");
}

function banner(className, html) {
  document.querySelector(`.${className}`)?.remove();
  const el = document.createElement("div");
  el.className = `float-banner ${className}`;
  el.setAttribute("role", "status");
  el.innerHTML = html;
  document.body.append(el);
  syncBannerSpace();
  return el;
}

/** バナーが出ている間は、ページ下の余白を広げてボタンが隠れないようにする */
function syncBannerSpace() {
  document.body.classList.toggle("has-banner", !!document.querySelector(".float-banner"));
}

function showUpdate(worker) {
  const el = banner("update-banner", `<span>新しいバージョンがあります</span><button type="button" class="btn primary">更新</button>`);
  el.querySelector("button").onclick = () => {
    userRequestedUpdate = true;
    el.querySelector("button").disabled = true;
    worker.postMessage({ type: "SKIP_WAITING" });
  };
}

function watchForUpdates(reg) {
  if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
  reg.addEventListener("updatefound", () => {
    const worker = reg.installing;
    worker?.addEventListener("statechange", () => {
      // 初回インストール（controller なし）では出さない。既存の版があるときだけ更新を案内
      if (worker.state === "installed" && navigator.serviceWorker.controller) showUpdate(worker);
    });
  });
  // 「更新」を押して新しい SW に切り替わったら再読み込み（初回の clients.claim では読み込み直さない）
  navigator.serviceWorker.addEventListener("controllerchange", () => userRequestedUpdate && location.reload());
  // ホーム画面のアプリは再読み込みされにくいので、前面に戻るたびに更新を確認する
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && reg.update().catch(() => {}));
}

async function registerServiceWorker() {
  try {
    watchForUpdates(await navigator.serviceWorker.register("./sw.js"));
  } catch (err) {
    console.warn("Service Worker を登録できませんでした", err); // オフライン起動ができないだけで、アプリは使える
  }
}

/* ---------- ホーム画面に追加の案内（iPhone / iPad の Safari のみ） ---------- */

function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
}

function hintDismissed() {
  try {
    return localStorage.getItem(HINT_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function showInstallHint() {
  if (!isIos() || isStandalone() || hintDismissed()) return;
  const el = banner(
    "install-banner",
    `<span><b>ホーム画面に追加</b>すると、アプリとして使えてデータも消えにくくなります。<br>Safari の共有ボタン <span class="share-ico" aria-label="共有">${icon("share", 16)}</span> →「ホーム画面に追加」</span>
     <button type="button" class="icon-btn" aria-label="閉じる">${icon("close", 18)}</button>`,
  );
  el.querySelector("button").onclick = () => {
    el.remove();
    syncBannerSpace();
    try {
      localStorage.setItem(HINT_DISMISSED_KEY, "1");
    } catch {
      // 保存できなくても閉じるだけ
    }
  };
}

export function setupPwa() {
  if (shouldRegister()) registerServiceWorker();
  showInstallHint();
}
