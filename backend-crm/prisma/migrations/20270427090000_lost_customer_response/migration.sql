-- The Customer Response a deal was lost on. Moving an opportunity to Closed Lost used to clear it, so the standard report
-- "Lost reasons" could only show "(Empty)". A lost deal keeps it from now on; those already lost get theirs back from the
-- audit log:
--  • the latest change of their Customer Response, when that was the save that closed them as lost and cleared it;
--  • under the option's present value, when the admin renamed that option since (a rename changes the records, not the log).
--
-- Left alone: lost deals that have a response, never had one, were won before they were lost, or whose log no longer
-- holds that save. An option that was removed since keeps the value the log has. `updatedAt` stays, as nobody edited the
-- record. One transaction that rolls back on error; a second run finds nothing to do.
--
-- Must sort after every earlier migration (latest on main: 20270426090000_combined_discount_policy).
BEGIN TRY

BEGIN TRAN;

DECLARE @responses NVARCHAR(50) = (
    SELECT [dropdownCategoryId] FROM [dbo].[FormFieldDefinition] WHERE [module] = N'opportunities' AND [fieldKey] = N'customerResponse'
);

UPDATE [o]
SET [o].[customerResponse] = LEFT(COALESCE([option].[value], [renamed].[value], [last].[from]), 100)
FROM [dbo].[Opportunity] AS [o]
CROSS APPLY (
    SELECT TOP 1 [d].[from], [d].[to], [d].[stage]
    FROM [dbo].[AuditLog] AS [a]
    CROSS APPLY (SELECT CASE WHEN ISJSON([a].[changesJson]) = 1 THEN [a].[changesJson] END AS [json]) AS [j]
    CROSS APPLY (
        SELECT LTRIM(RTRIM(ISNULL(JSON_VALUE([j].[json], '$.customerResponse.from'), N''))) AS [from],
               LTRIM(RTRIM(ISNULL(JSON_VALUE([j].[json], '$.customerResponse.to'), N''))) AS [to],
               LTRIM(RTRIM(ISNULL(JSON_VALUE([j].[json], '$.salesStage.to'), N''))) AS [stage]
    ) AS [d]
    WHERE [a].[entityType] = N'Opportunity' AND [a].[entityId] = [o].[id] AND [a].[changedFields] LIKE N'%|customerResponse|%'
    ORDER BY [a].[id] DESC
) AS [last]
OUTER APPLY (
    SELECT TOP 1 [opt].[value]
    FROM [dbo].[DropdownOption] AS [opt]
    WHERE [opt].[categoryId] = @responses AND [opt].[value] = [last].[from]
) AS [option]
OUTER APPLY (
    SELECT TOP 1 [opt].[value]
    FROM [dbo].[DropdownOption] AS [opt]
    INNER JOIN [dbo].[AuditLog] AS [r] ON [r].[entityType] = N'DropdownOption' AND [r].[entityId] = [opt].[id] AND [r].[action] = N'UPDATE'
    WHERE [opt].[categoryId] = @responses
      AND LTRIM(RTRIM(JSON_VALUE(CASE WHEN ISJSON([r].[changesJson]) = 1 THEN [r].[changesJson] END, '$.value.from'))) = [last].[from]
    ORDER BY [r].[id] DESC
) AS [renamed]
WHERE LTRIM(RTRIM([o].[salesStage])) = N'Closed Lost'
  AND LTRIM(RTRIM(ISNULL([o].[customerResponse], N''))) = N''
  AND [last].[from] <> N'' AND [last].[to] = N'' AND [last].[stage] = N'Closed Lost';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
