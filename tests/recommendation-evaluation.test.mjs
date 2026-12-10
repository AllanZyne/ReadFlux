import assert from "node:assert/strict";
import test from "node:test";

import { clampRecommendationScore, RECOMMENDATION_ALGORITHM_VERSION } from "../src/recommendation.ts";
import {
  dedupeExposures,
  DUPLICATE_EXPOSURE_WINDOW_MS,
  evaluateRecommendations,
  historicalEvents,
  pairwiseAuc,
} from "../src/recommendation-evaluation.ts";

const item = (entryId, rank, overrides = {}) => ({
  entryId,
  rank,
  score: 50,
  sourceScore: 10,
  termScore: 0,
  freshnessScore: 5,
  savedBonus: 0,
  negativePenalty: 0,
  statusPriority: 1,
  matchedTerms: [],
  ...overrides,
});

const exposure = (id, createdAt, items, overrides = {}) => ({
  id,
  createdAt,
  algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
  schemaVersion: 2,
  surface: "today",
  candidateCount: items.length,
  displayedCount: items.length,
  items,
  ...overrides,
});

const event = (overrides = {}) => ({
  id: "event-1",
  entryId: 1,
  feedId: 10,
  title: "Title",
  source: "Feed",
  terms: [],
  openedAt: "2026-08-14T01:00:00.000Z",
  activeSeconds: 60,
  scrollDepth: 1,
  readingTime: 1,
  origin: "recommendation",
  updatedAt: "2026-08-14T01:00:00.000Z",
  ...overrides,
});

const entry = (id, feedId, overrides = {}) => ({
  id,
  feedId,
  publishedAt: "2026-08-14T00:00:00.000Z",
  starred: false,
  recommendationText: "text",
  ...overrides,
});

test("pairwise AUC compares positives and negatives only within the same group", () => {
  const result = pairwiseAuc([
    { group: "a", label: true, score: 3 },
    { group: "a", label: false, score: 1 },
    { group: "a", label: false, score: 3 },
    { group: "b", label: false, score: 100 },
  ]);
  assert.equal(result.pairs, 2);
  assert.equal(result.auc, 0.75);
  assert.equal(result.tieShare, 0.5);
  assert.equal(pairwiseAuc([{ group: "a", label: true, score: 1 }]).auc, null);
});

test("duplicate exposures from one client within the window merge into the first", () => {
  const items = [item(1, 1), item(2, 2)];
  const start = Date.parse("2026-08-14T00:00:00.000Z");
  const at = (offset) => new Date(start + offset).toISOString();
  const { exposures, aliases } = dedupeExposures([
    exposure("a", at(0), items, { seenEntryIds: [1] }),
    exposure("b", at(60_000), items, { seenEntryIds: [2] }),
    exposure("c", at(60_000), items, { remoteClientId: "other" }),
    exposure("d", at(60_000 + DUPLICATE_EXPOSURE_WINDOW_MS + 1), items),
    exposure("e", at(60_000 + DUPLICATE_EXPOSURE_WINDOW_MS + 2), [item(2, 1), item(1, 2)]),
  ]);
  assert.deepEqual(exposures.map((value) => value.id), ["a", "c", "d", "e"]);
  assert.deepEqual([...aliases], [["b", "a"]]);
  assert.deepEqual(exposures[0].seenEntryIds, [1, 2]);
});

test("evaluation replays only earlier data and restricts negatives to seen items", () => {
  const items = [item(1, 1, { feedId: 10 }), item(2, 2, { feedId: 20 }), item(3, 3, { feedId: 20 })];
  const base = {
    timeZone: "UTC",
    entries: [entry(1, 10), entry(2, 20), entry(3, 20)],
    exposures: [exposure("ranking-1", "2026-08-14T00:30:00.000Z", items, { seenEntryIds: [1, 2] })],
    events: [event({ rankingId: "ranking-1", exposedRank: 1 })],
  };
  const result = evaluateRecommendations(base);
  assert.equal(result.exposures.withAttributedOpens, 1);
  assert.equal(result.exposures.seenTracked, 1);
  assert.equal(result.coverage.items, 2);
  assert.equal(result.metrics.opened.positives, 1);
  assert.equal(result.metrics.opened.recorded.pairs, 1);

  const later = evaluateRecommendations({
    ...base,
    events: [...base.events, event({ id: "later", entryId: 9, feedId: 20, openedAt: "2026-08-15T00:00:00.000Z", activeSeconds: 900 })],
  });
  assert.deepEqual(later.metrics, result.metrics);
});

test("replayed profiles use original exposures, not later observations merged into a duplicate", () => {
  const at = (minutes) => new Date(Date.parse("2026-08-14T00:00:00.000Z") + minutes * 60_000).toISOString();
  const pair = (first, second) => [item(first, 1, { feedId: 10 }), item(second, 2, { feedId: 20 })];
  const result = evaluateRecommendations({
    timeZone: "UTC",
    entries: [entry(1, 10), entry(2, 20), entry(5, 10), entry(6, 20)],
    exposures: [
      exposure("a", at(0), pair(1, 2), { seenEntryIds: [1] }),
      exposure("a-duplicate", at(5), pair(1, 2), { seenEntryIds: [2] }),
      exposure("b", at(3), pair(5, 6), { remoteClientId: "other", seenEntryIds: [5, 6] }),
    ],
    events: [
      event({ id: "a-open", rankingId: "a", exposedRank: 1, openedAt: at(1), updatedAt: at(1.5) }),
      event({ id: "b-open", entryId: 6, feedId: 20, rankingId: "b", exposedRank: 2, openedAt: at(4), updatedAt: at(4) }),
    ],
  });
  assert.equal(result.exposures.afterDeduplication, 2);
  assert.equal(result.metrics.opened.replayedSource.pairs, 2);
  assert.equal(result.metrics.opened.replayedSource.auc, 0.5);
});

test("historical events drop state changed after the cutoff and keep earlier topic selections", () => {
  const cutoff = Date.parse("2026-08-14T02:00:00.000Z");
  const updatedLater = event({
    id: "later",
    openedAt: "2026-08-14T01:00:00.000Z",
    updatedAt: "2026-08-14T03:00:00.000Z",
    topicFeedback: [
      { id: "early", term: "llvm", interested: true, updatedAt: "2026-08-14T01:30:00.000Z" },
      { id: "late", term: "rust", interested: true, updatedAt: "2026-08-14T02:30:00.000Z" },
    ],
  });
  const settled = event({ id: "settled", openedAt: "2026-08-14T00:00:00.000Z", updatedAt: "2026-08-14T00:10:00.000Z" });
  const future = event({ id: "future", openedAt: "2026-08-14T02:10:00.000Z", updatedAt: "2026-08-14T02:10:00.000Z" });
  const { readingEvents, topicEvents } = historicalEvents([settled, updatedLater, future], cutoff);
  assert.deepEqual(readingEvents.map(({ id }) => id), ["settled"]);
  assert.deepEqual(topicEvents.map(({ id }) => id), ["settled", "later"]);
  assert.deepEqual(topicEvents[1].topicFeedback.map(({ id }) => id), ["early"]);
});

test("recorded and replayed totals use the rounded, clamped production score", () => {
  const result = evaluateRecommendations({
    timeZone: "UTC",
    entries: [entry(1, 10), entry(2, 20)],
    exposures: [exposure("ranking-1", "2026-08-14T00:30:00.000Z", [
      item(1, 1, { feedId: 10, score: 61, sourceScore: 10.4 }),
      item(2, 2, { feedId: 20, score: 61, sourceScore: 10.2 }),
    ])],
    events: [event({ rankingId: "ranking-1", exposedRank: 1 })],
  });
  assert.equal(result.metrics.opened.recorded.tieShare, 1);
  assert.ok(Number.isInteger(clampRecommendationScore(10.6)));
});

test("pairwise AUC skips pairs from the same subgroup", () => {
  const result = pairwiseAuc([
    { group: "a", subgroup: "day-1", label: true, score: 1 },
    { group: "a", subgroup: "day-1", label: false, score: 5 },
    { group: "a", subgroup: "day-2", label: false, score: 0 },
  ]);
  assert.equal(result.pairs, 1);
  assert.equal(result.auc, 1);
});

test("exposures before labelsSince count for opens but not engaged or deep reads", () => {
  const items = [item(1, 1, { feedId: 10 }), item(2, 2, { feedId: 20 })];
  const result = evaluateRecommendations({
    timeZone: "UTC",
    entries: [entry(1, 10), entry(2, 20)],
    exposures: [
      exposure("early", "2026-08-14T00:30:00.000Z", items),
      exposure("late", "2026-08-20T00:30:00.000Z", items),
    ],
    events: [
      event({ id: "early-open", rankingId: "early", exposedRank: 1 }),
      event({ id: "late-open", rankingId: "late", exposedRank: 1, openedAt: "2026-08-20T01:00:00.000Z", updatedAt: "2026-08-20T01:00:00.000Z" }),
    ],
    labelsSince: Date.parse("2026-08-18T00:00:00.000Z"),
  });
  assert.equal(result.metrics.opened.positives, 2);
  assert.equal(result.metrics.engaged.positives, 1);
  assert.equal(result.metrics.deep.positives, 1);
  assert.equal(result.metrics.engaged.recorded.pairs, 1);
});

test("cross-day metrics compare items of one Today tier published on different days", () => {
  // 2026-08-14 is a Friday, so Monday through Thursday share the "this week" tier.
  const items = [
    item(1, 1, { feedId: 10, publishedAt: "2026-08-11T08:00:00.000Z", statusPriority: 2 }),
    item(2, 2, { feedId: 20, publishedAt: "2026-08-11T09:00:00.000Z", statusPriority: 2 }),
    item(3, 3, { feedId: 20, publishedAt: "2026-08-12T09:00:00.000Z", statusPriority: 2 }),
  ];
  const result = evaluateRecommendations({
    timeZone: "UTC",
    entries: [entry(1, 10), entry(2, 20), entry(3, 20)],
    exposures: [exposure("ranking-1", "2026-08-14T12:00:00.000Z", items)],
    events: [event({ rankingId: "ranking-1", exposedRank: 1, openedAt: "2026-08-14T12:05:00.000Z", updatedAt: "2026-08-14T12:05:00.000Z" })],
  });
  assert.equal(result.metrics.opened.recorded.pairs, 1, "within-day pairs share a publication day");
  assert.equal(result.crossDayMetrics.opened.recorded.pairs, 1, "cross-day pairs share a tier but not a day");
  assert.equal(result.crossDayMetrics.opened.freshness.auc, 0, "the older opened item loses on publication time");
});

test("evaluation counts opens attributed to a de-duplicated exposure", () => {
  const items = [item(1, 1, { feedId: 10 }), item(2, 2, { feedId: 20 })];
  const result = evaluateRecommendations({
    timeZone: "UTC",
    entries: [entry(1, 10), entry(2, 20)],
    exposures: [
      exposure("first", "2026-08-14T00:30:00.000Z", items),
      exposure("duplicate", "2026-08-14T00:31:00.000Z", items),
    ],
    events: [event({ rankingId: "duplicate", exposedRank: 1 })],
  });
  assert.equal(result.exposures.afterDeduplication, 1);
  assert.equal(result.exposures.withAttributedOpens, 1);
  assert.equal(result.metrics.opened.positives, 1);
});
