-- Auto-assignment for tickets (AUT-02, Jira CRM-436): a ticket rule can send the ticket to a helpdesk team
-- (SecurityGroups.id of a group marked as a team). No foreign key: a team removed later just stops applying.
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[AssignmentRule] ADD [teamId] INT;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
