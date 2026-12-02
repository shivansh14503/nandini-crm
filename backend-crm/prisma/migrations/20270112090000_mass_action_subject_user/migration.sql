-- Leaver record transfer (admin plan SEC-11, Jira CRM-222): Admin › Users moves a deactivated user's records to new
-- owners in one Mass Update run (`module = 'leaver'`).
--
--   MassAction.subjectUserId   the leaver whose records the run moves (null for every other run), so the user's
--                              drawer can show the latest transfer. A plain int like `requestedById` (no foreign key).
--
-- Must sort after every earlier migration (latest on main: 20270111090000_mass_actions).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[MassAction] ADD [subjectUserId] INT;

-- CreateIndex
CREATE NONCLUSTERED INDEX [MassAction_subjectUserId_idx] ON [dbo].[MassAction]([subjectUserId]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
