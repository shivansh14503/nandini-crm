BEGIN TRY

BEGIN TRAN;

-- The development project reminders moved from the company setting `developmentProjects.reminders` to built-in
-- workflow rules (CRM-644). A reminder an admin had switched off stays off: its rule is stored switched off.
-- A rule without a row is on, so nothing is written for a reminder that was on.
DECLARE @value NVARCHAR(max) = (SELECT [valueJson] FROM [dbo].[ModuleSetting] WHERE [module] = N'company' AND [key] = N'developmentProjects.reminders');
DECLARE @sortOrder INT = ISNULL((SELECT MAX([sortOrder]) FROM [dbo].[WorkflowRule] WHERE [module] = N'development-projects'), 0);

IF @value LIKE N'%"testing":false%' AND NOT EXISTS (SELECT 1 FROM [dbo].[WorkflowRule] WHERE [id] = N'builtin-devproject-testingreminder')
BEGIN
    SET @sortOrder = @sortOrder + 1;
    INSERT INTO [dbo].[WorkflowRule] ([id], [module], [name], [description], [isActive], [sortOrder], [trigger], [triggerJson], [conditionsJson], [actionsJson], [createdBy])
    VALUES (
        N'builtin-devproject-testingreminder',
        N'development-projects',
        N'Remind the creator when a version waits for its test',
        N'A version still Waiting for its test after a set number of working days: the creator of the project is reminded, once per version (notification and email).',
        0,
        @sortOrder,
        N'updated',
        NULL,
        N'{"match":"all","conditions":[]}',
        N'[]',
        N'system'
    );
END;

IF @value LIKE N'%"overdue":false%' AND NOT EXISTS (SELECT 1 FROM [dbo].[WorkflowRule] WHERE [id] = N'builtin-devproject-overduereminder')
BEGIN
    SET @sortOrder = @sortOrder + 1;
    INSERT INTO [dbo].[WorkflowRule] ([id], [module], [name], [description], [isActive], [sortOrder], [trigger], [triggerJson], [conditionsJson], [actionsJson], [createdBy])
    VALUES (
        N'builtin-devproject-overduereminder',
        N'development-projects',
        N'Remind the creator and the developer when a project is past its Expected Close Date',
        N'A running project (not Deployed, Project Closed, Cancelled or On Hold) past its Expected Close Date: its creator and its developer are reminded every working day (notification and email).',
        0,
        @sortOrder,
        N'date',
        N'{"field":"expectedCloseDate","days":1,"direction":"after","hour":9}',
        N'{"match":"all","conditions":[]}',
        N'[]',
        N'system'
    );
END;

DELETE FROM [dbo].[ModuleSetting] WHERE [module] = N'company' AND [key] = N'developmentProjects.reminders';

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
