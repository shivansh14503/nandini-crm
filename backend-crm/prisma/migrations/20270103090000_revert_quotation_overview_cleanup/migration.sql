-- Undoes 20270102090000_quotation_overview_cleanup (PR #152 was reverted at the project owner's request). That
-- migration stays in place so databases that already ran it and databases that didn't end up the same.
--  • Quote Stage gets its eight options back (Draft, Confirmed and the three Closed stages are system options).
--    Quotations that the earlier migration moved to On Hold can't be told apart from ones already On Hold, so they stay.
--  • Payment Terms gets '50% Advance & 50% on Delivery' back (renamed on the list and on quotations), plus Net 15 Days,
--    Net 30 Days and Against Delivery; Custom is removed from the list (quotations keep the text they stored).
--  • [advancePercent] / [deploymentPercent] are dropped.
--  • Form Builder: Prepared For is a select again; the % on Advance / % on Deployment and Opportunity Title built-in
--    rows go. Other Ref. is re-created by start-up seeding.
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.Quotation', N'advancePercent') IS NOT NULL
    ALTER TABLE [dbo].[Quotation] DROP COLUMN [advancePercent];
IF COL_LENGTH(N'dbo.Quotation', N'deploymentPercent') IS NOT NULL
    ALTER TABLE [dbo].[Quotation] DROP COLUMN [deploymentPercent];

-- ── Quote Stage ──
DECLARE @stage NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'quote_stage');
IF @stage IS NOT NULL
BEGIN
    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), @stage, v.[value], v.[value], NULL, v.[n] * 10, 1, v.[sys], 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    FROM (VALUES
        (N'Draft', 1, 1), (N'Negotiation', 2, 0), (N'Delivered', 3, 0), (N'On Hold', 4, 0), (N'Confirmed', 5, 1),
        (N'Closed Accepted', 6, 1), (N'Closed Lost', 7, 1), (N'Closed Dead', 8, 1)
    ) v([value], [n], [sys])
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @stage AND s.[value] = v.[value]);

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = CASE WHEN [value] IN (N'Draft', N'Confirmed', N'Closed Accepted', N'Closed Lost', N'Closed Dead') THEN 1 ELSE 0 END,
        [sortOrder] = CASE [value] WHEN N'Draft' THEN 10 WHEN N'Negotiation' THEN 20 WHEN N'Delivered' THEN 30 WHEN N'On Hold' THEN 40
            WHEN N'Confirmed' THEN 50 WHEN N'Closed Accepted' THEN 60 WHEN N'Closed Lost' THEN 70 WHEN N'Closed Dead' THEN 80 ELSE [sortOrder] END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage;

    UPDATE [dbo].[DropdownCategory] SET [description] = NULL, [updatedAt] = SYSUTCDATETIME()
    WHERE [id] = @stage AND [description] = N'Fixed options: Draft / Negotiation / On Hold.';
END;

-- ── Payment Terms ──
UPDATE [dbo].[Quotation]
SET [paymentTerms] = N'50% Advance & 50% on Delivery', [updatedAt] = SYSUTCDATETIME()
WHERE [paymentTerms] = N'50% Advance & 50% on Deployment';

DECLARE @pay NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'quote_payment_terms');
IF @pay IS NOT NULL
BEGIN
    UPDATE [dbo].[DropdownOption]
    SET [value] = N'50% Advance & 50% on Delivery',
        [label] = CASE WHEN [label] = [value] THEN N'50% Advance & 50% on Delivery' ELSE [label] END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @pay AND [value] = N'50% Advance & 50% on Deployment'
      AND NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @pay AND s.[value] = N'50% Advance & 50% on Delivery');

    DELETE FROM [dbo].[DropdownOption] WHERE [categoryId] = @pay AND [value] IN (N'Custom', N'50% Advance & 50% on Deployment');

    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), @pay, v.[value], v.[value], v.[meta], v.[n] * 10, 1, 0, 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    FROM (VALUES
        (N'100% Advance', 1, N'{"description":"100% Advance payment required prior to software delivery, license provisioning, or deployment commencement."}'),
        (N'50% Advance & 50% on Delivery', 2, N'{"description":"50% Advance along with purchase order confirmation, remaining 50% upon successful delivery and software deployment."}'),
        (N'Net 15 Days', 3, N'{"description":"Payment due within 15 calendar days from the date of final invoice delivery."}'),
        (N'Net 30 Days', 4, N'{"description":"Payment due within 30 calendar days from the date of final invoice delivery."}'),
        (N'Against Delivery', 5, N'{"description":"Full payment required immediately upon delivery and handover of software licensing."}')
    ) v([value], [n], [meta])
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @pay AND s.[value] = v.[value]);

    UPDATE [dbo].[DropdownOption]
    SET [sortOrder] = CASE [value] WHEN N'100% Advance' THEN 10 WHEN N'50% Advance & 50% on Delivery' THEN 20 WHEN N'Net 15 Days' THEN 30
            WHEN N'Net 30 Days' THEN 40 WHEN N'Against Delivery' THEN 50 ELSE [sortOrder] END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @pay;

    IF NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @pay AND [isDefault] = 1)
        UPDATE [dbo].[DropdownOption] SET [isDefault] = 1 WHERE [categoryId] = @pay AND [value] = N'50% Advance & 50% on Delivery';

    UPDATE [dbo].[DropdownCategory]
    SET [description] = N'Each option''s description pre-fills the Payment Terms Description.', [updatedAt] = SYSUTCDATETIME()
    WHERE [id] = @pay;
END;

-- ── Form Builder fields ──
UPDATE [dbo].[FormFieldDefinition]
SET [fieldType] = N'select', [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'quotations' AND [fieldKey] = N'preparedFor' AND [isSystem] = 1;

DELETE FROM [dbo].[FormFieldDefinition]
WHERE [isSystem] = 1
  AND (([module] = N'quotations' AND [fieldKey] IN (N'advancePercent', N'deploymentPercent'))
       OR ([module] = N'opportunities' AND [fieldKey] = N'opportunityName'));

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
