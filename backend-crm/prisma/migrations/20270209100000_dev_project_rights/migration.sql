-- Development Projects rights in Admin › Roles (Jira CRM-312, owner's answer Q3 = A): "Send versions" (`develop`: may be
-- picked as a project's Developer and send versions) and "Test & close" (`test`: tests versions and closes projects).
-- Admin-panel roles and Support Team get Test & close; Developer Team gets Send versions. Roles that don't hold a
-- Development Projects entry yet are left as they are (JSON_MODIFY in lax mode changes nothing then).
-- One transaction that rolls back on error.
--
-- Must sort after every earlier migration (latest on main: 20270209090000_development_projects).
BEGIN TRY

BEGIN TRAN;

UPDATE [dbo].[Roles]
SET [permissionsJson] = JSON_MODIFY([permissionsJson], N'$."development-projects".test', N'all'),
    [updatedAt] = SYSUTCDATETIME()
WHERE ([adminPanel] = 1 OR [name] = N'Support Team')
  AND ISJSON([permissionsJson]) = 1
  AND JSON_QUERY([permissionsJson], N'$."development-projects"') IS NOT NULL;

UPDATE [dbo].[Roles]
SET [permissionsJson] = JSON_MODIFY([permissionsJson], N'$."development-projects".develop', N'all'),
    [updatedAt] = SYSUTCDATETIME()
WHERE [name] = N'Developer Team'
  AND ISJSON([permissionsJson]) = 1
  AND JSON_QUERY([permissionsJson], N'$."development-projects"') IS NOT NULL;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
