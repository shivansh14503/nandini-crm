-- Profile photo and PDF template image encryption at rest (Jira CRM-342): like RecordFile.encKeyId (CRM-340), the
-- FILES_ENCRYPTION_KEY key id each row's content is encrypted with. Existing rows stay NULL (stored unencrypted) until
-- `npm run files:encrypt` encrypts them.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[UserPhoto] ADD [encKeyId] NVARCHAR(8);

-- AlterTable
ALTER TABLE [dbo].[PdfAsset] ADD [encKeyId] NVARCHAR(8);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
