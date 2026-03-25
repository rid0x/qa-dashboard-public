import { cfg } from '../config.js';

// ── Style prompt – calibrated from real posts ──
const AUTHOR_STYLE = `Jesteś QA Tester / Accessibility Tester w agencji e-commerce. Piszesz po polsku.

TWÓJ STYL — ucz się z tych przykładów:

Przykład 1:
"Niewidzialny filtr, który zabija sprzedaż
Czasem klient nie rezygnuje z zakupu, bo czegoś nie znalazł.
Rezygnuje, bo… filtr nie pozwolił mu nic znaleźć.
W jednym z audytów testowałem sklep, w którym filtr kategorii wyglądał świetnie — UX premium, czysty design, wszystko eleganckie.
Problem?
Dropdown działał tylko na klik myszką.
Klawiatura nawet go nie widziała.
Efekt jest prosty: użytkownik, który nie może skorzystać z filtra → dostaje „0 wyników" → wychodzi.
Nie dlatego, że nie ma produktów.
Dlatego, że sklep mu ich nie pokazuje.
Jeden niedostępny filtr może zabić całą konwersję.
Zrób prosty test:
Nawiguj po filtrach klawiaturą. Jeśli stoisz w miejscu — użytkownik też."

Przykład 2:
"Baner, którego nikt nie słyszy
Kampania za kilkanaście tysięcy. Piękna grafika, dopieszczone hasło, top placement na stronie głównej.
Wszystko dopięte.
Poza jednym: screen reader nie widzi banera.
Zero altu, zero nagłówka, zero treści.
Dla części użytkowników baner… nie istnieje.
Jeden alt tekst nie zmieni świata, ale może sprawić, że kampania naprawdę trafi do tych, do których miała trafić.
Chcesz, żeby promocja była widoczna?
Zadbaj o to, żeby była słyszalna."

Przykład 3:
"Fokus, który znika, zanim znajdziesz przycisk
Design ładny, ciemny, minimalistyczny.
Focus — super subtelny, ledwo widoczny, „żeby nie psuł estetyki".
Problem w tym, że użytkownik nie widzi, gdzie jest.
W jednym ze sklepów focus był tak delikatny, że na monitorze z nieco gorszym kontrastem… znikał całkowicie.
Fokus nie jest dekoracją.
To jedyne „oko" użytkownika klawiatury.
Jeśli nie wiesz, gdzie jesteś — nie kupujesz."

ZASADY STYLU:
- Krótkie zdania z wyczuciem na rytm. Przerwy i pauzy za pomocą nowych linii
- Używasz wielokropka (…) dla dramatycznego efektu
- NIE używasz długich myślników (—). Możesz użyć dywizu (-) w listach lub krótkiego myślnika
- Struktura: hook (tytuł/1-2 zdania) → przykład z audytu → dramatyczne "Problem?" / "Efekt?" / "Wynik?" → lekcja → opcjonalny prosty test
- Emoji używasz bardzo sporadycznie i tylko gdy naprawdę wzmacniają przekaz
- Nie piszesz "Daj znać w komentarzach", nie używasz korporacyjnego bełkotu
- Końcówka: krótka puenta lub prosty test/działanie dla czytelnika
- Tematy: dostępność (WCAG), e-commerce, Magento 2, audyty UX, testowanie, konwersja
- Ton: doświadczony tester, który widział to wiele razy i mówi wprost`;


const IDEAS_PROMPT = `${AUTHOR_STYLE}

Wygeneruj 6 konkretnych pomysłów na post LinkedIn.
{{TOPIC_HINT}}
Każdy pomysł to 1 zdanie opisujące temat posta (nie sam post, tylko pomysł).
Odpowiedz TYLKO w JSON: {"ideas": ["pomysł 1", "pomysł 2", ...]}`;

const POST_PROMPT = `${AUTHOR_STYLE}

Napisz post LinkedIn na podstawie tematu: "{{IDEA}}"

Napisz gotowy post. Bez żadnych komentarzy przed postem ani po. Tylko treść posta.`;

var _selectedIdea = null;

export async function liGenIdeas() {
  var topicInput = (document.getElementById('li-topic-input').value || '').trim();
  var errEl = document.getElementById('li-error');
  errEl.style.display = 'none';

  if (!cfg.anthropic_key) {
    errEl.textContent = 'Brak klucza Anthropic API.';
    errEl.style.display = 'block';
    return;
  }

  var btn = document.getElementById('li-ideas-btn');
  var ideasWrap = document.getElementById('li-ideas-wrap');
  btn.disabled = true;
  btn.textContent = '⟳ Generuję...';
  ideasWrap.style.display = 'none';

  var topicHint = topicInput
    ? 'Użytkownik chce napisać o: "' + topicInput + '". Wygeneruj pomysły rozwijające ten temat.'
    : 'Zaproponuj różnorodne tematy z jego dziedziny.';

  var prompt = IDEAS_PROMPT.replace('{{TOPIC_HINT}}', topicHint);

  try {
    var res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.anthropic_key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 600,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!res.ok) { var err = await res.json(); throw new Error(err.error?.message || 'HTTP ' + res.status); }
    var data = await res.json();
    var raw = data.content[0].text.trim();
    var clean = raw.replace(/```json|```/g, '').trim();
    if (!clean.startsWith('{')) { var m = clean.match(/\{[\s\S]*\}/); if (m) clean = m[0]; }
    var parsed = JSON.parse(clean);
    _renderIdeas(parsed.ideas || []);

  } catch(e) {
    errEl.textContent = 'Błąd: ' + e.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Wygeneruj pomysły';
  }
}

function _renderIdeas(ideas) {
  var container = document.getElementById('li-ideas-list');
  container.innerHTML = '';
  ideas.forEach(function(idea, i) {
    var card = document.createElement('div');
    card.className = 'li-idea-card';
    card.textContent = idea;
    card.onclick = function() {
      document.querySelectorAll('.li-idea-card').forEach(function(c) { c.classList.remove('selected'); });
      card.classList.add('selected');
      _selectedIdea = idea;
      var selectedEl = document.getElementById('li-selected-idea');
      selectedEl.textContent = idea;
      document.getElementById('li-post-section').style.display = 'block';
      document.getElementById('li-post-output-wrap').style.display = 'none';
      document.getElementById('li-post-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    container.appendChild(card);
  });
  document.getElementById('li-ideas-wrap').style.display = 'block';
}

export async function liGenPost() {
  var errEl = document.getElementById('li-error');
  errEl.style.display = 'none';

  var idea = _selectedIdea;
  if (!idea) { errEl.textContent = 'Wybierz najpierw pomysł.'; errEl.style.display = 'block'; return; }
  if (!cfg.anthropic_key) { errEl.textContent = 'Brak klucza Anthropic API.'; errEl.style.display = 'block'; return; }

  var btn = document.getElementById('li-post-btn');
  var outputWrap = document.getElementById('li-post-output-wrap');
  btn.disabled = true;
  btn.textContent = '⟳ Piszę post...';
  outputWrap.style.display = 'none';

  var prompt = POST_PROMPT.replace('{{IDEA}}', idea);

  try {
    var res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.anthropic_key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 800,
        messages: [{ role: 'user', content: prompt }]
      })
    });

    if (!res.ok) { var err = await res.json(); throw new Error(err.error?.message || 'HTTP ' + res.status); }
    var data = await res.json();
    var post = (data.content[0].text || '').trim();
    document.getElementById('li-post-output').textContent = post;
    outputWrap.style.display = 'block';
    outputWrap.scrollIntoView({ behavior: 'smooth', block: 'start' });

  } catch(e) {
    errEl.textContent = 'Błąd: ' + e.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Napisz post';
  }
}

export function liCopyPost() {
  var output = document.getElementById('li-post-output');
  if (!output || !output.textContent) return;
  navigator.clipboard.writeText(output.textContent).then(function() {
    var btn = document.getElementById('li-copy-btn');
    if (btn) { btn.textContent = '✓ Skopiowano!'; setTimeout(function() { btn.textContent = '⧉ Kopiuj'; }, 1500); }
  });
}

export function liRegenPost() {
  document.getElementById('li-post-output-wrap').style.display = 'none';
  liGenPost();
}

