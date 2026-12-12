-- Email to ticket (SVC-02, Jira CRM-439): a helpdesk team's support mailbox opens tickets and threads replies into them.
--   SecurityGroups.emailToTicket / emailAcknowledge   the team's switches (Admin › Service setup › Helpdesk Teams)
--   HelpdeskMailbox         where the reading of each team's mailbox stands (cursor, lease, last error, counts)
--   TicketEmail             the emails of a ticket: received ones and the acknowledgement sent back
--   TicketEmailAttachment   the files of a received email (RecordFile, module `tickets`), or why one wasn't kept
-- Hand-written filtered indexes (Prisma can't express them):
--   UX_TicketEmail_messageIdHash (messageIdHash) WHERE messageIdHash IS NOT NULL   one ticket email per Message-ID
--   UX_TicketEmail_providerKey (providerKey) WHERE providerKey IS NOT NULL         one per mailbox message (re-reads)
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[SecurityGroups] ADD [emailToTicket] BIT NOT NULL CONSTRAINT [SecurityGroups_emailToTicket_df] DEFAULT 0,
[emailAcknowledge] BIT NOT NULL CONSTRAINT [SecurityGroups_emailAcknowledge_df] DEFAULT 1;

-- CreateTable
CREATE TABLE [dbo].[HelpdeskMailbox] (
    [teamId] INT NOT NULL,
    [provider] NVARCHAR(20),
    [mailbox] NVARCHAR(120) NOT NULL,
    [startedAt] DATETIME2 NOT NULL,
    [cursorJson] NVARCHAR(max),
    [status] NVARCHAR(10) NOT NULL CONSTRAINT [HelpdeskMailbox_status_df] DEFAULT 'idle',
    [lastErrorCode] NVARCHAR(40),
    [lastErrorMessage] NVARCHAR(500),
    [consecutiveFailures] INT NOT NULL CONSTRAINT [HelpdeskMailbox_consecutiveFailures_df] DEFAULT 0,
    [lastRunAt] DATETIME2,
    [lastSuccessAt] DATETIME2,
    [nextRunAt] DATETIME2,
    [leaseId] NVARCHAR(50),
    [leaseUntil] DATETIME2,
    [ticketsOpened] INT NOT NULL CONSTRAINT [HelpdeskMailbox_ticketsOpened_df] DEFAULT 0,
    [repliesAdded] INT NOT NULL CONSTRAINT [HelpdeskMailbox_repliesAdded_df] DEFAULT 0,
    [skipped] INT NOT NULL CONSTRAINT [HelpdeskMailbox_skipped_df] DEFAULT 0,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [HelpdeskMailbox_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [HelpdeskMailbox_pkey] PRIMARY KEY CLUSTERED ([teamId])
);

-- CreateTable
CREATE TABLE [dbo].[TicketEmail] (
    [id] NVARCHAR(50) NOT NULL,
    [ticketId] NVARCHAR(50) NOT NULL,
    [teamId] INT,
    [direction] NVARCHAR(3) NOT NULL,
    [kind] NVARCHAR(20) NOT NULL,
    [fromEmail] NVARCHAR(254) NOT NULL,
    [fromName] NVARCHAR(200),
    [toJson] NVARCHAR(4000) NOT NULL,
    [ccJson] NVARCHAR(4000) NOT NULL,
    [subject] NVARCHAR(300) NOT NULL,
    [body] NVARCHAR(max) NOT NULL,
    [sentAt] DATETIME2 NOT NULL,
    [messageIdHash] NVARCHAR(64),
    [internetIdHash] NVARCHAR(64),
    [providerKey] NVARCHAR(100),
    [providerThreadId] NVARCHAR(200),
    [emailLogId] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [TicketEmail_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [TicketEmail_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[TicketEmailAttachment] (
    [id] NVARCHAR(50) NOT NULL,
    [emailId] NVARCHAR(50) NOT NULL,
    [fileId] NVARCHAR(50),
    [fileName] NVARCHAR(200) NOT NULL,
    [mimeType] NVARCHAR(100) NOT NULL,
    [sizeBytes] INT NOT NULL,
    [skipped] NVARCHAR(20),
    CONSTRAINT [TicketEmailAttachment_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [HelpdeskMailbox_nextRunAt_idx] ON [dbo].[HelpdeskMailbox]([nextRunAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketEmail_ticketId_sentAt_idx] ON [dbo].[TicketEmail]([ticketId], [sentAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketEmail_teamId_providerThreadId_idx] ON [dbo].[TicketEmail]([teamId], [providerThreadId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketEmail_internetIdHash_idx] ON [dbo].[TicketEmail]([internetIdHash]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketEmail_fromEmail_kind_createdAt_idx] ON [dbo].[TicketEmail]([fromEmail], [kind], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketEmailAttachment_emailId_idx] ON [dbo].[TicketEmailAttachment]([emailId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketEmailAttachment_fileId_idx] ON [dbo].[TicketEmailAttachment]([fileId]);

-- CreateIndex (hand-written, filtered)
EXEC(N'CREATE UNIQUE NONCLUSTERED INDEX [UX_TicketEmail_messageIdHash] ON [dbo].[TicketEmail]([messageIdHash])
    WHERE [messageIdHash] IS NOT NULL;');

-- CreateIndex (hand-written, filtered)
EXEC(N'CREATE UNIQUE NONCLUSTERED INDEX [UX_TicketEmail_providerKey] ON [dbo].[TicketEmail]([providerKey])
    WHERE [providerKey] IS NOT NULL;');

-- AddForeignKey
ALTER TABLE [dbo].[HelpdeskMailbox] ADD CONSTRAINT [HelpdeskMailbox_teamId_fkey] FOREIGN KEY ([teamId]) REFERENCES [dbo].[SecurityGroups]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TicketEmail] ADD CONSTRAINT [TicketEmail_ticketId_fkey] FOREIGN KEY ([ticketId]) REFERENCES [dbo].[Ticket]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TicketEmailAttachment] ADD CONSTRAINT [TicketEmailAttachment_emailId_fkey] FOREIGN KEY ([emailId]) REFERENCES [dbo].[TicketEmail]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[TicketEmailAttachment] ADD CONSTRAINT [TicketEmailAttachment_fileId_fkey] FOREIGN KEY ([fileId]) REFERENCES [dbo].[RecordFile]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
