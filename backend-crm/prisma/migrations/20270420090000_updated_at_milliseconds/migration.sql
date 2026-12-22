-- CRM-676: approval processes and workflow rules stamped by a migration (20270417090000 with CURRENT_TIMESTAMP,
-- 20270412090000 through the column's default) can hold a last-changed time finer than the milliseconds the app reads,
-- so their save answered "changed by someone else" every time. The part below a millisecond is dropped, which is the
-- time the app already shows. Only rows that have such a part change; safe to run again.
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[ApprovalProcess]
SET [updatedAt] = DATEADD(NANOSECOND, -(DATEPART(NANOSECOND, [updatedAt]) % 1000000), [updatedAt])
WHERE DATEPART(NANOSECOND, [updatedAt]) % 1000000 <> 0;

UPDATE [dbo].[WorkflowRule]
SET [updatedAt] = DATEADD(NANOSECOND, -(DATEPART(NANOSECOND, [updatedAt]) % 1000000), [updatedAt])
WHERE DATEPART(NANOSECOND, [updatedAt]) % 1000000 <> 0;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
