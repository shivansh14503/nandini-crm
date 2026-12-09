-- Uploaded file encryption at rest (Jira CRM-340): RecordFile.encKeyId names the FILES_ENCRYPTION_KEY key a file's
-- content is encrypted with. Existing rows stay NULL (stored unencrypted) until `npm run files:encrypt` encrypts them.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[RecordFile] ADD [encKeyId] NVARCHAR(8);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
