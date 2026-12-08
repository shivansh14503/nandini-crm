-- When a PDF template was last switched on / off (Jira CRM-326), for the Admin › PDF Templates list.
--
--   PdfTemplate.activatedAt    last time it became active (create / duplicate active, or switched on)
--   PdfTemplate.inactivatedAt  last time it became inactive (create inactive, switched off, deleted)
--
-- Backfill from the audit log: the latest entry whose diff turned isActive to true / false. A template still active
-- with no such entry was active since it was created, so activatedAt = createdAt. A template inactive with no such
-- entry keeps inactivatedAt NULL (the time is not known).
--
-- Safe to run again: every statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270210100000_dashboards).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.PdfTemplate', N'activatedAt') IS NULL
ALTER TABLE [dbo].[PdfTemplate] ADD [activatedAt] DATETIME2 NULL;

IF COL_LENGTH(N'dbo.PdfTemplate', N'inactivatedAt') IS NULL
ALTER TABLE [dbo].[PdfTemplate] ADD [inactivatedAt] DATETIME2 NULL;

EXEC(N'
WITH toggles AS (
    SELECT [entityId], [createdAt],
           CASE WHEN ISJSON([changesJson]) = 1 THEN JSON_VALUE([changesJson], ''$.isActive.to'') END AS [turnedTo]
    FROM [dbo].[AuditLog]
    WHERE [entityType] = N''PdfTemplate'' AND [changesJson] LIKE N''%"isActive"%''
)
UPDATE t SET
    [activatedAt] = COALESCE(t.[activatedAt],
        (SELECT MAX(g.[createdAt]) FROM toggles g WHERE g.[entityId] = t.[id] AND g.[turnedTo] = N''true''),
        CASE WHEN t.[isActive] = 1 THEN t.[createdAt] END),
    [inactivatedAt] = COALESCE(t.[inactivatedAt],
        (SELECT MAX(g.[createdAt]) FROM toggles g WHERE g.[entityId] = t.[id] AND g.[turnedTo] = N''false''))
FROM [dbo].[PdfTemplate] t;
');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
