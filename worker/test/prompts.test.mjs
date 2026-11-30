import test from "node:test";
import assert from "node:assert/strict";
import { parseRecommendBody, parseBlurbBody, recommendPrompt, blurbPrompt, InputError, RECOMMEND_SCHEMA, KINDS } from "../src/prompts.js";

test("parseRecommendBody: 検証・上限・既定値", () => {
  const history = Array.from({ length: 200 }, (_, i) => ({ title: `本${i}`, rating: 5, review: "あ".repeat(1000), extra: "x" }));
  const r = parseRecommendBody({ history, exclude: ["本0"], kinds: ["傾向", "不正"], perKind: 9 });
  assert.equal(r.history.length, 150);
  assert.equal(r.history[0].title, "本50", "新しい150冊を使う");
  assert.equal(r.history[0].review.length, 400);
  assert.equal("extra" in r.history[0], false);
  assert.deepEqual(r.kinds, ["傾向"]);
  assert.equal(r.perKind, 2);
  assert.throws(() => parseRecommendBody({}), InputError);
  assert.throws(() => parseRecommendBody({ history: [{ title: "" }] }), InputError);
  assert.throws(() => parseRecommendBody({ history: [{ title: "a" }], kinds: ["x"] }), InputError);
});

test("recommendPrompt: 候補は種類ごとに perKind+2 冊、除外リストを含む", () => {
  const p = recommendPrompt({ history: [{ title: "十角館の殺人" }], exclude: ["火車"], kinds: ["傾向", "話題"], perKind: 2 });
  assert.match(p.user, /種類ごとに4冊/);
  assert.match(p.user, /火車/);
  assert.match(p.user, /十角館の殺人/);
  assert.match(p.system, /isbn13/);
});

test("parseBlurbBody / blurbPrompt", () => {
  assert.throws(() => parseBlurbBody({ book: {} }), InputError);
  const input = parseBlurbBody({ book: { title: "火車", author: "宮部みゆき", description: "" } });
  const p = blurbPrompt(input);
  assert.match(p.user, /書名: 火車/);
  assert.match(p.user, /（なし）/);
  assert.match(p.system, /confidence/);
});

test("スキーマ: すべてのオブジェクトに additionalProperties:false と required", () => {
  const item = RECOMMEND_SCHEMA.properties.recommendations.items;
  assert.equal(item.additionalProperties, false);
  assert.deepEqual(item.required.sort(), Object.keys(item.properties).sort());
  assert.deepEqual(item.properties.kind.enum, Object.keys(KINDS));
});
