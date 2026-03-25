import { cfg, state } from '../config.js';
import { twGet } from '../api/teamwork.js';
import { esc } from '../utils.js';

var _notifTab = 'unread';
var _notifAll = [];
var _notifOpen = false;
var _notifInterval = null;

export async function loadNotifications() {
  var listEl = document.getElementById('notif-list');
  if (listEl) listEl.innerHTML = '<div class="notif-loading"><div class="ldots"><div class="ldot"></div><div class="ldot"></div><div class="ldot"></div></div></div>';

  try {
    var data = await _fetchNotifications();
    _notifAll = data;
    _renderNotifications();
    _updateBadge();
  } catch(e) {
    if (listEl) listEl.innerHTML = '<div class="notif-empty">Błąd: ' + esc(e.message) + '</div>';
  }
}

async function _fetchNotifications() {
  // Try v3 first, fall back to v1
  try {
    var v3 = await twGet('/projects/api/v3/notifications.json?pageSize=50&orderMode=desc');
    var items = v3.notifications || v3.data || [];
    if (Array.isArray(items)) return items.map(_normalizeV3);
    throw new Error('no array');
  } catch(e) {
    // fallback v1
    var v1 = await twGet('/notifications.json?maxItems=50');
    var items1 = v1.notifications || v1.items || [];
    return Array.isArray(items1) ? items1.map(_normalizeV1) : [];
  }
}

function _buildUrl(n, taskId) {
  var base = cfg.tw_domain || 'https://your-domain.teamwork.com';
  // Use direct notification URL if TW provides it
  var direct = n.url || n.link || n.targetUrl || n.notificationUrl || '';
  if (direct) {
    if (direct.startsWith('http')) return direct;       // already absolute
    if (direct.startsWith('/')) return base + direct;  // root-relative
    return base + '/' + direct;                        // path-relative (e.g. "tasks/123")
  }
  if (!taskId) return '';
  var base = (cfg.tw_domain || 'https://your-domain.teamwork.com') + '/app/tasks/' + taskId;
  // Append comment anchor if comment ID available
  var commentId = n.commentId || n['comment-id'] || (n.comment && n.comment.id) || '';
  return commentId ? base + '#comment-' + commentId : base;
}

function _normalizeV3(n) {
  var person = n.actionPerson || n.person || {};
  var firstName = person.firstName || person['first-name'] || '';
  var lastName = person.lastName || person['last-name'] || '';
  var task = n.task || n.todo || {};
  var project = n.project || {};
  var taskId = task.id || n.taskId || n['todo-item-id'] || '';
  var taskName = task.name || task.content || n.taskName || n['todo-item-name'] || '';
  return {
    id: n.id,
    read: n.read === true || n.isRead === true || n.read == 1,
    author: (firstName + ' ' + lastName).trim() || 'TW',
    action: _actionLabel(n.actionType || n.type || n.event || ''),
    taskId: String(taskId),
    taskName: taskName,
    projectName: project.name || n.projectName || '',
    body: n.body || n.comment || n.description || '',
    time: n.createdAt || n.datetime || n.date || '',
    url: _buildUrl(n, taskId)
  };
}

function _normalizeV1(n) {
  var taskId = String(n['todo-item-id'] || n.taskId || '');
  return {
    id: n.id,
    read: n.read === true || n.read == 1 || n.status === 'read',
    author: ((n['action-person'] || {})['first-name'] || '') + ' ' + ((n['action-person'] || {})['last-name'] || ''),
    action: _actionLabel(n['event-type'] || n.type || ''),
    taskId: taskId,
    taskName: n['todo-item-name'] || n.taskName || '',
    projectName: n['project-name'] || n.projectName || '',
    body: n.body || n.comment || '',
    time: n.datetime || n.date || '',
    url: _buildUrl(n, taskId)
  };
}

function _actionLabel(type) {
  var map = {
    'commented': 'dodał komentarz',
    'comment': 'dodał komentarz',
    'created': 'utworzył zadanie',
    'task-created': 'utworzył zadanie',
    'edited': 'edytował zadanie',
    'updated': 'edytował zadanie',
    'task-updated': 'edytował zadanie',
    'completed': 'ukończył zadanie',
    'task-completed': 'ukończył zadanie',
    'assigned': 'przypisał zadanie',
    'task-assigned': 'przypisał zadanie',
    'mention': 'wspomniał Cię',
    'mentioned': 'wspomniał Cię',
  };
  return map[type] || type || 'zaktualizował';
}

function _timeAgo(dateStr) {
  if (!dateStr) return '';
  var d = new Date(dateStr);
  if (isNaN(d)) return '';
  var diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'Teraz';
  if (diff < 3600) return Math.floor(diff / 60) + ' min temu';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h temu';
  var days = Math.floor(diff / 86400);
  if (days === 1) return 'Wczoraj';
  return days + ' dni temu';
}

function _renderNotifications() {
  var listEl = document.getElementById('notif-list');
  if (!listEl) return;

  var items = _notifTab === 'unread'
    ? _notifAll.filter(function(n) { return !n.read; })
    : _notifAll;

  if (!items.length) {
    listEl.innerHTML = '<div class="notif-empty">' + (_notifTab === 'unread' ? 'Brak nowych powiadomień' : 'Brak powiadomień') + '</div>';
    return;
  }

  var html = '';
  items.forEach(function(n) {
    var targetUrl = n.url || (n.taskId ? (cfg.tw_domain || 'https://your-domain.teamwork.com') + '/app/tasks/' + n.taskId : '');
    var bodyShort = (n.body || '').replace(/<[^>]+>/g, '').substring(0, 80);
    html += '<div class="notif-item' + (n.read ? '' : ' notif-unread') + '" onclick="' + (targetUrl ? 'window.open(\'' + esc(targetUrl) + '\',\'_blank\')' : '') + '">'
      + '<div class="notif-item-top">'
      + '<span class="notif-author">' + esc(n.author) + '</span>'
      + '<span class="notif-action">' + esc(n.action) + '</span>'
      + '<span class="notif-time">' + esc(_timeAgo(n.time)) + '</span>'
      + '</div>'
      + (n.taskName ? '<div class="notif-task">' + esc(n.taskName) + '</div>' : '')
      + (n.projectName ? '<div class="notif-project">' + esc(n.projectName) + '</div>' : '')
      + (bodyShort ? '<div class="notif-body">' + esc(bodyShort) + (n.body && n.body.length > 80 ? '…' : '') + '</div>' : '')
      + '</div>';
  });
  listEl.innerHTML = html;
}

function _updateBadge() {
  var unread = _notifAll.filter(function(n) { return !n.read; }).length;
  var badge = document.getElementById('notif-badge');
  if (!badge) return;
  if (unread > 0) {
    var prev = parseInt(badge.textContent) || 0;
    badge.textContent = unread > 99 ? '99+' : unread;
    badge.style.display = 'flex';
    // Re-trigger drop+pulse animation when count increases
    if (unread > prev) {
      badge.classList.remove('notif-badge-anim');
      void badge.offsetWidth; // reflow to restart animation
      badge.classList.add('notif-badge-anim');
    }
  } else {
    badge.style.display = 'none';
    badge.classList.remove('notif-badge-anim');
  }
}

export function toggleNotifications() {
  var panel = document.getElementById('notif-panel');
  if (!panel) return;
  _notifOpen = !_notifOpen;
  panel.classList.toggle('open', _notifOpen);
  if (_notifOpen) loadNotifications();
}

export function switchNotifTab(tab) {
  _notifTab = tab;
  document.querySelectorAll('.notif-tab').forEach(function(t) {
    t.classList.toggle('active', t.dataset.tab === tab);
  });
  _renderNotifications();
}

export function initNotifications() {
  document.addEventListener('click', function(e) {
    if (!_notifOpen) return;
    var widget = document.getElementById('notif-widget');
    if (widget && !widget.contains(e.target)) {
      _notifOpen = false;
      var panel = document.getElementById('notif-panel');
      if (panel) panel.classList.remove('open');
    }
  });

  // Load count silently on startup
  twGet('/projects/api/v3/notifications.json?pageSize=50&orderMode=desc')
    .then(function(v3) {
      var items = v3.notifications || v3.data || [];
      if (Array.isArray(items)) {
        _notifAll = items.map(_normalizeV3);
        _updateBadge();
      }
    })
    .catch(function() {
      twGet('/notifications.json?maxItems=50').then(function(v1) {
        var items = v1.notifications || v1.items || [];
        if (Array.isArray(items)) {
          _notifAll = items.map(_normalizeV1);
          _updateBadge();
        }
      }).catch(function() {});
    });

  // Auto-refresh every 2 minutes
  if (_notifInterval) clearInterval(_notifInterval);
  _notifInterval = setInterval(function() {
    twGet('/projects/api/v3/notifications.json?pageSize=50&orderMode=desc')
      .then(function(v3) {
        var items = v3.notifications || v3.data || [];
        if (Array.isArray(items)) { _notifAll = items.map(_normalizeV3); _updateBadge(); if (_notifOpen) _renderNotifications(); }
      }).catch(function() {});
  }, 120000);
}
