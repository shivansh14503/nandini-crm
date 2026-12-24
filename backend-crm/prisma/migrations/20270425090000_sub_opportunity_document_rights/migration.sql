-- Admin › Roles offers every right for Sub-opportunities and Documents (Jira CRM-693): Sub-opportunities gain Delete,
-- Import and Bulk action; Documents gain Create, Edit, Delete, Import and Bulk action. A role gets each new right as far as
-- its Opportunities rights already let it do the same on the opportunity form, so nobody gains reach on deploy:
--   Sub-opportunities  Delete, Import and Bulk action = Opportunities Delete, Import and Bulk action;
--   Documents          Create = Yes when Opportunities Edit isn't None (a document was added by editing its opportunity);
--                      Edit, Delete = Opportunities Edit (both were an edit of the opportunity);
--                      Import, Bulk action = Opportunities Import, Bulk action.
-- Edit and Delete never reach further than the module's own View, and every one is None while that View is None. A
-- right a role already holds is left as it is. Super Admin always has full access in code. One transaction that rolls
-- back on error.
--
-- Must sort after every earlier migration (latest on main: 20270424090000_edit_after_sub_opportunity).
BEGIN TRY

BEGIN TRAN;

-- Sub-opportunities: Delete, Import, Bulk action.
UPDATE r
SET [permissionsJson] = JSON_MODIFY(JSON_MODIFY(JSON_MODIFY(r.[permissionsJson],
        N'$."sub-opportunities".delete', CASE WHEN o.[deleteRank] < v.[viewRank] THEN o.[deleteLevel] ELSE v.[viewLevel] END),
        N'$."sub-opportunities".import', CASE WHEN v.[viewRank] = 0 THEN N'none' ELSE o.[importLevel] END),
        N'$."sub-opportunities".bulk', CASE WHEN v.[viewRank] = 0 THEN N'none' ELSE o.[bulkLevel] END),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[Roles] AS r
-- Never parse a value that isn't JSON (such a role is left alone by the WHERE below).
CROSS APPLY (SELECT CASE WHEN ISJSON(r.[permissionsJson]) = 1 THEN r.[permissionsJson] ELSE N'{}' END AS [json]) AS j
CROSS APPLY (
    SELECT
        ISNULL(JSON_VALUE(j.[json], N'$."sub-opportunities".view'), N'none') AS [viewLevel],
        CASE JSON_VALUE(j.[json], N'$."sub-opportunities".view') WHEN N'all' THEN 3 WHEN N'group' THEN 2 WHEN N'own' THEN 1 ELSE 0 END AS [viewRank]
) AS v
CROSS APPLY (
    SELECT
        ISNULL(JSON_VALUE(j.[json], N'$.opportunities.delete'), N'none') AS [deleteLevel],
        CASE JSON_VALUE(j.[json], N'$.opportunities.delete') WHEN N'all' THEN 3 WHEN N'group' THEN 2 WHEN N'own' THEN 1 ELSE 0 END AS [deleteRank],
        CASE WHEN JSON_VALUE(j.[json], N'$.opportunities.import') IN (N'all', N'group', N'own') THEN N'all' ELSE N'none' END AS [importLevel],
        CASE WHEN JSON_VALUE(j.[json], N'$.opportunities.bulk') IN (N'all', N'group', N'own') THEN N'all' ELSE N'none' END AS [bulkLevel]
) AS o
WHERE ISJSON(r.[permissionsJson]) = 1
  AND JSON_QUERY(r.[permissionsJson], N'$."sub-opportunities"') IS NOT NULL
  AND JSON_VALUE(r.[permissionsJson], N'$."sub-opportunities".delete') IS NULL;

-- Documents: Create, Edit, Delete, Import, Bulk action.
UPDATE r
SET [permissionsJson] = JSON_MODIFY(JSON_MODIFY(JSON_MODIFY(JSON_MODIFY(JSON_MODIFY(r.[permissionsJson],
        N'$.documents.create', CASE WHEN o.[editRank] = 0 OR v.[viewRank] = 0 THEN N'none' ELSE N'all' END),
        N'$.documents.edit', CASE WHEN o.[editRank] < v.[viewRank] THEN o.[editLevel] ELSE v.[viewLevel] END),
        N'$.documents.delete', CASE WHEN o.[editRank] < v.[viewRank] THEN o.[editLevel] ELSE v.[viewLevel] END),
        N'$.documents.import', CASE WHEN v.[viewRank] = 0 THEN N'none' ELSE o.[importLevel] END),
        N'$.documents.bulk', CASE WHEN v.[viewRank] = 0 THEN N'none' ELSE o.[bulkLevel] END),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[Roles] AS r
CROSS APPLY (SELECT CASE WHEN ISJSON(r.[permissionsJson]) = 1 THEN r.[permissionsJson] ELSE N'{}' END AS [json]) AS j
CROSS APPLY (
    SELECT
        ISNULL(JSON_VALUE(j.[json], N'$.documents.view'), N'none') AS [viewLevel],
        CASE JSON_VALUE(j.[json], N'$.documents.view') WHEN N'all' THEN 3 WHEN N'group' THEN 2 WHEN N'own' THEN 1 ELSE 0 END AS [viewRank]
) AS v
CROSS APPLY (
    SELECT
        ISNULL(JSON_VALUE(j.[json], N'$.opportunities.edit'), N'none') AS [editLevel],
        CASE JSON_VALUE(j.[json], N'$.opportunities.edit') WHEN N'all' THEN 3 WHEN N'group' THEN 2 WHEN N'own' THEN 1 ELSE 0 END AS [editRank],
        CASE WHEN JSON_VALUE(j.[json], N'$.opportunities.import') IN (N'all', N'group', N'own') THEN N'all' ELSE N'none' END AS [importLevel],
        CASE WHEN JSON_VALUE(j.[json], N'$.opportunities.bulk') IN (N'all', N'group', N'own') THEN N'all' ELSE N'none' END AS [bulkLevel]
) AS o
WHERE ISJSON(r.[permissionsJson]) = 1
  AND JSON_QUERY(r.[permissionsJson], N'$.documents') IS NOT NULL
  AND JSON_VALUE(r.[permissionsJson], N'$.documents.edit') IS NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
