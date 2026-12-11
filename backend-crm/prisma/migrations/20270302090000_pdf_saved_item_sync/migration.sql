-- CRM-431: synced library items in the PDF builder.
ALTER TABLE [dbo].[PdfSavedItem] ADD [isSynced] BIT NOT NULL CONSTRAINT [PdfSavedItem_isSynced_df] DEFAULT 0,
    [revision] INT NOT NULL CONSTRAINT [PdfSavedItem_revision_df] DEFAULT 1,
    [updatedBy] NVARCHAR(50) NULL,
    [updatedAt] DATETIME2 NULL;
