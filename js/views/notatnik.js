const NOTATNIK_TEMPLATE = `<b>Cel biznesowy:</b><br><br><br><b>Wpływ:</b><br>WCAG:&nbsp;<br>SEO:&nbsp;<br><br><br><b>Zakres prac:</b><br><ul><li>FE<ul><li>&nbsp;</li></ul></li><li>QA<ul><li>testy QA</li></ul></li></ul><b>Estymacja:</b><br>`;

export function initNotatnik() {
  const el = document.getElementById('notatnik-editor');
  if (!el) return;
  const saved = localStorage.getItem('qa_notatnik');
  el.innerHTML = saved !== null ? saved : NOTATNIK_TEMPLATE;
  el.addEventListener('input', function() {
    localStorage.setItem('qa_notatnik', el.innerHTML);
  });
}

export function notatnikBold() {
  document.execCommand('bold');
  document.getElementById('notatnik-editor')?.focus();
}

export function notatnikReset() {
  const el = document.getElementById('notatnik-editor');
  if (!el) return;
  el.innerHTML = NOTATNIK_TEMPLATE;
  localStorage.setItem('qa_notatnik', NOTATNIK_TEMPLATE);
}

export async function notatnikCopyAll() {
  const el = document.getElementById('notatnik-editor');
  if (!el) return;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([el.innerHTML], { type: 'text/html' }),
        'text/plain': new Blob([el.innerText], { type: 'text/plain' })
      })
    ]);
    // visual feedback
    const btn = [...document.querySelectorAll('.notatnik-btn')].find(b => b.textContent.includes('Kopiuj'));
    if (btn) { btn.textContent = 'Skopiowano!'; setTimeout(() => { btn.textContent = 'Kopiuj wszystko'; }, 1500); }
  } catch(e) {
    // fallback: select all + copy
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('copy');
    sel.removeAllRanges();
  }
}
