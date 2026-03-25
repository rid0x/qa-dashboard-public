import { cfg } from '../config.js';

const KOREKTOR_SYSTEM = `Jesteś doświadczonym testerem QA w agencji e-commerce (Magento 2, Teamwork, Qase). Przepisujesz tekst tak, aby brzmiał profesjonalnie, precyzyjnie i naturalnie w kontekście IT/testowania.

Zasady:
- Zachowaj sens i treść — nie dodawaj ani nie usuwaj informacji
- Popraw język, gramatykę, styl — pisz jak specjalista IT
- Używaj terminologii branżowej tam gdzie stosowne
- Pisz zwięźle i konkretnie
- Odpowiedz TYLKO przepisanym tekstem, bez komentarzy, nagłówków ani cudzysłowów`;

export async function korektorGenerate() {
  var input = (document.getElementById('korektor-input').value || '').trim();
  var errEl = document.getElementById('korektor-error');
  errEl.style.display = 'none';

  if (!cfg.anthropic_key) {
    errEl.textContent = '⚠ Brak klucza Anthropic API — skonfiguruj go w Ustawieniach.';
    errEl.style.display = 'block';
    return;
  }
  if (!input) {
    errEl.textContent = '⚠ Wklej tekst do poprawienia.';
    errEl.style.display = 'block';
    return;
  }

  var btn = document.getElementById('korektor-btn');
  var loadEl = document.getElementById('korektor-loading');
  var resultWrap = document.getElementById('korektor-result-wrap');
  btn.disabled = true;
  btn.textContent = '⟳ Poprawianie...';
  if (loadEl) loadEl.style.display = 'flex';
  if (resultWrap) resultWrap.style.display = 'none';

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
        max_tokens: 1024,
        system: KOREKTOR_SYSTEM,
        messages: [{ role: 'user', content: input }]
      })
    });

    if (!res.ok) {
      var err = await res.json();
      throw new Error(err.error?.message || 'HTTP ' + res.status);
    }

    var data = await res.json();
    var result = (data.content[0].text || '').trim();

    document.getElementById('korektor-output').textContent = result;
    if (resultWrap) resultWrap.style.display = 'block';
    resultWrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  } catch(e) {
    errEl.textContent = '⚠ ' + e.message;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ Popraw tekst';
    if (loadEl) loadEl.style.display = 'none';
  }
}

export function korektorCopy() {
  var output = document.getElementById('korektor-output');
  if (!output || !output.textContent) return;
  navigator.clipboard.writeText(output.textContent).then(function() {
    var btn = document.getElementById('korektor-copy-btn');
    if (btn) { btn.textContent = '✓ Skopiowano!'; setTimeout(function() { btn.textContent = '⧉ Kopiuj'; }, 1500); }
  });
}

export function korektorClear() {
  document.getElementById('korektor-input').value = '';
  var resultWrap = document.getElementById('korektor-result-wrap');
  if (resultWrap) resultWrap.style.display = 'none';
  document.getElementById('korektor-error').style.display = 'none';
  document.getElementById('korektor-input').focus();
}
