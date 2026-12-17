-- The fields added in the Form Builder before go-live become built-in fields (Jira CRM-603), with their values,
-- placement, settings and the configuration that names them:
--
--  • Contracts › Allocated Visits (`allocated_visits`, number) → its own column Contract.allocatedVisits (INT) and the
--    built-in field `allocatedVisits` (DEFAULT_FIELDS, formConfig.defaults.ts). Its whole-number values move out of
--    customDataJson into the column (a value that isn't a whole number from 0 up stays in customDataJson). The
--    contracts field rules name it by its new key. A form without a rule for it gets the starting rule
--    (CONTRACT_VISITS_RULES, fieldRules.setting.ts): shown for Contract Type "No of Visit".
--  • Contacts › Phone 5 (`phone_5`, phone) → the built-in Phone 5 (`phone5`, column Contact.phone5). An admin deleted the
--    built-in one (a hidden tombstone) and added `phone_5` in its place: the built-in row takes the custom field's
--    label, place and settings and the custom row goes. Values move into the column where it is empty. The contacts
--    drawer layout names the field by its built-in key.
--
-- A field that is a form's copy of a shared field (sharedFieldId) is left as it is. Each step does nothing when its
-- field isn't there, so the migration runs on a database without those fields too (only the column and the starting
-- rule are added there). CustomFieldValue follows customDataJson through its triggers.
--
-- Must sort after every earlier migration (latest on main: 20270331090000_document_number_companies).
BEGIN TRY

BEGIN TRAN;

-- ── Contracts › Allocated Visits ──

-- AlterTable
ALTER TABLE [dbo].[Contract] ADD [allocatedVisits] INT NULL;

-- Values (dynamic SQL: the column is new in this batch).
EXEC(N'
UPDATE [c] SET
    [allocatedVisits] = [v].[n],
    [customDataJson] = NULLIF(JSON_MODIFY([c].[customDataJson], ''$.allocated_visits'', NULL), N''{}'')
FROM [dbo].[Contract] AS [c]
CROSS APPLY (SELECT TRY_CONVERT(DECIMAL(38, 4), JSON_VALUE([c].[customDataJson], ''$.allocated_visits'')) AS [d]) AS [x]
CROSS APPLY (SELECT CASE WHEN [x].[d] = ROUND([x].[d], 0) AND [x].[d] BETWEEN 0 AND 2147483647 THEN CONVERT(INT, [x].[d]) END AS [n]) AS [v]
WHERE ISJSON([c].[customDataJson]) = 1 AND [v].[n] IS NOT NULL;');

-- An empty value (blank text or null) only leaves the key behind.
UPDATE [dbo].[Contract]
SET [customDataJson] = NULLIF(JSON_MODIFY([customDataJson], '$.allocated_visits', NULL), N'{}')
WHERE ISJSON([customDataJson]) = 1 AND [customDataJson] LIKE N'%"allocated[_]visits"%'
    AND NULLIF(LTRIM(RTRIM(ISNULL(JSON_VALUE([customDataJson], '$.allocated_visits'), N''))), N'') IS NULL
    AND JSON_QUERY([customDataJson], '$.allocated_visits') IS NULL;

-- The field.
UPDATE [dbo].[FormFieldDefinition]
SET [fieldKey] = N'allocatedVisits', [isSystem] = 1, [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'contracts' AND [fieldKey] = N'allocated_visits' AND [isSystem] = 0 AND [sharedFieldId] IS NULL
    AND NOT EXISTS (SELECT 1 FROM [dbo].[FormFieldDefinition] WHERE [module] = N'contracts' AND [fieldKey] = N'allocatedVisits');

-- The contracts field rules: the field's new key, then the starting rule unless a rule already names the field.
UPDATE [dbo].[ModuleSetting]
SET [valueJson] = REPLACE([valueJson], N'"allocated_visits"', N'"allocatedVisits"'), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'contracts' AND [key] = N'fieldRules' AND [valueJson] LIKE N'%"allocated[_]visits"%';

IF NOT EXISTS (SELECT 1 FROM [dbo].[ModuleSetting] WHERE [module] = N'contracts' AND [key] = N'fieldRules')
    INSERT INTO [dbo].[ModuleSetting] ([module], [key], [valueJson], [version], [updatedBy], [createdAt], [updatedAt])
    VALUES (N'contracts', N'fieldRules', N'[]', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
UPDATE [dbo].[ModuleSetting] SET [valueJson] = JSON_MODIFY([valueJson], 'append $', JSON_QUERY(N'{"id":"allocated-visits-for-no-of-visit","name":"Allocated Visits for No of Visit","enabled":true,"when":{"match":"all","conditions":[{"field":"contractType","op":"in","values":["No of Visit"]}]},"actions":[{"type":"show","fields":["allocatedVisits"],"clear":true}]}')), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'contracts' AND [key] = N'fieldRules' AND ISJSON([valueJson]) = 1 AND [valueJson] NOT LIKE N'%"allocatedVisits"%';

-- The contracts drawer layout, if it shows the field.
UPDATE [dbo].[DrawerLayout]
SET [layoutJson] = REPLACE([layoutJson], N'"field":"allocated_visits"', N'"field":"allocatedVisits"'), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
WHERE [module] = N'contracts' AND [layoutJson] LIKE N'%"field":"allocated[_]visits"%';

-- ── Contacts › Phone 5 ──

DECLARE @customPhone5 NVARCHAR(50) = (
    SELECT TOP 1 [id] FROM [dbo].[FormFieldDefinition]
    WHERE [module] = N'contacts' AND [fieldKey] = N'phone_5' AND [isSystem] = 0 AND [sharedFieldId] IS NULL
);

IF @customPhone5 IS NOT NULL
BEGIN
    -- Values: into the empty Phone 5 column (a contact holding another number there keeps both, as before).
    UPDATE [dbo].[Contact]
    SET [phone5] = LTRIM(RTRIM(JSON_VALUE([customDataJson], '$.phone_5')))
    WHERE ISJSON([customDataJson]) = 1
        AND NULLIF(LTRIM(RTRIM(ISNULL([phone5], N''))), N'') IS NULL
        AND LEN(LTRIM(RTRIM(JSON_VALUE([customDataJson], '$.phone_5')))) BETWEEN 1 AND 20;

    UPDATE [dbo].[Contact]
    SET [customDataJson] = NULLIF(JSON_MODIFY([customDataJson], '$.phone_5', NULL), N'{}')
    WHERE ISJSON([customDataJson]) = 1 AND [customDataJson] LIKE N'%"phone[_]5"%'
        AND JSON_QUERY([customDataJson], '$.phone_5') IS NULL
        AND (NULLIF(LTRIM(RTRIM(ISNULL(JSON_VALUE([customDataJson], '$.phone_5'), N''))), N'') IS NULL
            OR LTRIM(RTRIM(JSON_VALUE([customDataJson], '$.phone_5'))) = [phone5]);

    IF EXISTS (SELECT 1 FROM [dbo].[FormFieldDefinition] WHERE [module] = N'contacts' AND [fieldKey] = N'phone5')
    BEGIN
        -- The built-in row (a tombstone) takes the custom field's label, place and settings.
        UPDATE [b] SET
            [label] = [c].[label], [tabKey] = [c].[tabKey], [tabLabel] = [c].[tabLabel], [sectionKey] = [c].[sectionKey],
            [sectionLabel] = [c].[sectionLabel], [sortOrder] = [c].[sortOrder], [fieldSize] = [c].[fieldSize],
            [placeholder] = [c].[placeholder], [hint] = [c].[hint], [defaultValue] = [c].[defaultValue],
            [isRequired] = [c].[isRequired], [isActive] = [c].[isActive], [isVisibleInForm] = [c].[isVisibleInForm],
            [isVisibleInDrawer] = [c].[isVisibleInDrawer], [opensRecordInNewTab] = 0,
            [isVisibleInConvert] = [c].[isVisibleInConvert], [convertIsRequired] = [c].[convertIsRequired],
            [convertFieldSize] = [c].[convertFieldSize], [convertSortOrder] = [c].[convertSortOrder],
            [convertSectionKey] = [c].[convertSectionKey], [dropdownCategoryId] = NULL,
            [validationRulesJson] = [c].[validationRulesJson], [sharedFieldId] = NULL, [updatedAt] = CURRENT_TIMESTAMP
        FROM [dbo].[FormFieldDefinition] AS [b]
        JOIN [dbo].[FormFieldDefinition] AS [c] ON [c].[id] = @customPhone5
        WHERE [b].[module] = N'contacts' AND [b].[fieldKey] = N'phone5';

        DELETE FROM [dbo].[FormFieldDefinition] WHERE [id] = @customPhone5;
    END
    ELSE
        UPDATE [dbo].[FormFieldDefinition]
        SET [fieldKey] = N'phone5', [isSystem] = 1, [updatedAt] = CURRENT_TIMESTAMP
        WHERE [id] = @customPhone5;

    -- Configuration naming the field.
    UPDATE [dbo].[ModuleSetting]
    SET [valueJson] = REPLACE([valueJson], N'"phone_5"', N'"phone5"'), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'contacts' AND [key] = N'fieldRules' AND [valueJson] LIKE N'%"phone[_]5"%';

    UPDATE [dbo].[DrawerLayout]
    SET [layoutJson] = REPLACE([layoutJson], N'"field":"phone_5"', N'"field":"phone5"'), [version] = [version] + 1, [updatedAt] = CURRENT_TIMESTAMP
    WHERE [module] = N'contacts' AND [layoutJson] LIKE N'%"field":"phone[_]5"%';
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
