-- Quote Stage keeps six fixed options, all set automatically (Jira CRM-246, follows CRM-102):
--   Draft, Negotiation, Confirmed, On Hold, Closed Lost, Revised.
--  • 'Revised Quote' is renamed to 'Revised' (quotations, the dropdown option, the saved List Scorecard cards).
--  • Quotations on a stage that no longer exists (Delivered, Closed Accepted, Closed Dead, or one an admin added) take
--    the stage their opportunity's Sales Stage gives (Negotiation / On Hold / Closed Won → Confirmed / Closed Lost);
--    without one, Closed Accepted → Confirmed, Closed Dead → Closed Lost, anything else → Draft.
--  • The dropdown keeps only the six options, all system options, in that order; Draft stays the default.
-- The description fits DropdownCategory.description NVARCHAR(300) (CRM-247: the first version was 345 characters and
-- failed with error 2628). Everything runs in one transaction that rolls back on error, and every statement is
-- guarded (WHERE / NOT EXISTS), so a database where it failed is unchanged and it is safe to run again.
BEGIN TRY

BEGIN TRAN;

-- ── Quotations ──
UPDATE [dbo].[Quotation]
SET [quoteStage] = N'Revised', [updatedAt] = SYSUTCDATETIME()
WHERE [quoteStage] = N'Revised Quote';

UPDATE [q]
SET [quoteStage] = COALESCE(
        CASE LTRIM(RTRIM([o].[salesStage]))
            WHEN N'Negotiation' THEN N'Negotiation'
            WHEN N'On Hold' THEN N'On Hold'
            WHEN N'Closed Won' THEN N'Confirmed'
            WHEN N'Closed Lost' THEN N'Closed Lost'
        END,
        CASE [q].[quoteStage] WHEN N'Closed Accepted' THEN N'Confirmed' WHEN N'Closed Dead' THEN N'Closed Lost' ELSE N'Draft' END),
    [updatedAt] = SYSUTCDATETIME()
FROM [dbo].[Quotation] [q]
LEFT JOIN [dbo].[Opportunity] [o] ON [o].[id] = [q].[opportunityId]
WHERE [q].[quoteStage] NOT IN (N'Draft', N'Negotiation', N'Confirmed', N'On Hold', N'Closed Lost', N'Revised');

-- ── Dropdown options ──
DECLARE @stage NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'quote_stage');
IF @stage IS NOT NULL
BEGIN
    UPDATE [dbo].[DropdownOption]
    SET [value] = N'Revised',
        [label] = CASE WHEN [label] = N'Revised Quote' THEN N'Revised' ELSE [label] END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage AND [value] = N'Revised Quote'
      AND NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @stage AND s.[value] = N'Revised');

    DELETE FROM [dbo].[DropdownOption]
    WHERE [categoryId] = @stage AND [value] NOT IN (N'Draft', N'Negotiation', N'Confirmed', N'On Hold', N'Closed Lost', N'Revised');

    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), @stage, v.[value], v.[value], NULL, v.[n] * 10, 1, 1, 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    FROM (VALUES (N'Draft', 1), (N'Negotiation', 2), (N'Confirmed', 3), (N'On Hold', 4), (N'Closed Lost', 5), (N'Revised', 6)) v([value], [n])
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @stage AND s.[value] = v.[value]);

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 1, [isActive] = 1,
        [isDefault] = CASE WHEN [value] = N'Draft' THEN 1 ELSE 0 END,
        [sortOrder] = CASE [value] WHEN N'Draft' THEN 10 WHEN N'Negotiation' THEN 20 WHEN N'Confirmed' THEN 30
            WHEN N'On Hold' THEN 40 WHEN N'Closed Lost' THEN 50 ELSE 60 END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage;

    UPDATE [dbo].[DropdownCategory]
    SET [deletedAt] = NULL,
        [description] = N'Set automatically, not editable (CRM-102, CRM-246): a new quotation starts at ''Draft''; a newer quotation on the same opportunity moves the earlier ones to ''Revised''; the opportunity''s Sales Stage Negotiation / On Hold / Closed Won / Closed Lost sets Negotiation / On Hold / Confirmed / Closed Lost.',
        [updatedAt] = SYSUTCDATETIME()
    WHERE [id] = @stage;
END;

-- ── Saved List Scorecard cards (Admin › List Scorecards) ──
UPDATE [dbo].[ModuleScorecard]
SET [optionsJson] = REPLACE([optionsJson], N'"value":"Revised Quote"', N'"value":"Revised"'), [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'quotations' AND [fieldKey] = N'quoteStage' AND [optionsJson] LIKE N'%"value":"Revised Quote"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
