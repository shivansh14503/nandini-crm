-- Shared fields (Jira CRM-471): an admin defines a field once in Form Builder › Shared Fields and places it on several
-- forms. SharedField holds its label, key, type, dropdown, texts, default and checks; each form's copy is a
-- FormFieldDefinition row pointing at it (sharedFieldId) that the API keeps in step with it.
--
-- Safe to run again: guarded by the table's / column's existence.
--
-- Must sort after every earlier migration (latest on main: 20270310090000_mass_action_source).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
IF OBJECT_ID(N'dbo.SharedField', N'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[SharedField] (
        [id] NVARCHAR(50) NOT NULL,
        [fieldKey] NVARCHAR(80) NOT NULL,
        [label] NVARCHAR(120) NOT NULL,
        [fieldType] NVARCHAR(30) NOT NULL,
        [placeholder] NVARCHAR(200),
        [hint] NVARCHAR(200),
        [defaultValue] NVARCHAR(500),
        [dropdownCategoryId] NVARCHAR(50),
        [validationRulesJson] NVARCHAR(max),
        [createdAt] DATETIME2 NOT NULL CONSTRAINT [SharedField_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
        [updatedAt] DATETIME2 NOT NULL,
        CONSTRAINT [SharedField_pkey] PRIMARY KEY CLUSTERED ([id]),
        CONSTRAINT [SharedField_fieldKey_key] UNIQUE NONCLUSTERED ([fieldKey])
    );
    ALTER TABLE [dbo].[SharedField] ADD CONSTRAINT [SharedField_dropdownCategoryId_fkey] FOREIGN KEY ([dropdownCategoryId])
        REFERENCES [dbo].[DropdownCategory]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
END;

-- AlterTable
IF COL_LENGTH(N'dbo.FormFieldDefinition', N'sharedFieldId') IS NULL
    ALTER TABLE [dbo].[FormFieldDefinition] ADD [sharedFieldId] NVARCHAR(50);

-- Dynamic SQL: the new column doesn't exist yet when this batch is compiled.
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FormFieldDefinition_sharedFieldId_fkey')
    EXEC(N'ALTER TABLE [dbo].[FormFieldDefinition] ADD CONSTRAINT [FormFieldDefinition_sharedFieldId_fkey] FOREIGN KEY ([sharedFieldId]) REFERENCES [dbo].[SharedField]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;');
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'FormFieldDefinition_sharedFieldId_idx' AND object_id = OBJECT_ID(N'dbo.FormFieldDefinition'))
    EXEC(N'CREATE NONCLUSTERED INDEX [FormFieldDefinition_sharedFieldId_idx] ON [dbo].[FormFieldDefinition]([sharedFieldId]);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
