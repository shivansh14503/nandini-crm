-- Admin › Roles gets its own Sub-opportunities row (Jira CRM-639): View, Create, Edit and Export. Until now a
-- sub-opportunity used the Opportunities permissions, so every role gets the sub-opportunity access it already had
-- through them, and nobody gains or loses access on deploy:
--   View   = None while Opportunities View is None (the Sub-opportunities menu sat under the Opportunities list),
--            else the most generous of Opportunities View, Edit and Delete (the list showed every sub-opportunity
--            whose opportunity the role could open);
--   Create = Opportunities Create; Edit = Opportunities Edit (it also marks Closed Won, and creating one needs Edit
--            on its opportunity, as before); Export = Opportunities Export (None while View is None).
-- Roles without an Opportunities entry are left as they are (a missing module reads as None), and so are roles that
-- already hold a Sub-opportunities entry. Super Admin always has full access in code. One transaction that rolls back
-- on error.
--
-- Must sort after every earlier migration (latest on main: 20270409090000_workflow_tools).
BEGIN TRY

BEGIN TRAN;

UPDATE r
SET [permissionsJson] = JSON_MODIFY(r.[permissionsJson], N'$."sub-opportunities"', JSON_QUERY(
        N'{"view":"' + s.[viewLevel] + N'","create":"' + o.[createLevel] + N'","edit":"' + o.[editLevel]
        + N'","export":"' + CASE WHEN s.[viewLevel] = N'none' THEN N'none' ELSE o.[exportLevel] END + N'"}')),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[Roles] AS r
CROSS APPLY (
    SELECT
        CASE WHEN v.[viewLevel] IN (N'all', N'group', N'own') THEN v.[viewLevel] ELSE N'none' END AS [viewLevel],
        CASE WHEN v.[editLevel] IN (N'all', N'group', N'own') THEN v.[editLevel] ELSE N'none' END AS [editLevel],
        CASE WHEN v.[deleteLevel] IN (N'all', N'group', N'own') THEN v.[deleteLevel] ELSE N'none' END AS [deleteLevel],
        CASE WHEN v.[createLevel] IN (N'all', N'group', N'own') THEN N'all' ELSE N'none' END AS [createLevel],
        CASE WHEN v.[exportLevel] IN (N'all', N'group', N'own') THEN N'all' ELSE N'none' END AS [exportLevel]
    FROM (SELECT
        JSON_VALUE(j.[json], N'$.opportunities.view') AS [viewLevel],
        JSON_VALUE(j.[json], N'$.opportunities.edit') AS [editLevel],
        JSON_VALUE(j.[json], N'$.opportunities.delete') AS [deleteLevel],
        JSON_VALUE(j.[json], N'$.opportunities.create') AS [createLevel],
        JSON_VALUE(j.[json], N'$.opportunities.export') AS [exportLevel]
        -- Never parse a value that isn't JSON (such a role is left alone by the WHERE below).
        FROM (SELECT CASE WHEN ISJSON(r.[permissionsJson]) = 1 THEN r.[permissionsJson] ELSE N'{}' END AS [json]) AS j) AS v
) AS o
CROSS APPLY (
    -- The most generous of View, Edit and Delete (All > Group > Own > None), or None while View is None.
    SELECT CASE
        WHEN o.[viewLevel] = N'none' THEN N'none'
        ELSE (SELECT TOP (1) x.[level]
              FROM (VALUES (o.[viewLevel]), (o.[editLevel]), (o.[deleteLevel])) AS x([level])
              ORDER BY CASE x.[level] WHEN N'all' THEN 3 WHEN N'group' THEN 2 WHEN N'own' THEN 1 ELSE 0 END DESC)
    END AS [viewLevel]
) AS s
WHERE ISJSON(r.[permissionsJson]) = 1
  AND JSON_QUERY(r.[permissionsJson], N'$.opportunities') IS NOT NULL
  AND JSON_QUERY(r.[permissionsJson], N'$."sub-opportunities"') IS NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
