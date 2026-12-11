-- CRM-428: a user's signature image for PDFs (PdfAsset key), uploaded on My Profile.
ALTER TABLE [dbo].[Users] ADD [signatureAssetKey] NVARCHAR(80) NULL;
