BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[WorkflowRule] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [description] NVARCHAR(max),
    [isActive] BIT NOT NULL CONSTRAINT [WorkflowRule_isActive_df] DEFAULT 1,
    [sortOrder] INT NOT NULL,
    [trigger] NVARCHAR(20) NOT NULL,
    [triggerJson] NVARCHAR(max),
    [conditionsJson] NVARCHAR(max) NOT NULL,
    [actionsJson] NVARCHAR(max) NOT NULL,
    [runOnce] BIT NOT NULL CONSTRAINT [WorkflowRule_runOnce_df] DEFAULT 0,
    [dailyCap] INT NOT NULL CONSTRAINT [WorkflowRule_dailyCap_df] DEFAULT 500,
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowRule_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowRule_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[WorkflowFire] (
    [ruleId] NVARCHAR(50) NOT NULL,
    [entityId] NVARCHAR(50) NOT NULL,
    [key] NVARCHAR(20) NOT NULL,
    [firedAt] DATETIME2 NOT NULL CONSTRAINT [WorkflowFire_firedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WorkflowFire_pkey] PRIMARY KEY CLUSTERED ([ruleId],[entityId],[key])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowRule_module_isActive_sortOrder_idx] ON [dbo].[WorkflowRule]([module], [isActive], [sortOrder]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [WorkflowRule_trigger_isActive_idx] ON [dbo].[WorkflowRule]([trigger], [isActive]);

-- AddForeignKey
ALTER TABLE [dbo].[WorkflowFire] ADD CONSTRAINT [WorkflowFire_ruleId_fkey] FOREIGN KEY ([ruleId]) REFERENCES [dbo].[WorkflowRule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

