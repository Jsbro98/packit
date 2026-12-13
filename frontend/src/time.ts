export interface FormattedTimestamp {
  time: string;
  date: string;
}

const timeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
});

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "numeric",
  day: "numeric",
  year: "2-digit",
});

/**
 * Formats a server timestamp into local time and a short date.
 *
 * @returns The formatted parts, or `null` when the timestamp cannot be parsed.
 */
export function formatTimestamp(timestamp: string): FormattedTimestamp | null {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return {
    time: timeFormat.format(date).replace(/\s+/g, "").toLowerCase(),
    date: dateFormat.format(date),
  };
}
