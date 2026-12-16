/**
 * Loads every module that declares a company setting (`defineSetting`), so the settings registry is complete before
 * the admin settings API answers. Add one import per settings file.
 */
import '../assignment/assignmentPolicy.js';
import '../auth/passwordPolicy.js';
import '../auth/sessionPolicy.js';
import '../duplicates/duplicateRules.setting.js';
import '../security-alerts/alertRules.setting.js';
import '../system-health/systemHealth.setting.js';
import '../jobs/jobSchedules.setting.js';
import '../recycle-bin/recycleBin.setting.js';
import '../business-hours/businessHours.setting.js';
import '../auto-assignment/autoAssign.setting.js';
import '../currencies/currencies.setting.js';
import '../development-projects/devProject.reminders.setting.js';
import '../notifications/notificationCenter.setting.js';
import '../customer-emails/customerEmail.setting.js';
import '../approvals/approval.setting.js';
import '../discount-policy/discountPolicy.setting.js';
import '../pdf/printButtons.setting.js';
import '../record-pickers/recordPickers.setting.js';
import '../search/search.settings.js';
import '../document-series/documentFileNames.setting.js';
