export type SmartFeedMode = "today" | "all" | "updated" | "saved" | "later";

export type SmartFeedEntry = {
  id: number;
  feed_id?: number;
  status: "read" | "unread" | "removed";
  starred: boolean;
  published_at: string;
  changed_at?: string;
};

export type SortableSmartFeedEntry = SmartFeedEntry & { score: number };

/** Entry labels and when each was added; see `entry-labels.ts`. */
export type SmartFeedLabels = ReadonlyMap<number, Readonly<Partial<Record<"updated" | "later", string>>>>;

export type SmartFeedCounts = {
  unreadCount: number;
  todayCount: number;
  todayUnreadCount: number;
  allCount: number;
  updatedCount: number;
  savedCount: number;
  laterCount: number;
};

export type TimeZoneSelection = {
  timeZone: string;
  source: "miniflux" | "browser";
};

export function selectTimeZone(timeZone?: string): TimeZoneSelection;
export function formatZonedTime(value: string | number | Date, timeZone: string): string;
export function formatZonedDateTime(value: string | number | Date, timeZone: string): string;
export function formatStoryListDate(
  value: string | number | Date,
  now?: string | number | Date,
  timeZone?: string,
  locale?: string,
): string;
export function toZonedDateTimeInput(value: string | number | Date, timeZone: string): string;
export function zonedDateTimeInputToIso(
  value: string,
  timeZone: string,
  referenceValue?: string | number | Date,
): string;
export function localDayKey(value: string | number | Date, timeZone?: string): string;
export function nextDayBoundary(value: string | number | Date, timeZone?: string): Date;
export function smartFeedTimeBucket(
  value: string | number | Date,
  now?: string | number | Date,
  timeZone?: string,
): 0 | 1 | 2 | 3 | 4 | 5;
/** Today's publication window: the last `days` calendar days; 0 has no limit. */
export type TodayWindow = {
  days: number;
  now?: string | number | Date;
  timeZone?: string;
};
export function smartFeedDaysAgo(
  value: string | number | Date,
  now?: string | number | Date,
  timeZone?: string,
): number;
export function isWithinTodayWindow(value: string | number | Date, window?: TodayWindow): boolean;
export function isEntryInSmartFeed(
  entry: SmartFeedEntry,
  mode: SmartFeedMode,
  labels?: SmartFeedLabels,
  readLaterFeedIds?: ReadonlySet<number>,
  todayWindow?: TodayWindow,
): boolean;
export function compareSmartFeedEntries(
  a: SortableSmartFeedEntry & { id: number },
  b: SortableSmartFeedEntry & { id: number },
  mode: SmartFeedMode,
  labels?: SmartFeedLabels,
  context?: {
    now?: string | number | Date;
    timeZone?: string;
    timeBuckets?: ReadonlyMap<number, 0 | 1 | 2 | 3 | 4 | 5>;
  },
): number;
export function smartFeedStatusPriority(
  entry: { id: number; status: "read" | "unread" | "removed" },
  labels?: SmartFeedLabels,
): number;
export function countSmartFeedEntries(
  entries: SmartFeedEntry[],
  labels?: SmartFeedLabels,
  readLaterFeedIds?: ReadonlySet<number>,
  todayWindow?: TodayWindow,
): SmartFeedCounts;
