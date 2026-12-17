-- Coded field rules become Form Builder › Field Rules (Jira CRM-607).
--  • The conditional behaviour still written into forms and validators is appended to each form's rules, so it works
--    as before and an admin can now change or turn it off (MOVED_FORM_RULES, fieldRules.setting.ts; kept equal by a test):
--      opportunities          Commission Type Self up to 1,000 / Other above (two locked fill-ins)
--      development-projects   Advance Amount shown, required and emptied by Advance Received Yes; not above Project Amount
--      products               Contract Title shown, required and emptied by Contract Create Yes; MSP not above MRP
--      contracts              Contract End Date not before the Start Date
--      quotations             Valid Until not before the Quotation Date
--  • A rule is appended unless one with its id is there already. No record changes: stored values already follow them.
--
-- Must sort after every earlier migration (latest on main: 20270401090000_custom_fields_built_in).
BEGIN TRY

BEGIN TRAN;

-- opportunities
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'opportunities' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'opportunities', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"commission-type-self","name":"Commission Type Self up to 1,000","enabled":true,"when":{"match":"all","conditions":[{"field":"commission","op":"in","values":["Yes"]},{"field":"commissionAmount","op":"gt","value":"0"},{"field":"commissionAmount","op":"lte","value":"1000"}]},"actions":[{"type":"set_value","fields":["commissionType"],"value":"Self","lock":true}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"commission-type-self"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"commission-type-other","name":"Commission Type Other above 1,000","enabled":true,"when":{"match":"all","conditions":[{"field":"commission","op":"in","values":["Yes"]},{"field":"commissionAmount","op":"gt","value":"1000"}]},"actions":[{"type":"set_value","fields":["commissionType"],"value":"Other","lock":true}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"commission-type-other"%';

-- development-projects
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'development-projects' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'development-projects', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"advance-amount-when-received","name":"Advance Amount when Advance Received is Yes","enabled":true,"when":{"match":"all","conditions":[{"field":"advanceReceived","op":"in","values":["Yes"]}]},"actions":[{"type":"show","fields":["advanceAmount"],"clear":true},{"type":"require","fields":["advanceAmount"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'development-projects' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"advance-amount-when-received"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"advance-within-project-amount","name":"Advance Amount within the Project Amount","enabled":true,"when":{"match":"all","conditions":[]},"actions":[{"type":"check","fields":["advanceAmount"],"op":"lte","compareField":"projectAmount","message":"Advance Amount cannot be more than the Project Amount."}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'development-projects' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"advance-within-project-amount"%';

-- products
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'products' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'products', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"contract-title-for-contract-create","name":"Contract Title when Contract Create is Yes","enabled":true,"when":{"match":"all","conditions":[{"field":"contractCreate","op":"in","values":["Yes"]}]},"actions":[{"type":"show","fields":["contractTitle"],"clear":true},{"type":"require","fields":["contractTitle"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'products' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"contract-title-for-contract-create"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"msp-within-mrp","name":"MSP within MRP","enabled":true,"when":{"match":"all","conditions":[]},"actions":[{"type":"check","fields":["msp"],"op":"lte","compareField":"mrp","message":"MSP (minimum selling price) cannot exceed MRP."}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'products' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"msp-within-mrp"%';

-- contracts
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'contracts' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'contracts', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"end-date-after-start-date","name":"Contract End Date on or after the Start Date","enabled":true,"when":{"match":"all","conditions":[]},"actions":[{"type":"check","fields":["endDate"],"op":"gte","compareField":"startDate","message":"Contract End Date cannot be before the Contract Start Date."}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'contracts' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"end-date-after-start-date"%';

-- quotations
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'quotations' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'quotations', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"valid-until-after-quotation-date","name":"Valid Until on or after the Quotation Date","enabled":true,"when":{"match":"all","conditions":[]},"actions":[{"type":"check","fields":["validUntil"],"op":"gte","compareField":"quotationDate","message":"Valid Until cannot be before the Quotation Date."}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'quotations' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"valid-until-after-quotation-date"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
