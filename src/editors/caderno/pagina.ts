// Caderno como documento (ADENDO 07): modo de página (A4 ou contínuo), estilo do documento e quebras de página.
import { lines, parse } from '../../format/doc';

/** 96 px por polegada: 1 cm = 37,795 px. */
export const CM = 96 / 2.54;
export const A4 = { width: Math.round(21 * CM), height: Math.round(29.7 * CM), gap: 24 }; // 794 × 1123 px
// cm: cima, direita, baixo, esquerda. A margem do caderno de antes (44 e 52 px), pedida pelo usuário em 27/11 no lugar da ABNT
const MARGINS: [number, number, number, number] = [1.2, 1.4, 1.2, 1.4];

export type Pagina = { a4: boolean; margins: [number, number, number, number] };
export type Estilo = { fonte: string; tamanho: number };
export const ESTILO_ABNT: Estilo = { fonte: 'Arial', tamanho: 12 };
export const TAMANHO = { min: 8, max: 20 };

/** Modo de página do cabeçalho: sem a linha, ou com formato contínuo, é o caderno contínuo de sempre (G1, G4). */
export function paginaOf(meta: Record<string, unknown>): Pagina {
  const p = meta.pagina as { formato?: unknown; margens?: unknown } | undefined;
  const m = Array.isArray(p?.margens) && p.margens.length === 4 && p.margens.every((x) => typeof x === 'number' && x >= 0 && x < 10) ? (p.margens as Pagina['margins']) : MARGINS;
  return { a4: String(p?.formato ?? '').toUpperCase() === 'A4', margins: m };
}

/** Estilo do documento; null quando o cabeçalho não tem a linha (visual de antes, G2). */
export function estiloOf(meta: Record<string, unknown>): Estilo | null {
  const e = meta.estilo as { fonte?: unknown; tamanho?: unknown } | undefined;
  if (!e || typeof e !== 'object') return null;
  const t = Number(e.tamanho);
  return { fonte: typeof e.fonte === 'string' && e.fonte.trim() ? e.fonte.trim() : ESTILO_ABNT.fonte, tamanho: t >= TAMANHO.min && t <= TAMANHO.max ? t : ESTILO_ABNT.tamanho };
}

/** No contínuo as margens ficam guardadas quando não são as padrão: voltar ao A4 as recupera. */
export const paginaYaml = (p: Pagina) => {
  const m = `margens: [${p.margins.join(', ')}]`;
  if (p.a4) return `pagina: {formato: A4, ${m}}`;
  return p.margins.join() === MARGINS.join() ? 'pagina: {formato: continuo}' : `pagina: {formato: continuo, ${m}}`;
};
export const estiloYaml = (e: Estilo) => `estilo: {fonte: ${e.fonte}, tamanho: ${e.tamanho}}`;

/**
 * Troca (ou acrescenta antes de versao_formato) uma linha `chave:` do cabeçalho, sem mexer no resto do arquivo.
 * Mesmo jeito do setExibicao (F-CONFIG): uma chave em bloco de várias linhas é trocada inteira.
 */
export function setMetaLine(text: string, key: string, line: string): string {
  const fm = parse(text).frontmatterRaw;
  const ls = lines(fm);
  if (ls.length < 2) return text;
  const eol = /\r?\n$/.exec(ls[0])?.[0] ?? '\n';
  const re = new RegExp(`^${key}:`);
  const k = ls.findIndex((l, i) => i > 0 && i < ls.length - 1 && re.test(l));
  if (k >= 0) {
    let end = k + 1;
    while (end < ls.length - 1 && /^[ \t]+\S/.test(ls[end])) end++;
    ls.splice(k, end - k, line + eol);
  } else {
    const v = ls.findIndex((l, i) => i > 0 && i < ls.length - 1 && /^versao_formato:/.test(l));
    ls.splice(v >= 0 ? v : ls.length - 1, 0, line + eol);
  }
  return ls.join('') + text.slice(fm.length);
}

/** Geometria das páginas na tela, em px, a partir das margens em cm. */
export function geometry(p: Pagina) {
  const [top, right, bottom, left] = p.margins.map((c) => Math.round(c * CM));
  return { ...A4, top, right, bottom, left, step: A4.height + A4.gap, content: A4.height - top - bottom };
}

/**
 * Quebras de página (G1.2). Cada elemento do fluxo (bloco, parágrafo, título, item de lista) vem com a posição de
 * hoje (topo em px, a partir do topo da primeira página), a altura e o espaço extra que já tem em cima por causa de
 * uma quebra anterior. Devolve o espaço extra de cada um para nenhum cruzar o fim da área útil de uma página:
 * quem não cabe no resto da página começa no topo da área útil da próxima.
 */
export function pageBreaks(items: { top: number; height: number; extra: number }[], g: ReturnType<typeof geometry>): number[] {
  let removed = 0; // o espaço extra de hoje, tirado para achar a posição natural
  let shift = 0; // o espaço extra novo, somado até aqui
  return items.map(({ top, height, extra }) => {
    removed += extra;
    const t = top - removed + shift; // topo com as quebras novas anteriores
    const k = Math.max(0, Math.floor(t / g.step));
    const start = k * g.step + g.top; // topo da área útil da página k
    const end = k * g.step + g.height - g.bottom; // fim da área útil da página k
    let need = 0;
    if (t < start) need = start - t; // caiu na margem de cima ou no espaço entre páginas
    else if (t + height > end && (height <= g.content || t > start)) need = (k + 1) * g.step + g.top - t; // não cabe: próxima página
    shift += need;
    return need;
  });
}

/** Quantas páginas cobrem o conteúdo até a altura h (pelo menos uma). */
export const pagesFor = (h: number, g: ReturnType<typeof geometry>) => Math.max(1, Math.ceil((h + g.bottom) / g.step));

/** Fonte do documento com substitutas de mesma medida: fora do Windows a Arial pode faltar (G2). */
export const fontStack = (fonte: string) => (/^arial$/i.test(fonte) ? 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif' : `"${fonte.replace(/"/g, '')}", sans-serif`);
