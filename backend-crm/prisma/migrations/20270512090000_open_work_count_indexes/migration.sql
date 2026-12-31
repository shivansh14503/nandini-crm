-- Open work counted from indexes alone (Jira CRM-762, performance audit of 2026-12-31).
--
-- The Employees list, an employee's page and My 360 no longer read every open thing of the company into the API: the
-- database counts them by person and day (employee360.work.ts). These indexes hold the columns it counts by, so it reads
-- what is open instead of every activity, lead and opportunity there ever was. With 150,000 activities, 50,000 leads
-- and 20,000 opportunities, counting the planned activities takes 0.07 s instead of 0.15 s, and the follow-ups 0.05 s
-- instead of 0.2 s. Pulse's follow-ups of a person (pulse.work.ts) read them too: 0.03 s instead of 0.06 s.
--
--   IX_Activity_status_startAt        (isDeleted, status, startAt)
--       INCLUDE (assignedTo, endAt, completedAt, completedBy, followupType, allDay, origin, relatedModule, seriesId)
--       as it was (20270429090000_activity_status_start_index), with seriesId added: a later one of a repeating
--       activity is not open work yet
--   IX_Lead_nextFollowupDate          (isDeleted, nextFollowupDate) INCLUDE (assignedTo, status, followupType)
--   IX_Opportunity_nextFollowupDate   (isDeleted, nextFollowupDate) INCLUDE (assignedTo, salesStage, followupType)
--
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270511090000_ticket_number_sort).
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes AS [i]
    JOIN sys.index_columns AS [ic] ON [ic].[object_id] = [i].[object_id] AND [ic].[index_id] = [i].[index_id]
    JOIN sys.columns AS [c] ON [c].[object_id] = [ic].[object_id] AND [c].[column_id] = [ic].[column_id]
    WHERE [i].[name] = N'IX_Activity_status_startAt' AND [i].[object_id] = OBJECT_ID(N'dbo.Activity') AND [c].[name] = N'seriesId'
)
BEGIN
    -- Without the index (a database that was never given it) it is created; with it, rebuilt in place.
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_Activity_status_startAt' AND [object_id] = OBJECT_ID(N'dbo.Activity'))
        CREATE NONCLUSTERED INDEX [IX_Activity_status_startAt] ON [dbo].[Activity]([isDeleted], [status], [startAt])
            INCLUDE ([assignedTo], [endAt], [completedAt], [completedBy], [followupType], [allDay], [origin], [relatedModule], [seriesId])
            WITH (DROP_EXISTING = ON);
    ELSE
        CREATE NONCLUSTERED INDEX [IX_Activity_status_startAt] ON [dbo].[Activity]([isDeleted], [status], [startAt])
            INCLUDE ([assignedTo], [endAt], [completedAt], [completedBy], [followupType], [allDay], [origin], [relatedModule], [seriesId]);
END

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_Lead_nextFollowupDate' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    CREATE NONCLUSTERED INDEX [IX_Lead_nextFollowupDate] ON [dbo].[Lead]([isDeleted], [nextFollowupDate])
        INCLUDE ([assignedTo], [status], [followupType]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_Opportunity_nextFollowupDate' AND [object_id] = OBJECT_ID(N'dbo.Opportunity'))
    CREATE NONCLUSTERED INDEX [IX_Opportunity_nextFollowupDate] ON [dbo].[Opportunity]([isDeleted], [nextFollowupDate])
        INCLUDE ([assignedTo], [salesStage], [followupType]);
