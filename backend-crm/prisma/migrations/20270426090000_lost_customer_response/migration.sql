-- The Customer Response a deal was lost on. Moving an opportunity to Closed Lost used to clear it, so the standard report
-- "Lost reasons" could only show "(Empty)". A lost deal keeps it from now on; those already lost get theirs back from the
-- audit log: the latest change of their Customer Response, when that was the one that cleared it.
--
-- Left alone: lost deals that have a response, whose log no longer holds that change, or that never had a response.
-- `updatedAt` stays, as nobody edited the record. One transaction that rolls back on error.
--
-- Must sort after every earlier migration (latest on main: 20270425090000_sub_opportunity_document_rights).
BEGIN TRY

BEGIN TRAN;

UPDATE [o]
SET [o].[customerResponse] = LEFT([last].[from], 100)
FROM [dbo].[Opportunity] AS [o]
CROSS APPLY (
    SELECT TOP 1 [d].[from], [d].[to]
    FROM [dbo].[AuditLog] AS [a]
    CROSS APPLY (SELECT CASE WHEN ISJSON([a].[changesJson]) = 1 THEN [a].[changesJson] END AS [json]) AS [j]
    CROSS APPLY (
        SELECT LTRIM(RTRIM(ISNULL(JSON_VALUE([j].[json], '$.customerResponse.from'), N''))) AS [from],
               LTRIM(RTRIM(ISNULL(JSON_VALUE([j].[json], '$.customerResponse.to'), N''))) AS [to]
    ) AS [d]
    WHERE [a].[entityType] = N'Opportunity' AND [a].[entityId] = [o].[id] AND [a].[changedFields] LIKE N'%|customerResponse|%'
    ORDER BY [a].[id] DESC
) AS [last]
WHERE LTRIM(RTRIM([o].[salesStage])) = N'Closed Lost'
  AND LTRIM(RTRIM(ISNULL([o].[customerResponse], N''))) = N''
  AND [last].[from] <> N'' AND [last].[to] = N'';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
