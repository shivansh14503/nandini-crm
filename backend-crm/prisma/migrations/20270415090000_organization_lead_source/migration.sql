-- Organizations: Lead Source works as it does on leads (Jira CRM-657).
--  • Referred By (a Referral: `referredById` is the link, `referredBy` keeps its name, written through on rename) and
--    Partner Company (a partner organization's name) become organization columns, as on Lead and Opportunity.
--    Start-up seeding adds their Form Builder fields after Lead Source.
--  • The lead form's Lead Source Field Rules are appended to the organization form's rules (ORGANIZATION_LEAD_SOURCE_RULES,
--    fieldRules.setting.ts; kept equal by a test): Referred By shown and required for CA / Reference, Partner Company for
--    Partner, each emptied while hidden. A rule is appended unless one with its id is there already. Existing
--    organizations hold neither field, so no record changes.
--
-- Must sort after every earlier migration (latest on main: 20270414090000_approval_status).
BEGIN TRY

BEGIN TRAN;

ALTER TABLE [dbo].[Organization] ADD [referredBy] NVARCHAR(200);
ALTER TABLE [dbo].[Organization] ADD [referredById] NVARCHAR(50);
ALTER TABLE [dbo].[Organization] ADD [partnerCompany] NVARCHAR(200);

-- CreateIndex
CREATE NONCLUSTERED INDEX [Organization_referredById_idx] ON [dbo].[Organization]([referredById]);

-- AddForeignKey
ALTER TABLE [dbo].[Organization] ADD CONSTRAINT [Organization_referredById_fkey] FOREIGN KEY ([referredById]) REFERENCES [dbo].[Referral]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- organizations
IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'organizations' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'organizations', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"referred-by-for-ca-reference","name":"Referred By for CA and Reference","enabled":true,"when":{"match":"all","conditions":[{"field":"leadSource","op":"in","values":["CA","Reference"]}]},"actions":[{"type":"show","fields":["referredBy"],"clear":true},{"type":"require","fields":["referredBy"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'organizations' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"referred-by-for-ca-reference"%';
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"partner-company-for-partner","name":"Partner Company for Partner","enabled":true,"when":{"match":"all","conditions":[{"field":"leadSource","op":"in","values":["Partner"]}]},"actions":[{"type":"show","fields":["partnerCompany"],"clear":true},{"type":"require","fields":["partnerCompany"]}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'organizations' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"id":"partner-company-for-partner"%';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
