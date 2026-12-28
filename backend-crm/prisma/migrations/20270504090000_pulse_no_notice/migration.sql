-- Pulse recording is always on while Pulse is enabled (Jira CRM-721). The staff "notice to accept" was removed: there
-- is no pop-up, no accept step, and recording no longer waits for anyone to accept. This drops the table that stored
-- who accepted the notice. The `monitoring.pulse` setting's `notice` key is left behind in storage; it is ignored and
-- stripped whenever the setting is read.
--
-- One transaction that rolls back on error; safe to run again.
-- Must sort after every earlier migration (latest on main: 20270503090000_customer_health_months).
BEGIN TRY

BEGIN TRAN;

-- Dropping the table removes its primary key and the PulseNoticeAcceptance_userId_fkey foreign key with it.
DROP TABLE IF EXISTS [dbo].[PulseNoticeAcceptance];

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
