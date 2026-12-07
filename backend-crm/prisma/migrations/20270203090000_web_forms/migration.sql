-- Web-to-lead forms (admin plan SAL-05, Jira CRM-287).
--
--   WebForm            a form built from lead fields: hosted at /web-forms/<slug> and embeddable on any site.
--   WebFormSubmission  one submission (the submissions log): outcome, the lead or note it made, UTM, consent, answers.
--
-- Safe to run again: every statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270202090000_drop_quotation_opportunity_synced_at).
BEGIN TRY

BEGIN TRAN;

IF OBJECT_ID(N'dbo.WebForm', N'U') IS NULL
CREATE TABLE [dbo].[WebForm] (
    [id] NVARCHAR(36) NOT NULL,
    [slug] NVARCHAR(60) NOT NULL,
    [name] NVARCHAR(120) NOT NULL,
    [title] NVARCHAR(150) NOT NULL,
    [intro] NVARCHAR(max),
    [fieldsJson] NVARCHAR(max) NOT NULL,
    [submitLabel] NVARCHAR(40) NOT NULL CONSTRAINT [WebForm_submitLabel_df] DEFAULT 'Send',
    [successMessage] NVARCHAR(max),
    [leadSource] NVARCHAR(100) NOT NULL,
    [owner] NVARCHAR(50),
    [consentText] NVARCHAR(max),
    [sendThankYou] BIT NOT NULL CONSTRAINT [WebForm_sendThankYou_df] DEFAULT 0,
    [isActive] BIT NOT NULL CONSTRAINT [WebForm_isActive_df] DEFAULT 1,
    [createdBy] NVARCHAR(50) NOT NULL,
    [updatedBy] NVARCHAR(50),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [WebForm_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [WebForm_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WebForm_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [WebForm_slug_key] UNIQUE NONCLUSTERED ([slug])
);

IF OBJECT_ID(N'dbo.WebFormSubmission', N'U') IS NULL
CREATE TABLE [dbo].[WebFormSubmission] (
    [id] NVARCHAR(36) NOT NULL,
    [formId] NVARCHAR(36),
    [formName] NVARCHAR(120) NOT NULL,
    [submittedAt] DATETIME2 NOT NULL CONSTRAINT [WebFormSubmission_submittedAt_df] DEFAULT CURRENT_TIMESTAMP,
    [outcome] NVARCHAR(20) NOT NULL,
    [recordModule] NVARCHAR(30),
    [recordId] NVARCHAR(36),
    [error] NVARCHAR(300),
    [attempts] INT NOT NULL CONSTRAINT [WebFormSubmission_attempts_df] DEFAULT 1,
    [name] NVARCHAR(150) NOT NULL,
    [email] NVARCHAR(254),
    [phone] NVARCHAR(30),
    [valuesJson] NVARCHAR(max) NOT NULL,
    [utmSource] NVARCHAR(150),
    [utmMedium] NVARCHAR(150),
    [utmCampaign] NVARCHAR(150),
    [utmTerm] NVARCHAR(150),
    [utmContent] NVARCHAR(150),
    [pageUrl] NVARCHAR(500),
    [referrer] NVARCHAR(500),
    [consentText] NVARCHAR(max),
    [ipAddress] NVARCHAR(64),
    [userAgent] NVARCHAR(400),
    [thankYouSent] BIT NOT NULL CONSTRAINT [WebFormSubmission_thankYouSent_df] DEFAULT 0,
    [updatedAt] DATETIME2 NOT NULL CONSTRAINT [WebFormSubmission_updatedAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [WebFormSubmission_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [WebFormSubmission_formId_fkey] FOREIGN KEY ([formId]) REFERENCES [dbo].[WebForm]([id]) ON DELETE SET NULL ON UPDATE NO ACTION
);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'WebFormSubmission_formId_submittedAt_idx' AND object_id = OBJECT_ID(N'dbo.WebFormSubmission'))
CREATE NONCLUSTERED INDEX [WebFormSubmission_formId_submittedAt_idx] ON [dbo].[WebFormSubmission]([formId], [submittedAt]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'WebFormSubmission_submittedAt_idx' AND object_id = OBJECT_ID(N'dbo.WebFormSubmission'))
CREATE NONCLUSTERED INDEX [WebFormSubmission_submittedAt_idx] ON [dbo].[WebFormSubmission]([submittedAt]);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'WebFormSubmission_outcome_idx' AND object_id = OBJECT_ID(N'dbo.WebFormSubmission'))
CREATE NONCLUSTERED INDEX [WebFormSubmission_outcome_idx] ON [dbo].[WebFormSubmission]([outcome]);

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
