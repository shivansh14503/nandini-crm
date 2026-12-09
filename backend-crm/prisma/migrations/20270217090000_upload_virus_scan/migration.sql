-- Virus scanning of uploads (Jira CRM-344): scanStatus on the three tables holding uploaded bytes: clean | unscanned |
-- infected (downloads blocked). Existing rows stay NULL (stored before scanning) until `npm run files:scan` checks them.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[RecordFile] ADD [scanStatus] NVARCHAR(10);

-- AlterTable
ALTER TABLE [dbo].[UserPhoto] ADD [scanStatus] NVARCHAR(10);

-- AlterTable
ALTER TABLE [dbo].[PdfAsset] ADD [scanStatus] NVARCHAR(10);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
