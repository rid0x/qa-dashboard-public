import { cfg } from '../config.js';
import { toast } from '../utils.js';

var _brState = {
  env:     new Set(['DEV']),
  lang:    new Set(['PL']),
  desktop: new Set(['Chrome 145']),
  mobile:  new Set(['Chrome 145']),
  screenshot: null,
  screenshotType: null
};

var _brRaw = '';

var BR_SYSTEM_PROMPT = `Jesteś QA Engineer. Piszesz raporty błędów w konkretnym stylu i szablonie.

Zasady:
- Pisz konkretnie, bez zbędnego lania wody.
- Nie stosuj pogrubień w tekście — pogrubione mają zostać tylko nagłówki (w formacie **Nagłówek:**).
- Trzymaj się struktury szablonu (zachowaj dwukropki, spacje, wcięcia itp.), nie dodawaj swoich sekcji.
- Sekcję Przeglądarki wypełnij TYLKO tymi liniami, które zostały podane w danych wejściowych. Jeśli podano tylko "Desktop browser", wpisz tylko linię Desktop. Jeśli podano tylko "Mobile browser", wpisz tylko linię Mobile. Nie dodawaj żadnych linii których nie ma w danych wejściowych, nie używaj placeholderów.
- Oczekiwane zachowanie pisz TYLKO w czasie teraźniejszym, strona bierna. Nie używaj zwrotów "powinien", "powinna", "powinno". Przykład poprawny: "Użytkownik jest przenoszony do widoku opisu."
- Nie zadawaj pytań. Generuj tylko raport.
- Jeśli język raportu to EN, pisz cały raport po angielsku (nagłówki też). Jeśli PL, pisz po polsku.
- Zachowaj dokładnie poniższy szablon — nie niszcz struktury, spacji i wcięć.

Szablon do wypełnienia:

**Opis:**

[Opis błędu — co się dzieje, co jest nie tak]


**Środowisko:**

[ŚRODOWISKO]


**Przeglądarki:**

Desktop: [DESKTOP_BROWSER]

Mobile: [MOBILE_BROWSER]


**Kroki do odtworzenia:**

1. [krok]
2. [krok]
3. [krok]


**Oczekiwane zachowanie:**

[Oczekiwane zachowanie — czas teraźniejszy, strona bierna, bez "powinien"]


**Załączniki:**`;

export function brTogglePill(el, group) {
  var val = el.dataset.val;
  var single = group === 'env' || group === 'lang';
  var set = _brState[group];
  if (single) {
    set.clear();
    set.add(val);
    el.closest('.pills').querySelectorAll('.pill').forEach(function(p) { p.classList.remove('active'); });
    el.classList.add('active');
  } else {
    if (set.has(val)) { set.delete(val); el.classList.remove('active'); }
    else              { set.add(val);    el.classList.add('active');    }
  }
}

export function brDropzoneClick() {
  document.getElementById('br-file-input').click();
}

export function brDragOver(event) {
  event.preventDefault();
  document.getElementById('br-dropzone').classList.add('drag');
}

export function brDragLeave() {
  document.getElementById('br-dropzone').classList.remove('drag');
}

export function brDrop(event) {
  event.preventDefault();
  document.getElementById('br-dropzone').classList.remove('drag');
  var f = event.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) _brSetFile(f);
}

export function brFileChange(input) {
  if (input.files[0]) _brSetFile(input.files[0]);
}

function _brSetFile(f) {
  _brState.screenshot = f;
  _brState.screenshotType = f.type;
  document.getElementById('br-dropzone').classList.add('has-file');
  document.getElementById('br-dropzone').classList.remove('drag');
  document.getElementById('br-dropzone-text').textContent = f.name;
  document.getElementById('br-file-clear').style.display = 'block';
}

export function brClearFile() {
  _brState.screenshot = null;
  _brState.screenshotType = null;
  document.getElementById('br-dropzone').classList.remove('has-file');
  document.getElementById('br-dropzone-text').textContent = 'Przeciągnij screenshot lub kliknij';
  document.getElementById('br-file-clear').style.display = 'none';
  document.getElementById('br-file-input').value = '';
}

function _brToBase64(file) {
  return new Promise(function(res, rej) {
    var r = new FileReader();
    r.onload = function() { res(r.result.split(',')[1]); };
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function _brShowError(msg) {
  var box = document.getElementById('br-error');
  box.textContent = '⚠ ' + msg;
  box.style.display = 'block';
}

function _brSetUIState(s) {
  document.getElementById('br-output-placeholder').style.display = s === 'idle'    ? 'block' : 'none';
  document.getElementById('br-loader').style.display             = s === 'loading' ? 'block' : 'none';
  document.getElementById('br-title-wrap').style.display         = s === 'done'    ? 'block' : 'none';
  document.getElementById('br-report-card').style.display        = s === 'done'    ? 'block' : 'none';
  document.getElementById('br-btn-reset').style.display          = s === 'done'    ? 'block' : 'none';
  if (s !== 'done') document.getElementById('br-title-input').value = '';
  document.getElementById('br-generate-btn').disabled = s === 'loading';
}

export async function brSuggestTitle() {
  var apiKey = cfg.anthropic_key;
  if (!apiKey || !_brRaw) return;
  var btn = document.getElementById('br-suggest-btn');
  var input = document.getElementById('br-title-input');
  btn.textContent = '⟳';
  btn.disabled = true;
  try {
    var response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 60,
        messages: [{ role: 'user', content: 'Na podstawie poniższego raportu błędu QA, zasugeruj JEDEN krótki tytuł taska.\n\nFormat: "Obszar - Opis błędu"\n- Obszar to kategoria/miejsce w aplikacji (np. "Karta produktu", "Strona główna", "Koszyk", "Checkout")\n- Pierwsze słowo po myślniku zaczyna się WIELKĄ literą\n- Maksymalnie 10 słów łącznie\n- Odpowiedz TYLKO tytułem, bez cudzysłowów, bez dodatkowego tekstu\n\nRaport:\n' + _brRaw }]
      })
    });
    var data = await response.json();
    if (!response.ok) throw new Error(data.error && data.error.message || 'API error');
    var title = (data.content[0] && data.content[0].text || '').trim().replace(/^["']|["']$/g, '');
    if (title) input.value = title;
  } catch(e) {
    toast('Błąd sugestii: ' + e.message, 'error');
  } finally {
    btn.textContent = '✨';
    btn.disabled = false;
  }
}

export async function brGenerate() {
  var apiKey = cfg.anthropic_key;
  var description = (document.getElementById('br-description').value || '').trim();
  var logs = (document.getElementById('br-logs').value || '').trim();
  var errorEl = document.getElementById('br-error');
  errorEl.style.display = 'none';

  if (!apiKey) { _brShowError('Brak klucza Anthropic API — skonfiguruj go w Ustawieniach.'); return; }
  if (!description && !_brState.screenshot) { _brShowError('Podaj opis błędu lub wrzuć screenshot.'); return; }

  _brSetUIState('loading');

  try {
    var desktopStr = [..._brState.desktop].join(', ');
    var mobileStr  = [..._brState.mobile].join(', ');
    var envStr     = [..._brState.env][0]  || 'DEV';
    var langStr    = [..._brState.lang][0] || 'PL';

    var userContent = [];

    if (_brState.screenshot) {
      var base64 = await _brToBase64(_brState.screenshot);
      userContent.push({ type: 'image', source: { type: 'base64', media_type: _brState.screenshotType, data: base64 } });
    }

    var userText = '';
    if (description) userText += 'Opis błędu:\n' + description + '\n\n';
    if (logs)        userText += 'Logi/konsola:\n' + logs + '\n\n';
    var desktopLine  = desktopStr ? 'Desktop browser: ' + desktopStr : '';
    var mobileLine   = mobileStr  ? 'Mobile browser: '  + mobileStr  : '';
    var browserLines = [desktopLine, mobileLine].filter(Boolean).join('\n');
    userText += 'Język raportu: ' + langStr + '\nŚrodowisko: ' + envStr + '\n' + browserLines;
    userContent.push({ type: 'text', text: userText });

    var response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 1000,
        system: BR_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userContent }]
      })
    });

    var data;
    try { data = await response.json(); } catch(ex) { throw new Error('HTTP ' + response.status + ' — odpowiedź nie jest JSON'); }
    if (!response.ok) throw new Error('API ' + response.status + ': ' + (data.error && data.error.message || JSON.stringify(data)));

    var text = (data.content || []).map(function(b) { return b.text || ''; }).filter(Boolean).join('');
    if (!text) throw new Error('Pusta odpowiedź — spróbuj ponownie');

    _brRenderReport(text);
    _brSetUIState('done');

  } catch(e) {
    _brSetUIState('idle');
    _brShowError('Błąd: ' + e.message);
  }
}

function _brRenderReport(text) {
  var body = document.getElementById('br-report-body');
  body.innerHTML = '';
  text.split('\n').forEach(function(line) {
    var span = document.createElement('span');
    var isBold = /^\*\*.*\*\*/.test(line.trim());
    var cleaned = line.replace(/\*\*/g, '');
    if (isBold) {
      span.className = 'br-line-header';
      span.textContent = cleaned;
    } else if (cleaned.trim() === '') {
      span.innerHTML = '&nbsp;\n';
    } else {
      span.textContent = cleaned + '\n';
    }
    body.appendChild(span);
  });
  _brRaw = text.replace(/\*\*/g, '');
}

export function brCopyReport() {
  if (!_brRaw) return;
  navigator.clipboard.writeText(_brRaw).then(function() { toast('Skopiowano!', 'success'); });
}

export function brReset() {
  document.getElementById('br-description').value = '';
  document.getElementById('br-logs').value = '';
  brClearFile();
  _brSetUIState('idle');
}

// ── Paste screenshot (Ctrl+V) ──
document.addEventListener('paste', function(e) {
  if (!document.getElementById('view-bugreport').classList.contains('active')) return;
  var items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (var i = 0; i < items.length; i++) {
    if (items[i].type.indexOf('image') !== -1) {
      var file = items[i].getAsFile();
      if (file) { _brSetFile(file); break; }
    }
  }
});
