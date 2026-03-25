import { cfg, state } from './config.js';
import { loadStorage, saveSessionTCs } from './storage.js';
import { updateBugCount, toast } from './utils.js';
import { syncMappingsFromGitHub, githubSaveMappings, syncEnvLinksFromGitHub } from './api/github.js';
import { loadProjects, renderProjects, openProject, setProjectFilter, setProjectAssignee } from './views/projects.js';
import { loadTasklists, openTask, syncTasksBugsFromQase, toggleTasksView, toggleKanbanCol } from './views/tasks.js';
import { loadMyTasks, openMyTask } from './views/mytasks.js';
import { renderSessionBugs, reloadQaseBugs, syncBugsStatusFromTW, startTwSyncInterval, stopTwSyncInterval, updateBugStatus, renderSessionTCs, toggleTcResult, deleteTc, editTc, saveTcEdit, addCustomTc, sessionSubmitComment, sessionCommentFileChange, sessionCommentRemoveFile, submitTestRun, updateLastTestRun, sendTCResultsToTW, previewTCResultsForTW, closeTCPreview, confirmSendTCResultsToTW, renderTestRunHistory, sendRunToTW, fetchQaseRunsForTask, openRunModal, closeRunModal, sendRunModalToTW, rerunFromHistory, switchBugTab, filterTwSubtasks, reloadTwSubtasks, tcSsRemove, tcSsFileChange, deleteTestRun, sessionMoveTask, sessionChangeAssignee, renderSessionCommentBox, openEnvEdit, closeEnvEdit, saveEnvLinks, autoPopulateEnvLinks, tcPreviewInput, tcPreviewKeydown, tcPreviewSelectPerson } from './views/session.js';
import { loadAllBugsFromQase, syncAllBugsFromQase, renderAllBugs, applyBugsFilter, setBugsTab, setBugsSort, toggleBugsSelectMode, selectAllBugs, onBugCheckboxChange, bulkCloseBugs } from './views/bugs.js';
import { loadSettingsUI, saveSettings, testConnections, loadMappingUI, renderMappingUI, removeMappingFor, handleCreateQase } from './views/settings.js';
import { showView, backFromSession } from './navigation.js';
import { openBugModal, closeModal, openBugFromTC, removeScreenshot } from './modal.js';
import { generateReport, sendToQase, saveLocalOnly, copyReport } from './report.js';
import { toggleTwPanel, toggleTwEnvTag, toggleTwTag, suggestMainTitle, suggestTwTitle, sendToTeamwork, selectTwStage, selectTwPrivacy } from './teamwork-subtask.js';
import { openTestCaseModal, closeTestCaseModal, generateTestCases, sendTestCasesToQase, sendTestCasesToTW, saveTCsToSession, tcStartEdit, tcSaveEdit, tcDeleteItem, tcAddCustom, renderTcResultsCurrent, generateMoreTestCases } from './testcases.js';
import { openSummaryModal, closeSummaryModal, generateSummary, copySummary, sendSummaryToTW } from './summary.js';
import { oblicz, copyResult, toggleEstimatorWidget, obliczWidget } from './views/estimator.js';
import { setTCLang, tcgGenerate, tcgCopyAll, tcgCopyTW, tcgCopyScope, tcgLoadFromTW, tcgToggleTaskPicker, tcgPickerLoadTasks, tcgPickerLoad } from './views/tcgenerator.js';
import { brTogglePill, brDropzoneClick, brDragOver, brDragLeave, brDrop, brFileChange, brClearFile, brGenerate, brCopyReport, brReset, brSuggestTitle } from './views/bugreport.js';
import { initCalendar, gcalLogin, gcalLogout, gcalRefresh, gcalNotifyClose } from './calendar.js';
import { initNotatnik, notatnikBold, notatnikReset, notatnikCopyAll } from './views/notatnik.js';
import { korektorGenerate, korektorCopy, korektorClear } from './views/korektor.js';
import { liGenIdeas, liGenPost, liCopyPost, liRegenPost } from './views/linkedin.js';
import { loadTimeEntries, setTimeRange, openTimeLogModal, closeTimeLogModal, timeLogApplySuggestion, timeLogAddEntry, timeLogRemoveEntry, timeLogSubmitAll, openTimeEditModal, closeTimeEditModal, saveTimeEdit, deleteTimeEntry } from './views/time.js';
import { timerStart, timerStop, timerReset, timerLogClose, timerLogSubmit, initManualTimelog, manualTimelog } from './views/timer.js';
import { generateWeeklyReport, copyWeeklyReport } from './views/weeklyreport.js';
import { initNotifications, toggleNotifications, loadNotifications, switchNotifTab } from './views/notifications.js';
import { loadAutotests, atRun, atAddProject, atRemoveProject, atOpenProject, atBack, atScanTags } from './views/autotests.js';
import { loadSecurityPatches, spAddPatch, spPatchLabelClick, spEditPatchLabel, spSavePatchLabel, spCreateTask, spConfirmCreateTask, spCancelCreateTask, spUpdateStatus, spUpdateNotes, spSetTwProject, spOpenStatusDrop, spSortBy, spTogglePatch, spSetTaskLink, spLoadRegressionTCs } from './views/securitypatches.js';
import { loadMonitoring, refreshMonitoring, loadMonitoringProjectCard, monitoringRerunProject, startMonitoringBgRefresh, updateMonitoringViolationsCount, showMonitoringProject, monitoringBack, monitoringOpenTask, monitoringCommentInput, monitoringCommentKeydown, monitoringSelectPerson, monitoringSubmitComment, monitoringConfirmMove, monitoringTogglePrivate, monitoringPrivacyTab, monitoringPrivacySearch, monitoringPrivacyTogglePerson, monitoringPrivacyToggleTeam, monitoringPrivacyToggleCompany, monitoringPrivacySelectAll, openMonitoringSettings, closeMonitoringSettings, toggleMonitoringProject, monitoringSetAssignee, monitoringSetFilter, monitoringReroll, monitoringOpenLogTime, monitoringCloseLogTime, monitoringSubmitLogTime, monitoringSetPreset, prefetchMonitoringPeople } from './views/monitoring.js';

// ── Side-effect modules (event listeners) ──
import './pills.js';

async function navigateToBugTask(taskId, taskName, projectId, projectName) {
  if (projectId && projectName) {
    state.currentProject = { id: String(projectId), name: projectName };
  }
  var name = taskName;
  if (!name) {
    try {
      var { twGet } = await import('./api/teamwork.js');
      var data = await twGet('/tasks/' + taskId + '.json');
      var item = data['todo-item'] || (data['todo-items'] && data['todo-items'][0]) || {};
      name = item.content || item.title || '';
      // backfill in state.bugs so future clicks are instant
      state.bugs.forEach(function(b) {
        if (b.twTaskId == taskId && !b.twTaskName && name) b.twTaskName = name;
      });
      if (name) { var { saveBugs } = await import('./storage.js'); saveBugs(); }
    } catch(e) {}
  }
  if (!name) name = 'Task #' + taskId;
  openTask(taskId, name, 0);
}

// ── Expose all functions needed by HTML onclick handlers ──
Object.assign(window, {
  // Navigation
  showView, backFromSession,
  // Projects
  loadProjects, openProject, setProjectFilter, setProjectAssignee,
  // Tasks
  loadTasklists, openTask, syncTasksBugsFromQase, toggleTasksView, toggleKanbanCol,
  // My Tasks
  loadMyTasks, openMyTask,
  // Session
  renderSessionBugs, reloadQaseBugs, syncBugsStatusFromTW, updateBugStatus, renderSessionTCs, toggleTcResult, deleteTc, editTc, saveTcEdit, addCustomTc, sessionSubmitComment, sessionCommentFileChange, sessionCommentRemoveFile, submitTestRun, updateLastTestRun, sendTCResultsToTW, previewTCResultsForTW, closeTCPreview, confirmSendTCResultsToTW, renderTestRunHistory, sendRunToTW, fetchQaseRunsForTask, tcPreviewInput, tcPreviewKeydown, tcPreviewSelectPerson,
  // Session bug tabs
  switchBugTab, filterTwSubtasks, reloadTwSubtasks,
  // TC screenshots
  tcSsRemove, tcSsFileChange,
  // Delete test run
  deleteTestRun,
  // Move task stage + assignee
  sessionMoveTask, sessionChangeAssignee, renderSessionCommentBox,
  // Run detail modal
  openRunModal, closeRunModal, sendRunModalToTW, rerunFromHistory,
  // Bugs
  loadAllBugsFromQase, syncAllBugsFromQase, renderAllBugs, applyBugsFilter, setBugsTab, setBugsSort,
  // Settings
  loadSettingsUI, saveSettings, testConnections,
  loadMappingUI, renderMappingUI, removeMappingFor, handleCreateQase,
  // GitHub
  syncMappingsFromGitHub, githubSaveMappings, syncEnvLinksFromGitHub,
  // Env edit
  openEnvEdit, closeEnvEdit, saveEnvLinks,
  // Modal
  openBugModal, closeModal, openBugFromTC, removeScreenshot,
  // Report
  generateReport, sendToQase, saveLocalOnly, copyReport,
  // TW Subtask
  toggleTwPanel, toggleTwEnvTag, toggleTwTag,
  suggestMainTitle, suggestTwTitle, sendToTeamwork, selectTwStage, selectTwPrivacy,
  // Test Cases
  openTestCaseModal, closeTestCaseModal, generateTestCases, sendTestCasesToQase, sendTestCasesToTW, saveTCsToSession,
  tcStartEdit, tcSaveEdit, tcDeleteItem, tcAddCustom, renderTcResultsCurrent, generateMoreTestCases,
  // Summary
  openSummaryModal, closeSummaryModal, generateSummary, copySummary, sendSummaryToTW,
  // Estimator
  oblicz, copyResult, toggleEstimatorWidget, obliczWidget,
  // TC Generator
  setTCLang, tcgGenerate, tcgCopyAll, tcgCopyTW, tcgCopyScope, tcgLoadFromTW, tcgToggleTaskPicker, tcgPickerLoadTasks, tcgPickerLoad,
  // Bug Report Generator
  brTogglePill, brDropzoneClick, brDragOver, brDragLeave, brDrop, brFileChange, brClearFile, brGenerate, brCopyReport, brReset, brSuggestTitle,
  // Google Calendar
  gcalLogin, gcalLogout, gcalRefresh, gcalNotifyClose,
  // Notatnik
  notatnikBold, notatnikReset, notatnikCopyAll,
  // Korektor
  korektorGenerate, korektorCopy, korektorClear,
  // LinkedIn
  liGenIdeas, liGenPost, liCopyPost, liRegenPost,
  // Time view
  loadTimeEntries, setTimeRange, openTimeLogModal, closeTimeLogModal, timeLogApplySuggestion, timeLogAddEntry, timeLogRemoveEntry, timeLogSubmitAll,
  openTimeEditModal, closeTimeEditModal, saveTimeEdit, deleteTimeEntry,
  // Timer
  timerStart, timerStop, timerReset, timerLogClose, timerLogSubmit, manualTimelog,
  // Weekly report
  generateWeeklyReport, copyWeeklyReport,
  // Bulk close bugs
  toggleBugsSelectMode, selectAllBugs, onBugCheckboxChange, bulkCloseBugs,
  // Notifications
  toggleNotifications, loadNotifications, switchNotifTab,
  // Auto Tests
  loadAutotests, atRun, atAddProject, atRemoveProject, atOpenProject, atBack, atScanTags,
  // Security Patches
  loadSecurityPatches, spAddPatch, spPatchLabelClick, spEditPatchLabel, spSavePatchLabel, spCreateTask, spConfirmCreateTask, spCancelCreateTask,
  spUpdateStatus, spUpdateNotes, spSetTwProject, spOpenStatusDrop, spSortBy, spTogglePatch, spSetTaskLink,
  spLoadRegressionTCs,
  // Monitoring
  loadMonitoring, refreshMonitoring, loadMonitoringProjectCard, monitoringRerunProject, showMonitoringProject, monitoringBack,
  monitoringOpenTask, monitoringCommentInput, monitoringCommentKeydown, monitoringSelectPerson,
  monitoringSubmitComment, monitoringConfirmMove,
  monitoringTogglePrivate, monitoringPrivacyTab, monitoringPrivacySearch,
  monitoringPrivacyTogglePerson, monitoringPrivacyToggleTeam, monitoringPrivacyToggleCompany, monitoringPrivacySelectAll,
  prefetchMonitoringPeople,
  openMonitoringSettings, closeMonitoringSettings, toggleMonitoringProject,
  monitoringSetAssignee, monitoringSetFilter, updateMonitoringViolationsCount,
  monitoringReroll, monitoringOpenLogTime, monitoringCloseLogTime, monitoringSubmitLogTime, monitoringSetPreset,
  // Utilities exposed for inline HTML handlers
  toast, saveSessionTCs,
  state,
  // Bug task navigation
  navigateToBugTask,
});

// ── Food order reminder countdown ──
(function() {
  var LINK = 'https://sklep.superfoods.app/';
  function update() {
    var el = document.getElementById('food-reminder');
    if (!el) return;
    var now = new Date();
    var day = now.getDay(); // 0=niedz, 1=pon, ..., 5=pt, 6=sob

    // Pokaż tylko pon–pt
    if (day === 0 || day === 6) { el.style.display = 'none'; return; }

    var deadline = new Date(now);
    var forDay;
    if (day === 5) {
      // Piątek: deadline = najbliższa niedziela 17:00
      deadline.setDate(deadline.getDate() + 2);
      deadline.setHours(17, 0, 0, 0);
      forDay = 'poniedziałek';
    } else {
      // Pon–czw: deadline = dziś 17:00
      deadline.setHours(17, 0, 0, 0);
      forDay = 'jutro';
    }

    var diff = deadline - now;
    if (diff <= 0) { el.style.display = 'none'; return; }

    var h = Math.floor(diff / 3600000);
    var m = Math.floor((diff % 3600000) / 60000);
    var s = Math.floor((diff % 60000) / 1000);
    var pad = function(n) { return String(n).padStart(2, '0'); };
    var urgent = diff < 7200000;   // < 2h
    var critical = diff < 1800000; // < 30min
    el.className = 'food-reminder' + (critical ? ' food-critical' : urgent ? ' food-urgent' : '');
    el.style.display = '';
    var label = critical
      ? 'OSTATNI DZWONEK — zamów na ' + forDay
      : urgent
        ? 'ZAMÓW ŻARCIE NA ' + forDay.toUpperCase() + ' — kończy się czas'
        : 'Zamów jedzenie na ' + forDay;
    el.innerHTML = '<a href="' + LINK + '" target="_blank" rel="noopener">' + label + '</a>'
      + ' <span class="food-countdown">' + pad(h) + ':' + pad(m) + ':' + pad(s) + '</span>';
  }
  update();
  setInterval(update, 1000);
})();

// Close TCG task picker on outside click
document.addEventListener('click', function(e) {
  var picker = document.getElementById('tcg-task-picker');
  var btn = document.getElementById('tcg-load-btn');
  if (picker && picker.style.display !== 'none' && !picker.contains(e.target) && e.target !== btn) {
    picker.style.display = 'none';
  }
});

// ── Boot ──
loadStorage();
updateBugCount();
initCalendar();
initNotatnik();
initManualTimelog();
if (cfg.tw_key) initNotifications();
// Start monitoring background refresh after a short delay (let initial load settle)
if (cfg.tw_bot_key || cfg.tw_key) {
  setTimeout(startMonitoringBgRefresh, 8000);
}
showView(localStorage.getItem('qa_last_view') || 'mytasks');

const grid = document.getElementById('projects-grid');
if (cfg.tw_key && cfg.tw_domain) {
  grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="empty-icon" style="font-size:24px;opacity:.4">📡</div><div class="empty-text">Ładowanie projektów...</div><div class="empty-sub" style="margin-top:12px"><button class="btn-secondary" onclick="loadProjects()" style="font-size:11px">↺ Odśwież</button></div></div>';
  setTimeout(function() {
    Promise.all([syncMappingsFromGitHub(), syncEnvLinksFromGitHub()]).then(function() {
      loadProjects().then(autoPopulateEnvLinks);
    });
  }, 100);
} else {
  grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="empty-icon">⚙</div><div class="empty-text">Skonfiguruj połączenia API</div><div class="empty-sub" style="margin-top:8px"><button class="btn-primary" onclick="showView(&quot;settings&quot;)" style="font-size:11px;padding:8px 16px">Przejdź do ustawień →</button></div></div>';
  syncMappingsFromGitHub();
}
