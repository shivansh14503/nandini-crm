-- Drop PdfTemplate.activatedAt / inactivatedAt (added by 20270211090000_pdf_template_active_dates, CRM-326).
-- Admin › PDF Templates now shows each template's full change history from the audit log instead of date
-- columns (Jira CRM-330), so the stored stamps have no reader left.
--
-- Safe to run again: every statement is guarded.
--
-- Must sort after every earlier migration (latest on main: 20270211090000_pdf_template_active_dates).
BEGIN TRY

BEGIN TRAN;

IF COL_LENGTH(N'dbo.PdfTemplate', N'activatedAt') IS NOT NULL
ALTER TABLE [dbo].[PdfTemplate] DROP COLUMN [activatedAt];

IF COL_LENGTH(N'dbo.PdfTemplate', N'inactivatedAt') IS NOT NULL
ALTER TABLE [dbo].[PdfTemplate] DROP COLUMN [inactivatedAt];

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
