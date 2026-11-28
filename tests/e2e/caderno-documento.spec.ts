// ADENDO 07: caderno como documento (página A4, quebras, estilo do documento). Critérios G-01 a G-05.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { CALC, dev, resultTexts, start } from './helpers';

const FILE = 'C:/Users/voce/Documents/a4.prsm';
const head = (extra: string) => `---\ntipo: caderno\ntitulo: Teste A4\nbibliotecas: []\n${extra}versao_formato: 1\n---\n\n# Teste A4\n\n`;
const A4 = 'pagina: {formato: A4, margens: [3, 2, 2, 3]}\nestilo: {fonte: Arial, tamanho: 12}\n';
const PAR = 'Este é um parágrafo de teste do caderno em A4, com texto suficiente para ocupar algumas linhas na página e mostrar o espaçamento. ';
/** Caderno longo: 12 parágrafos, um bloco de cálculo e mais 6 parágrafos (passa de duas páginas). */
const LONG = Array.from({ length: 12 }, (_, i) => `Parágrafo ${i + 1}. ${PAR.repeat(2)}`).join('\n\n') + '\n\n```calc {#c1}\nL := 25 m\nI := 12 A\nL*I = ?\n```\n\n' + Array.from({ length: 6 }, (_, i) => `Depois do cálculo ${i + 1}. ${PAR}`).join('\n\n') + '\n';

async function openA4(page: Page, extra = A4, body = LONG) {
  await start(page);
  await dev(page).write(FILE, head(extra) + body);
  await dev(page).open(FILE);
  await expect(page.locator('[data-pagina="caderno"]')).toBeVisible();
}
const art = (page: Page) => page.locator('[data-pagina="caderno"]');
const ribbon = (page: Page, tab: string) => page.getByRole('tablist', { name: 'Guias da faixa de opções' }).getByRole('tab', { name: tab }).click();

test('[G-01] caderno novo nasce em A4, Arial 12: cabeçalho com pagina e estilo, uma folha A4 na tela', async ({ page }) => {
  await start(page);
  await dev(page).newDoc('caderno');
  const text = await dev(page).text();
  expect(text).toContain('pagina: {formato: A4, margens: [1.2, 1.4, 1.2, 1.4]}\nestilo: {fonte: Arial, tamanho: 12}\nversao_formato: 1\n');
  await expect(art(page)).toHaveAttribute('data-formato', 'A4');
  await expect(page.locator('[data-folha]')).toHaveCount(1);
  expect(await page.locator('[data-folha="1"]').evaluate((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)])).toEqual([794, 1123]);
  const p = await art(page).evaluate((e) => getComputedStyle(e).getPropertyValue('--doc-tamanho').trim());
  expect(p).toBe('16px'); // 12 pt
});

test('[G-02] Exibir → Página A4 alterna A4 e contínuo e grava só a linha pagina; o resto do arquivo fica igual', async ({ page }) => {
  await openA4(page);
  const before = await dev(page).text();
  await ribbon(page, 'Exibir');
  await page.getByRole('button', { name: 'Página A4', exact: true }).click();
  await expect(art(page)).toHaveAttribute('data-formato', 'continuo');
  await expect(page.locator('[data-folha]')).toHaveCount(0);
  expect(await dev(page).text()).toBe(before.replace('pagina: {formato: A4, margens: [3, 2, 2, 3]}', 'pagina: {formato: continuo, margens: [3, 2, 2, 3]}')); // margens ABNT do arquivo ficam guardadas
  expect(await page.locator('[data-quebra]').count()).toBe(0); // no contínuo não sobra espaço de quebra
  await page.getByRole('button', { name: 'Página A4', exact: true }).click();
  await expect(art(page)).toHaveAttribute('data-formato', 'A4');
  await expect.poll(() => dev(page).text()).toBe(before);
});

test('[G-03] no A4 o conteúdo segue para a próxima página; nada cruza o fim da área útil, e o cálculo não é cortado', async ({ page }) => {
  await openA4(page);
  await expect.poll(() => page.locator('[data-folha]').count()).toBeGreaterThan(1);
  await expect.poll(() => resultTexts(page)).toEqual(['300m⋅A']);
  // cada parágrafo, título e bloco termina dentro da área útil da folha em que começa
  const crossing = await page.evaluate(() => {
    const step = 1123 + 24, top = Math.round(3 * 96 / 2.54), bottom = Math.round(2 * 96 / 2.54);
    const base = document.querySelector('[data-pagina="caderno"]')!.getBoundingClientRect().top;
    const els = [...document.querySelectorAll('[data-pagina="caderno"] .ProseMirror > *, [data-pagina="caderno"] > [data-start]')] as HTMLElement[];
    return els.flatMap((e) => {
      const r = e.getBoundingClientRect(); const t = r.top - base, b = r.bottom - base; const k = Math.floor(t / step);
      return t < k * step + top - 1 || b > k * step + 1123 - bottom + 1 ? [`${e.tagName} ${Math.round(t)}–${Math.round(b)}`] : [];
    });
  });
  expect(crossing).toEqual([]);
});

test('[G-04] caderno antigo (sem a linha pagina) abre contínuo, como antes', async ({ page }) => {
  await start(page);
  await dev(page).open(`${CALC}/cabos-cc.prsm`);
  await expect.poll(() => resultTexts(page)).toEqual(['1,79V', '0,4475%']);
  await expect(art(page)).toHaveAttribute('data-formato', 'continuo');
  await expect(page.locator('[data-folha]')).toHaveCount(0);
  expect(await dev(page).text()).not.toContain('pagina:');
});

test('[G-05] Início → Aumentar e Diminuir fonte mudam o tamanho do corpo (8 a 20 pt) e só a linha estilo', async ({ page }) => {
  await openA4(page, A4, 'Um parágrafo só.\n');
  const before = await dev(page).text();
  const size = () => page.locator('[data-pagina="caderno"] .ProseMirror p').first().evaluate((e) => getComputedStyle(e).fontSize);
  await expect.poll(size).toBe('16px');
  await page.getByRole('button', { name: 'Aumentar fonte' }).click();
  await expect.poll(() => dev(page).text()).toBe(before.replace('tamanho: 12', 'tamanho: 13'));
  await expect.poll(async () => Math.abs(parseFloat(await size()) - (13 * 4) / 3)).toBeLessThan(0.01); // 13 pt
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Diminuir fonte' }).click();
  await expect.poll(() => dev(page).text()).toContain('estilo: {fonte: Arial, tamanho: 8}'); // não passa de 8
});

// G3: imagem 2 × 2 px em PNG (o disco simulado guarda o base64 como texto)
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFUlEQVR42mP8z8DwnwEIGBmhDAYGACYQAf9+QD3LAAAAAElFTkSuQmCC';
const DOCS = 'C:/Users/voce/Documents';

test('[G-06] Inserir → Imagem copia o arquivo para <nome>_arquivos/, grava ![](...) e mostra a imagem no ponto do cursor', async ({ page }) => {
  await openA4(page, A4, 'Antes da imagem.\n');
  await dev(page).write(`${DOCS}/fotos/painel.png`, PNG);
  await page.locator('[data-pagina="caderno"] .ProseMirror p').filter({ hasText: 'Antes da imagem.' }).click(); // cursor no texto
  await page.keyboard.press('End');
  await dev(page).answer(`${DOCS}/fotos/painel.png`);
  await ribbon(page, 'Inserir');
  await page.getByRole('button', { name: 'Imagem', exact: true }).click();
  await expect.poll(() => dev(page).text()).toContain('Antes da imagem.![](a4_arquivos/imagem-1.png)');
  expect(await dev(page).read(`${DOCS}/a4_arquivos/imagem-1.png`)).toBe(PNG); // cópia igual; o original fica onde estava
  expect(await dev(page).read(`${DOCS}/fotos/painel.png`)).toBe(PNG);
  await expect.poll(() => page.locator('[data-pagina="caderno"] img.doc-image').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBe(2);
});

test('[G-07] colar uma imagem (Ctrl+V) no texto faz a mesma cópia; a segunda vira imagem-2', async ({ page }) => {
  await openA4(page, A4, 'Texto com imagem colada.\n');
  await dev(page).write(`${DOCS}/a4_arquivos/imagem-1.png`, PNG); // já existe uma: a colada vira imagem-2
  const p = page.locator('[data-pagina="caderno"] .ProseMirror p').filter({ hasText: 'Texto com imagem colada.' });
  await p.click();
  await page.keyboard.press('End');
  await p.evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG);
  await expect.poll(() => dev(page).text()).toContain('Texto com imagem colada.![](a4_arquivos/imagem-2.png)');
  expect(await dev(page).read(`${DOCS}/a4_arquivos/imagem-2.png`)).toBe(PNG);
});

test('[G-08] caderno ainda não salvo: inserir imagem pede para salvar antes, sem abrir a escolha de arquivo', async ({ page }) => {
  await start(page);
  await dev(page).newDoc('caderno');
  await ribbon(page, 'Inserir');
  await page.getByRole('button', { name: 'Imagem', exact: true }).click();
  await expect(page.locator('footer span').first()).toHaveText('Salve o caderno antes de inserir imagens: elas ficam numa pasta ao lado dele');
  expect(await dev(page).dialogs()).toEqual([]);
});

test('[G-09] colar texto do Word ou do Excel (texto com uma imagem do trecho junto) cola o texto, sem figura', async ({ page }) => {
  await openA4(page, A4, 'Texto antes.\n');
  const p = page.locator('[data-pagina="caderno"] .ProseMirror p').filter({ hasText: 'Texto antes.' });
  await p.click();
  await page.keyboard.press('End');
  await p.evaluate((el, b64) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', ' colado do Word');
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, PNG);
  await expect.poll(() => dev(page).text()).toContain('Texto antes. colado do Word');
  expect(await dev(page).text()).not.toContain('![](');
  expect(await dev(page).read(`${DOCS}/a4_arquivos/imagem-1.png`)).toBeNull();
});
