-- "Edit after sub-opportunity" (`editParent`) on the Opportunities row of Admin › Roles (Jira CRM-694): once an
-- opportunity has a sub-opportunity, only roles with this right can still edit it. It starts as Yes for admins and
-- managers (full admins, and roles whose name says Admin or Manager) that can edit opportunities at all; every other
-- role reads as No (a missing action is None) until an admin turns it on. Super Admin always has full access in code.
-- One transaction that rolls back on error.
--
-- Must sort after every earlier migration (latest on main: 20270423090000_pulse).
BEGIN TRY

BEGIN TRAN;

UPDATE r
SET [permissionsJson] = JSON_MODIFY(r.[permissionsJson], N'$.opportunities.editParent', N'all'),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[Roles] AS r
-- Never parse a value that isn't JSON (such a role is left alone).
CROSS APPLY (SELECT CASE WHEN ISJSON(r.[permissionsJson]) = 1 THEN r.[permissionsJson] ELSE N'{}' END AS [json]) AS j
WHERE JSON_VALUE(j.[json], N'$.opportunities.edit') IN (N'all', N'group', N'own')
  AND ((r.[adminPanel] = 1 AND r.[adminAreasJson] IS NULL) OR r.[name] LIKE N'%admin%' OR r.[name] LIKE N'%manager%');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
