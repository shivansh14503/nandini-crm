-- Development Projects (Support › Development Projects, Jira CRM-306 / CRM-307): the project table, its requirement
-- checklist lines and its file links (bytes in RecordFile). Admin › Roles: every role that opens the admin panel gets
-- full access to the new module (other roles get none until an admin grants it), and two starting roles are added
-- when no role has their name: "Support Team" (creates, edits and tests projects) and "Developer Team" (sees the
-- projects assigned to them). One transaction that rolls back on error.
--
-- Must sort after every earlier migration (latest on main: 20270207090000_remove_stage_settings).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[DevelopmentProject] (
    [id] NVARCHAR(50) NOT NULL,
    [projectNumber] NVARCHAR(50) NOT NULL,
    [status] NVARCHAR(30) NOT NULL CONSTRAINT [DevelopmentProject_status_df] DEFAULT 'Project Created',
    [organizationName] NVARCHAR(200) NOT NULL,
    [organizationId] NVARCHAR(50),
    [contact] NVARCHAR(100) NOT NULL,
    [contactId] NVARCHAR(50),
    [contactNumber] NVARCHAR(20),
    [contactEmail] NVARCHAR(120),
    [projectAmount] DECIMAL(18,2),
    [advanceReceived] NVARCHAR(10) NOT NULL CONSTRAINT [DevelopmentProject_advanceReceived_df] DEFAULT 'No',
    [advanceAmount] DECIMAL(18,2),
    [tallyRelease] NVARCHAR(100),
    [expectedCloseDate] DATE,
    [tallySerialNo] NVARCHAR(30),
    [assignedTo] NVARCHAR(50) NOT NULL,
    [requirementNotes] NVARCHAR(max),
    [customDataJson] NVARCHAR(max),
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DevelopmentProject_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    [isDeleted] BIT NOT NULL CONSTRAINT [DevelopmentProject_isDeleted_df] DEFAULT 0,
    [deletedAt] DATETIME2,
    CONSTRAINT [DevelopmentProject_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DevelopmentProject_projectNumber_key] UNIQUE NONCLUSTERED ([projectNumber])
);

-- CreateTable
CREATE TABLE [dbo].[DevelopmentProjectRequirement] (
    [id] NVARCHAR(50) NOT NULL,
    [projectId] NVARCHAR(50) NOT NULL,
    [sortOrder] INT NOT NULL,
    [text] NVARCHAR(max) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [DevelopmentProjectRequirement_status_df] DEFAULT 'Open',
    [createdBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DevelopmentProjectRequirement_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [DevelopmentProjectRequirement_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[DevelopmentProjectFile] (
    [id] NVARCHAR(50) NOT NULL,
    [projectId] NVARCHAR(50) NOT NULL,
    [fileId] NVARCHAR(50) NOT NULL,
    [category] NVARCHAR(30) NOT NULL,
    [createdBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DevelopmentProjectFile_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DevelopmentProjectFile_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DevelopmentProjectFile_projectId_fileId_key] UNIQUE NONCLUSTERED ([projectId],[fileId])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_status_idx] ON [dbo].[DevelopmentProject]([status]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_assignedTo_idx] ON [dbo].[DevelopmentProject]([assignedTo]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_organizationId_idx] ON [dbo].[DevelopmentProject]([organizationId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_contactId_idx] ON [dbo].[DevelopmentProject]([contactId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_expectedCloseDate_idx] ON [dbo].[DevelopmentProject]([expectedCloseDate]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_isDeleted_createdAt_idx] ON [dbo].[DevelopmentProject]([isDeleted], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_isDeleted_assignedTo_createdAt_idx] ON [dbo].[DevelopmentProject]([isDeleted], [assignedTo], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProject_isDeleted_createdBy_createdAt_idx] ON [dbo].[DevelopmentProject]([isDeleted], [createdBy], [createdAt]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProjectRequirement_projectId_sortOrder_idx] ON [dbo].[DevelopmentProjectRequirement]([projectId], [sortOrder]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProjectFile_projectId_category_idx] ON [dbo].[DevelopmentProjectFile]([projectId], [category]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProjectFile_fileId_idx] ON [dbo].[DevelopmentProjectFile]([fileId]);

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProject] ADD CONSTRAINT [DevelopmentProject_organizationId_fkey] FOREIGN KEY ([organizationId]) REFERENCES [dbo].[Organization]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProject] ADD CONSTRAINT [DevelopmentProject_contactId_fkey] FOREIGN KEY ([contactId]) REFERENCES [dbo].[Contact]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProjectRequirement] ADD CONSTRAINT [DevelopmentProjectRequirement_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[DevelopmentProject]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProjectFile] ADD CONSTRAINT [DevelopmentProjectFile_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[DevelopmentProject]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProjectFile] ADD CONSTRAINT [DevelopmentProjectFile_fileId_fkey] FOREIGN KEY ([fileId]) REFERENCES [dbo].[RecordFile]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Admin › Roles: full access to Development Projects for the admin roles.
UPDATE [dbo].[Roles]
SET [permissionsJson] = JSON_MODIFY([permissionsJson], N'$."development-projects"',
        JSON_QUERY(N'{"view":"all","create":"all","edit":"all","delete":"all","export":"all"}')),
    [updatedAt] = SYSUTCDATETIME()
WHERE [adminPanel] = 1 AND ISJSON([permissionsJson]) = 1;

-- Starting roles for the two teams (skipped when a role of that name exists).
IF NOT EXISTS (SELECT 1 FROM [dbo].[Roles] WHERE [name] = N'Support Team')
    INSERT INTO [dbo].[Roles] ([name], [description], [adminPanel], [permissionsJson], [isSystem], [createdBy], [updatedBy])
    VALUES (N'Support Team',
            N'Creates development projects, keeps their requirements up to date, tests each version and closes them.',
            0,
            N'{"development-projects":{"view":"all","create":"all","edit":"all","delete":"none","export":"all"},"organizations":{"view":"all","create":"all","edit":"none","delete":"none","export":"none","import":"none"},"contacts":{"view":"all","create":"all","edit":"none","delete":"none","export":"none","import":"none"}}',
            0, N'system', N'system');

IF NOT EXISTS (SELECT 1 FROM [dbo].[Roles] WHERE [name] = N'Developer Team')
    INSERT INTO [dbo].[Roles] ([name], [description], [adminPanel], [permissionsJson], [isSystem], [createdBy], [updatedBy])
    VALUES (N'Developer Team',
            N'Sees the development projects assigned to them, asks questions and sends versions for testing.',
            0,
            N'{"development-projects":{"view":"own","create":"none","edit":"none","delete":"none","export":"none"}}',
            0, N'system', N'system');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH

