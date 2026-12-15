-- Built-in fields can be shared across the forms that have them (Jira CRM-535): SharedField.isBuiltIn marks such a
-- link (label, placeholder, hint and default value shared; column, type, dropdown and checks stay each form's).
--
-- Safe to run again: guarded by the column's existence.
--
-- Must sort after every earlier migration (latest on main: 20270319090000_search_grams).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.SharedField', N'isBuiltIn') IS NULL
BEGIN
    ALTER TABLE [dbo].[SharedField] ADD [isBuiltIn] BIT NOT NULL CONSTRAINT [SharedField_isBuiltIn_df] DEFAULT 0;
END

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
