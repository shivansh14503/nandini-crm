-- Field Rules (Jira CRM-410): the conditional fields that were coded into the Lead, Organization and Opportunity
-- forms become editable field rules (module setting `fieldRules`). A form without the setting gets them as its rules;
-- a form that has rules gets each one appended, unless a rule with its id is already there. Kept equal to
-- BUILT_IN_FORM_RULES (fieldRules.setting.ts) by a test.
BEGIN TRY

BEGIN TRAN;

-- leads
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'leads' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'leads', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"referred-by-for-ca-reference","name":"Referred By for CA and Reference","enabled":true,"when":{"match":"all","conditions":[{"field":"leadSource","op":"in","values":["CA","Reference"]}]},"actions":[{"type":"show","fields":["referredBy"],"clear":true},{"type":"require","fields":["referredBy"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'leads' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"referred-by-for-ca-reference"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"partner-company-for-partner","name":"Partner Company for Partner","enabled":true,"when":{"match":"all","conditions":[{"field":"leadSource","op":"in","values":["Partner"]}]},"actions":[{"type":"show","fields":["partnerCompany"],"clear":true},{"type":"require","fields":["partnerCompany"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'leads' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"partner-company-for-partner"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"gst-number-when-registered","name":"GST Number when registered","enabled":true,"when":{"match":"all","conditions":[{"field":"registrationType","op":"in","values":["Registered","Special Economic Zone (SEZ)"]}]},"actions":[{"type":"show","fields":["gstNumber"],"clear":true},{"type":"require","fields":["gstNumber"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'leads' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"gst-number-when-registered"%';

-- organizations
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'organizations' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'organizations', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"nature-of-partner-for-partner","name":"Nature of Partner for partners","enabled":true,"when":{"match":"all","conditions":[{"field":"customerType","op":"in","values":["Partner"]}]},"actions":[{"type":"show","fields":["natureOfPartner"],"clear":true},{"type":"require","fields":["natureOfPartner"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'organizations' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"nature-of-partner-for-partner"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"gst-number-when-registered","name":"GST Number when registered","enabled":true,"when":{"match":"all","conditions":[{"field":"registrationType","op":"in","values":["Registered","Special Economic Zone (SEZ)"]}]},"actions":[{"type":"show","fields":["gstNumber"],"clear":true},{"type":"require","fields":["gstNumber"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'organizations' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"gst-number-when-registered"%';

-- opportunities
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'opportunities' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'opportunities', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"referred-by-for-ca-reference","name":"Referred By for CA and Reference","enabled":true,"when":{"match":"all","conditions":[{"field":"leadSource","op":"in","values":["CA","Reference"]}]},"actions":[{"type":"show","fields":["referredBy"],"clear":true},{"type":"require","fields":["referredBy"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"referred-by-for-ca-reference"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"partner-company-for-partner","name":"Partner Company for Partner","enabled":true,"when":{"match":"all","conditions":[{"field":"leadSource","op":"in","values":["Partner"]}]},"actions":[{"type":"show","fields":["partnerCompany"],"clear":true},{"type":"require","fields":["partnerCompany"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"partner-company-for-partner"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"commission-details","name":"Commission Amount when Commission is Yes","enabled":true,"when":{"match":"all","conditions":[{"field":"commission","op":"in","values":["Yes"]}]},"actions":[{"type":"show","fields":["commissionAmount","commissionType"],"clear":true},{"type":"require","fields":["commissionAmount"]},{"type":"check","fields":["commissionAmount"],"op":"gt","compareValue":"0","message":"Enter a Commission Amount above 0."}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"commission-details"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"payee-bank-for-other","name":"Payee bank details for Commission Type Other","enabled":true,"when":{"match":"all","conditions":[{"field":"commissionType","op":"in","values":["Other"]}]},"actions":[{"type":"show","fields":["accountName","accountNo","bankName","ifscCode","panNumber"],"clear":true},{"type":"require","fields":["accountName","accountNo","bankName","ifscCode","panNumber"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"payee-bank-for-other"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"document-at-po","name":"Add Document at Sales Stage PO","enabled":true,"when":{"match":"all","conditions":[{"field":"salesStage","op":"in","values":["PO"]}]},"actions":[{"type":"set_value","fields":["addDocument"],"value":"Yes","lock":true,"message":"Add Document must be Yes when Sales Stage is PO."}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"document-at-po"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"document-details","name":"Document details when Add Document is Yes","enabled":true,"when":{"match":"all","conditions":[{"field":"addDocument","op":"in","values":["Yes"]}]},"actions":[{"type":"show","fields":["documentNo","documentDate","documentFile"],"clear":true},{"type":"require","fields":["documentFile"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'opportunities' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"document-details"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
