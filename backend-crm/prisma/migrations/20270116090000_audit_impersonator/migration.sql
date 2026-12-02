-- "Sign in as" for admins (Admin › Users, SEC-11c, Jira CRM-222): every audit entry written while an admin is signed in
-- as someone else keeps both identities.
--
--   AuditLog.impersonatorId   `Users.Id` of the admin who was signed in as the user (`changedBy` stays the user acted as)
--   AuditLog.impersonatedBy   that admin's username, NVARCHAR(50) like `changedBy`
--   AuditLog_impersonatedBy_createdAt_idx   "everything admin X did as someone else", newest first
--
-- AuditLog is an append-only LEDGER table (20261121200000_audit_ledger): adding NULLable columns is allowed (they are
-- NULL on every existing row, so nothing already recorded changes and sys.sp_verify_database_ledger still passes);
-- dropping or altering columns is not. The index is PAGE compressed like the table's other indexes.
--
-- Must sort after every earlier migration (latest on main: 20270115090000_user_import_rows).
BEGIN TRY

BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[AuditLog] ADD [impersonatorId] INT NULL,
    [impersonatedBy] NVARCHAR(50) NULL;

-- CreateIndex (dynamic SQL: when this batch is compiled the new column doesn't exist yet)
EXEC(N'CREATE NONCLUSTERED INDEX [AuditLog_impersonatedBy_createdAt_idx] ON [dbo].[AuditLog]([impersonatedBy], [createdAt]) WITH (DATA_COMPRESSION = PAGE);');

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
