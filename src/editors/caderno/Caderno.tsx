// Mais de 300 linhas: o caderno reúne texto, blocos de cálculo e gráfico num componente e já passava do limite antes do A6-9.
// Caderno (SPEC 7.1 + ADENDO 02, B7): texto formatado (TipTap) e blocos com uma linha MathLive por linha de cálculo.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { fnName, resolveLibraries, sameDef } from '../../format/library';
import { readLibraryFiles } from '../../engine/run';
import { PanelHeader, PropGrid, Row, Tag } from '../../components/ui';
import { blocks, lines, parse, withAttr, type BlockSegment } from '../../format/doc';
import { definedBefore, definedNames, outline, type OutlineItem } from '../../format/views';
import { dirname, displayPath } from '../../format/display';
import { recalc } from '../../engine/run';
import type { LineResult } from '../../engine/evaluate';
import { register, run } from '../../commands/registry';
import { useWorkspace, type OpenDoc } from '../../store/workspace';
import { LeftPanel } from '../../shell/ProjectPanel';
import { MathLine, isKnownUnit } from '../../math/MathLine';
import { holdKeys } from '../../math/MathField';
import { TextEditor, activeTextEditor, insertImage } from '../TextEditor';
import { platform } from '../../platform';
import { IMAGE_EXT, extOf, extOfType, fileToBase64, imageDataUrl, saveImage } from './imagens';
import { SourceView } from '../SourceView';
import { Grafico2D } from '../grafico/Grafico2D';
import { useGraphTools } from '../grafico/ferramentas';
import { isGraph2DBody, NEW_GRAPH, seriesOf, setSeries } from '../../format/grafico';
import type { Graph2D } from '../../engine/grafico';
import s from '../editors.module.css';
import { ESTILO_ABNT, TAMANHO, estiloOf, estiloYaml, fontStack, geometry, paginaOf, paginaYaml, setMetaLine } from './pagina';
import { usePagination } from './paginacao';
import { PanelSplitter } from '../../shell/paineis';

export const BLOCK_LABEL: Record<string, string> = {
  funcao: 'Função', calc: 'Cálculo', verificar: 'Verificação', grafico: 'Gráfico', tabela: 'Tabela', texto: 'Texto', teste: 'Teste',
};
export const blockLabel = (t: string) => BLOCK_LABEL[t] ?? (t || 'Bloco');

export function blockProps(b: BlockSegment): [string, string][] {
  return [['Tipo', blockLabel(b.type)], ['Id', b.id ? `#${b.id}` : 'sem id'], ...Object.entries(b.attrs)];
}

type BlockItem = Extract<OutlineItem, { kind: 'block' }>;
type Focus = { key: string; line: number } | null;
const EVALUATED = new Set(['funcao', 'calc', 'verificar']);
const SINGLE_LINE = new Set(['funcao', 'verificar']); // B7: uma linha só

function props(it: OutlineItem, r: LineResult[] | undefined): [string, string][] {
  if (it.kind === 'text') return it.tag === 'TIT' ? [['Tipo', 'Título'], ['Nível', String(it.level)]] : [['Tipo', 'Texto'], ['Palavras', String(it.text.split(/\s+/).length)]];
  const b = it.block;
  const rows = blockProps(b);
  const count = (f: (l: LineResult) => boolean) => String(r?.filter(f).length ?? 0);
  if (b.type === 'calc') rows.push(['Variáveis', count((l) => l.kind === 'assign')], ['Resultados', count((l) => l.kind === 'eval' && !l.error)]);
  if (b.type === 'verificar') {
    const st = r?.find((l) => l.kind === 'check');
    rows.push(['Estado', st?.error ? 'Erro' : st?.status === 'ok' ? 'Aprovado' : st?.status === 'warn' ? 'Atenção' : st?.status === 'fail' ? 'Reprovado' : 'não avaliado']);
  }
  if (EVALUATED.has(b.type)) rows.push(['Erros', count((l) => !!l.error)]);
  return rows;
}

/** Trecho [start, end) da linha i do bloco, sem a quebra; nl = tamanho da quebra. */
function lineSpan(it: BlockItem, i: number) {
  const ls = lines(it.block.body);
  let start = it.bodyStart;
  for (let k = 0; k < i; k++) start += ls[k].length;
  const raw = (ls[i] ?? '').replace(/\r?\n$/, '');
  return { start, end: start + raw.length, nl: (ls[i] ?? '').length - raw.length, raw, count: ls.length };
}

/** Faixa de cada segmento de texto (sem os brancos das pontas), para o editor de texto trocar só ela. */
function textRanges(text: string) {
  const d = parse(text);
  let pos = d.frontmatterRaw.length;
  return d.segments.map((seg, si) => {
    const start = pos;
    pos += seg.raw.length;
    if (seg.kind !== 'text') return null;
    const lead = seg.raw.length - seg.raw.trimStart().length;
    const body = seg.raw.trim();
    return body ? { si, start: start + lead, end: start + lead + body.length, md: body } : null;
  });
}

/** Resultado anterior fica apagado se o cálculo passar de 300 ms (B5). */
function useStale(): boolean {
  const calculating = useWorkspace((x) => x.calculating);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!calculating) { setStale(false); return; }
    const t = setTimeout(() => setStale(true), 300);
    return () => clearTimeout(t);
  }, [calculating]);
  return stale;
}

export function Caderno({ doc }: { doc: OpenDoc }) {
  const parsed = useMemo(() => parse(doc.text), [doc.text]);
  const items = useMemo(() => outline(parsed), [parsed]);
  const texts = useMemo(() => textRanges(doc.text), [doc.text]);
  const result = useWorkspace((x) => x.results[doc.id]);
  const projectPath = useWorkspace((x) => x.project?.path);
  const showSource = useWorkspace((x) => x.showSource);
  useWorkspace((x) => x.dirFiles); // links: redesenha quando a pasta for listada
  const { edit, openFile, set, resolveLink, loadDir } = useWorkspace.getState();
  const [selStart, setSelStart] = useState<number | null>(null);
  const [focus, setFocus] = useState<Focus>(null);
  const [pending, setPending] = useState<number | null>(null);
  const stale = useStale();
  // caderno como documento (ADENDO 07): modo de página e estilo vêm do cabeçalho
  const pagina = useMemo(() => paginaOf(parsed.meta), [parsed.meta]);
  const estilo = useMemo(() => estiloOf(parsed.meta), [parsed.meta]);
  const articleRef = useRef<HTMLElement>(null);
  const pages = usePagination(articleRef, pagina);

  // recálculo: as linhas já esperam 150 ms depois da última tecla; aqui só junta mudanças do mesmo instante
  useEffect(() => { const t = setTimeout(() => void recalc(doc.id), 0); return () => clearTimeout(t); }, [doc.id, doc.text, projectPath]);
  useEffect(() => { if (doc.path) void loadDir(dirname(doc.path)); }, [doc.path, loadDir]);

  const ctx = useMemo(() => ({ defined: new Set(result?.defined ?? []), isUnit: isKnownUnit }), [result]);
  // nomes definidos antes de cada linha, na ordem do arquivo (ADENDO 05, E2.1)
  const before = useMemo(() => {
    const ordered = items.flatMap((it) => (it.kind === 'block' ? [{ key: it.key, lines: lines(it.block.body).map((l) => l.replace(/\r?\n$/, '')) }] : []));
    const own = new Set(ordered.flatMap((b) => b.lines.flatMap(definedNames)));
    return definedBefore(ordered, (result?.defined ?? []).filter((d) => !own.has(d)));
  }, [items, result]);
  const sel = items.find((i) => i.start === selStart) ?? items.find((i) => i.kind === 'block') ?? items[0];
  const libIds = Array.isArray(parsed.meta.bibliotecas) ? parsed.meta.bibliotecas.map(String) : [];
  // guia contextual do gráfico (ADENDO 06, 4.6): o bloco selecionado é um gráfico 2D
  const graphSel = sel?.kind === 'block' && selStart !== null && sel.block.type === 'grafico' && isGraph2DBody(sel.block.body) ? sel : null;
  const graphTool = useGraphTools(graphSel ? { body: graphSel.block.body, write: (nb) => writeBody(graphSel.key, nb) } : null);

  // Fase 4: salvar= só grava no clique; o rótulo avisa quando a função do caderno difere da biblioteca
  const libsVersion = useWorkspace((x) => x.libsVersion);
  const [libDefs, setLibDefs] = useState<Map<string, string[]> | null>(null);
  useEffect(() => {
    let alive = true;
    void readLibraryFiles(!!projectPath).then((files) => { if (alive) setLibDefs(new Map([...resolveLibraries(files)].map(([id, l]) => [id, l.defs]))); });
    return () => { alive = false; };
  }, [doc.text, projectPath, libsVersion]);
  /** true quando alguma definição do bloco não está igual na biblioteca de destino. */
  const libState = (b: BlockSegment) => {
    if (!libDefs) return false;
    const defs = libDefs.get(b.attrs.salvar) ?? [];
    return lines(b.body).map((l) => l.trim()).filter(Boolean).some((d) => !defs.some((x) => fnName(x) === fnName(d) && sameDef(x, d)));
  };

  // estado atual do arquivo (a edição anterior pode ter mudado as posições)
  const fresh = () => {
    const d = useWorkspace.getState().openDocs.find((x) => x.id === doc.id);
    return d ? outline(parse(d.text)) : [];
  };
  const blockByKey = (key: string) => fresh().find((x): x is BlockItem => x.kind === 'block' && x.key === key);

  const writeLine = (key: string, i: number, raw: string) => {
    const it = blockByKey(key);
    if (!it) return;
    const sp = lineSpan(it, i);
    if (raw === '') { if (sp.count > 1 || !SINGLE_LINE.has(it.block.type)) edit(doc.id, sp.start, sp.end + sp.nl, ''); return; }
    edit(doc.id, sp.start, sp.end, raw);
  };
  /** Enter no fim de uma linha de cálculo: cria a próxima e põe o cursor nela (B7). */
  const newLineAfter = (key: string, i: number) => {
    const it = blockByKey(key);
    if (!it || SINGLE_LINE.has(it.block.type)) { (document.activeElement as HTMLElement | null)?.blur?.(); setFocus(null); return; }
    const sp = lineSpan(it, i);
    const at = sp.end + sp.nl;
    holdKeys(); // o que for digitado até a linha nova ter foco vai para ela
    edit(doc.id, at, at, '\n');
    setFocus({ key, line: i + 1 });
  };
  /** Backspace numa linha vazia: apaga e volta para a anterior. */
  const deleteEmpty = (key: string, i: number) => {
    const it = blockByKey(key);
    if (!it) return;
    const sp = lineSpan(it, i);
    if (sp.count <= 1) return;
    holdKeys();
    edit(doc.id, sp.start, sp.end + sp.nl, '');
    setFocus({ key, line: Math.max(0, i - 1) });
  };
  /** Corpo inteiro do bloco (gráfico 2D: o YAML) e atributos da linha de abertura (largura, altura). */
  const writeBody = (key: string, body: string) => { const it = blockByKey(key); if (it) edit(doc.id, it.bodyStart, it.bodyStart + it.block.body.length, body); };
  const setSize = (key: string, w: number, h: number) => {
    const it = blockByKey(key);
    if (!it) return;
    const head = lines(useWorkspace.getState().openDocs.find((x) => x.id === doc.id)!.text.slice(it.start))[0];
    edit(doc.id, it.start, it.start + head.length, withAttr(withAttr(head, 'largura', String(w)), 'altura', String(h)));
  };
  const addLine = (it: BlockItem) => {
    const at = it.bodyStart + it.block.body.length;
    holdKeys();
    edit(doc.id, at, at, '\n');
    setFocus({ key: it.key, line: lines(it.block.body).length });
  };

  // inserção pelo ribbon (grupo Células): depois da célula selecionada, já em edição
  const insertAfter = (content: string) => {
    const at = sel ? sel.end : doc.text.replace(/\s+$/, '').length;
    edit(doc.id, at, at, `\n\n${content}`);
    setPending(at + 2);
  };
  useEffect(() => {
    if (pending === null) return;
    const it = items.find((i) => i.start === pending);
    if (!it) return;
    setSelStart(it.start);
    if (it.kind === 'block' && (EVALUATED.has(it.block.type) || it.block.type === 'grafico')) setFocus({ key: it.key, line: 0 });
    setPending(null);
    document.querySelector(`[data-start="${it.start}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [items, pending]);
  const nextId = (prefix: string) => {
    const used = new Set(blocks(parsed).map((b) => b.id));
    let n = 1;
    while (used.has(`${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
  };
  const fence = (type: string, prefix: string, body: string) => '```' + `${type} {#${nextId(prefix)}}\n${body}\n` + '```';
  /** Troca uma linha do cabeçalho (pagina, estilo) sem mexer no resto do arquivo. */
  const setMeta = (key: string, line: string): boolean => {
    const text = useWorkspace.getState().openDocs.find((x) => x.id === doc.id)?.text ?? '';
    const fm = parse(text).frontmatterRaw;
    const next = setMetaLine(text, key, line);
    if (next === text) return false;
    edit(doc.id, 0, fm.length, next.slice(0, next.length - (text.length - fm.length)));
    return true;
  };
  const toggleA4 = () => {
    const cur = paginaOf(parse(useWorkspace.getState().openDocs.find((x) => x.id === doc.id)?.text ?? '').meta);
    if (!setMeta('pagina', paginaYaml({ ...cur, a4: !cur.a4 }))) return set({ status: 'Este caderno não tem cabeçalho para guardar o modo de página' });
    set({ status: cur.a4 ? 'Modo contínuo' : 'Página A4' });
  };
  const fontStep = (d: number) => {
    const cur = estiloOf(parse(useWorkspace.getState().openDocs.find((x) => x.id === doc.id)?.text ?? '').meta) ?? ESTILO_ABNT;
    const tamanho = Math.min(TAMANHO.max, Math.max(TAMANHO.min, cur.tamanho + d));
    if (!setMeta('estilo', estiloYaml({ ...cur, tamanho }))) return set({ status: 'Este caderno não tem cabeçalho para guardar a fonte' });
    set({ status: `Fonte: ${cur.fonte} ${tamanho} pt` });
  };
  // imagens (ADENDO 07, G3): a cópia vai para <nome>_arquivos/, então o caderno precisa estar salvo numa pasta
  const SAVE_FIRST = 'Salve o caderno antes de inserir imagens: elas ficam numa pasta ao lado dele';
  const imageFile = async (file: File): Promise<string | null> => {
    const ext = extOfType(file.type);
    if (!doc.path) { set({ status: SAVE_FIRST }); return null; }
    if (!ext) { set({ status: 'Tipo de imagem não aceito (use PNG, JPG, GIF ou BMP)' }); return null; }
    return saveImage(doc.path, await fileToBase64(file), ext);
  };
  const pickImage = async () => {
    if (!doc.path) return set({ status: SAVE_FIRST });
    const [path] = await platform.openDialog([{ name: 'Imagens', extensions: IMAGE_EXT }], false, dirname(doc.path));
    if (!path) return;
    if (!IMAGE_EXT.includes(extOf(path))) return set({ status: 'Tipo de imagem não aceito (use PNG, JPG, GIF ou BMP)' });
    const src = await saveImage(doc.path, await platform.readBase64(path), extOf(path));
    const ed = activeTextEditor; // o último texto em edição neste caderno: a imagem entra no ponto do cursor
    if (ed && !ed.isDestroyed && articleRef.current?.contains(ed.view.dom)) insertImage(ed, src);
    else insertAfter(`![](${src})`); // sem texto em edição: num parágrafo novo, depois da célula selecionada
  };
  const CELL_CMDS = ['inserir.imagem', 'caderno.texto', 'caderno.calculo', 'caderno.funcao', 'caderno.grafico', 'caderno.verificacao', 'caderno.paginaA4', 'caderno.fonteMaior', 'caderno.fonteMenor'];
  useEffect(() => {
    register('caderno.texto', { run: () => insertAfter('Novo parágrafo.') });
    register('caderno.calculo', { run: () => insertAfter(fence('calc', 'calc', '')) });
    register('caderno.funcao', { run: () => insertAfter(fence('funcao', 'funcao', '')) });
    register('caderno.verificacao', { run: () => insertAfter(fence('verificar', 'verificacao', '')) });
    register('caderno.grafico', { run: () => insertAfter(fence('grafico', 'grafico', NEW_GRAPH.trimEnd())) }); // gráfico 2D de função (ADENDO 06, 5.4)
    register('caderno.paginaA4', { label: 'Página A4', run: toggleA4 }); // ADENDO 07, G1
    register('inserir.imagem', { label: 'Imagem', run: () => void pickImage().catch((e: unknown) => set({ status: `Não foi possível inserir a imagem: ${e instanceof Error ? e.message : String(e)}` })) }); // G3
    register('caderno.fonteMaior', { label: 'Aumentar fonte', run: () => fontStep(1) }); // ADENDO 07, G2
    register('caderno.fonteMenor', { label: 'Diminuir fonte', run: () => fontStep(-1) });
  });
  useEffect(() => () => CELL_CMDS.forEach((id) => register(id, { run: undefined })), []);

  const pick = (it: OutlineItem) => {
    setSelStart(it.start);
    const el = document.querySelector(`[data-start="${it.start}"]`) ?? [...document.querySelectorAll<HTMLElement>('[data-text-start]')].find((e) => Number(e.dataset.textStart) <= it.start && it.start < Number(e.dataset.textEnd));
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const openNote = (target: string) => {
    const f = resolveLink(target, doc.path);
    if (f) void openFile(f); else set({ status: `Arquivo não encontrado: ${target.split('#')[0]}` });
  };

  const lineEl = (it: BlockItem, raw: string, i: number, size: number) => (
    <MathLine key={i} raw={raw} isCheck={it.block.type === 'verificar'} result={result?.blocks[it.key]?.[i]} stale={stale} ctx={{ ...ctx, before: before(it.key, i) }} theme="paper" size={size}
      focused={focus?.key === it.key && focus.line === i}
      onWrite={(r) => writeLine(it.key, i, r)}
      onEnter={() => newLineAfter(it.key, i)}
      onBackspaceEmpty={() => deleteEmpty(it.key, i)}
      onFocus={() => { setSelStart(it.start); setFocus({ key: it.key, line: i }); }}
      onExit={() => setFocus((f) => (f?.key === it.key && f.line === i ? null : f))} />
  );

  const blockView = (it: BlockItem): ReactNode => {
    const b = it.block;
    const fn = b.type === 'funcao';
    const lib = b.attrs.salvar ?? b.attrs.biblioteca;
    const label = `${blockLabel(b.type).toUpperCase()}${lib ? ` · ${lib.toUpperCase()}` : ''}`;
    const unsaved = fn && !!b.attrs.salvar && libState(b);
    const ls = lines(b.body).map((l) => l.replace(/\r?\n$/, ''));
    const selected = it === sel;
    let body: ReactNode;
    if (b.type === 'grafico' && isGraph2DBody(b.body)) {
      body = (
        <div className={s.graphCell}>
          <Grafico2D data={result?.plots?.[it.key] as Graph2D | undefined} body={b.body} list={seriesOf(b.body)} width={Number(b.attrs.largura) || 320} height={Number(b.attrs.altura) || 240} theme="paper"
            tool={graphTool} active={graphSel?.key === it.key} focused={focus?.key === it.key}
            onBody={(nb) => writeBody(it.key, nb)} onSeries={(l) => { const cur = blockByKey(it.key); if (cur) writeBody(it.key, setSeries(cur.block.body, l)); }}
            onResize={(w, h) => setSize(it.key, w, h)} onSelect={() => setSelStart(it.start)} onFieldFocus={() => { setSelStart(it.start); setFocus({ key: it.key, line: 0 }); }}
            onExit={() => setFocus((f) => (f?.key === it.key ? null : f))} onEnter={() => { (document.activeElement as HTMLElement | null)?.blur?.(); setFocus(null); }} />
        </div>
      );
    } else if (!EVALUATED.has(b.type)) body = <pre className={s.blockBody}>{b.body}</pre>;
    else if (ls.length === 0) body = <div className={s.calcLines}>{lineEl(it, '', 0, fn ? 24 : 19)}</div>;
    else if (fn) body = <div className={`${s.fnMath}`}>{ls.map((raw, i) => lineEl(it, raw, i, 24))}</div>;
    else {
      // entradas (≔) em grade de 4 colunas; resultados e verificações embaixo, depois de uma linha tracejada
      const groups: { out: boolean; idx: number[] }[] = [];
      ls.forEach((raw, i) => {
        const t = raw.replace(/#.*$/, '').trim();
        const out = !t || /=\s*\?/.test(t) || b.type === 'verificar' ? true : !/:=/.test(t);
        const wide = !t; // linha nova (vazia): linha inteira
        if (!wide && groups.at(-1)?.out === out) groups.at(-1)!.idx.push(i); else groups.push({ out, idx: [i] });
      });
      body = groups.map((g, gi) => (
        <div key={gi} className={`${g.out ? s.calcResults : s.calcInputs} ${gi > 0 ? s.dashed : ''}`}>{g.idx.map((i) => lineEl(it, ls[i], i, g.out ? 20 : 19))}</div>
      ));
    }
    return (
      <div key={it.key} data-start={it.start} className={[fn ? s.fnBlock : s.calcBlock, selected && s.selectedBlock].filter(Boolean).join(' ')} onMouseDown={() => setSelStart(it.start)}>
        {unsaved
          ? <button type="button" className={s.fnLabelWarn} title="Clique para salvar na biblioteca" onClick={(e) => { e.stopPropagation(); run('caderno.salvarNaBiblioteca'); }}>{label} · ALTERADA, NÃO SALVA NA BIBLIOTECA</button>
          : <span className={fn ? s.fnLabel : s.blockLabel}>{label}</span>}
        {body}
        {selected && b.type === 'calc' && <button type="button" className={s.addLine} onClick={(e) => { e.stopPropagation(); addLine(it); }}>Adicionar linha</button>}
      </div>
    );
  };

  const g = geometry(pagina);
  // estilo do documento (G2): fonte e tamanho do corpo em variáveis CSS; o A4 também leva as margens
  const docStyle = {
    ...(estilo ? { '--doc-fonte': fontStack(estilo.fonte), '--doc-tamanho': `${(estilo.tamanho * 4) / 3}px` } : {}),
    ...(pagina.a4 ? { padding: `${g.top}px ${g.right}px ${g.bottom}px ${g.left}px`, width: g.width } : {}),
  } as CSSProperties;
  const article = (
      <article ref={articleRef} className={[s.page, pagina.a4 && s.pageA4, estilo && s.styled].filter(Boolean).join(' ')} style={docStyle} data-pagina="caderno" data-formato={pagina.a4 ? 'A4' : 'continuo'}>
        {parsed.metaError && <p className={s.paperError}>Frontmatter inválido: {parsed.metaError}</p>}
        {result?.libErrors.map((e) => <p key={e} className={s.paperError}>{e}</p>)}
        {parsed.segments.map((seg, si) => {
          if (seg.kind === 'block') {
            const it = items.find((x): x is BlockItem => x.kind === 'block' && x.key === `b${si}`);
            return it ? blockView(it) : null;
          }
          const tr = texts[si];
          if (!tr) return null;
          return (
            <div key={`t${si}`} data-text-start={tr.start} data-text-end={tr.end} className={s.prose}>
              <TextEditor markdown={tr.md}
                resolveLink={(t) => resolveLink(t, doc.path)} onOpenLink={openNote}
                imageUrl={(src) => (doc.path ? imageDataUrl(doc.path, src) : Promise.reject(new Error(SAVE_FIRST)))} onImageFile={imageFile}
                onChange={(md) => {
                  const cur = textRanges(useWorkspace.getState().openDocs.find((x) => x.id === doc.id)?.text ?? '')[si];
                  if (cur && md !== cur.md) edit(doc.id, cur.start, cur.end, md);
                }} />
            </div>
          );
        })}
      </article>
  );
  const page = (
    <div className={s.workspace}>
      {pagina.a4 ? (
        <div className={s.a4Sheets} data-folhas="caderno" style={{ width: g.width, height: pages * g.step - g.gap }}>
          {Array.from({ length: pages }, (_, k) => <div key={k} className={s.a4Sheet} data-folha={k + 1} style={{ top: k * g.step, height: g.height }} />)}
          {article}
        </div>
      ) : article}
    </div>
  );

  return (
    <>
      <LeftPanel doc={doc} className={s.left}>
        <PanelHeader title="Estrutura do caderno" aside={items.length} />
        <div className={s.list}>
          {items.map((it) => (
            <Row key={it.key} active={it === sel} onClick={() => pick(it)}>
              <Tag tone={it === sel ? 'selected' : undefined}>{it.tag}</Tag><span className={s.ellipsis}>{it.kind === 'block' ? it.label : it.label.replace(/[*_`#]/g, '')}</span>
            </Row>
          ))}
        </div>
        <PanelHeader title="Bibliotecas em uso" />
        <div className={s.list}>
          {libIds.map((id) => {
            const info = result?.libs?.find((l) => l.id === id);
            return (
              <div key={id} title={info ? displayPath(info.path) : undefined}>
                <Row className={s.libRow}><span className={s.libName}>{info?.nome ?? id}</span><span className={`${s.muted} ${s.libLine}`}>
                  {!info ? 'não encontrada' : info.readOnly ? <><Icon name="lock" size={11} stroke={2} />{`v${info.versao} · fábrica · somente leitura`}</> : `v${info.versao} · ${info.origem}`}
                </span></Row>
                {info?.extension && <div className={s.libExt} title={displayPath(info.extension.path)}>+ minhas funções v{info.extension.versao}</div>}
                {info?.duplicate && <div className={s.libWarn}>{info.duplicate}</div>}
              </div>
            );
          })}
          <Row>Nativas <span className={s.muted}>sempre carregada</span></Row>
        </div>
      </LeftPanel>

      <main className={s.center}>
        {showSource ? <div className={s.withSource}>{page}<SourceView doc={doc} /></div> : page}
      </main>

      <aside className={s.right}>
        <PanelSplitter side="direito" />
        <PanelHeader title="Propriedades" aside={sel?.tag} />
        {sel && <PropGrid rows={props(sel, sel.kind === 'block' ? result?.blocks[sel.key] : undefined)} />}
        {result && <div className={s.note}>Calculado em {result.ms.toFixed(1).replace('.', ',')} ms</div>}
      </aside>
    </>
  );
}
