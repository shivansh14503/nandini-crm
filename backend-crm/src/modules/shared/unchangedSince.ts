/**
 * The `where` value of `updatedAt` for "only while the row is still as it was read". The columns are DATETIME2(7), but
 * a Date holds whole milliseconds: a time written by SQL (a migration's CURRENT_TIMESTAMP, stored as .1233333) is read
 * back as .123 and `updatedAt = .123` never matches it, so every save of that row would look like someone else had
 * changed it (CRM-676). This matches the whole millisecond that was read.
 */
export const unchangedSince = (readAt: Date): { gte: Date; lt: Date } => ({ gte: readAt, lt: new Date(readAt.getTime() + 1) });
