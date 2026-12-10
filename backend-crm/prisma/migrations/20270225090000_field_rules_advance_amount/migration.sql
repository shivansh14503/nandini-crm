-- Form Builder › Field Rules (Jira CRM-407) and the opportunity's Advance Amount (CRM-387, CRM-388).
-- A form's field rules are the module setting `fieldRules` (no new table). The opportunity form starts with three:
-- Advance Amount shows from Sales Stage Advance Received (and at Closed Won), is required at Advance Received, and
-- can't be more than Actual (Before Tax). Kept equal to DEFAULT_FIELD_RULES (fieldRules.setting.ts) by a test.
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Opportunity] ADD [advanceAmount] DECIMAL(18,2);

-- The starting rules, unless the setting already exists.
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'opportunities' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'opportunities', N'fieldRules', N'[{"id":"advance-amount-shown","name":"Advance Amount from Advance Received","enabled":true,"when":{"match":"all","conditions":[{"field":"salesStage","op":"in","values":["Advance Received","Closed Won"]}]},"actions":[{"type":"show","fields":["advanceAmount"]}]},{"id":"advance-amount-required","name":"Advance Amount needed at Advance Received","enabled":true,"when":{"match":"all","conditions":[{"field":"salesStage","op":"in","values":["Advance Received"]}]},"actions":[{"type":"require","fields":["advanceAmount"]}]},{"id":"advance-amount-within-value","name":"Advance Amount within the before-tax value","enabled":true,"when":{"match":"all","conditions":[]},"actions":[{"type":"check","fields":["advanceAmount"],"op":"lte","compareField":"actualBeforeTax"}]}]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
