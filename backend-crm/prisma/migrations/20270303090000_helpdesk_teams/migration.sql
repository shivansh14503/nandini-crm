-- Helpdesk teams and queues (SVC-01, Jira CRM-435).
-- A security group can be a helpdesk team (with a lead and a support address), and a ticket can sit with a team:
-- Ticket.teamId, with an empty Assigned To until someone takes it.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[SecurityGroups] ADD [isHelpdeskTeam] BIT NOT NULL CONSTRAINT [SecurityGroups_isHelpdeskTeam_df] DEFAULT 0,
[teamLeadId] INT,
[teamEmail] NVARCHAR(120);

-- AlterTable
ALTER TABLE [dbo].[Ticket] ADD [teamId] INT;

-- CreateIndex
CREATE NONCLUSTERED INDEX [Ticket_teamId_assignedTo_idx] ON [dbo].[Ticket]([teamId], [assignedTo]);

-- AddForeignKey
ALTER TABLE [dbo].[Ticket] ADD CONSTRAINT [Ticket_teamId_fkey] FOREIGN KEY ([teamId]) REFERENCES [dbo].[SecurityGroups]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
