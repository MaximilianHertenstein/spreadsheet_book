// Prüft die Tabellen und typische Eingaben mit deutschem Zahlenformat: mdbook build && node tests/browser.mjs
import { readFile } from 'node:fs/promises';
import { testBook } from './firefox.mjs';

const ENTER = '\uE007';
const DELETE = '\uE017';

await testBook(async ({ open, press, inPage, until }) => {
  const cell = (row, column) => document.querySelectorAll('.ods-table .ht_master tbody tr')[row]?.querySelectorAll('td')[column]?.textContent;
  const loaded = () => until(/^true$/, () => [...document.querySelectorAll('.ods-table')].every((e) => e.querySelector('td')));
  const select = (row, column) => inPage((row, column) => {
    const td = document.querySelectorAll('.ods-table .ht_master tbody tr')[row].querySelectorAll('td')[column];
    for (const type of ['mousedown', 'mouseup']) td.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, buttons: 1 }));
  }, row, column);
  const enter = async (row, column, text) => {
    await select(0, 0); // sonst gilt der zweite Klick auf dieselbe Zelle als Doppelklick
    await select(row, column);
    await press(DELETE, ...text, ENTER);
  };

  // Alle Tabellen laden. Fehlerwerte stehen nur im Beispiel, in dem mit Texten gerechnet wird.
  const summary = await readFile(new URL('../src/SUMMARY.md', import.meta.url), 'utf8');
  for (const [, page] of summary.matchAll(/\((?:\.\/)?([^)]+)\.md\)/g)) {
    await open(`${page}.html`);
    await loaded();
    await until(/^$/, () => [...document.querySelectorAll('.ods-table:not([data-file$="datentypen_texte.ods"]) td')].map((e) => e.textContent).filter((text) => text.startsWith('#')).join());
  }

  await open('quiz_grundlagen.html');
  await loaded();
  for (const [formula, expected] of [
    ['1.000', /^1000$/],
    ['-1.234.567', /^-1234567$/],
    ['1.000,5', /^1000,5$/],
    ['0.125', /^0,125$/],
    ['=A2*1,5', /^3$/],
    ['=RUNDEN(2,345;1)', /^2,3$/],
    ['=WENN(A2>1;1,5;2)', /^1,5$/],
    ['=SUMME(A2:B4)', /^27$/],
    ['=HEUTE()', /^\d+\.\d+\.\d{4}$/],
  ]) {
    await enter(1, 2, formula);
    await until(expected, cell, 1, 2);
  }
  await enter(2, 2, 'FALSCH');
  await enter(1, 2, '=NICHT(C3)');
  await until(/^WAHR$/, cell, 1, 2);

  await open('quiz_datentypen.html');
  await loaded();
  await enter(1, 2, '=B2');
  await until(/^14\.5\.2009$/, cell, 1, 2);
  await enter(1, 2, '=B3-B2');
  await until(/^\d+$/, cell, 1, 2);
});
