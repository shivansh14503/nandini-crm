-- IndiaMART enquiries become leads (admin plan INT-01, Jira CRM-282).
--
--   ConnectorRun   one pull (or key test) of a lead-source connector: window, counts, outcome.
--   ConnectorItem  one enquiry by the provider's id (unique per connector), so an enquiry is handled once.
--   Lead Source    gets the system option 'IndiaMART' (the leads it creates carry it; an admin can't remove it).
--
-- Safe to run again: every statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270131090000_retire_quotation_other_ref_remarks).
BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.ConnectorRun', N'U') IS NULL
CREATE TABLE [dbo].[ConnectorRun] (
    [id] NVARCHAR(36) NOT NULL,
    [connector] NVARCHAR(40) NOT NULL,
    [trigger] NVARCHAR(10) NOT NULL,
    [triggeredBy] NVARCHAR(50),
    [status] NVARCHAR(20) NOT NULL,
    [windowStart] DATETIME2 NOT NULL,
    [windowEnd] DATETIME2 NOT NULL,
    [startedAt] DATETIME2 NOT NULL CONSTRAINT [ConnectorRun_startedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [finishedAt] DATETIME2,
    [fetched] INT NOT NULL CONSTRAINT [ConnectorRun_fetched_df] DEFAULT 0,
    [created] INT NOT NULL CONSTRAINT [ConnectorRun_created_df] DEFAULT 0,
    [linked] INT NOT NULL CONSTRAINT [ConnectorRun_linked_df] DEFAULT 0,
    [skipped] INT NOT NULL CONSTRAINT [ConnectorRun_skipped_df] DEFAULT 0,
    [failed] INT NOT NULL CONSTRAINT [ConnectorRun_failed_df] DEFAULT 0,
    [error] NVARCHAR(300),
    CONSTRAINT [ConnectorRun_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ConnectorRun_connector_startedAt_idx' AND object_id = OBJECT_ID(N'dbo.ConnectorRun'))
CREATE NONCLUSTERED INDEX [ConnectorRun_connector_startedAt_idx] ON [dbo].[ConnectorRun]([connector], [startedAt]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ConnectorRun_connector_status_windowEnd_idx' AND object_id = OBJECT_ID(N'dbo.ConnectorRun'))
CREATE NONCLUSTERED INDEX [ConnectorRun_connector_status_windowEnd_idx] ON [dbo].[ConnectorRun]([connector], [status], [windowEnd]);

IF OBJECT_ID(N'dbo.ConnectorItem', N'U') IS NULL
CREATE TABLE [dbo].[ConnectorItem] (
    [id] NVARCHAR(36) NOT NULL,
    [connector] NVARCHAR(40) NOT NULL,
    [externalId] NVARCHAR(60) NOT NULL,
    [runId] NVARCHAR(36) NOT NULL,
    [receivedAt] DATETIME2 NOT NULL,
    [kind] NVARCHAR(10),
    [senderName] NVARCHAR(150),
    [summary] NVARCHAR(300),
    [outcome] NVARCHAR(20) NOT NULL,
    [recordModule] NVARCHAR(30),
    [recordId] NVARCHAR(36),
    [error] NVARCHAR(300),
    [attempts] INT NOT NULL CONSTRAINT [ConnectorItem_attempts_df] DEFAULT 1,
    [payloadJson] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ConnectorItem_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ConnectorItem_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ConnectorItem_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ConnectorItem_connector_externalId_key] UNIQUE NONCLUSTERED ([connector], [externalId]),
    CONSTRAINT [ConnectorItem_runId_fkey] FOREIGN KEY ([runId]) REFERENCES [dbo].[ConnectorRun]([id]) ON DELETE CASCADE ON UPDATE NO ACTION
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ConnectorItem_runId_idx' AND object_id = OBJECT_ID(N'dbo.ConnectorItem'))
CREATE NONCLUSTERED INDEX [ConnectorItem_runId_idx] ON [dbo].[ConnectorItem]([runId]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ConnectorItem_connector_outcome_attempts_idx' AND object_id = OBJECT_ID(N'dbo.ConnectorItem'))
CREATE NONCLUSTERED INDEX [ConnectorItem_connector_outcome_attempts_idx] ON [dbo].[ConnectorItem]([connector], [outcome], [attempts]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ConnectorItem_createdAt_idx' AND object_id = OBJECT_ID(N'dbo.ConnectorItem'))
CREATE NONCLUSTERED INDEX [ConnectorItem_createdAt_idx] ON [dbo].[ConnectorItem]([createdAt]);

-- ── Lead Source: the system option IndiaMART ──
DECLARE @source NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'shared_lead_source');
IF @source IS NOT NULL
BEGIN
    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), @source, N'IndiaMART', N'IndiaMART', NULL,
           COALESCE((SELECT MAX([sortOrder]) FROM [dbo].[DropdownOption] WHERE [categoryId] = @source), 0) + 10, 1, 1, 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @source AND [value] = N'IndiaMART');

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 1, [isActive] = 1, [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @source AND [value] = N'IndiaMART' AND ([isSystem] = 0 OR [isActive] = 0);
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
