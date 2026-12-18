BEGIN TRY

BEGIN TRAN;

-- Gmail sending per user (Jira CRM-615): a new user may enter their Gmail address and a Google app password during
-- setup (or skip it), and add, test, change or remove it later on My Profile. The app password is sealed by the API
-- (secretBox) before it is stored. Rows go with their user.
-- Must sort after every earlier migration (latest on main: 20270403090000_field_rules_from_code).

-- CreateTable
CREATE TABLE [dbo].[UserMailbox] (
    [userId] INT NOT NULL,
    [email] NVARCHAR(120) NOT NULL,
    [appPasswordEnc] NVARCHAR(max) NOT NULL,
    [lastTestAt] DATETIME2,
    [lastTestOk] BIT,
    [lastTestMessage] NVARCHAR(300),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [UserMailbox_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [UserMailbox_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [UserMailbox_pkey] PRIMARY KEY CLUSTERED ([userId])
);

-- AddForeignKey
ALTER TABLE [dbo].[UserMailbox] ADD CONSTRAINT [UserMailbox_userId_fkey] FOREIGN KEY ([userId]) REFERENCES [dbo].[Users]([Id]) ON DELETE CASCADE ON UPDATE NO ACTION;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
