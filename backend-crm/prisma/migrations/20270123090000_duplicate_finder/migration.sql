-- Duplicate finder (admin plan DAT-02 PR 1, Jira CRM-260): Admin › Data › Duplicates (admin panel only).
--
--   Lead / Contact / Organization .mergedIntoId, .mergedAt, .mergedBy
--                        Set on a record merged away (DAT-02 PR 2; it is also isDeleted = 1): the surviving record's id
--                        (no FK, so a merge chain never blocks a delete), when and by whom. Null on every row today.
--   Organization.nameKey, .tradeNameKey
--                        companyNameKey(organizationName) / companyNameKey(tradeName) ("abc private limited" for
--                        "ABC Pvt Ltd"), written by every organization save from now on. Rows saved before stay NULL
--                        until `npm run orgs:namekeys -- --apply` fills them (re-run it whenever canonicalizeOrgName
--                        changes). Only the finder's "Same company name" groups read them. NVARCHAR(450), not the names' 200: a key can be
--                        longer than its name ("&" → " and "), so organizationNameKeys cuts it to 450 (900 bytes, under
--                        the index key limit).
--   DuplicateDismissal   "Not duplicates" marks: a pair of records (one row per pair, ids sorted) or a value an admin
--                        chose to ignore for one rule (the group's stored key, trimmed and lower-cased).
--
-- Indexes are added, never replaced: DAT-01's indexes (20270122090000_duplicate_rule_indexes) stay as they are. Hand-
-- written because Prisma can't model them (keep them out of schema.prisma; expect them in `prisma migrate diff`):
--   UX_DuplicateDismissal_pair   UNIQUE (module, idLow, idHigh)   WHERE kind = 'pair'
--   UX_DuplicateDismissal_value  UNIQUE (module, ruleId, valueKey) WHERE kind = 'value'
--   IX_EntityEmail_email_owner   (email) INCLUDE (leadId, contactId, organizationId): the email scan is an ordered range
--
-- Statements touching a column added in this batch run through EXEC, so the batch compiles before the column exists.
-- Safe to run again.
--
-- Must sort after every earlier migration (latest on main: 20270122090000_duplicate_rule_indexes).
BEGIN TRY

BEGIN TRAN;

-- AlterTable: merged records
IF COL_LENGTH(N'dbo.Lead', N'mergedIntoId') IS NULL
    ALTER TABLE [dbo].[Lead] ADD [mergedIntoId] NVARCHAR(50) NULL, [mergedAt] DATETIME2 NULL, [mergedBy] NVARCHAR(50) NULL;
IF COL_LENGTH(N'dbo.Contact', N'mergedIntoId') IS NULL
    ALTER TABLE [dbo].[Contact] ADD [mergedIntoId] NVARCHAR(50) NULL, [mergedAt] DATETIME2 NULL, [mergedBy] NVARCHAR(50) NULL;
IF COL_LENGTH(N'dbo.Organization', N'mergedIntoId') IS NULL
    ALTER TABLE [dbo].[Organization] ADD [mergedIntoId] NVARCHAR(50) NULL, [mergedAt] DATETIME2 NULL, [mergedBy] NVARCHAR(50) NULL;

-- AlterTable: organization name keys
IF COL_LENGTH(N'dbo.Organization', N'nameKey') IS NULL
    ALTER TABLE [dbo].[Organization] ADD [nameKey] NVARCHAR(450) NULL, [tradeNameKey] NVARCHAR(450) NULL;

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Lead_mergedIntoId_idx' AND [object_id] = OBJECT_ID(N'dbo.Lead'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Lead_mergedIntoId_idx] ON [dbo].[Lead]([mergedIntoId]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Contact_mergedIntoId_idx' AND [object_id] = OBJECT_ID(N'dbo.Contact'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Contact_mergedIntoId_idx] ON [dbo].[Contact]([mergedIntoId]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Organization_mergedIntoId_idx' AND [object_id] = OBJECT_ID(N'dbo.Organization'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Organization_mergedIntoId_idx] ON [dbo].[Organization]([mergedIntoId]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Organization_nameKey_idx' AND [object_id] = OBJECT_ID(N'dbo.Organization'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Organization_nameKey_idx] ON [dbo].[Organization]([nameKey]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'Organization_tradeNameKey_idx' AND [object_id] = OBJECT_ID(N'dbo.Organization'))
    EXEC(N'CREATE NONCLUSTERED INDEX [Organization_tradeNameKey_idx] ON [dbo].[Organization]([tradeNameKey]);');

-- CreateIndex (hand-written: INCLUDE columns)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_EntityEmail_email_owner' AND [object_id] = OBJECT_ID(N'dbo.EntityEmail'))
    CREATE NONCLUSTERED INDEX [IX_EntityEmail_email_owner] ON [dbo].[EntityEmail]([email]) INCLUDE ([leadId], [contactId], [organizationId]);

-- CreateTable
IF OBJECT_ID(N'dbo.DuplicateDismissal', N'U') IS NULL
CREATE TABLE [dbo].[DuplicateDismissal] (
    [id] NVARCHAR(50) NOT NULL,
    [module] NVARCHAR(20) NOT NULL,
    [kind] NVARCHAR(10) NOT NULL,
    [idLow] NVARCHAR(50),
    [idHigh] NVARCHAR(50),
    [ruleId] NVARCHAR(60),
    [valueKey] NVARCHAR(450),
    [dismissedBy] NVARCHAR(50) NOT NULL,
    [dismissedAt] DATETIME2 NOT NULL CONSTRAINT [DuplicateDismissal_dismissedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [DuplicateDismissal_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'DuplicateDismissal_module_idLow_idx' AND [object_id] = OBJECT_ID(N'dbo.DuplicateDismissal'))
    EXEC(N'CREATE NONCLUSTERED INDEX [DuplicateDismissal_module_idLow_idx] ON [dbo].[DuplicateDismissal]([module], [idLow]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'DuplicateDismissal_module_idHigh_idx' AND [object_id] = OBJECT_ID(N'dbo.DuplicateDismissal'))
    EXEC(N'CREATE NONCLUSTERED INDEX [DuplicateDismissal_module_idHigh_idx] ON [dbo].[DuplicateDismissal]([module], [idHigh]);');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'DuplicateDismissal_dismissedAt_idx' AND [object_id] = OBJECT_ID(N'dbo.DuplicateDismissal'))
    EXEC(N'CREATE NONCLUSTERED INDEX [DuplicateDismissal_dismissedAt_idx] ON [dbo].[DuplicateDismissal]([dismissedAt]);');

-- Hand-written: one row per dismissed pair and per ignored value (Prisma can't model filtered indexes).
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'UX_DuplicateDismissal_pair' AND [object_id] = OBJECT_ID(N'dbo.DuplicateDismissal'))
    EXEC(N'CREATE UNIQUE NONCLUSTERED INDEX [UX_DuplicateDismissal_pair] ON [dbo].[DuplicateDismissal]([module], [idLow], [idHigh]) WHERE [kind] = ''pair'';');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'UX_DuplicateDismissal_value' AND [object_id] = OBJECT_ID(N'dbo.DuplicateDismissal'))
    EXEC(N'CREATE UNIQUE NONCLUSTERED INDEX [UX_DuplicateDismissal_value] ON [dbo].[DuplicateDismissal]([module], [ruleId], [valueKey]) WHERE [kind] = ''value'';');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
