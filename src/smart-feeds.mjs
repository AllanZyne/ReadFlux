const dayFormatters = new Map();
const dateTimeFormatters = new Map();
const storyListDateFormatters = new Map();

function dayFormatter(timeZone) {
  if (!timeZone) return null;
  if (dayFormatters.has(timeZone)) return dayFormatters.get(timeZone);
  let formatter = null;
  try {
    formatter = new Intl.DateTimeFormat("en-US-u-ca-iso8601-nu-latn", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    // Invalid or unsupported zones fall back to the browser's local timezone.
  }
  dayFormatters.set(timeZone, formatter);
  return formatter;
}

function dateTimeFormatter(timeZone) {
  if (dateTimeFormatters.has(timeZone)) return dateTimeFormatters.get(timeZone);
  const formatter = new Intl.DateTimeFormat("en-GB-u-ca-iso8601-nu-latn", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  dateTimeFormatters.set(timeZone, formatter);
  return formatter;
}

function zonedDateTimeParts(value, timeZone) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(
    dateTimeFormatter(timeZone)
      .formatToParts(date)
      .map(({ type, value: partValue }) => [type, partValue]),
  );
}

export function selectTimeZone(timeZone) {
  const formatter = dayFormatter(timeZone);
  if (formatter) {
    return { timeZone: formatter.resolvedOptions().timeZone, source: "miniflux" };
  }
  return {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    source: "browser",
  };
}

export function formatZonedTime(value, timeZone) {
  const parts = zonedDateTimeParts(value, timeZone);
  if (!parts) return "--:--";
  return `${parts.hour}:${parts.minute}`;
}

export function formatZonedDateTime(value, timeZone) {
  const parts = zonedDateTimeParts(value, timeZone);
  if (!parts) return "—";
  return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

function storyListDateFormatter(locale, timeZone, format) {
  const key = `${locale}\n${timeZone ?? ""}\n${format}`;
  if (storyListDateFormatters.has(key)) return storyListDateFormatters.get(key);
  const options = format === "weekday"
    ? { timeZone, weekday: "short" }
    : format === "month-day"
      ? { timeZone, month: "short", day: "numeric" }
      : { timeZone, year: "numeric", month: "short", day: "numeric" };
  const formatter = new Intl.DateTimeFormat(locale, options);
  storyListDateFormatters.set(key, formatter);
  return formatter;
}

export function formatStoryListDate(value, now = Date.now(), timeZone, locale = "en") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--";
  const bucket = smartFeedTimeBucket(date, now, timeZone);
  if (bucket === 0) return formatZonedTime(date, timeZone);
  if (bucket <= 2) {
    const weekday = storyListDateFormatter(locale, timeZone, "weekday").format(date);
    return `${weekday} ${formatZonedTime(date, timeZone)}`;
  }
  const format = bucket <= 4 ? "month-day" : "year-month-day";
  return storyListDateFormatter(locale, timeZone, format).format(date);
}

export function toZonedDateTimeInput(value, timeZone) {
  const parts = zonedDateTimeParts(value, timeZone);
  if (!parts) return "";
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function zonedDateTimeInputToIso(value, timeZone, referenceValue) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new RangeError("Invalid datetime-local value");
  const [, year, month, day, hour, minute] = match;
  const target = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
  );
  let guess = target;
  const seen = new Set([guess]);
  let candidate = guess;

  for (let index = 0; index < 8; index += 1) {
    const parts = zonedDateTimeParts(guess, timeZone);
    if (!parts) throw new RangeError("Invalid datetime-local value");
    const observed = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    const next = guess + target - observed;
    if (next === guess) {
      candidate = guess;
      break;
    }
    if (seen.has(next)) {
      candidate = Math.max(guess, next);
      break;
    }
    seen.add(next);
    guess = next;
    candidate = guess;
  }

  const matchingInstants = [];
  for (let minuteOffset = -240; minuteOffset <= 240; minuteOffset += 1) {
    const instant = candidate + minuteOffset * 60_000;
    if (toZonedDateTimeInput(instant, timeZone) === value) matchingInstants.push(instant);
  }
  if (!matchingInstants.length) return new Date(candidate).toISOString();
  if (referenceValue !== undefined) {
    const reference = new Date(referenceValue).getTime();
    matchingInstants.sort((a, b) => Math.abs(a - reference) - Math.abs(b - reference));
    return new Date(matchingInstants[0]).toISOString();
  }
  return new Date(Math.min(...matchingInstants)).toISOString();
}

export function localDayKey(value, timeZone) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const formatter = dayFormatter(timeZone);
  if (formatter) {
    const parts = Object.fromEntries(
      formatter.formatToParts(date).map(({ type, value: partValue }) => [type, partValue]),
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function nextDayBoundary(value, timeZone) {
  const start = new Date(value).getTime();
  const currentDay = localDayKey(start, timeZone);
  let lowerBound = start;
  let upperBound = start + 27 * 60 * 60 * 1000;

  while (upperBound - lowerBound > 1) {
    const midpoint = Math.floor((lowerBound + upperBound) / 2);
    if (localDayKey(midpoint, timeZone) === currentDay) lowerBound = midpoint;
    else upperBound = midpoint;
  }

  return new Date(upperBound);
}

const hasLabel = (labels, entryId, label) => labels?.get(entryId)?.[label] !== undefined;

/**
 * Read later lists every entry carrying the user's tag, read or not. Links
 * saved from articles live in a hidden Miniflux feed and appear only there and,
 * when starred, in Saved.
 *
 * Today keeps unread entries only inside `todayWindow`, when one is given;
 * updated entries always stay, since they are there to show a change.
 */
export function isEntryInSmartFeed(entry, mode, labels, readLaterFeedIds, todayWindow) {
  if (entry.status === "removed") return false;
  if (mode === "later") return hasLabel(labels, entry.id, "later");
  if (mode === "saved") return entry.starred;
  if (readLaterFeedIds?.has(entry.feed_id)) return false;
  const updated = entry.status === "read" && hasLabel(labels, entry.id, "updated");
  if (mode === "today") {
    return updated || entry.status === "unread" && isWithinTodayWindow(entry.published_at, todayWindow);
  }
  if (mode === "all") return true;
  return updated;
}

export function smartFeedStatusPriority(entry, labels) {
  if (entry.status === "unread") return 2;
  if (hasLabel(labels, entry.id, "updated")) return 1;
  return 0;
}

const dayOrdinal = (key) => {
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
};

/**
 * Calendar days from the entry's publication day to today in the reader
 * timezone: 0 today, 1 yesterday. Future-dated entries count as today, and an
 * invalid date as infinitely old.
 */
export function smartFeedDaysAgo(value, now = Date.now(), timeZone) {
  const entryKey = localDayKey(value, timeZone);
  const todayKey = localDayKey(now, timeZone);
  if (!entryKey || !todayKey) return Infinity;
  return Math.max(0, dayOrdinal(todayKey) - dayOrdinal(entryKey));
}

/**
 * Whether an entry falls in Today's window of the last `window.days` calendar
 * days, today included. No window, or 0 days, has no limit.
 */
export function isWithinTodayWindow(value, window) {
  if (!window?.days) return true;
  return smartFeedDaysAgo(value, window.now, window.timeZone) < window.days;
}

export function smartFeedTimeBucket(value, now = Date.now(), timeZone) {
  const entryKey = localDayKey(value, timeZone);
  const todayKey = localDayKey(now, timeZone);
  if (!entryKey || !todayKey) return 5;

  const [entryYear, entryMonth] = entryKey.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = todayKey.split("-").map(Number);
  const daysAgo = dayOrdinal(todayKey) - dayOrdinal(entryKey);

  // Future-dated entries are treated as current instead of falling into archive tiers.
  if (daysAgo <= 0) return 0;
  if (daysAgo === 1) return 1;

  const todayWeekday = new Date(Date.UTC(todayYear, todayMonth - 1, todayDay)).getUTCDay();
  const daysSinceMonday = (todayWeekday + 6) % 7;
  if (daysAgo <= daysSinceMonday) return 2;
  if (entryYear === todayYear && entryMonth === todayMonth) return 3;
  if (entryYear === todayYear) return 4;
  return 5;
}

export function compareSmartFeedEntries(a, b, mode, labels, context = {}) {
  if (mode === "today") {
    const aBucket = context.timeBuckets?.get(a.id) ?? smartFeedTimeBucket(
      a.published_at,
      context.now,
      context.timeZone,
    );
    const bBucket = context.timeBuckets?.get(b.id) ?? smartFeedTimeBucket(
      b.published_at,
      context.now,
      context.timeZone,
    );
    const bucketOrder = aBucket - bBucket;
    if (bucketOrder !== 0) return bucketOrder;

    const unreadOrder = Number(b.status === "unread") - Number(a.status === "unread");
    if (unreadOrder !== 0) return unreadOrder;

    const recommendationOrder = b.score - a.score;
    if (recommendationOrder !== 0) return recommendationOrder;
  }
  // Read later is newest tag first; Updated is newest change first.
  const time = (entry) => new Date(
    (mode === "later" ? labels?.get(entry.id)?.later : mode === "updated" ? entry.changed_at : undefined)
      ?? entry.published_at,
  ).getTime();
  return time(b) - time(a) || b.id - a.id;
}

export function countSmartFeedEntries(entries, labels, readLaterFeedIds, todayWindow) {
  const counts = {
    unreadCount: 0,
    todayCount: 0,
    todayUnreadCount: 0,
    allCount: 0,
    updatedCount: 0,
    savedCount: 0,
    laterCount: 0,
  };

  for (const entry of entries) {
    if (entry.status === "removed") continue;
    if (hasLabel(labels, entry.id, "later")) counts.laterCount += 1;
    if (entry.starred) counts.savedCount += 1;
    if (readLaterFeedIds?.has(entry.feed_id)) continue;
    const unread = entry.status === "unread";
    const updated = entry.status === "read" && hasLabel(labels, entry.id, "updated");
    if (unread) counts.unreadCount += 1;
    const todayUnread = unread && isWithinTodayWindow(entry.published_at, todayWindow);
    if (todayUnread || updated) counts.todayCount += 1;
    if (todayUnread) counts.todayUnreadCount += 1;
    counts.allCount += 1;
    if (updated) counts.updatedCount += 1;
  }

  return counts;
}
