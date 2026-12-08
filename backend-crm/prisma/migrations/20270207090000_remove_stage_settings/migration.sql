-- Remove Stage settings (Jira CRM-301): CUS-01 (CRM-296, migration 20270206090000_stage_settings) was taken out of the
-- CRM. Drops the `stage` key from every dropdown option's meta, wherever it came from (that migration or an admin's
-- Form Builder save); other meta keys are kept, and a meta left empty goes back to NULL. No record is touched. One
-- transaction that rolls back on error; safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270206090000_stage_settings).
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[DropdownOption]
SET [metaJson] = CASE WHEN JSON_MODIFY([metaJson], N'$.stage', NULL) = N'{}' THEN NULL ELSE JSON_MODIFY([metaJson], N'$.stage', NULL) END,
    [updatedAt] = SYSUTCDATETIME()
WHERE ISJSON([metaJson]) = 1 AND JSON_QUERY([metaJson], N'$.stage') IS NOT NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRAN;
    THROW;
END CATCH;
