-- Mass transfer, update and delete (admin plan DAT-03, Jira CRM-221): Admin › Data › Mass Update.
--
--   MassAction   one run: the module, the action (transfer | update | delete), the Filter dialog criteria, the record
--                ids frozen when the run was created, progress counters, up to 500 failure / skip details, and the
--                admin who started it. The run walks `idsJson` from `processed` and can resume after a restart.
--
-- Must sort after every earlier migration (latest on main: 20270110090000_role_admin_areas).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[MassAction] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(40) NOT NULL,
    [action] NVARCHAR(20) NOT NULL,
    [criteriaJson] NVARCHAR(max) NOT NULL,
    [paramsJson] NVARCHAR(max) NOT NULL,
    [summary] NVARCHAR(300) NOT NULL,
    [idsJson] NVARCHAR(max) NOT NULL,
    [status] NVARCHAR(20) NOT NULL,
    [total] INT NOT NULL,
    [processed] INT NOT NULL CONSTRAINT [MassAction_processed_df] DEFAULT 0,
    [succeeded] INT NOT NULL CONSTRAINT [MassAction_succeeded_df] DEFAULT 0,
    [skipped] INT NOT NULL CONSTRAINT [MassAction_skipped_df] DEFAULT 0,
    [failed] INT NOT NULL CONSTRAINT [MassAction_failed_df] DEFAULT 0,
    [detailsJson] NVARCHAR(max) NOT NULL CONSTRAINT [MassAction_detailsJson_df] DEFAULT '[]',
    [message] NVARCHAR(500),
    [cancelRequested] BIT NOT NULL CONSTRAINT [MassAction_cancelRequested_df] DEFAULT 0,
    [originJson] NVARCHAR(max),
    [requestedById] INT NOT NULL,
    [requestedBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [MassAction_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [startedAt] DATETIME2,
    [finishedAt] DATETIME2,
    [heartbeatAt] DATETIME2,
    [claimToken] NVARCHAR(36),
    CONSTRAINT [MassAction_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MassAction_status_idx] ON [dbo].[MassAction]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [MassAction_createdAt_idx] ON [dbo].[MassAction]([createdAt]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
