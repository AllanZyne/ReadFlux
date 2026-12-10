import assert from "node:assert/strict";
import test from "node:test";

import { BUNDLE_PREVIEW_COUNT, layoutTodayList, stepTodayOrder, TODAY_FEED_CAP, todayOrderAfter } from "../src/today-layout.ts";

const story = (id, feed, bucket = 0) => ({ id, feed_id: feed, bucket });
const layout = (stories, options = {}) => layoutTodayList(stories, {
  bucketOf: (item) => item.bucket,
  feedCap: 2,
  showTiers: false,
  expanded: new Set(),
  ...options,
});
const kinds = (rows) => rows.map((row) => row.kind === "story" ? `s${row.story.id}` : row.kind === "bundle" ? `b${row.feedId}:${row.total}` : row.kind === "tier" ? `t${row.bucket}:${row.count}` : `c${row.feedId}`);

test("a feed's entries beyond the cap in one tier collapse into a bundle at the first one's place", () => {
  const stories = [story(1, 10), story(2, 10), story(3, 20), story(4, 10), story(5, 10), story(6, 20), story(7, 10)];
  const result = layout(stories);
  assert.deepEqual(kinds(result.rows), ["s1", "s2", "s3", "b10:3", "s6"]);
  assert.deepEqual(result.order.map(({ id }) => id), [1, 2, 3, 4, 5, 7, 6], "list keys visit bundle titles in place");
  assert.equal(result.rowOf.get(5), 3);
});

test("bundles preview a limited number of titles and are separate per tier", () => {
  const stories = [
    ...[1, 2, 3, 4, 5, 6, 7].map((id) => story(id, 10, 0)),
    story(8, 10, 1), story(9, 10, 1), story(10, 10, 1),
  ];
  const result = layout(stories, { showTiers: true });
  assert.deepEqual(kinds(result.rows), ["t0:7", "s1", "s2", "b10:5", "t1:3", "s8", "s9", "b10:1"]);
  assert.equal(result.rows[3].preview.length, BUNDLE_PREVIEW_COUNT);
  assert.ok(!result.order.some(({ id }) => id === 6 || id === 7), "titles beyond the preview are not visited");
});

test("an expanded bundle, or one hiding the selected entry, shows cards and a collapse row", () => {
  const stories = [1, 2, 3, 4, 5, 6, 7].map((id) => story(id, 10));
  const expanded = layout(stories, { expanded: new Set(["bundle:0:10"]) });
  assert.deepEqual(kinds(expanded.rows), ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "c10"]);
  assert.equal(expanded.rows[2].bundleKey, "bundle:0:10");
  assert.deepEqual(kinds(layout(stories, { reveal: 7 }).rows), kinds(expanded.rows), "a hidden selection opens its bundle");
  assert.deepEqual(kinds(layout(stories, { reveal: 4 }).rows), ["s1", "s2", "b10:5"], "a listed title keeps the bundle closed");
  assert.deepEqual(kinds(layout(stories, { reveal: 1 }).rows), ["s1", "s2", "b10:5"]);
  assert.deepEqual(
    kinds(layout(stories, { reveal: 7, expanded: new Set(["bundle:0:10"]), collapsed: new Set(["bundle:0:10"]) }).rows),
    ["s1", "s2", "b10:5"],
    "a bundle the user closed stays closed even while it hides the selection",
  );
});

test("list keys continue from a closed bundle that hides the selection", () => {
  // Feed 10 has cards 1-2 and a bundle of 3-7 listing 3, 4, 5; card 8 follows it.
  const stories = [...[1, 2, 3, 4, 5, 6, 7].map((id) => story(id, 10)), story(8, 20)];
  const closed = layout(stories, { reveal: 7, collapsed: new Set(["bundle:0:10"]) });
  const idAt = (index) => closed.order[index].id;
  assert.equal(closed.hiddenAnchor.get(7), closed.order.findIndex(({ id }) => id === 5));
  assert.equal(idAt(stepTodayOrder(closed, 7, 1)), 8, "next goes past the bundle");
  assert.equal(idAt(stepTodayOrder(closed, 7, -1)), 5, "previous goes to the bundle's last listed title");
  assert.deepEqual(todayOrderAfter(closed, 7).map(({ id }) => id), [8, 1, 2, 3, 4, 5]);
  assert.equal(idAt(stepTodayOrder(closed, 2, 1)), 3, "a visible selection steps normally");
  assert.equal(idAt(stepTodayOrder(closed, null, 1)), 2, "without a selection, stepping keeps its old start");
  assert.equal(stepTodayOrder(layout([]), null, 1), -1);
});

test("a large backlog from one feed lays out in linear time", () => {
  const stories = Array.from({ length: 50_000 }, (_, index) => story(index + 1, 10));
  const started = performance.now();
  const result = layout(stories, { reveal: 50_000 });
  assert.ok(performance.now() - started < 1000, "50,000 entries lay out well under a second");
  assert.equal(result.rows.length, 50_001, "the revealed bundle shows every card and a collapse row");
});

test("without a cap every entry is a card", () => {
  const stories = [1, 2, 3, 4].map((id) => story(id, 10));
  assert.deepEqual(kinds(layout(stories, { feedCap: null }).rows), ["s1", "s2", "s3", "s4"]);
  assert.equal(TODAY_FEED_CAP, 3);
});
