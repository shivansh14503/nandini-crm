-- Record events outbox (admin plan F-03, Jira CRM-213): one row per change to a CRM record, written in the same
-- transaction as its audit entry; the crm-events worker hands them to the rule engines.
BEGIN TRY

BEGIN TRAN;

CREATE TABLE [dbo].[RecordEvents] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [type] NVARCHAR(20) NOT NULL,
    [module] NVARCHAR(40) NOT NULL,
    [entityType] NVARCHAR(30) NOT NULL,
    [entityId] NVARCHAR(50) NOT NULL,
    [auditAction] NVARCHAR(30) NOT NULL,
    [changedFields] NVARCHAR(1000),
    [changesJson] NVARCHAR(max),
    [actor] NVARCHAR(50) NOT NULL,
    [source] NVARCHAR(20),
    [requestId] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RecordEvents_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [status] NVARCHAR(12) NOT NULL CONSTRAINT [RecordEvents_status_df] DEFAULT 'pending',
    [attempts] INT NOT NULL CONSTRAINT [RecordEvents_attempts_df] DEFAULT 0,
    [availableAt] DATETIME2 NOT NULL CONSTRAINT [RecordEvents_availableAt_df] DEFAULT CURRENT_TIMESTAMP,
    [claimedAt] DATETIME2,
    [claimedBy] NVARCHAR(100),
    [processedAt] DATETIME2,
    [lastError] NVARCHAR(1000),
    CONSTRAINT [RecordEvents_pkey] PRIMARY KEY CLUSTERED ([id])
);

CREATE NONCLUSTERED INDEX [RecordEvents_status_availableAt_id_idx] ON [dbo].[RecordEvents]([status], [availableAt], [id]);
CREATE NONCLUSTERED INDEX [RecordEvents_entityType_entityId_id_idx] ON [dbo].[RecordEvents]([entityType], [entityId], [id]);
CREATE NONCLUSTERED INDEX [RecordEvents_processedAt_idx] ON [dbo].[RecordEvents]([processedAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
