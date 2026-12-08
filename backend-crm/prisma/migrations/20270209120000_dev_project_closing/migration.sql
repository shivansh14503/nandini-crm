BEGIN TRY

BEGIN TRAN;

-- Development Projects step 5 (Jira CRM-311): Close Project with its mandatory files, and Reopen.

-- AlterTable
ALTER TABLE [dbo].[DevelopmentProject] ADD [closureDate] DATE,
    [finalCustomizationList] NVARCHAR(MAX),
    [finalRemarks] NVARCHAR(MAX),
    [reopenReason] NVARCHAR(MAX);

-- A file is on a project once per category (the Final TCP may be a version's TCP file).
ALTER TABLE [dbo].[DevelopmentProjectFile] DROP CONSTRAINT [DevelopmentProjectFile_projectId_fileId_key];

-- DropIndex (the new unique key starts with projectId, category)
DROP INDEX [DevelopmentProjectFile_projectId_category_idx] ON [dbo].[DevelopmentProjectFile];

-- CreateIndex
ALTER TABLE [dbo].[DevelopmentProjectFile] ADD CONSTRAINT [DevelopmentProjectFile_projectId_category_fileId_key] UNIQUE NONCLUSTERED ([projectId], [category], [fileId]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
