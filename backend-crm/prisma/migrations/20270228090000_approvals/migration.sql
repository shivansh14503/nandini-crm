BEGIN TRY

BEGIN TRAN;

-- CRM-419 (AUT-03): approval processes, requests and the people asked.
-- CreateTable
CREATE TABLE [dbo].[ApprovalProcess] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(max),
    [isActive] BIT NOT NULL CONSTRAINT [ApprovalProcess_isActive_df] DEFAULT 1,
    [sortOrder] INT NOT NULL,
    [conditionsJson] NVARCHAR(max) NOT NULL,
    [stepsJson] NVARCHAR(max) NOT NULL,
    [reminderHours] INT,
    [escalateHours] INT,
    [escalateTo] NVARCHAR(50),
    [fallbackApprover] NVARCHAR(50),
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalProcess_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalProcess_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [ApprovalProcess_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[ApprovalRequest] (
    [id] NVARCHAR(50) NOT NULL,
    [processId] NVARCHAR(50) NOT NULL,
    [processName] NVARCHAR(120) NOT NULL,
    [module] NVARCHAR(30) NOT NULL,
    [entityType] NVARCHAR(50) NOT NULL,
    [entityId] NVARCHAR(50) NOT NULL,
    [recordLabel] NVARCHAR(300) NOT NULL,
    [openKey] NVARCHAR(120) NOT NULL,
    [status] NVARCHAR(20) NOT NULL,
    [stepsJson] NVARCHAR(max) NOT NULL,
    [step] INT NOT NULL CONSTRAINT [ApprovalRequest_step_df] DEFAULT 1,
    [stepStartedAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalRequest_stepStartedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [remindedAt] DATETIME2,
    [escalatedAt] DATETIME2,
    [fingerprint] NVARCHAR(max) NOT NULL,
    [reasonsJson] NVARCHAR(max) NOT NULL,
    [submittedBy] NVARCHAR(50) NOT NULL,
    [submittedAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalRequest_submittedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [closedAt] DATETIME2,
    [closedBy] NVARCHAR(50),
    [closeComment] NVARCHAR(max),
    CONSTRAINT [ApprovalRequest_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [ApprovalRequest_openKey_key] UNIQUE NONCLUSTERED ([openKey])
);

-- CreateTable
CREATE TABLE [dbo].[ApprovalTask] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [requestId] NVARCHAR(50) NOT NULL,
    [step] INT NOT NULL,
    [approver] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(20) NOT NULL,
    [source] NVARCHAR(12) NOT NULL,
    [comment] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [ApprovalTask_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [decidedAt] DATETIME2,
    CONSTRAINT [ApprovalTask_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalProcess_module_isActive_sortOrder_idx] ON [dbo].[ApprovalProcess]([module], [isActive], [sortOrder]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalRequest_entityType_entityId_submittedAt_idx] ON [dbo].[ApprovalRequest]([entityType], [entityId], [submittedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalRequest_status_stepStartedAt_idx] ON [dbo].[ApprovalRequest]([status], [stepStartedAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalRequest_submittedBy_status_idx] ON [dbo].[ApprovalRequest]([submittedBy], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalRequest_processId_status_idx] ON [dbo].[ApprovalRequest]([processId], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalTask_approver_status_idx] ON [dbo].[ApprovalTask]([approver], [status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [ApprovalTask_requestId_step_idx] ON [dbo].[ApprovalTask]([requestId], [step]);

-- AddForeignKey
ALTER TABLE [dbo].[ApprovalTask] ADD CONSTRAINT [ApprovalTask_requestId_fkey] FOREIGN KEY ([requestId]) REFERENCES [dbo].[ApprovalRequest]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
