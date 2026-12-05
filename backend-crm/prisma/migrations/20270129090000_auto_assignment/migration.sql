-- Auto-assignment rules and the rule run log (admin plan AUT-02 + F-05, Jira CRM-265).
--
--   AssignmentRule    ordered rules per module: conditions, then a person, round robin or fewest open records.
--   AssignmentCursor  the last person a round-robin rule picked (one row per rule, deleted with it).
--   RuleRun           one row per engine run on a record: what each rule tested and what came of it.
--
-- No backfill: auto-assignment is off until an admin turns it on. Statements touching the tables created in this
-- batch run through EXEC, so the batch compiles before they exist. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270128090000_export_field_sets).
BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.AssignmentRule', N'U') IS NULL
CREATE TABLE [dbo].[AssignmentRule] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(30) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [sortOrder] INT NOT NULL,
    [isActive] BIT NOT NULL CONSTRAINT [AssignmentRule_isActive_df] DEFAULT 1,
    [conditionsJson] NVARCHAR(max) NOT NULL,
    [onlyDuringBusinessHours] BIT NOT NULL CONSTRAINT [AssignmentRule_onlyDuringBusinessHours_df] DEFAULT 0,
    [method] NVARCHAR(20) NOT NULL,
    [assignee] NVARCHAR(50),
    [poolJson] NVARCHAR(max),
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AssignmentRule_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [AssignmentRule_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [AssignmentRule_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'AssignmentRule_module_sortOrder_idx' AND [object_id] = OBJECT_ID(N'dbo.AssignmentRule'))
    EXEC(N'CREATE NONCLUSTERED INDEX [AssignmentRule_module_sortOrder_idx] ON [dbo].[AssignmentRule]([module], [sortOrder]);');

IF OBJECT_ID(N'dbo.AssignmentCursor', N'U') IS NULL
CREATE TABLE [dbo].[AssignmentCursor] (
    [ruleId] NVARCHAR(50) NOT NULL,
    [lastUsername] NVARCHAR(50) NOT NULL,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [AssignmentCursor_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [AssignmentCursor_pkey] PRIMARY KEY CLUSTERED ([ruleId])
);

IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE [name] = N'AssignmentCursor_ruleId_fkey')
    EXEC(N'ALTER TABLE [dbo].[AssignmentCursor] ADD CONSTRAINT [AssignmentCursor_ruleId_fkey] FOREIGN KEY ([ruleId]) REFERENCES [dbo].[AssignmentRule]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;');

IF OBJECT_ID(N'dbo.RuleRun', N'U') IS NULL
CREATE TABLE [dbo].[RuleRun] (
    [id] BIGINT NOT NULL IDENTITY(1,1),
    [engine] NVARCHAR(30) NOT NULL,
    [module] NVARCHAR(30) NOT NULL,
    [entityType] NVARCHAR(50) NOT NULL,
    [entityId] NVARCHAR(50) NOT NULL,
    [ruleId] NVARCHAR(50),
    [ruleName] NVARCHAR(120),
    [outcome] NVARCHAR(20) NOT NULL,
    [result] NVARCHAR(200),
    [detailJson] NVARCHAR(max) NOT NULL,
    [trigger] NVARCHAR(10),
    [actor] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [RuleRun_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [RuleRun_pkey] PRIMARY KEY CLUSTERED ([id])
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RuleRun_entityType_entityId_id_idx' AND [object_id] = OBJECT_ID(N'dbo.RuleRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RuleRun_entityType_entityId_id_idx] ON [dbo].[RuleRun]([entityType], [entityId], [id]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RuleRun_ruleId_id_idx' AND [object_id] = OBJECT_ID(N'dbo.RuleRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RuleRun_ruleId_id_idx] ON [dbo].[RuleRun]([ruleId], [id]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RuleRun_engine_module_id_idx' AND [object_id] = OBJECT_ID(N'dbo.RuleRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RuleRun_engine_module_id_idx] ON [dbo].[RuleRun]([engine], [module], [id]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'RuleRun_createdAt_idx' AND [object_id] = OBJECT_ID(N'dbo.RuleRun'))
    EXEC(N'CREATE NONCLUSTERED INDEX [RuleRun_createdAt_idx] ON [dbo].[RuleRun]([createdAt]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
