-- Quotations overview clean-up (Jira CRM-26):
--  • CRM-102 Quote Stage keeps only Draft / Negotiation / On Hold (all three system options). Quotations on a stage
--    that no longer exists (Delivered, Confirmed, Closed Accepted, Closed Lost, Closed Dead, or any admin-added one)
--    move to On Hold; their legacy [status] column is left as it was.
--  • CRM-97 / CRM-98 Payment Terms keeps only 100% Advance, 50% Advance & 50% on Deployment and Custom (system).
--    '50% Advance & 50% on Delivery' is renamed to '50% Advance & 50% on Deployment' on the list and on quotations;
--    other options are removed from the list (quotations keep the text and description they stored). Custom asks for
--    the new [advancePercent] / [deploymentPercent] columns.
--  • CRM-103 Other Ref. leaves the Form Builder (the built-in field row goes; start-up seeding no longer recreates it).
--    The [otherRef] column and its values are kept.
--  • CRM-96 Prepared For becomes a user picker (Form Builder field type lookup, no dropdown).
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[Quotation] ADD [advancePercent] DECIMAL(5,2) NULL, [deploymentPercent] DECIMAL(5,2) NULL;

-- ── Quote Stage ──
UPDATE [dbo].[Quotation]
SET [quoteStage] = N'On Hold', [updatedAt] = SYSUTCDATETIME()
WHERE [quoteStage] NOT IN (N'Draft', N'Negotiation', N'On Hold');

DECLARE @stage NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'quote_stage');
IF @stage IS NOT NULL
BEGIN
    DELETE FROM [dbo].[DropdownOption] WHERE [categoryId] = @stage AND [value] NOT IN (N'Draft', N'Negotiation', N'On Hold');

    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), @stage, v.[value], v.[value], NULL, v.[n] * 10, 1, 1, 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    FROM (VALUES (N'Draft', 1), (N'Negotiation', 2), (N'On Hold', 3)) v([value], [n])
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @stage AND s.[value] = v.[value]);

    UPDATE [dbo].[DropdownOption]
    SET [isSystem] = 1, [isActive] = 1,
        [sortOrder] = CASE [value] WHEN N'Draft' THEN 10 WHEN N'Negotiation' THEN 20 ELSE 30 END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @stage;

    -- Draft stays the default unless the admin picked Negotiation or On Hold.
    IF NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @stage AND [isDefault] = 1)
        UPDATE [dbo].[DropdownOption] SET [isDefault] = 1 WHERE [categoryId] = @stage AND [value] = N'Draft';

    UPDATE [dbo].[DropdownCategory]
    SET [deletedAt] = NULL, [description] = N'Fixed options: Draft / Negotiation / On Hold.', [updatedAt] = SYSUTCDATETIME()
    WHERE [id] = @stage;
END;

-- ── Payment Terms ──
UPDATE [dbo].[Quotation]
SET [paymentTerms] = N'50% Advance & 50% on Deployment', [updatedAt] = SYSUTCDATETIME()
WHERE [paymentTerms] = N'50% Advance & 50% on Delivery';

DECLARE @pay NVARCHAR(50) = (SELECT [id] FROM [dbo].[DropdownCategory] WHERE [key] = N'quote_payment_terms');
IF @pay IS NOT NULL
BEGIN
    UPDATE [dbo].[DropdownOption]
    SET [value] = N'50% Advance & 50% on Deployment',
        [label] = CASE WHEN [label] = [value] THEN N'50% Advance & 50% on Deployment' ELSE [label] END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @pay AND [value] = N'50% Advance & 50% on Delivery'
      AND NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @pay AND s.[value] = N'50% Advance & 50% on Deployment');

    DELETE FROM [dbo].[DropdownOption]
    WHERE [categoryId] = @pay AND [value] NOT IN (N'100% Advance', N'50% Advance & 50% on Deployment', N'Custom');

    INSERT INTO [dbo].[DropdownOption] ([id], [categoryId], [value], [label], [metaJson], [sortOrder], [isActive], [isSystem], [isDefault], [createdAt], [updatedAt])
    SELECT LOWER(CONVERT(NVARCHAR(36), NEWID())), @pay, v.[value], v.[value], v.[meta], v.[n] * 10, 1, v.[sys], 0, SYSUTCDATETIME(), SYSUTCDATETIME()
    FROM (VALUES
        (N'100% Advance', 1, 0, N'{"description":"100% Advance payment required prior to software delivery, license provisioning, or deployment commencement."}'),
        (N'50% Advance & 50% on Deployment', 2, 0, N'{"description":"50% Advance along with purchase order confirmation, remaining 50% upon successful delivery and software deployment."}'),
        (N'Custom', 3, 1, NULL)
    ) v([value], [n], [sys], [meta])
    WHERE NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] s WHERE s.[categoryId] = @pay AND s.[value] = v.[value]);

    UPDATE [dbo].[DropdownOption]
    SET [isActive] = 1,
        [isSystem] = CASE WHEN [value] = N'Custom' THEN 1 ELSE [isSystem] END,
        [sortOrder] = CASE [value] WHEN N'100% Advance' THEN 10 WHEN N'50% Advance & 50% on Deployment' THEN 20 ELSE 30 END,
        [updatedAt] = SYSUTCDATETIME()
    WHERE [categoryId] = @pay;

    IF NOT EXISTS (SELECT 1 FROM [dbo].[DropdownOption] WHERE [categoryId] = @pay AND [isDefault] = 1)
        UPDATE [dbo].[DropdownOption] SET [isDefault] = 1 WHERE [categoryId] = @pay AND [value] = N'50% Advance & 50% on Deployment';

    UPDATE [dbo].[DropdownCategory]
    SET [deletedAt] = NULL,
        [description] = N'Each option''s description pre-fills the Payment Terms Description. Custom asks for % on Advance and % on Deployment (Jira CRM-97 / CRM-98).',
        [updatedAt] = SYSUTCDATETIME()
    WHERE [id] = @pay;
END;

-- ── Form Builder fields ──
DELETE FROM [dbo].[FormFieldDefinition]
WHERE [module] = N'quotations' AND [fieldKey] = N'otherRef' AND [isSystem] = 1;

UPDATE [dbo].[FormFieldDefinition]
SET [fieldType] = N'lookup', [dropdownCategoryId] = NULL, [updatedAt] = SYSUTCDATETIME()
WHERE [module] = N'quotations' AND [fieldKey] = N'preparedFor' AND [isSystem] = 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
