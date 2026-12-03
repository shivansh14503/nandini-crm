-- Quotation revisions (Jira CRM-235 / CRM-236 / CRM-237 / CRM-250): "Revise Quotation" makes a new version of the
-- latest quotation, numbered `<original code>-R1`, `-R2`…, and the previous version moves to Revised.
--
--   Quotation.revisionOfId          the quotation this one revises (previous version); NULL on an original
--   Quotation.revisionRootId        the original quotation of the chain; NULL on the original itself
--   Quotation.revisionNumber        0 = original, 1 = R1, 2 = R2…
--   Quotation.opportunitySyncedAt   the linked opportunity's updatedAt right after this quotation was saved from it
--                                   (an opportunity edited later offers "Revise Quote"); NULL on older quotations
--
-- Existing quotations are originals (revisionNumber 0); nothing else changes. Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270117090000_quote_stage_unlocked).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Quotation', N'revisionOfId') IS NULL
    ALTER TABLE [dbo].[Quotation] ADD [revisionOfId] NVARCHAR(50) NULL,
        [revisionRootId] NVARCHAR(50) NULL,
        [revisionNumber] INT NOT NULL CONSTRAINT [Quotation_revisionNumber_df] DEFAULT 0,
        [opportunitySyncedAt] DATETIME2 NULL;

-- CreateIndex (dynamic SQL: when this batch is compiled the new columns don't exist yet)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Quotation_revisionOfId_idx' AND [object_id] = OBJECT_ID(N'dbo.Quotation'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Quotation_revisionOfId_idx] ON [dbo].[Quotation]([revisionOfId]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Quotation_revisionRootId_idx' AND [object_id] = OBJECT_ID(N'dbo.Quotation'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Quotation_revisionRootId_idx] ON [dbo].[Quotation]([revisionRootId]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
