// 読書貯金 AI 中継サーバー（Cloudflare Workers）。
// - APIキー（ANTHROPIC_API_KEY）と合言葉（ACCESS_CODE）は Cloudflare のシークレットにだけ置く
// - 許可したサイト（ALLOWED_ORIGINS）から、合言葉つきのリクエストだけを受け付ける
// - 合言葉は本文（JSON の accessCode）で受け取る。ヘッダーは Cloudflare のログ（wrangler tail 等）にそのまま残るため使わない
// - POST /ping（接続確認） /recommend（おすすめ） /blurb（あらすじ・紹介文）
import Anthropic from "@anthropic-ai/sdk";
import {
  BLURB_SCHEMA, InputError, MODEL, RECOMMEND_SCHEMA, blurbPrompt, parseBlurbBody, parseRecommendBody, recommendPrompt,
} from "./prompts.js";

const MAX_BODY_BYTES = 256 * 1024;

class HttpError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/* ---------- 共通 ---------- */

function allowedOrigin(origin, list = "") {
  return list.split(",").map((s) => s.trim()).filter(Boolean).includes(origin);
}

function corsHeaders(origin) {
  const h = { "Content-Type": "application/json; charset=utf-8", Vary: "Origin" };
  if (origin) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}

const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers });

async function sha256(text) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

/** 合言葉の比較（長さや中身から推測されないよう、ハッシュを定時間比較） */
async function codeMatches(given, expected) {
  if (!expected || !given) return false;
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError("送信データが大きすぎます", 413);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError("送信データが JSON ではありません", 400);
  }
}

/* ---------- Claude ---------- */

/** 構造化出力で Claude に聞き、JSON を返す。断られたときは推奨の別モデルで自動的にやり直す（fallbacks） */
async function askClaude(env, { system, user, schema, maxTokens }) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema } },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") throw new HttpError("AIがこの依頼に応じられませんでした", 422);
  if (response.stop_reason === "max_tokens") throw new HttpError("AIの回答が途中で切れました。もう一度お試しください", 502);
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { data: JSON.parse(text), usage: response.usage, model: response.model };
}

async function recommend(env, body) {
  const input = parseRecommendBody(body);
  const { data, usage, model } = await askClaude(env, { ...recommendPrompt(input), schema: RECOMMEND_SCHEMA, maxTokens: 16000 });
  return { recommendations: data.recommendations, model, usage: { input: usage.input_tokens, output: usage.output_tokens } };
}

async function blurb(env, body) {
  const input = parseBlurbBody(body);
  const { data, usage, model } = await askClaude(env, { ...blurbPrompt(input), schema: BLURB_SCHEMA, maxTokens: 8000 });
  return { ...data, model, usage: { input: usage.input_tokens, output: usage.output_tokens } };
}

/* ---------- エラー ---------- */

function errorResponse(err, headers) {
  if (err instanceof HttpError) return json({ error: err.message }, err.status, headers);
  if (err instanceof InputError) return json({ error: err.message }, 400, headers);
  if (err instanceof Anthropic.AuthenticationError) return json({ error: "サーバーの APIキーが無効です（Cloudflare のシークレットを確認）" }, 500, headers);
  if (err instanceof Anthropic.RateLimitError) return json({ error: "AIが混み合っています。少し待ってからお試しください" }, 429, headers);
  if (err instanceof Anthropic.APIError) return json({ error: `Claude API のエラーです（${err.status ?? "通信"}）` }, 502, headers);
  console.error(err);
  return json({ error: "サーバーでエラーが起きました" }, 500, headers);
}

/* ---------- 入口 ---------- */

async function route(request, env) {
  if (request.method !== "POST") throw new HttpError("POST で送ってください", 405);
  const body = await readBody(request);
  if (!(await codeMatches(typeof body.accessCode === "string" ? body.accessCode : "", env.ACCESS_CODE))) throw new HttpError("合言葉が違います", 401);
  const path = new URL(request.url).pathname;
  if (path === "/ping") return { ok: true, model: MODEL };
  if (path === "/recommend") return recommend(env, body);
  if (path === "/blurb") return blurb(env, body);
  throw new HttpError("見つかりません", 404);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = allowedOrigin(origin, env.ALLOWED_ORIGINS);
    const headers = corsHeaders(allowed ? origin : null);
    if (request.method === "OPTIONS") return new Response(null, { status: allowed ? 204 : 403, headers });
    if (!allowed) return json({ error: "このサイトからは使えません" }, 403, headers);
    try {
      return json(await route(request, env), 200, headers);
    } catch (err) {
      return errorResponse(err, headers);
    }
  },
};
