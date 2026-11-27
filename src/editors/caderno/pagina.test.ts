// ADENDO 07: modo de página, estilo do documento e quebras de página do caderno.
import { describe, expect, it } from 'vitest';
import { parse } from '../../format/doc';
import { estiloOf, estiloYaml, geometry, pageBreaks, paginaOf, paginaYaml, setMetaLine } from './pagina';

const DOC = '---\ntipo: caderno\ntitulo: T\nbibliotecas: []\nversao_formato: 1\n---\n\n# T\n\nTexto.\n';

describe('[G] cabeçalho do caderno', () => {
  it('[G-04] sem a linha pagina é contínuo; sem estilo, null (visual de antes)', () => {
    const meta = parse(DOC).meta;
    expect(paginaOf(meta).a4).toBe(false);
    expect(estiloOf(meta)).toBeNull();
  });
  it('lê A4 com margens e estilo; valores fora da faixa voltam ao padrão ABNT', () => {
    expect(paginaOf({ pagina: { formato: 'A4', margens: [3, 2, 2, 3] } })).toEqual({ a4: true, margins: [3, 2, 2, 3] });
    expect(paginaOf({ pagina: { formato: 'continuo' } }).a4).toBe(false);
    expect(estiloOf({ estilo: { fonte: 'Arial', tamanho: 14 } })).toEqual({ fonte: 'Arial', tamanho: 14 });
    expect(estiloOf({ estilo: { tamanho: 99 } })).toEqual({ fonte: 'Arial', tamanho: 12 });
  });
  it('[G-02] trocar a linha pagina muda só ela; o resto do arquivo fica igual byte a byte', () => {
    const a4 = setMetaLine(DOC, 'pagina', paginaYaml({ a4: true, margins: [3, 2, 2, 3] }));
    expect(a4).toBe(DOC.replace('versao_formato: 1\n', 'pagina: {formato: A4, margens: [3, 2, 2, 3]}\nversao_formato: 1\n'));
    const cont = setMetaLine(a4, 'pagina', paginaYaml({ a4: false, margins: [3, 2, 2, 3] }));
    expect(cont).toBe(DOC.replace('versao_formato: 1\n', 'pagina: {formato: continuo, margens: [3, 2, 2, 3]}\nversao_formato: 1\n')); // margens próprias ficam
    expect(paginaOf(parse(cont).meta)).toEqual({ a4: false, margins: [3, 2, 2, 3] }); // e voltam ao A4 iguais
    expect(paginaYaml({ a4: false, margins: [1.2, 1.4, 1.2, 1.4] })).toBe('pagina: {formato: continuo}'); // as padrão, não
    expect(setMetaLine(cont, 'estilo', estiloYaml({ fonte: 'Arial', tamanho: 13 })).split('\n').filter((l) => /^(pagina|estilo):/.test(l))).toEqual(['pagina: {formato: continuo, margens: [3, 2, 2, 3]}', 'estilo: {fonte: Arial, tamanho: 13}']);
  });
});

describe('[G-03] quebras de página', () => {
  const g = geometry({ a4: true, margins: [3, 2, 2, 3] }); // área útil: 113 a 1047 na página 1; passo 1147
  it('medidas do A4 ABNT na tela', () => {
    expect([g.width, g.height, g.top, g.right, g.bottom, g.left]).toEqual([794, 1123, 113, 76, 76, 113]);
  });
  it('o que cabe fica; o que não cabe no resto da página começa no topo da área útil da próxima', () => {
    const items = [{ top: 113, height: 500, extra: 0 }, { top: 627, height: 300, extra: 0 }, { top: 941, height: 200, extra: 0 }, { top: 1155, height: 50, extra: 0 }];
    // o terceiro (941 a 1141) passa de 1047: desce para 1147 + 113 = 1260; o quarto desce junto e cabe
    expect(pageBreaks(items, g)).toEqual([0, 0, 319, 0]);
  });
  it('recalcular com as quebras já aplicadas dá o mesmo resultado (estável)', () => {
    const items = [{ top: 113, height: 500, extra: 0 }, { top: 627, height: 300, extra: 0 }, { top: 1260, height: 200, extra: 319 }, { top: 1474, height: 50, extra: 0 }];
    expect(pageBreaks(items, g)).toEqual([0, 0, 319, 0]);
  });
  it('um bloco mais alto que a área útil começa numa página nova e não é empurrado de novo', () => {
    expect(pageBreaks([{ top: 113, height: 100, extra: 0 }, { top: 227, height: 2000, extra: 0 }], g)).toEqual([0, 1147 + 113 - 227]);
    expect(pageBreaks([{ top: 113, height: 2000, extra: 0 }], g)).toEqual([0]);
  });
});
