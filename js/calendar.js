// ── Google Calendar sidebar widget + meeting notifications ──
var GCAL_CLIENT_ID = '567373389121-8k1phc2cj8je77clkboqs0qiijekeu59.apps.googleusercontent.com';
var GCAL_SCOPE     = 'https://www.googleapis.com/auth/calendar.readonly';
var GCAL_TOKEN_KEY = 'qa_gcal_token';

var _tokenClient   = null;
var _token         = null;
var _refreshTimer  = null;
var _clockTimer    = null;
var _events        = [];          // today's timed events (cached for notifications)
var _notifiedIds   = new Set();   // event IDs already shown as notification

export function initCalendar() {
  _renderDate();

  // Restore saved token
  try {
    var saved = localStorage.getItem(GCAL_TOKEN_KEY);
    if (saved) _token = JSON.parse(saved);
  } catch(e) {}

  // Load Google Identity Services script
  var script = document.createElement('script');
  script.src  = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.onload = _initTokenClient;
  document.head.appendChild(script);

  // Every minute: update date label, re-render event statuses, check notifications
  _clockTimer = setInterval(function() {
    _renderDate();
    _checkNotifications();
    if (_token && document.getElementById('gcal-widget').querySelector('.gcal-event')) {
      _fetchEvents();
    }
  }, 60 * 1000);
}

function _initTokenClient() {
  _tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: GCAL_CLIENT_ID,
    scope:     GCAL_SCOPE,
    callback:  _onToken
  });

  var valid = _token && _token.access_token &&
    (!_token.expires_at || _token.expires_at > Date.now() + 30000);

  if (valid) {
    _fetchEvents();
  } else if (_token && _token.access_token) {
    _tokenClient.requestAccessToken({ prompt: 'none' });
    // Fallback: if silent refresh doesn't fire callback within 5s, show login
    setTimeout(function() {
      var w = document.getElementById('gcal-widget');
      if (w && !w.children.length) {
        _token = null;
        localStorage.removeItem(GCAL_TOKEN_KEY);
        _renderLogin();
      }
    }, 5000);
  } else {
    _renderLogin();
  }
}

function _onToken(resp) {
  if (resp.error) {
    _token = null;
    localStorage.removeItem(GCAL_TOKEN_KEY);
    _renderLogin();
    return;
  }
  _token = {
    access_token: resp.access_token,
    expires_at:   Date.now() + (resp.expires_in * 1000)
  };
  localStorage.setItem(GCAL_TOKEN_KEY, JSON.stringify(_token));
  _fetchEvents();
}

export function gcalLogin() {
  if (!_tokenClient) return;
  _tokenClient.requestAccessToken();
}

export function gcalLogout() {
  if (_token && _token.access_token) {
    try { google.accounts.oauth2.revoke(_token.access_token); } catch(e) {}
  }
  _token = null;
  localStorage.removeItem(GCAL_TOKEN_KEY);
  if (_refreshTimer) { clearInterval(_refreshTimer); _refreshTimer = null; }
  _events = [];
  _renderLogin();
}

export function gcalRefresh() {
  _fetchEvents();
}

export function gcalNotifyClose() {
  var el = document.getElementById('gcal-notify');
  if (!el) return;
  el.classList.add('gcal-notify--out');
  setTimeout(function() {
    el.style.display = 'none';
    el.classList.remove('gcal-notify--out');
  }, 280);
}

// ── Fetch ──────────────────────────────────────────────────

async function _fetchEvents() {
  if (!_token || !_token.access_token) { _renderLogin(); return; }

  var w = document.getElementById('gcal-widget');
  if (!w) return;
  w.innerHTML = '<div class="gcal-loading">Ładowanie...</div>';

  var now   = new Date();
  var start = new Date(now.getFullYear(), now.getMonth(), now.getDate(),  0,  0,  0);
  var end   = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

  var url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
    + '?timeMin='       + encodeURIComponent(start.toISOString())
    + '&timeMax='       + encodeURIComponent(end.toISOString())
    + '&singleEvents=true&orderBy=startTime&maxResults=20';

  try {
    var resp = await fetch(url, {
      headers: { Authorization: 'Bearer ' + _token.access_token }
    });

    if (resp.status === 401) {
      _token = null;
      localStorage.removeItem(GCAL_TOKEN_KEY);
      _renderLogin();
      return;
    }
    if (!resp.ok) throw new Error('HTTP ' + resp.status);

    var data = await resp.json();
    _events  = (data.items || []).filter(function(ev) {
      return ev.start && ev.start.dateTime;
    });

    _renderEvents(_events);
    _checkNotifications();

    if (_refreshTimer) clearInterval(_refreshTimer);
    _refreshTimer = setInterval(_fetchEvents, 5 * 60 * 1000);

  } catch(e) {
    w.innerHTML = '<div class="gcal-error">Błąd: ' + _esc(e.message) + '</div>' + _footer();
  }
}

// ── Notification logic ──────────────────────────────────────

function _checkNotifications() {
  if (!_events.length) return;
  var nowMs = Date.now();
  _events.forEach(function(ev) {
    if (!ev.id) return;
    var startMs = new Date(ev.start.dateTime).getTime();
    var minsUntil = (startMs - nowMs) / 60000;
    // Show when 4–6 minutes away (catches one tick of the 60s timer)
    if (minsUntil >= 4 && minsUntil <= 6 && !_notifiedIds.has(ev.id)) {
      _notifiedIds.add(ev.id);
      _showNotification(ev);
    }
  });
}

function _getMeetLink(ev) {
  if (ev.hangoutLink) return ev.hangoutLink;
  if (ev.conferenceData && ev.conferenceData.entryPoints) {
    for (var i = 0; i < ev.conferenceData.entryPoints.length; i++) {
      if (ev.conferenceData.entryPoints[i].entryPointType === 'video') {
        return ev.conferenceData.entryPoints[i].uri;
      }
    }
  }
  return '';
}

function _showNotification(ev) {
  var el = document.getElementById('gcal-notify');
  if (!el) return;

  var start    = new Date(ev.start.dateTime);
  var end      = new Date(ev.end.dateTime);
  var startStr = start.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  var endStr   = end.toLocaleTimeString('pl-PL',   { hour: '2-digit', minute: '2-digit' });
  var meetLink = _getMeetLink(ev);

  // Description — strip HTML tags, trim whitespace
  var rawDesc = (ev.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  var desc    = rawDesc.length > 140 ? rawDesc.slice(0, 140) + '…' : rawDesc;

  var html = '';

  // Time + location
  html += '<div class="gcal-notify-meta">'
    + '<span class="gcal-notify-time">🕐 ' + _esc(startStr) + '–' + _esc(endStr) + '</span>';
  if (ev.location) {
    html += '<span class="gcal-notify-loc">📍 ' + _esc(ev.location) + '</span>';
  }
  html += '</div>';

  // Title
  html += '<div class="gcal-notify-title">' + _esc(ev.summary || '(bez tytułu)') + '</div>';

  // Description
  if (desc) {
    html += '<div class="gcal-notify-desc">' + _esc(desc) + '</div>';
  }

  // Actions
  if (meetLink) {
    html += '<a class="gcal-notify-meet" href="' + _esc(meetLink)
      + '" target="_blank" rel="noopener">▶ Dołącz do Meet</a>';
  }

  document.getElementById('gcal-notify-body').innerHTML = html;

  el.style.display = 'block';
  el.classList.remove('gcal-notify--out');

  // Auto-dismiss after 4 min (meeting starts in ~1 min at that point)
  setTimeout(function() { gcalNotifyClose(); }, 4 * 60 * 1000);
}

// ── Render ──────────────────────────────────────────────────

function _renderDate() {
  var el = document.getElementById('gcal-date');
  if (!el) return;
  var now    = new Date();
  var days   = ['Nd','Pn','Wt','Śr','Cz','Pt','Sb'];
  var months = ['sty','lut','mar','kwi','maj','cze','lip','sie','wrz','paź','lis','gru'];
  el.textContent = days[now.getDay()] + ' ' + now.getDate() + ' ' + months[now.getMonth()];
}

function _renderLogin() {
  var w = document.getElementById('gcal-widget');
  if (!w) return;
  w.innerHTML = '<button class="gcal-login-btn" onclick="gcalLogin()">Zaloguj przez Google</button>';
}

function _renderEvents(events) {
  var w = document.getElementById('gcal-widget');
  if (!w) return;

  if (!events.length) {
    w.innerHTML = '<div class="gcal-empty">Brak spotkań dziś 🎉</div>' + _footer();
    return;
  }

  var nowMs = Date.now();
  var html  = '';

  events.forEach(function(ev) {
    var start  = new Date(ev.start.dateTime);
    var end    = new Date(ev.end.dateTime);
    var isPast = end.getTime()   < nowMs;
    var isNow  = start.getTime() <= nowMs && end.getTime() > nowMs;
    var isSoon = !isPast && !isNow && (start.getTime() - nowMs) < 15 * 60 * 1000;

    var startStr = start.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    var endStr   = end.toLocaleTimeString('pl-PL',   { hour: '2-digit', minute: '2-digit' });
    var meetLink = _getMeetLink(ev);

    var cls = 'gcal-event';
    if (isPast) cls += ' gcal-past';
    if (isNow)  cls += ' gcal-now';
    if (isSoon) cls += ' gcal-soon';

    html += '<div class="' + cls + '">';
    html += '<div class="gcal-time">';
    if (isNow || isSoon) html += '<span class="gcal-dot' + (isSoon ? ' gcal-soon-dot' : '') + '"></span>';
    html += _esc(startStr) + '–' + _esc(endStr);
    html += '</div>';
    html += '<div class="gcal-title">' + _esc(ev.summary || '(bez tytułu)') + '</div>';
    if (meetLink) {
      html += '<a class="gcal-meet" href="' + _esc(meetLink) + '" target="_blank" rel="noopener">▶ Meet</a>';
    }
    html += '</div>';
  });

  html += _footer();
  w.innerHTML = html;
}

function _footer() {
  return '<div class="gcal-footer">'
    + '<button class="gcal-action-btn" onclick="gcalLogout()">Wyloguj</button>'
    + '<button class="gcal-action-btn" onclick="gcalRefresh()">↺ Odśwież</button>'
    + '</div>';
}

function _esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
