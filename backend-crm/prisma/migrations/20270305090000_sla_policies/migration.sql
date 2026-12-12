-- SLA policies and escalation (AUT-04, Jira CRM-437): the policies and one timer row per ticket a policy covers.
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[SlaPolicy] (
    [id] NVARCHAR(50) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(max),
    [isActive] BIT NOT NULL CONSTRAINT [SlaPolicy_isActive_df] DEFAULT 1,
    [sortOrder] INT NOT NULL,
    [conditionsJson] NVARCHAR(max) NOT NULL,
    [firstResponseMinutes] INT,
    [resolutionMinutes] INT,
    [pauseStatusesJson] NVARCHAR(max) NOT NULL,
    [escalateTo] NVARCHAR(50),
    [escalatePriority] NVARCHAR(20),
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SlaPolicy_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [SlaPolicy_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [SlaPolicy_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[TicketSla] (
    [ticketId] NVARCHAR(50) NOT NULL,
    [policyId] NVARCHAR(50) NOT NULL,
    [policyName] NVARCHAR(120) NOT NULL,
    [firstResponseMinutes] INT,
    [resolutionMinutes] INT,
    [startedAt] DATETIME2 NOT NULL,
    [pausedAt] DATETIME2,
    [pausedMinutes] INT NOT NULL CONSTRAINT [TicketSla_pausedMinutes_df] DEFAULT 0,
    [responseDueAt] DATETIME2,
    [responseWarnAt] DATETIME2,
    [respondedAt] DATETIME2,
    [responseWarnedAt] DATETIME2,
    [responseBreachedAt] DATETIME2,
    [resolveDueAt] DATETIME2,
    [resolveWarnAt] DATETIME2,
    [resolvedAt] DATETIME2,
    [resolveWarnedAt] DATETIME2,
    [resolveBreachedAt] DATETIME2,
    [escalatedAt] DATETIME2,
    [nextCheckAt] DATETIME2,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [TicketSla_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [TicketSla_pkey] PRIMARY KEY CLUSTERED ([ticketId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [SlaPolicy_isActive_sortOrder_idx] ON [dbo].[SlaPolicy]([isActive], [sortOrder]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketSla_nextCheckAt_idx] ON [dbo].[TicketSla]([nextCheckAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketSla_policyId_idx] ON [dbo].[TicketSla]([policyId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [TicketSla_resolveDueAt_idx] ON [dbo].[TicketSla]([resolveDueAt]);

-- AddForeignKey
ALTER TABLE [dbo].[TicketSla] ADD CONSTRAINT [TicketSla_ticketId_fkey] FOREIGN KEY ([ticketId]) REFERENCES [dbo].[Ticket]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
