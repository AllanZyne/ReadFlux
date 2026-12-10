import assert from "node:assert/strict";
import test from "node:test";
import {
  compareSmartFeedEntries,
  countSmartFeedEntries,
  formatStoryListDate,
  formatZonedDateTime,
  formatZonedTime,
  isEntryInSmartFeed,
  isWithinTodayWindow,
  localDayKey,
  nextDayBoundary,
  selectTimeZone,
  smartFeedDaysAgo,
  smartFeedStatusPriority,
  smartFeedTimeBucket,
  toZonedDateTimeInput,
  zonedDateTimeInputToIso,
} from "../src/smart-feeds.mjs";

const TODAY = "2026-08-02";
const localTimestamp = (day, hour = 12) => new Date(2026, 7, day, hour).toISOString();
const UPDATED = { updated: "2026-08-02T00:00:00.000Z" };

const entry = (overrides = {}) => ({
  id: 1,
  status: "unread",
  starred: false,
  published_at: localTimestamp(2),
  changed_at: localTimestamp(2),
  score: 0,
  ...overrides,
});

test("localDayKey uses the browser-local calendar date", () => {
  const value = new Date(2026, 7, 2, 23, 30);
  assert.equal(localDayKey(value), TODAY);
});

test("localDayKey can use the Miniflux account timezone", () => {
  const value = new Date("2026-08-01T18:00:00.000Z");

  assert.equal(localDayKey(value, "Asia/Shanghai"), "2026-08-02");
  assert.equal(localDayKey(value, "America/Los_Angeles"), "2026-08-01");
});

test("nextDayBoundary follows the account timezone across daylight saving time", () => {
  assert.equal(
    nextDayBoundary(new Date("2026-08-01T18:00:00.000Z"), "Asia/Shanghai").toISOString(),
    "2026-08-02T16:00:00.000Z",
  );
  assert.equal(
    nextDayBoundary(new Date("2026-03-08T08:00:00.000Z"), "America/Los_Angeles").toISOString(),
    "2026-03-09T07:00:00.000Z",
  );
});

test("selectTimeZone identifies Miniflux and browser timezone sources", () => {
  assert.deepEqual(selectTimeZone("Asia/Shanghai"), {
    timeZone: "Asia/Shanghai",
    source: "miniflux",
  });
  assert.deepEqual(selectTimeZone("Mars/Olympus"), {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    source: "browser",
  });
});

test("reader timestamps are formatted in the Miniflux account timezone", () => {
  const value = "2026-08-01T18:00:00.000Z";

  assert.equal(formatZonedTime(value, "Asia/Shanghai"), "02:00");
  assert.equal(formatZonedDateTime(value, "Asia/Shanghai"), "2026/08/02 02:00:00");
});

test("article-list timestamps adapt their detail to article age", () => {
  const now = "2026-08-20T12:00:00+08:00";
  const timeZone = "Asia/Shanghai";

  assert.equal(formatStoryListDate("2026-08-20T01:30:00Z", now, timeZone, "zh-CN"), "09:30");
  assert.equal(formatStoryListDate("2026-08-19T01:30:00Z", now, timeZone, "zh-CN"), "周三 09:30");
  assert.equal(formatStoryListDate("2026-08-17T01:30:00Z", now, timeZone, "en"), "Mon 09:30");
  assert.equal(formatStoryListDate("2026-08-10T01:30:00Z", now, timeZone, "zh-CN"), "8月10日");
  assert.equal(formatStoryListDate("2026-07-10T01:30:00Z", now, timeZone, "en"), "Jul 10");
  assert.equal(formatStoryListDate("2025-12-31T01:30:00Z", now, timeZone, "zh-CN"), "2025年12月31日");
});

test("invalid timestamps use stable display fallbacks", () => {
  assert.equal(formatZonedTime("not-a-date", "Asia/Shanghai"), "--:--");
  assert.equal(formatZonedDateTime("", "Asia/Shanghai"), "—");
  assert.equal(formatStoryListDate("not-a-date", Date.now(), "Asia/Shanghai", "zh-CN"), "--:--");
  assert.equal(toZonedDateTimeInput("not-a-date", "Asia/Shanghai"), "");
  assert.equal(localDayKey("not-a-date", "Asia/Shanghai"), "");
});

test("datetime-local values round-trip through the Miniflux account timezone", () => {
  const value = "2026-08-01T18:00:00.000Z";

  assert.equal(toZonedDateTimeInput(value, "Asia/Shanghai"), "2026-08-02T02:00");
  assert.equal(
    zonedDateTimeInputToIso("2026-08-02T02:00", "Asia/Shanghai"),
    value,
  );
});

test("nonexistent daylight-saving input times advance to the next valid wall time", () => {
  assert.equal(
    zonedDateTimeInputToIso("2026-03-08T02:30", "America/Los_Angeles"),
    "2026-03-08T10:30:00.000Z",
  );
});

test("ambiguous daylight-saving input preserves the existing occurrence", () => {
  const laterOccurrence = "2026-11-01T09:30:00.000Z";
  const input = toZonedDateTimeInput(laterOccurrence, "America/Los_Angeles");

  assert.equal(input, "2026-11-01T01:30");
  assert.equal(
    zonedDateTimeInputToIso(input, "America/Los_Angeles", laterOccurrence),
    laterOccurrence,
  );
  assert.equal(
    zonedDateTimeInputToIso(input, "America/Los_Angeles"),
    "2026-11-01T08:30:00.000Z",
  );
});

test("Today contains unread and updated entries only", () => {
  const labels = new Map([[2, UPDATED]]);

  assert.equal(isEntryInSmartFeed(entry(), "today"), true);
  assert.equal(isEntryInSmartFeed(entry({ id: 2, status: "read" }), "today", labels), true);
  assert.equal(isEntryInSmartFeed(entry({ id: 3, status: "read" }), "today", labels), false);
  assert.equal(isEntryInSmartFeed(entry({ status: "removed" }), "today"), false);
});

test("Today status priority reflects unread before updated", () => {
  const labels = new Map([[2, UPDATED], [3, UPDATED]]);

  assert.equal(smartFeedStatusPriority(entry({ id: 1 }), labels), 2);
  assert.equal(smartFeedStatusPriority(entry({ id: 2, status: "read" }), labels), 1);
  assert.equal(smartFeedStatusPriority(entry({ id: 3 }), labels), 2);
  assert.equal(smartFeedStatusPriority(entry({ id: 4, status: "read" }), labels), 0);
});

test("All contains the complete active history", () => {
  assert.equal(isEntryInSmartFeed(entry(), "all"), true);
  assert.equal(isEntryInSmartFeed(entry({ status: "read" }), "all"), true);
  assert.equal(isEntryInSmartFeed(entry({ status: "removed" }), "all"), false);
});

test("Updated contains labeled entries until their update has been viewed", () => {
  const labels = new Map([[1, UPDATED], [3, UPDATED]]);

  assert.equal(isEntryInSmartFeed(entry({ status: "read" }), "updated", labels), true);
  assert.equal(isEntryInSmartFeed(entry({ id: 2, status: "read" }), "updated", labels), false);
  assert.equal(isEntryInSmartFeed(entry({ id: 3 }), "updated", labels), false);
  assert.equal(isEntryInSmartFeed(entry({ status: "removed" }), "updated", labels), false);
});

test("Saved includes starred entries regardless of read status", () => {
  assert.equal(isEntryInSmartFeed(entry({ status: "read", starred: true }), "saved"), true);
  assert.equal(isEntryInSmartFeed(entry({ starred: false }), "saved"), false);
});

test("Today time buckets follow account-local calendar boundaries", () => {
  const now = "2026-08-19T12:00:00+08:00";
  const timeZone = "Asia/Shanghai";

  assert.equal(smartFeedTimeBucket("2026-08-19T01:00:00Z", now, timeZone), 0);
  assert.equal(smartFeedTimeBucket("2026-08-18T01:00:00Z", now, timeZone), 1);
  assert.equal(smartFeedTimeBucket("2026-08-17T01:00:00Z", now, timeZone), 2);
  assert.equal(smartFeedTimeBucket("2026-08-10T01:00:00Z", now, timeZone), 3);
  assert.equal(smartFeedTimeBucket("2026-07-10T01:00:00Z", now, timeZone), 4);
  assert.equal(smartFeedTimeBucket("2025-12-31T01:00:00Z", now, timeZone), 5);
});

test("Today treats Monday as the start of the current week", () => {
  const now = "2026-08-19T12:00:00+08:00";

  assert.equal(smartFeedTimeBucket("2026-08-17T12:00:00+08:00", now, "Asia/Shanghai"), 2);
  assert.equal(smartFeedTimeBucket("2026-08-16T12:00:00+08:00", now, "Asia/Shanghai"), 3);
});

test("Today sorting prioritizes time tier before unread status and recommendation", () => {
  const context = { now: "2026-08-19T12:00:00+08:00", timeZone: "Asia/Shanghai" };
  const todayReadLowScore = entry({
    status: "read",
    published_at: "2026-08-19T01:00:00Z",
    score: 1,
  });
  const yesterdayUnreadHighScore = entry({
    id: 2,
    published_at: "2026-08-18T01:00:00Z",
    score: 100,
  });

  assert.ok(compareSmartFeedEntries(todayReadLowScore, yesterdayUnreadHighScore, "today", undefined, context) < 0);
});

test("Today sorting puts unread entries first within a time tier", () => {
  const context = { now: "2026-08-19T12:00:00+08:00", timeZone: "Asia/Shanghai" };
  const unreadLowScore = entry({
    published_at: "2026-08-19T01:00:00Z",
    score: 1,
  });
  const readHighScore = entry({
    id: 2,
    status: "read",
    published_at: "2026-08-19T02:00:00Z",
    score: 100,
  });

  assert.ok(compareSmartFeedEntries(unreadLowScore, readHighScore, "today", undefined, context) < 0);
});

test("Today sorting uses recommendation then publication time within a status tier", () => {
  const context = { now: "2026-08-19T12:00:00+08:00", timeZone: "Asia/Shanghai" };
  const olderRecommended = entry({
    published_at: "2026-08-19T01:00:00Z",
    score: 10,
  });
  const newerLowerScore = entry({
    id: 2,
    published_at: "2026-08-19T02:00:00Z",
    score: 1,
  });
  const newerEqualScore = entry({
    id: 3,
    published_at: "2026-08-19T03:00:00Z",
    score: 10,
  });

  assert.ok(compareSmartFeedEntries(olderRecommended, newerLowerScore, "today", undefined, context) < 0);
  assert.ok(compareSmartFeedEntries(olderRecommended, newerEqualScore, "today", undefined, context) > 0);
});

test("Today sorting can reuse precomputed time buckets", () => {
  const newer = entry({
    published_at: "2026-08-19T02:00:00Z",
    score: 1,
  });
  const older = entry({
    id: 2,
    published_at: "2026-08-18T02:00:00Z",
    score: 100,
  });
  const context = {
    now: "2026-08-19T12:00:00+08:00",
    timeZone: "Asia/Shanghai",
    timeBuckets: new Map([[newer.id, 1], [older.id, 0]]),
  };

  assert.ok(compareSmartFeedEntries(newer, older, "today", undefined, context) > 0);
});

test("Today time tiers use the configured timezone", () => {
  const now = "2026-08-19T08:30:00Z";
  const published = "2026-08-18T23:30:00Z";

  assert.equal(smartFeedTimeBucket(published, now, "Asia/Shanghai"), 0);
  assert.equal(smartFeedTimeBucket(published, now, "America/Los_Angeles"), 1);
});

test("Updated sorts by changed time while All and Saved sort by publication time", () => {
  const olderPublicationNewerChange = entry({
    id: 1,
    published_at: localTimestamp(1),
    changed_at: localTimestamp(2, 9),
  });
  const newerPublicationOlderChange = entry({
    id: 2,
    published_at: localTimestamp(2),
    changed_at: localTimestamp(2, 8),
  });

  assert.ok(compareSmartFeedEntries(olderPublicationNewerChange, newerPublicationOlderChange, "updated") < 0);
  assert.ok(compareSmartFeedEntries(olderPublicationNewerChange, newerPublicationOlderChange, "all") > 0);
  assert.ok(compareSmartFeedEntries(olderPublicationNewerChange, newerPublicationOlderChange, "saved") > 0);
});

test("smart feed counts cover all active entries and persisted updates", () => {
  const entries = [
    entry(),
    entry({ id: 2, published_at: localTimestamp(1) }),
    entry({ id: 3, status: "read", starred: true }),
    entry({ id: 4, status: "removed", starred: true }),
  ];
  const labels = new Map([[1, UPDATED], [3, UPDATED], [4, UPDATED]]);

  assert.deepEqual(countSmartFeedEntries(entries, labels), {
    unreadCount: 2,
    todayCount: 3,
    todayUnreadCount: 2,
    allCount: 3,
    updatedCount: 1,
    savedCount: 1,
    laterCount: 0,
  });
});

test("Read later lists every tagged entry, read or not, and saved links stay out of the other lists", () => {
  const readLaterFeedIds = new Set([9]);
  const link = entry({ id: 5, feed_id: 9 });
  const starredLink = entry({ id: 6, feed_id: 9, status: "read", starred: true });
  const untaggedLink = entry({ id: 8, feed_id: 9 });
  const article = entry({ id: 7, feed_id: 1, status: "read" });
  const untagged = entry({ id: 10, feed_id: 1 });
  const labels = new Map([
    [5, { later: "2026-08-02T08:00:00.000Z" }],
    [6, { later: "2026-08-01T08:00:00.000Z" }],
    [7, { later: "2026-08-02T09:00:00.000Z", updated: "2026-08-02T00:00:00.000Z" }],
  ]);
  const inFeed = (item, mode) => isEntryInSmartFeed(item, mode, labels, readLaterFeedIds);

  assert.equal(inFeed(link, "later"), true);
  assert.equal(inFeed(starredLink, "later"), true);
  assert.equal(inFeed(article, "later"), true);
  assert.equal(inFeed(untaggedLink, "later"), false);
  assert.equal(inFeed(untagged, "later"), false);
  assert.equal(inFeed({ ...article, status: "removed" }, "later"), false);
  // Saved links appear in Read later and, when starred, in Saved only.
  assert.equal(inFeed(link, "today"), false);
  assert.equal(inFeed(link, "all"), false);
  assert.equal(inFeed(untaggedLink, "all"), false);
  assert.equal(inFeed(starredLink, "saved"), true);
  // A tagged article keeps its place in the other smart feeds.
  assert.equal(inFeed(article, "today"), true);
  assert.equal(inFeed(article, "updated"), true);
  assert.equal(inFeed(article, "all"), true);

  // Newest tag first, whatever the publication time.
  const sorted = [link, starredLink, article].sort((a, b) => compareSmartFeedEntries(a, b, "later", labels));
  assert.deepEqual(sorted.map(({ id }) => id), [7, 5, 6]);

  assert.deepEqual(countSmartFeedEntries([link, starredLink, untaggedLink, article, untagged], labels, readLaterFeedIds), {
    unreadCount: 1,
    todayCount: 2,
    todayUnreadCount: 1,
    allCount: 2,
    updatedCount: 1,
    savedCount: 1,
    laterCount: 3,
  });
});

test("Today's window counts calendar days in the reader timezone and keeps updated entries", () => {
  const now = "2026-08-10T03:00:00.000Z";
  const timeZone = "Asia/Shanghai";
  assert.equal(smartFeedDaysAgo("2026-08-09T17:00:00.000Z", now, timeZone), 0, "01:00 on the 10th in Shanghai is today");
  assert.equal(smartFeedDaysAgo("2026-08-09T15:00:00.000Z", now, timeZone), 1);
  assert.equal(smartFeedDaysAgo("2026-08-12T00:00:00.000Z", now, timeZone), 0, "future entries count as today");
  assert.equal(smartFeedDaysAgo("not a date", now, timeZone), Infinity);

  const window = { days: 7, now, timeZone };
  assert.equal(isWithinTodayWindow("2026-08-04T00:00:00.000Z", window), true, "six days ago is inside a 7-day window");
  assert.equal(isWithinTodayWindow("2026-08-03T00:00:00.000Z", window), false);
  assert.equal(isWithinTodayWindow("2020-01-01T00:00:00.000Z", { ...window, days: 0 }), true, "0 days has no limit");
  assert.equal(isWithinTodayWindow("2020-01-01T00:00:00.000Z"), true);

  const old = entry({ id: 5, published_at: "2026-07-01T00:00:00.000Z" });
  const oldUpdated = entry({ id: 6, status: "read", published_at: "2026-07-01T00:00:00.000Z" });
  const labels = new Map([[6, UPDATED]]);
  assert.equal(isEntryInSmartFeed(old, "today", labels, undefined, window), false);
  assert.equal(isEntryInSmartFeed(old, "all", labels, undefined, window), true, "the window only narrows Today");
  assert.equal(isEntryInSmartFeed(oldUpdated, "today", labels, undefined, window), true);
  const counts = countSmartFeedEntries([old, oldUpdated, entry({ id: 7, published_at: now })], labels, undefined, window);
  assert.equal(counts.todayCount, 2);
  assert.equal(counts.todayUnreadCount, 1);
  assert.equal(counts.unreadCount, 2);
});