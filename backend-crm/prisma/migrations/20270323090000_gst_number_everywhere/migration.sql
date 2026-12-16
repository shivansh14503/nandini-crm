-- "GSTIN" becomes "GST Number" everywhere, and Composition Scheme carries a GST Number (Jira CRM-573).
--  • Company.gstin (Admin › Company Details) is renamed gstNumber, keeping every value.
--  • The {{company.gstin}} merge field is now {{company.gstNumber}}: customer email templates, user email signatures
--    and workflow actions that use it are rewritten.
--  • Duplicate finder "Not duplicates" marks made from the GST Number rules follow the rules' new ids
--    (leads.gstin → leads.gstNumber, organizations.gstin → organizations.gstNumber). The stored duplicate rules
--    themselves are renamed when read (upgradeRulesDoc, version 4), and PDF templates when read (document version 3).
--  • The starting Field Rule "GST Number when registered" (leads, organizations) also shows and requires the GST Number
--    for Composition Scheme, where an admin hasn't changed the rule's registration types.
--
-- Must sort after every earlier migration (latest on main: 20270322090000_remove_invalid_bounce).
BEGIN TRY

BEGIN TRAN;

EXEC sp_rename N'dbo.Company.gstin', N'gstNumber', N'COLUMN';

UPDATE [dbo].[CustomerEmailTemplate]
    SET [subject] = REPLACE([subject], N'company.gstin', N'company.gstNumber')
    WHERE [subject] LIKE N'%company.gstin%' AND LEN(REPLACE([subject], N'company.gstin', N'company.gstNumber')) <= 200;
UPDATE [dbo].[CustomerEmailTemplate]
    SET [body] = REPLACE([body], N'company.gstin', N'company.gstNumber')
    WHERE [body] LIKE N'%company.gstin%';
UPDATE [dbo].[UserPreference]
    SET [emailSignature] = REPLACE([emailSignature], N'company.gstin', N'company.gstNumber')
    WHERE [emailSignature] LIKE N'%company.gstin%';
UPDATE [dbo].[WorkflowRule]
    SET [actionsJson] = REPLACE([actionsJson], N'company.gstin', N'company.gstNumber')
    WHERE [actionsJson] LIKE N'%company.gstin%';

UPDATE [dbo].[DuplicateDismissal] SET [ruleId] = N'leads.gstNumber' WHERE [ruleId] = N'leads.gstin';
UPDATE [dbo].[DuplicateDismissal] SET [ruleId] = N'organizations.gstNumber' WHERE [ruleId] = N'organizations.gstin';

UPDATE ms
    SET [valueJson] = JSON_MODIFY(ms.[valueJson], N'$[' + r.[key] + N'].when.conditions[0].values', JSON_QUERY(N'["Registered","Composition Scheme","Special Economic Zone (SEZ)"]')),
        [version] = ms.[version] + 1,
        [updatedAt] = CURRENT_TIMESTAMP
    FROM [dbo].[ModuleSetting] ms
    CROSS APPLY (
        SELECT TOP 1 j.[key]
        FROM OPENJSON(ms.[valueJson]) j
        WHERE JSON_VALUE(j.[value], '$.id') = N'gst-number-when-registered'
            AND JSON_VALUE(j.[value], '$.when.conditions[0].field') = N'registrationType'
            AND JSON_VALUE(j.[value], '$.when.conditions[0].op') = N'in'
            AND JSON_VALUE(j.[value], '$.when.conditions[1].field') IS NULL
            AND JSON_QUERY(j.[value], '$.when.conditions[0].values') = N'["Registered","Special Economic Zone (SEZ)"]'
    ) r
    WHERE ms.[module] IN (N'leads', N'organizations') AND ms.[key] = N'fieldRules' AND ISJSON(ms.[valueJson]) = 1;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
