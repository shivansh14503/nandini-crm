-- Pulse rights per role (Jira CRM-711): whose activity a role sees (`pulseView`: all | team | none) and whether it may
-- export it. Changing the Pulse settings becomes an admin area of its own (`pulse`), taken out of `monitoring`.
--
-- Who sees whose activity stays as it was: full admins and roles with the Monitoring area see everyone, everybody else the
-- people who report to them, or nobody where the Pulse setting said that managers see nobody (`access.managers`, which
-- this replaces). Exporting is now a right of its own: only the roles that see everyone start with it.
--
-- Safe to run again. Must sort after every earlier migration (latest on main: 20270429090000_activity_status_start_index).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Roles', N'pulseView') IS NULL
BEGIN
    ALTER TABLE [dbo].[Roles] ADD
        [pulseView] NVARCHAR(10) NOT NULL CONSTRAINT [Roles_pulseView_df] DEFAULT N'team',
        [pulseExport] BIT NOT NULL CONSTRAINT [Roles_pulseExport_df] DEFAULT 0;

    EXEC(N'
        UPDATE [dbo].[Roles] SET [pulseView] = N''none''
        WHERE EXISTS (
            SELECT 1 FROM [dbo].[ModuleSetting]
            WHERE [module] = N''company'' AND [key] = N''monitoring.pulse''
              AND ISJSON([valueJson]) = 1 AND JSON_VALUE([valueJson], ''$.access.managers'') = N''false''
        );

        UPDATE [dbo].[Roles] SET [pulseView] = N''all'', [pulseExport] = 1
        WHERE [name] = N''Super Admin'' OR ([adminPanel] = 1 AND ([adminAreasJson] IS NULL OR [adminAreasJson] LIKE N''%"monitoring"%''));

        UPDATE [dbo].[Roles] SET [adminAreasJson] = JSON_MODIFY([adminAreasJson], ''append $'', N''pulse'')
        WHERE [adminPanel] = 1 AND ISJSON([adminAreasJson]) = 1 AND [adminAreasJson] LIKE N''%"monitoring"%'' AND [adminAreasJson] NOT LIKE N''%"pulse"%'';
    ');
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
