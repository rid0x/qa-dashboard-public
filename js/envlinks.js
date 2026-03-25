/**
 * SZYBKIE DOSTĘPY DO ŚRODOWISK
 * ─────────────────────────────────────────────────────────────────────────────
 * Klucz: dokładna nazwa projektu z Teamwork (pole "name", np. '4szpaki.pl')
 * Wartość: tablica obiektów { label, url }
 *
 * Dozwolone label'e (kolory dobierane automatycznie):
 *   Zielony  → PROD, PROD PA, i wszystko co nie zawiera DEV/PREPROD/B2B
 *   Bursztyn → DEV, DEV PA, PREPROD, PREPROD PA
 *   Fiolet   → B2B PROD, B2B PROD PA, B2B DEV, B2B DEV PA
 *
 * Przykładowy projekt z pełnym zestawem:
 *
 *   'przykład.pl': [
 *     { label: 'PROD',        url: 'https://przykład.pl' },
 *     { label: 'PROD PA',     url: 'https://przykład.pl/admin' },
 *     { label: 'DEV',         url: 'https://dev.przykład.pl' },
 *     { label: 'DEV PA',      url: 'https://dev.przykład.pl/admin' },
 *     { label: 'PREPROD',     url: 'https://preprod.przykład.pl' },
 *     { label: 'PREPROD PA',  url: 'https://preprod.przykład.pl/admin' },
 *     { label: 'B2B PROD',    url: 'https://b2b.przykład.pl' },
 *     { label: 'B2B PROD PA', url: 'https://b2b.przykład.pl/admin' },
 *     { label: 'B2B DEV',     url: 'https://b2b-dev.przykład.pl' },
 *     { label: 'B2B DEV PA',  url: 'https://b2b-dev.przykład.pl/admin' },
 *   ],
 *
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const ENV_LINKS = {

  // Example:
  // 'my-shop.example.com': [
  //   { label: 'PROD',    url: 'https://my-shop.example.com' },
  //   { label: 'DEV',     url: 'https://dev.my-shop.example.com' },
  // ],

};
