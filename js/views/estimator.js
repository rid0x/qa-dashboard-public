import { toast } from '../utils.js';

var _resultHTMLPL = '', _resultPlainPL = '', _resultHTMLEN = '', _resultPlainEN = '';

function parseTriple(input) {
  return input.split('/').map(function(v) { return parseFloat(v.trim()); });
}

function formatTriple(values) {
  return values.map(function(v) { return Number(v.toFixed(2)).toString(); }).join('/');
}

function getResultHTMLandPlain(lacznie, analiza, komunikacja, be, fe, qa, devops, lang) {
  var html = '', plain = '';
  var isPL = lang === 'pl';
  var L = isPL
    ? { total: 'Łącznie', analiza: 'Analiza', kom: 'Komunikacja', be: 'BE', fe: 'FE', qa: 'QA', devops: 'DevOps' }
    : { total: 'Total',   analiza: 'Analysis', kom: 'Communication', be: 'BE', fe: 'FE', qa: 'QA', devops: 'DevOps' };

  html  += '<div>' + L.total   + ': ' + formatTriple(lacznie)  + ' WH</div>';
  plain += L.total   + ': ' + formatTriple(lacznie)  + ' WH\n\n';

  html  += '<div>' + L.analiza + ': ' + formatTriple(analiza)  + ' WH';
  plain += L.analiza + ': ' + formatTriple(analiza)  + ' WH';

  if (komunikacja) { html += '<br>' + L.kom     + ': ' + formatTriple(komunikacja) + ' WH'; plain += '\n' + L.kom     + ': ' + formatTriple(komunikacja) + ' WH'; }
  if (be)          { html += '<br>' + L.be      + ': ' + formatTriple(be)          + ' WH'; plain += '\n' + L.be      + ': ' + formatTriple(be)          + ' WH'; }
  if (fe)          { html += '<br>' + L.fe      + ': ' + formatTriple(fe)          + ' WH'; plain += '\n' + L.fe      + ': ' + formatTriple(fe)          + ' WH'; }
  if (qa)          { html += '<br>' + L.qa      + ': ' + formatTriple(qa)          + ' WH'; plain += '\n' + L.qa      + ': ' + formatTriple(qa)          + ' WH'; }
  if (devops)      { html += '<br>' + L.devops  + ': ' + formatTriple(devops)      + ' WH'; plain += '\n' + L.devops  + ': ' + formatTriple(devops)      + ' WH'; }
  html += '</div>';

  return { html: html, plain: plain };
}

function renderResultCard(lacznie, analiza, komunikacja, be, fe, qa, devops, lang) {
  var isPL = lang === 'pl';
  var L = isPL
    ? { total: 'Łącznie', analiza: 'Analiza', kom: 'Komunikacja', title: 'Estymacja (PL)', copyLabel: '⧉ Kopiuj PL' }
    : { total: 'Total',   analiza: 'Analysis', kom: 'Communication', title: 'Estimation (EN)', copyLabel: '⧉ Copy EN' };

  function row(label, values, isTot) {
    return '<div class="est-result-row' + (isTot ? ' est-total' : '') + '">'
      + '<span>' + label + '</span>'
      + '<span class="est-result-val' + (isTot ? ' est-total-val' : '') + '">' + formatTriple(values) + ' WH</span>'
      + '</div>';
  }

  var rows = row(L.total, lacznie, true);
  rows += row(L.analiza, analiza);
  if (komunikacja) rows += row(L.kom, komunikacja);
  if (be)          rows += row('BE', be);
  if (fe)          rows += row('FE', fe);
  if (qa)          rows += row('QA', qa);
  if (devops)      rows += row('DevOps', devops);

  return '<div class="est-result-card">'
    + '<div class="est-result-header">'
    + '<span class="est-result-title">' + L.title + '</span>'
    + '<button class="btn-secondary" style="font-size:10px;padding:3px 10px" onclick="copyResult(\'' + lang + '\')">' + L.copyLabel + '</button>'
    + '</div>'
    + rows
    + '</div>';
}

export function oblicz() {
  var beInput     = document.getElementById('est-be').value.trim();
  var qaInput     = document.getElementById('est-qa').value.trim();
  var feInput     = document.getElementById('est-fe').value.trim();
  var analizaInput = document.getElementById('est-analiza').value.trim();
  var devopsInput = document.getElementById('est-devops').value.trim();
  var errEl       = document.getElementById('est-error');

  if (!analizaInput || isNaN(parseFloat(analizaInput))) {
    if (errEl) { errEl.textContent = 'Wpisz poprawną wartość w polu Analiza!'; errEl.style.display = 'block'; }
    return;
  }
  if (errEl) errEl.style.display = 'none';

  var be     = beInput     ? parseTriple(beInput)     : null;
  var qa     = qaInput     ? parseTriple(qaInput)     : null;
  var fe     = feInput     ? parseTriple(feInput)     : null;
  var devops = devopsInput ? parseTriple(devopsInput) : null;

  var av = parseFloat(analizaInput);
  var analiza = [av, av, av];

  var komunikacja = null;
  if (be || fe || qa || devops) {
    komunikacja = [0, 1, 2].map(function(i) {
      return 0.1 * ((qa ? qa[i] : 0) + (fe ? fe[i] : 0) + (be ? be[i] : 0) + (devops ? devops[i] : 0));
    });
  }

  var lacznie = [0, 1, 2].map(function(i) {
    return analiza[i]
      + (komunikacja ? komunikacja[i] : 0)
      + (qa     ? qa[i]     : 0)
      + (fe     ? fe[i]     : 0)
      + (be     ? be[i]     : 0)
      + (devops ? devops[i] : 0);
  });

  var out = document.getElementById('est-output');
  out.innerHTML = renderResultCard(lacznie, analiza, komunikacja, be, fe, qa, devops, 'pl')
               + renderResultCard(lacznie, analiza, komunikacja, be, fe, qa, devops, 'en');
  out.style.display = 'flex';

  var rPL = getResultHTMLandPlain(lacznie, analiza, komunikacja, be, fe, qa, devops, 'pl');
  _resultHTMLPL = rPL.html; _resultPlainPL = rPL.plain;
  var rEN = getResultHTMLandPlain(lacznie, analiza, komunikacja, be, fe, qa, devops, 'en');
  _resultHTMLEN = rEN.html; _resultPlainEN = rEN.plain;
}

export function toggleEstimatorWidget() {
  var panel = document.getElementById('est-widget-panel');
  if (!panel) return;
  panel.classList.toggle('open');
}

export function obliczWidget() {
  var beInput     = (document.getElementById('fest-be') || {}).value || '';
  var qaInput     = (document.getElementById('fest-qa') || {}).value || '';
  var feInput     = (document.getElementById('fest-fe') || {}).value || '';
  var analizaInput = (document.getElementById('fest-analiza') || {}).value || '';
  var devopsInput = (document.getElementById('fest-devops') || {}).value || '';
  var errEl       = document.getElementById('fest-error');

  if (!analizaInput || isNaN(parseFloat(analizaInput))) {
    if (errEl) { errEl.textContent = 'Wpisz wartość w polu Analiza!'; errEl.style.display = 'block'; }
    return;
  }
  if (errEl) errEl.style.display = 'none';

  var be     = beInput     ? parseTriple(beInput)     : null;
  var qa     = qaInput     ? parseTriple(qaInput)     : null;
  var fe     = feInput     ? parseTriple(feInput)     : null;
  var devops = devopsInput ? parseTriple(devopsInput) : null;
  var av = parseFloat(analizaInput);
  var analiza = [av, av, av];

  var komunikacja = null;
  if (be || fe || qa || devops) {
    komunikacja = [0, 1, 2].map(function(i) {
      return 0.1 * ((qa ? qa[i] : 0) + (fe ? fe[i] : 0) + (be ? be[i] : 0) + (devops ? devops[i] : 0));
    });
  }
  var lacznie = [0, 1, 2].map(function(i) {
    return analiza[i]
      + (komunikacja ? komunikacja[i] : 0)
      + (qa ? qa[i] : 0) + (fe ? fe[i] : 0) + (be ? be[i] : 0) + (devops ? devops[i] : 0);
  });

  var out = document.getElementById('fest-output');
  out.innerHTML = renderResultCard(lacznie, analiza, komunikacja, be, fe, qa, devops, 'pl')
               + renderResultCard(lacznie, analiza, komunikacja, be, fe, qa, devops, 'en');
  out.style.display = 'block';

  var rPL = getResultHTMLandPlain(lacznie, analiza, komunikacja, be, fe, qa, devops, 'pl');
  _resultHTMLPL = rPL.html; _resultPlainPL = rPL.plain;
  var rEN = getResultHTMLandPlain(lacznie, analiza, komunikacja, be, fe, qa, devops, 'en');
  _resultHTMLEN = rEN.html; _resultPlainEN = rEN.plain;
}

export async function copyResult(lang) {
  var html  = lang === 'pl' ? _resultHTMLPL  : _resultHTMLEN;
  var plain = lang === 'pl' ? _resultPlainPL : _resultPlainEN;
  if (!plain) return;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html':  new Blob([html],  { type: 'text/html'  })
      })
    ]);
  } catch(e) {
    await navigator.clipboard.writeText(plain);
  }
  toast(lang === 'pl' ? 'Skopiowano!' : 'Copied!', 'success');
}
