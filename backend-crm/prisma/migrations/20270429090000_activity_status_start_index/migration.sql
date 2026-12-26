-- Pulse speed (Jira CRM-710): Pulse counts the planned and the completed activities of everybody over some days
-- (pulse.work.ts, pulse.busy.ts). With the columns it counts by in the index, it no longer reads the activities
-- themselves: with 55,000 of them, a team's follow-ups of 90 days take 0.05 s instead of 0.13 s, and what was due and done
-- on time 0.2 s instead of 0.3 s.
--
--   IX_Activity_status_startAt   (isDeleted, status, startAt)
--       INCLUDE (assignedTo, endAt, completedAt, completedBy, followupType, allDay, origin, relatedModule)
--
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270428090000_closed_lost_responses).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_Activity_status_startAt' AND [object_id] = OBJECT_ID(N'dbo.Activity'))
    CREATE NONCLUSTERED INDEX [IX_Activity_status_startAt] ON [dbo].[Activity]([isDeleted], [status], [startAt])
        INCLUDE ([assignedTo], [endAt], [completedAt], [completedBy], [followupType], [allDay], [origin], [relatedModule]);
