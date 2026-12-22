-- Closed Won On (Jira CRM-671): when an opportunity was won, set by the system with the Sales Stage.
--  • Opportunity.closedWonAt, NULL in any stage but Closed Won.
--  • Deals already won get their date, first match wins:
--      1. the latest move to Closed Won the audit log has;
--      2. their Invoice Date (start of that day in India), when the deal had been invoiced before it was last saved;
--      3. the day they were created, when the audit log says they were created as Closed Won;
--      4. the day they were last changed, which is what the won figures counted them by until now.
--
-- Must sort after every earlier migration (latest on main: 20270418090000_product_max_discount).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Opportunity] ADD [closedWonAt] DATETIME2;

-- EXEC: the batch is compiled before the column exists.
EXEC(N'
UPDATE [o]
SET [o].[closedWonAt] = COALESCE(
    [moved].[at],
    CASE WHEN [invoiced].[at] <= [o].[updatedAt] THEN [invoiced].[at] END,
    [created].[at],
    [o].[updatedAt]
)
FROM [dbo].[Opportunity] AS [o]
CROSS APPLY (SELECT DATEADD(MINUTE, -330, CAST([o].[invoiceDate] AS DATETIME2)) AS [at]) AS [invoiced]
OUTER APPLY (
    SELECT TOP 1 [a].[createdAt] AS [at]
    FROM [dbo].[AuditLog] AS [a]
    WHERE [a].[entityType] = N''Opportunity'' AND [a].[entityId] = [o].[id] AND [a].[changedFields] LIKE N''%|salesStage|%''
      AND LTRIM(RTRIM(JSON_VALUE(CASE WHEN ISJSON([a].[changesJson]) = 1 THEN [a].[changesJson] END, ''$.salesStage.to''))) = N''Closed Won''
    ORDER BY [a].[id] DESC
) AS [moved]
OUTER APPLY (
    SELECT TOP 1 [a].[createdAt] AS [at]
    FROM [dbo].[AuditLog] AS [a]
    WHERE [a].[entityType] = N''Opportunity'' AND [a].[entityId] = [o].[id] AND [a].[action] = N''CREATE''
      AND LTRIM(RTRIM(JSON_VALUE(CASE WHEN ISJSON([a].[changesJson]) = 1 THEN [a].[changesJson] END, ''$.salesStage''))) = N''Closed Won''
    ORDER BY [a].[id] DESC
) AS [created]
WHERE LTRIM(RTRIM([o].[salesStage])) = N''Closed Won'';
');

-- CreateIndex
EXEC(N'CREATE NONCLUSTERED INDEX [Opportunity_isDeleted_closedWonAt_idx] ON [dbo].[Opportunity]([isDeleted], [closedWonAt])');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
