BEGIN TRY

BEGIN TRAN;

-- Development Projects step 3 (Jira CRM-309): versions, the Discussion tab, hold / cancel reasons and deployment.

-- AlterTable
ALTER TABLE [dbo].[DevelopmentProject] ADD [statusReason] NVARCHAR(MAX),
    [statusBeforeHold] NVARCHAR(30),
    [deployedOn] DATE,
    [deploymentNotes] NVARCHAR(MAX);

-- AlterTable
ALTER TABLE [dbo].[DevelopmentProjectRequirement] ADD [deliveredInVersion] INT;

-- AlterTable
ALTER TABLE [dbo].[DevelopmentProjectFile] ADD [versionId] NVARCHAR(50);

-- CreateTable
CREATE TABLE [dbo].[DevelopmentProjectVersion] (
    [id] NVARCHAR(50) NOT NULL,
    [projectId] NVARCHAR(50) NOT NULL,
    [versionNumber] INT NOT NULL,
    [comment] NVARCHAR(MAX) NOT NULL,
    [isFinal] BIT NOT NULL CONSTRAINT [DevelopmentProjectVersion_isFinal_df] DEFAULT 0,
    [result] NVARCHAR(20) NOT NULL CONSTRAINT [DevelopmentProjectVersion_result_df] DEFAULT 'Waiting',
    [testNotes] NVARCHAR(MAX),
    [testedBy] NVARCHAR(50),
    [testedAt] DATETIME2,
    [createdBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DevelopmentProjectVersion_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DevelopmentProjectVersion_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [DevelopmentProjectVersion_projectId_versionNumber_key] UNIQUE NONCLUSTERED ([projectId],[versionNumber])
);

-- CreateTable
CREATE TABLE [dbo].[DevelopmentProjectComment] (
    [id] NVARCHAR(50) NOT NULL,
    [projectId] NVARCHAR(50) NOT NULL,
    [body] NVARCHAR(MAX) NOT NULL,
    [isQuestion] BIT NOT NULL CONSTRAINT [DevelopmentProjectComment_isQuestion_df] DEFAULT 0,
    [replyToId] NVARCHAR(50),
    [answeredAt] DATETIME2,
    [answeredBy] NVARCHAR(50),
    [createdBy] NVARCHAR(50) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [DevelopmentProjectComment_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DevelopmentProjectComment_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProjectFile_versionId_idx] ON [dbo].[DevelopmentProjectFile]([versionId]);

-- CreateIndex
CREATE NONCLUSTERED INDEX [DevelopmentProjectComment_projectId_createdAt_idx] ON [dbo].[DevelopmentProjectComment]([projectId], [createdAt]);

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProjectFile] ADD CONSTRAINT [DevelopmentProjectFile_versionId_fkey] FOREIGN KEY ([versionId]) REFERENCES [dbo].[DevelopmentProjectVersion]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProjectVersion] ADD CONSTRAINT [DevelopmentProjectVersion_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[DevelopmentProject]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[DevelopmentProjectComment] ADD CONSTRAINT [DevelopmentProjectComment_projectId_fkey] FOREIGN KEY ([projectId]) REFERENCES [dbo].[DevelopmentProject]([id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
