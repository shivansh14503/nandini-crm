-- Password and sign-in policy (admin plan SEC-01, Jira CRM-217).
--
--   PasswordHistory   the bcrypt hashes of a user's previous passwords (never a password), newest kept: a new password
--                     can't be one of the last N (Admin › Password & Sign-in "Remembered passwords"). A row is added
--                     when a password is replaced (My Profile change, a set-password link, an expired password).
--                     CASCADE from Users.
--   UserInvites       purpose may now also be `expired` (a 15-minute link issued at sign-in when the password expired).
--                     No schema change: the column is NVARCHAR(20).
--
-- The policy itself is a company setting (ModuleSetting, module `company`, key `security.passwordPolicy`); no row =
-- the CRM's built-in rules, so nothing changes until an admin saves the page.
-- Must sort after every earlier migration (latest on main: 20270108090000_record_events).
BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[PasswordHistory] (
    [id] INT NOT NULL IDENTITY(1,1),
    [userId] INT NOT NULL,
    [passwordHash] NVARCHAR(255) NOT NULL,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [PasswordHistory_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [PasswordHistory_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [PasswordHistory_userId_id_idx] ON [dbo].[PasswordHistory]([userId], [id]);

-- AddForeignKey
ALTER TABLE [dbo].[PasswordHistory] ADD CONSTRAINT [PasswordHistory_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
