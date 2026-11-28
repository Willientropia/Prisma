// Mais de 300 linhas: a folha reúne as regiões, a seleção e os menus num componente e já passava do limite antes do A6-3.
// Folha livre (SPEC 7.2 + ADENDO 02, B6): regiões na grade, editadas no lugar, recalculadas sem clique.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { PanelHeader, PropGrid, Row } from '../../components/ui';
import { lines, parse, withAttr, type BlockSegment } from '../../format/doc';
import { assignments, byPosition, definedBefore, definedNames } from '../../format/views';
import { dirname, fmtNumber } from '../../format/display';
import { idLatex, nodeLatex, parseLinear, parseUnit, unitLatex } from '../../format/mathlinear';
import { recalc } from '../../engine/run';
import { run } from '../../commands/registry';
import { useWorkspace, type OpenDoc } from '../../store/workspace';
import { ContextMenu, LeftPanel, type MenuState } from '../../shell/ProjectPanel';
import { platform } from '../../platform';
import { Icon } from '../../components/Icon';
import { register } from '../../commands/registry';
import { MathLine, isKnownUnit } from '../../math/MathLine';
import { MathMarkup, takeHeldKeys, type Key } from '../../math/MathField';
import { TextEditor } from '../TextEditor';
import { SourceView } from '../SourceView';
import { blockProps } from '../caderno/Caderno';
import { Plot } from './Plot';
import { Grafico2D } from '../grafico/Grafico2D';
import { useGraphTools } from '../grafico/ferramentas';
import { isGraph2DBody, NEW_GRAPH, seriesOf, setSeries } from '../../format/grafico';
import type { Graph2D } from '../../engine/grafico';
import { sheetItems, type LibFn } from './assistente';
import { areaSpans, clipBlocks, clipText, placeBlocks, withPos } from './blocos';
import { baseItems, sortItems } from '../../math/assistente';
import { allFunctions } from '../../commands/library';
import s from '../editors.module.css';
import { PanelSplitter } from '../../shell/paineis';

const GRID = 20;
/** Imagem extraída de um .sm, ao lado da folha (<nome>_arquivos/...). */
function SheetImage({ dir, path, width, height }: { dir: string; path: string; width?: number; height?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let alive = true;
    const ext = path.split('.').pop()?.toLowerCase() === 'jpg' ? 'jpeg' : path.split('.').pop()?.toLowerCase() ?? 'png';
    platform.readBase64(dir ? `${dir}/${path}` : path).then((b) => alive && setSrc(`data:image/${ext};base64,${b}`)).catch(() => alive && setBad(true));
    return () => { alive = false; };
  }, [dir, path]);
  if (bad) return <div className={s.regionImported}>Imagem não encontrada: {path}</div>;
  return src ? <img src={src} alt={path} width={width} height={height} draggable={false} /> : null;
}

/** Altura da linha de título de uma área (E6). */
const AREA_HEAD = 20;
const snap = (v: number) => Math.round(v / GRID) * GRID; // deslocamentos podem ser negativos
const pos = (v: number) => Math.max(0, snap(v)); // posição final nunca fica antes da borda
const EVALUATED = new Set(['funcao', 'calc', 'verificar']);
const num = (b: BlockSegment, k: string, d = 0) => Number(b.attrs[k] ?? d) || d;

type Region = { key: string; id: string; seg: BlockSegment; start: number; end: number; bodyStart: number };
type Focus = { id: string; line: number } | null;

/** Regiões do arquivo com a posição no texto (para editar só aquele trecho). */
function regionsOf(text: string): Region[] {
  const d = parse(text);
  let pos = d.frontmatterRaw.length;
  const out: Region[] = [];
  d.segments.forEach((seg, si) => {
    const start = pos;
    pos += seg.raw.length;
    if (seg.kind !== 'block') return;
    out.push({ key: `b${si}`, id: seg.id ?? `b${si}`, seg, start, end: pos, bodyStart: start + (lines(seg.raw)[0]?.length ?? 0) });
  });
  return out;
}

/** Regiões copiadas por último: valem quando a área de transferência do sistema não entrega o texto (menu, permissão negada). */
let lastClip = '';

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

export function Folha({ doc }: { doc: OpenDoc }) {
  const parsed = useMemo(() => parse(doc.text), [doc.text]);
  const regions = useMemo(() => regionsOf(doc.text), [doc.text]);
  const ordered = useMemo(() => byPosition(regions.map((r) => r.seg)), [regions]);
  const vars = useMemo(() => assignments(ordered), [ordered]);
  const result = useWorkspace((x) => x.results[doc.id]);
  const projectPath = useWorkspace((x) => x.project?.path);
  const showSource = useWorkspace((x) => x.showSource);
  const { edit, openFile, set, resolveLink, loadDir } = useWorkspace.getState();
  // "ir <nome>" procura também na pasta da folha (BUG-005: a pasta nunca era listada)
  useEffect(() => { if (doc.path) void loadDir(dirname(doc.path)); }, [doc.path, loadDir]);
  const stale = useStale();
  const ctx = useMemo(() => ({ defined: new Set(result?.defined ?? []), isUnit: isKnownUnit }), [result]);
  // nomes definidos antes de cada linha, na ordem de leitura da folha (ADENDO 05, E2.1 e E3.1)
  const before = useMemo(() => {
    const ordered = byPosition(regions.filter((r) => !('desativado' in r.seg.attrs)).map((r) => r.seg)).map((seg) => ({ key: regions.find((r) => r.seg === seg)!.key, lines: lines(seg.body).map((l) => l.replace(/\r?\n$/, '')) }));
    const own = new Set(ordered.flatMap((b) => b.lines.flatMap(definedNames)));
    return definedBefore(ordered, (result?.defined ?? []).filter((d) => !own.has(d)));
  }, [regions, result]);
  // assistente dinâmico (A6-4): funções das bibliotecas em vigor; Exibir > Assistente dinâmico liga e desliga
  const assistOn = useWorkspace((x) => x.config.assistente_dinamico !== false);
  const [libFns, setLibFns] = useState<LibFn[]>([]);
  const libKey = (result?.libs ?? []).map((l) => `${l.id}@${l.versao}`).join(',');
  useEffect(() => { let alive = true; void allFunctions().then((fs) => alive && setLibFns(fs)).catch(() => {}); return () => { alive = false; }; }, [libKey]);
  const itemsFor = (key: string, line: number) => () => {
    const defined = new Set(result?.defined ?? []);
    return sortItems([...sheetItems(before.list(key, line), result?.blocks, libFns.filter((f) => defined.has(f.sig.split('(')[0].trim()))), ...baseItems()]);
  };

  const sheet = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [crossState, setCrossState] = useState<{ x: number; y: number } | null>(null);
  // ref junto do estado: a tecla digitada logo depois do Enter já encontra a cruz nova (ADENDO 05)
  const crossRef = useRef<{ x: number; y: number } | null>(null);
  const syncCruz = (on: boolean) => { if (useWorkspace.getState().folhaCruz !== on) useWorkspace.getState().set({ folhaCruz: on }); };
  const setCross = (c: { x: number; y: number } | null) => {
    crossRef.current = c; setCrossState(c);
    syncCruz(!!c || creating.current); // botões matemáticos do ribbon (ADENDO 06, 4.8): também enquanto a região nova monta
  };
  const cross = crossState;
  const [focus, setFocus] = useState<Focus>(null);
  const [drag, setDrag] = useState<{ ids: string[]; dx: number; dy: number } | null>(null);
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const pendingKeys = useRef<Key[]>([]); // teclas digitadas enquanto a região nova monta
  const [spaceFor, setSpaceFor] = useState<string | null>(null); // região que acabou de virar texto: o espaço do Espaço entra no texto
  const creating = useRef(false);
  const creatingTimer = useRef(0);
  const doneCreating = () => { clearTimeout(creatingTimer.current); creating.current = false; syncCruz(!!crossRef.current); };
  // botão matemático do ribbon com a cruz (sem edição): cria a região nela; o LaTeX entra na frente das teclas pendentes (ADENDO 06, 4.8)
  const onRibbonInsert = useRef<(latex: string, at?: { region: string; line?: number }) => void>(() => {});
  const [msg, setMsg] = useState('Clique na grade e digite para criar uma região.');

  // B10.6: resultados e gráfico aparecem sem nenhum clique
  useEffect(() => { const t = setTimeout(() => void recalc(doc.id), 0); return () => clearTimeout(t); }, [doc.id, doc.text, projectPath]);

  const pagina = (parsed.meta.pagina ?? {}) as { largura?: number; altura?: number; escala?: number };
  const pageW = Number(pagina.largura) || 1200;
  const pageH = Number(pagina.altura) || 1600;
  // escala do conteúdo das regiões (documento importado do SMath: 0,55); as posições não mudam (F-LAYOUT 4)
  const escala = Number(pagina.escala) > 0 ? Number(pagina.escala) : 1;

  // Áreas (ADENDO 05, E6): blocos area ... fim-area, na ordem do arquivo. Recolhida, as regiões de dentro
  // somem (mas continuam sendo avaliadas) e as de baixo sobem para ocupar o espaço.
  // quem é da área vale pela posição na tela, não pela ordem no arquivo (F17, blocos.ts)
  const areas = useMemo(() => areaSpans(regions, AREA_HEAD).map((sp) => {
    const r = regions.find((x) => x.seg.type === 'area' && x.id === sp.id)!;
    return { region: r, members: new Set(sp.members), top: sp.top, bottom: sp.bottom, collapsed: 'recolhida' in r.seg.attrs, locked: 'travada' in r.seg.attrs, titulo: r.seg.attrs.titulo ?? '' };
  }), [regions]);
  const [areaDrag, setAreaDrag] = useState<{ id: string; dy: number } | null>(null);
  const areaDragOff = useRef<(() => void) | null>(null);
  useEffect(() => () => areaDragOff.current?.(), []); // folha fechada no meio do arrasto
  /** Arrastar a linha de título leva a área inteira, com as regiões de dentro, na vertical (F17, R3). */
  const onAreaDown = (e: PointerEvent<HTMLDivElement>, a: (typeof areas)[number]) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const ids = [...a.members];
    const lowest = Math.min(a.top, ...fresh().filter((r) => ids.includes(r.id)).map((r) => num(r.seg, 'y'))); // o grupo para na borda de cima
    const delta = (ev: globalThis.PointerEvent) => Math.max(snap(ev.clientY - e.clientY), -lowest);
    const move = (ev: globalThis.PointerEvent) => { const dy = delta(ev); setAreaDrag({ id: a.region.id, dy }); setDrag({ ids, dx: 0, dy }); };
    // remoção garantida: soltar, gesto cancelado, folha fechada no meio (areaDragOff) ou prazo de 1 min sem soltar
    const off = () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', off);
      areaDragOff.current = null;
      setAreaDrag(null);
      setDrag(null);
    };
    const timer = window.setTimeout(off, 60_000);
    const up = (ev: globalThis.PointerEvent) => {
      off();
      const dy = delta(ev);
      if (!dy) return;
      // linhas da área e regiões de dentro, de trás para a frente (a linha de abertura muda de tamanho)
      for (const r of fresh().filter((x) => x.id === a.region.id || ids.includes(x.id)).sort((p, q) => q.start - p.start)) {
        const first = lines(r.seg.raw)[0];
        const next = r.seg.type === 'area' || r.seg.type === 'fim-area' ? withAttr(first, 'y', String(num(r.seg, 'y') + dy), false) : withPos(first, num(r.seg, 'x'), num(r.seg, 'y') + dy);
        edit(doc.id, r.start, r.start + first.length, next);
      }
    };
    areaDragOff.current?.();
    areaDragOff.current = off;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', off);
  };
  /** Quanto uma posição y sobe por causa das áreas recolhidas acima dela. */
  const shiftAt = (y: number, self?: string) => areas.reduce((acc, a) => (a.collapsed && a.bottom <= y && a.region.id !== self ? acc + Math.max(0, a.bottom - a.top - AREA_HEAD) : acc), 0);
  const hidden = (id: string) => areas.some((a) => a.collapsed && a.members.has(id));
  const locked = (id: string) => areas.some((a) => a.locked && a.members.has(id));

  const [menu, setMenu] = useState<MenuState>(null);
  /** Troca um atributo da linha de abertura (desativado, moldura, descricao, recolhida, travada). */
  const setAttr = (id: string, name: string, value: string | true | null) => {
    const r = byId(id);
    if (!r) return;
    const first = lines(r.seg.raw)[0];
    edit(doc.id, r.start, r.start + first.length, withAttr(first, name, value));
  };
  const regionMenu = (e: React.MouseEvent, r: Region) => {
    e.preventDefault();
    e.stopPropagation();
    const a = r.seg.attrs;
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: 'Recortar', run: () => copyRegions(menuIds(r.id), true) },
      { label: 'Copiar', run: () => copyRegions(menuIds(r.id), false) },
      { label: 'Apagar', run: () => removeRegions(menuIds(r.id)) },
      { label: attrOn(menuIds(r.id), 'desativado') ? 'Ativar avaliação' : 'Desativar avaliação', run: () => toggleAttr(menuIds(r.id), 'desativado') },
      { label: frameOn(menuIds(r.id)) ? 'Tirar moldura' : 'Moldura', run: () => toggleFrame(menuIds(r.id)) },
      ...(EVALUATED.has(r.seg.type) ? [{ label: 'Formato do resultado...', run: () => set({ formatDialog: { scope: 'region', docId: doc.id, regionId: r.id } }) }] : []),
      { label: 'Descrição...', run: async () => {
        const q = await useWorkspace.getState().ask({ title: 'Descrição da região', message: 'Comentário curto mostrado acima da região (vazio tira):', input: a.descricao ?? '', buttons: [{ id: 'ok', label: 'OK', primary: true }, { id: 'cancel', label: 'Cancelar' }] });
        if (q.id === 'ok') for (const id of menuIds(r.id)) setAttr(id, 'descricao', q.value.trim() || null); // a seleção toda (F16)
      } },
      ...(selected.size > 1 && selected.has(r.id) ? [
        { label: 'Alinhar na vertical (à esquerda)', run: () => alignRegions('x') },
        { label: 'Alinhar na horizontal (pelo topo)', run: () => alignRegions('y') },
      ] : []),
    ] });
  };
  const areaMenu = (e: React.MouseEvent, a: (typeof areas)[number]) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, items: [
      { label: a.collapsed ? 'Expandir área' : 'Recolher área', run: () => setAttr(a.region.id, 'recolhida', a.collapsed ? null : true) },
      { label: a.locked ? 'Destravar área' : 'Travar área', run: () => setAttr(a.region.id, 'travada', a.locked ? null : true) },
      { label: 'Renomear área...', run: async () => {
        const q = await useWorkspace.getState().ask({ title: 'Área', message: 'Título da área:', input: a.titulo, buttons: [{ id: 'ok', label: 'OK', primary: true }, { id: 'cancel', label: 'Cancelar' }] });
        if (q.id === 'ok') setAttr(a.region.id, 'titulo', q.value.trim() || null);
      } },
      { label: 'Desfazer área', run: () => removeRegions([a.region.id]) }, // tira as duas linhas; as regiões ficam onde estão (F17, R5)
    ] });
  };

  /** Inserir > Organizar > Área: envolve as regiões selecionadas (E6). */
  const wrapInArea = () => {
    const sel = fresh().filter((r) => selected.has(r.id) && r.seg.type !== 'area' && r.seg.type !== 'fim-area');
    if (!sel.length) return set({ status: 'Selecione as regiões que vão para dentro da área' });
    const t = textNow();
    const top = Math.max(0, snap(Math.min(...sel.map((r) => num(r.seg, 'y'))) - GRID));
    const bottom = snap(Math.max(...sel.map((r) => num(r.seg, 'y') + (sheet.current?.querySelector<HTMLElement>(`[data-region="${r.id}"]`)?.offsetHeight ?? GRID))) + GRID / 2);
    const id = nextId('area');
    let rest = t;
    for (const r of [...sel].sort((a, b) => b.start - a.start)) rest = rest.slice(0, r.start) + rest.slice(r.end);
    const at = sel.reduce((m, r) => Math.min(m, r.start), Infinity);
    const before = t.slice(0, at).length - sel.filter((r) => r.start < at).reduce((n, r) => n + (r.end - r.start), 0);
    const inner = sel.map((r) => r.seg.raw.replace(/\n*$/, '\n')).join('\n');
    const block = `\`\`\`area {#${id} titulo="Área" y=${top}}\n\`\`\`\n\n${inner}\n\`\`\`fim-area {#${id} y=${bottom}}\n\`\`\`\n`;
    edit(doc.id, 0, t.length, rest.slice(0, before) + block + rest.slice(before));
  };
  useEffect(() => { register('folha.area', { label: 'Área', run: wrapInArea }); return () => register('folha.area', { run: undefined }); });
  /** Moldura (ADENDO 05, E5) em todas as selecionadas de uma vez: se todas já têm, tira de todas (pedido do usuário, 14/11). */
  const menuIds = (id: string) => (selected.has(id) ? [...selected] : [id]); // menu numa região da seleção vale para a seleção toda
  // atributo sem valor (moldura, desativado) em todas as selecionadas: se todas já têm, tira de todas (F16, como a moldura)
  const attrOn = (ids: string[], name: string) => { const rs = fresh().filter((r) => ids.includes(r.id)); return rs.length > 0 && rs.every((r) => name in r.seg.attrs); };
  const toggleAttr = (ids: string[], name: string) => {
    const off = attrOn(ids, name);
    for (const r of fresh().filter((x) => ids.includes(x.id)).sort((a, b) => b.start - a.start)) setAttr(r.id, name, off ? null : true); // de trás para a frente
  };
  const frameOn = (ids: string[]) => attrOn(ids, 'moldura');
  const toggleFrame = (ids: string[]) => toggleAttr(ids, 'moldura');
  useEffect(() => {
    register('folha.moldura', { label: 'Moldura', run: () => (selected.size ? toggleFrame([...selected]) : set({ status: 'Moldura: selecione uma ou mais regiões' })) });
    return () => register('folha.moldura', { run: undefined });
  });

  const textNow = () => useWorkspace.getState().openDocs.find((x) => x.id === doc.id)?.text ?? '';
  const fresh = () => regionsOf(textNow());
  const byId = (id: string) => fresh().find((r) => r.id === id);

  const nextId = (prefix: string) => {
    const used = new Set(fresh().map((r) => r.id));
    let n = 1;
    while (used.has(`${prefix}-${n}`)) n++;
    return `${prefix}-${n}`;
  };
  const appendRegion = (type: string, x: number, y: number) => {
    const id = nextId(type === 'texto' || type === 'grafico' ? type : 'calc');
    const t = textNow();
    const sep = t.endsWith('\n\n') ? '' : t.endsWith('\n') ? '\n' : '\n\n';
    const [attrs, body] = type === 'grafico' ? [' largura=320 altura=240', NEW_GRAPH] : ['', '\n']; // gráfico 2D: 320 × 240 (ADENDO 06, 5.4)
    edit(doc.id, t.length, t.length, `${sep}\`\`\`${type} {#${id} x=${x} y=${y}${attrs}}\n${body}\`\`\`\n`);
    return id;
  };
  const removeRegions = (ids: string[]) => {
    // de trás para a frente, para as posições continuarem valendo
    for (const r of fresh().filter((x) => ids.includes(x.id)).sort((a, b) => b.start - a.start)) {
      const extra = textNow().slice(0, r.start).endsWith('\n\n') ? 1 : 0;
      edit(doc.id, r.start - extra, r.end, '');
    }
    setSelected(new Set());
  };

  /** Copiar e recortar (F14): os blocos das regiões vão para a área de transferência; recortar apaga, em um passo de desfazer. */
  const copyRegions = (ids: string[], cut: boolean, write?: (t: string) => void) => {
    const rs = fresh().filter((r) => ids.includes(r.id) && r.seg.type !== 'area' && r.seg.type !== 'fim-area');
    if (!rs.length) return;
    lastClip = clipText(rs.map((r) => r.seg.raw));
    if (write) write(lastClip);
    else void navigator.clipboard?.writeText(lastClip).catch(() => {});
    if (cut) removeRegions(rs.map((r) => r.id));
    const n = rs.length;
    set({ status: `${n === 1 ? '1 região' : `${n} regiões`} ${cut ? 'recortada' : 'copiada'}${n === 1 ? '' : 's'}` });
  };
  /** Colar (F14): na cruz, no ponto do menu ou, sem nenhum dos dois, no canto superior esquerdo da página, como no SMath (usuário, 19/11); as coladas ficam selecionadas. */
  const pasteRegions = (text: string, at?: { x: number; y: number }) => {
    const bs = clipBlocks(text || lastClip);
    if (!bs.length) return set({ status: 'Colar: o texto copiado não tem regiões da folha' });
    const rs = fresh();
    const where = at ?? crossRef.current ?? { x: GRID, y: GRID }; // primeiro ponto da grade: a moldura não fica cortada na borda
    const { text: add, ids } = placeBlocks(bs, new Set(rs.map((r) => r.id)), where);
    const t = textNow();
    edit(doc.id, t.length, t.length, `${t.endsWith('\n\n') ? '' : t.endsWith('\n') ? '\n' : '\n\n'}${add}`);
    setSelected(new Set(ids));
    setCross(null);
    sheet.current?.focus();
  };
  const pasteFromMenu = (at: { x: number; y: number }) => {
    const read = navigator.clipboard?.readText?.();
    if (!read) return pasteRegions('', at);
    void read.then((t) => pasteRegions(t, at), () => pasteRegions('', at));
  };

  /** Espaço numa região de cálculo com só um nome: vira região de texto, com a palavra, o espaço e o cursor no fim (A6-3). */
  const toText = (id: string, word: string) => {
    const r = byId(id);
    if (!r) return;
    const head = lines(r.seg.raw)[0].replace(/^```calc/, '```texto');
    edit(doc.id, r.start, r.bodyStart + r.seg.body.length, `${head}${word}\n`);
    setSpaceFor(id);
    setFocus({ id, line: -1 });
  };

  const writeLine = (id: string, i: number, raw: string) => {
    const r = byId(id);
    if (!r) return;
    const ls = lines(r.seg.body);
    let start = r.bodyStart;
    for (let k = 0; k < i; k++) start += ls[k].length;
    const cur = (ls[i] ?? '').replace(/\r?\n$/, '');
    const nl = (ls[i] ?? '').length - cur.length;
    if (raw === '') {
      if (ls.length <= 1) return removeRegions([id]); // região vazia some
      edit(doc.id, start, start + cur.length + nl, '');
      return;
    }
    edit(doc.id, start, start + cur.length, raw);
  };

  /** Deslocamento do grupo: para quando a região mais à esquerda ou a mais alta chega na borda, sem empilhar (BUG-022). */
  const groupDelta = (ids: string[], dx: number, dy: number) => {
    const rs = fresh().filter((x) => ids.includes(x.id));
    if (!rs.length) return { dx, dy };
    return { dx: Math.max(dx, -Math.min(...rs.map((r) => num(r.seg, 'x')))), dy: Math.max(dy, -Math.min(...rs.map((r) => num(r.seg, 'y')))) };
  };

  /** Grava a posição nova de cada região. */
  const place = (ids: string[], at: (r: Region) => [number, number]) => {
    // de trás para a frente: a linha de abertura muda de tamanho (x=60 vira x=100) e deslocaria as posições seguintes
    for (const r of fresh().filter((x) => ids.includes(x.id)).sort((a, b) => b.start - a.start)) {
      const first = lines(r.seg.raw)[0];
      edit(doc.id, r.start, r.start + first.length, withPos(first, ...at(r)));
    }
  };
  const moveRegions = (ids: string[], dx: number, dy: number) => place(ids, (r) => [pos(num(r.seg, 'x') + dx), pos(num(r.seg, 'y') + dy)]);
  /** Alinha as selecionadas: 'x' na vertical (mesmo x, o mais à esquerda), 'y' na horizontal (mesmo topo, o mais alto) (F-LAYOUT). */
  const alignRegions = (axis: 'x' | 'y') => {
    const ids = [...selected];
    const rs = fresh().filter((r) => ids.includes(r.id));
    if (rs.length < 2) return;
    const v = Math.min(...rs.map((r) => num(r.seg, axis)));
    place(ids, (r) => (axis === 'x' ? [v, num(r.seg, 'y')] : [num(r.seg, 'x'), v]));
  };

  const at = (e: { clientX: number; clientY: number }) => {
    const rect = sheet.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onSheetDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target !== sheet.current || e.button !== 0) return;
    // clique na folha enquanto a região nova monta: o campo dela desiste do foco (BUG-033), e as teclas seguintes são da folha
    if (creating.current) { doneCreating(); pendingKeys.current = []; }
    const p0 = at(e);
    let moved = false;
    const move = (ev: globalThis.PointerEvent) => {
      const p = at(ev);
      if (!moved && Math.hypot(p.x - p0.x, p.y - p0.y) < 4) return;
      moved = true;
      setBand({ x0: p0.x, y0: p0.y, x1: p.x, y1: p.y });
    };
    const up = (ev: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) {
        // seleção por retângulo
        const p = at(ev);
        const [l, r, t, b] = [Math.min(p0.x, p.x), Math.max(p0.x, p.x), Math.min(p0.y, p.y), Math.max(p0.y, p.y)];
        const hit = [...sheet.current!.querySelectorAll<HTMLElement>('[data-region]')].filter((el) => {
          const x = el.offsetLeft, y = el.offsetTop;
          return x < r && x + el.offsetWidth > l && y < b && y + el.offsetHeight > t;
        }).map((el) => el.dataset.region!);
        setSelected(new Set(hit));
        setBand(null);
        setCross(null);
      } else {
        // cursor em cruz no ponto da grade mais próximo (como no SMath)
        setSelected(new Set());
        setCross({ x: pos(p0.x), y: pos(p0.y) });
      }
      sheet.current?.focus();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Ctrl+clique em qualquer ponto da região soma ou tira ela da seleção, sem entrar em edição (F15). */
  const ctrlClick = (e: PointerEvent<HTMLDivElement>, id: string) => {
    if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return;
    e.preventDefault(); // nem o campo de dentro recebe o clique nem o foco
    e.stopPropagation();
    setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    setCross(null);
    sheet.current?.focus(); // sai da região em edição; Ctrl+C e Delete valem para a seleção
  };

  // arrastar pela moldura: move com encaixe na grade
  const onRegionDown = (e: PointerEvent<HTMLDivElement>, id: string) => {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    e.preventDefault();
    const ids = selected.has(id) ? [...selected] : [id];
    setSelected(new Set(ids));
    setCross(null);
    const p0 = { x: e.clientX, y: e.clientY };
    const move = (ev: globalThis.PointerEvent) => setDrag({ ids, ...groupDelta(ids, snap(ev.clientX - p0.x), snap(ev.clientY - p0.y)) });
    const up = (ev: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      const { dx, dy } = groupDelta(ids, snap(ev.clientX - p0.x), snap(ev.clientY - p0.y));
      if (dx || dy) moveRegions(ids, dx, dy);
      sheet.current?.focus();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  onRibbonInsert.current = (latex, back) => {
    if (creating.current) { pendingKeys.current.push({ key: '', latex }); return; } // região nova ainda montando: entra depois das teclas já digitadas
    if (back && byId(back.region)) { // catálogo: o campo saiu de edição quando o diálogo abriu; reabre a linha e insere no fim
      pendingKeys.current = [{ key: '', latex }];
      creating.current = true;
      creatingTimer.current = window.setTimeout(doneCreating, 2000);
      setFocus({ id: back.region, line: Math.max(back.line ?? 0, 0) });
      return;
    }
    const at = crossRef.current;
    if (!at) return;
    pendingKeys.current = [{ key: '', latex }];
    creating.current = true;
    creatingTimer.current = window.setTimeout(doneCreating, 2000); // prazo, como na tecla (F03)
    setFocus({ id: appendRegion('calc', at.x, at.y), line: 0 });
    setCross(null);
  };
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<string | { latex: string; region: string; line?: number }>).detail; if (typeof d === 'string') onRibbonInsert.current(d); else onRibbonInsert.current(d.latex, d); };
    window.addEventListener('prisma:inserir', on);
    return () => { window.removeEventListener('prisma:inserir', on); useWorkspace.getState().set({ folhaCruz: false }); }; // remoção garantida ao desmontar; a cruz some com a folha
  }, []);

  const onSheetKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== sheet.current) return;
    if (creating.current) { // campo ainda montando: guarda a tecla (inclusive Enter, Esc e Ctrl+G) para aplicar quando tiver foco
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); /* a tecla guardada não dispara também o atalho global (Ctrl+W fecharia o documento) */ pendingKeys.current.push({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey }); }
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) { e.preventDefault(); removeRegions([...selected]); return; }
    if (e.key === 'Escape') { setCross(null); setSelected(new Set()); return; }
    // Ctrl+A: todas as regiões visíveis; as de área recolhida ou travada ficam de fora, para Delete não apagar o que não se vê (F15)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      setCross(null);
      setSelected(new Set(fresh().filter((r) => r.seg.type !== 'area' && r.seg.type !== 'fim-area' && !hidden(r.id) && !locked(r.id)).map((r) => r.id)));
      return;
    }
    // Ctrl+Shift+seta esquerda alinha na vertical (à esquerda), Ctrl+Shift+seta acima na horizontal (pelo topo) (F-LAYOUT)
    if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowUp') && selected.size > 1) { e.preventDefault(); alignRegions(e.key === 'ArrowLeft' ? 'x' : 'y'); return; }
    // Enter com a cruz (sem região em edição) desce uma linha da grade, como no SMath (F-LAYOUT)
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && crossRef.current) { e.preventDefault(); setCross({ ...crossRef.current, y: crossRef.current.y + GRID }); return; }
    // setas movem a cruz um ponto da grade, sem sair da página (F15)
    const step = ({ ArrowLeft: [-GRID, 0], ArrowRight: [GRID, 0], ArrowUp: [0, -GRID], ArrowDown: [0, GRID] } as Record<string, [number, number]>)[e.key];
    if (step && crossRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      const c = crossRef.current;
      setCross({ x: Math.min(Math.max(0, c.x + step[0]), pageW - GRID), y: Math.min(Math.max(0, c.y + step[1]), pageH - GRID) });
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    e.preventDefault();
    const at = crossRef.current;
    if (!at) return;
    if (e.key === '"') { // " numa área vazia cria região de texto (B4)
      setFocus({ id: appendRegion('texto', at.x, at.y), line: -1 });
    } else if (e.key === '@') { // @ numa área vazia cria o gráfico 2D com o campo em edição (ADENDO 06, 5.4)
      newGraph(at);
      return;
    } else {
      pendingKeys.current = [{ key: e.key }];
      creating.current = true;
      creatingTimer.current = window.setTimeout(doneCreating, 2000); // prazo: se o campo não montar, a folha volta a aceitar teclas (F03)
      setFocus({ id: appendRegion('calc', at.x, at.y), line: 0 });
    }
    setCross(null);
  };

  /** Gráfico 2D novo, com o campo das séries em edição; o que se digitar até ele montar vai para o campo. */
  const newGraph = (at: { x: number; y: number }) => {
    pendingKeys.current = [];
    creating.current = true;
    creatingTimer.current = window.setTimeout(doneCreating, 2000); // prazo, como na tecla (F03)
    const id = appendRegion('grafico', at.x, at.y);
    setFocus({ id, line: 0 });
    setSelected(new Set([id]));
    setCross(null);
  };
  useEffect(() => {
    register('folha.grafico', { run: () => {
      const rs = fresh();
      newGraph(crossRef.current ?? { x: 40, y: rs.length ? snap(Math.max(...rs.map((r) => num(r.seg, 'y'))) + 60) : 40 }); // sem cruz: abaixo da última região
    } });
    return () => register('folha.grafico', { run: undefined });
  });
  const writeBody = (id: string, body: string) => { const r = byId(id); if (r) edit(doc.id, r.bodyStart, r.bodyStart + r.seg.body.length, body); };

  /** Enter: confirma e põe a cruz logo abaixo da região, como no SMath; o que se digitar cria a próxima (ADENDO 05). */
  const crossBelow = (id: string) => {
    const r = byId(id);
    if (!r) return;
    const el = sheet.current?.querySelector<HTMLElement>(`[data-region="${id}"]`);
    setSelected(new Set());
    setCross({ x: num(r.seg, 'x'), y: snap(num(r.seg, 'y') + (el?.offsetHeight ?? GRID) + GRID / 2) });
    sheet.current?.focus();
  };

  /** Shift+Enter: confirma e cria uma região logo abaixo, alinhada à esquerda (B4). */
  const regionBelow = (id: string) => {
    const r = byId(id);
    if (!r) return;
    const el = sheet.current?.querySelector<HTMLElement>(`[data-region="${id}"]`);
    const y = snap(num(r.seg, 'y') + (el?.offsetHeight ?? GRID) + GRID / 2);
    pendingKeys.current = [];
    setFocus({ id: appendRegion('calc', num(r.seg, 'x'), y), line: 0 });
  };

  const regionView = (r: Region) => {
    const b = r.seg;
    const moving = drag?.ids.includes(r.id);
    // prévia já encaixada na grade, igual ao que fica ao soltar
    const lift = shiftAt(num(b, 'y'));
    const style = moving ? { left: pos(num(b, 'x') + drag!.dx), top: pos(num(b, 'y') + drag!.dy) - lift } : { left: num(b, 'x'), top: num(b, 'y') - lift };
    const cls = [s.region, selected.has(r.id) ? s.regionOn : s.regionOff, 'desativado' in b.attrs && s.regionDisabled, 'moldura' in b.attrs && s.regionFrame].filter(Boolean).join(' ');
    const ls = lines(b.body).map((l) => l.replace(/\r?\n$/, ''));
    let content;
    if (EVALUATED.has(b.type)) {
      content = (ls.length ? ls : ['']).map((raw, i) => {
        const mine = focus?.id === r.id && focus.line === i;
        return (
          <div key={i} className={s.regionLine} data-line={i}>
            <MathLine raw={raw} isCheck={b.type === 'verificar'} result={result?.blocks[r.key]?.[i]} stale={stale} ctx={{ ...ctx, before: before(r.key, i) }} theme="dark" size={20} assist={{ items: itemsFor(r.key, i), auto: assistOn }}
              focused={mine} initialKeys={mine ? pendingKeys.current : undefined} onReady={doneCreating}
              onWrite={(w) => writeLine(r.id, i, w)}
              onToText={b.type === 'calc' && ls.length <= 1 ? (word) => toText(r.id, word) : undefined}
              onEnter={(shift) => { (document.activeElement as HTMLElement | null)?.blur?.(); if (shift) regionBelow(r.id); else crossBelow(r.id); }}
              onBackspaceEmpty={() => writeLine(r.id, i, '')}
              onFocus={() => { setSelected(new Set([r.id])); setCross(null); }}
              onExit={() => setFocus((f) => (f?.id === r.id ? null : f))} />
          </div>
        );
      });
    } else if (b.type === 'texto') {
      content = (
        <TextEditor markdown={b.body.trim()} autoFocus={focus?.id === r.id} typedBefore={spaceFor === r.id ? () => { setSpaceFor(null); return ` ${takeHeldKeys().filter((k) => k.key.length === 1 && !k.ctrlKey && !k.metaKey).map((k) => k.key).join('')}`; } : undefined} className={s.regionText}
          onChange={(md) => {
            const cur = byId(r.id);
            if (cur) edit(doc.id, cur.bodyStart, cur.bodyStart + cur.seg.body.length, md ? `${md}\n` : '');
          }} />
      );
    } else if (b.type === 'grafico' && isGraph2DBody(b.body)) {
      const mine = focus?.id === r.id;
      const select = () => { setSelected(new Set([r.id])); setCross(null); };
      content = (
        <Grafico2D data={result?.plots?.[r.key] as Graph2D | undefined} body={b.body} list={seriesOf(b.body)} width={num(b, 'largura', 320)} height={num(b, 'altura', 240)} theme="dark"
          tool={graphTool} active={selected.size === 1 && selected.has(r.id)} focused={mine} initialKeys={mine ? pendingKeys.current : undefined} onReady={doneCreating}
          onBody={(nb) => writeBody(r.id, nb)} onSeries={(l) => { const cur = byId(r.id); if (cur) writeBody(r.id, setSeries(cur.seg.body, l)); }}
          onResize={(w, h) => { setAttr(r.id, 'largura', String(w)); setAttr(r.id, 'altura', String(h)); }}
          onSelect={select} onFieldFocus={select} onExit={() => setFocus((f) => (f?.id === r.id ? null : f))}
          onEnter={() => { (document.activeElement as HTMLElement | null)?.blur?.(); crossBelow(r.id); }} />
      );
    } else if (b.type === 'grafico') {
      const pr = result?.plots?.[r.key];
      content = <Plot data={pr && !('tipo' in pr) ? pr : undefined} width={num(b, 'largura', 400)} height={num(b, 'altura', 200)} />;
    } else if (b.type === 'smath-original') {
      // região do SMath sem equivalente (E7.1): fica no lugar, com o aviso; o XML original está no bloco
      content = <div className={s.regionUnsupported}>{b.attrs.descricao ?? 'Não suportado (região do SMath)'}</div>;
    } else if (b.type === 'imagem') {
      content = <SheetImage dir={doc.path ? dirname(doc.path) : ''} path={b.body.trim()} width={num(b, 'largura', 0) || undefined} height={num(b, 'altura', 0) || undefined} />;
    } else if (b.type === 'tabela' && /^origem: smath/m.test(b.body)) {
      content = <div className={s.regionImported}>Tabela importada do SMath (os dados ainda não são mostrados)</div>;
    } else content = <pre className={s.regionPre}>{b.body}</pre>;
    return (
      <div key={r.key} data-region={r.id} className={cls} style={style} onPointerDownCapture={(e) => ctrlClick(e, r.id)} onPointerDown={(e) => onRegionDown(e, r.id)} onContextMenu={(e) => regionMenu(e, r)}
        {...(locked(r.id) ? ({ inert: '' } as object) : {})} /* área travada: nada de dentro recebe foco (E6) */ title={'desativado' in b.attrs ? 'Avaliação desativada' : undefined}>
        {b.attrs.descricao && b.type !== 'smath-original' && <div className={s.regionDesc}>{b.attrs.descricao}</div>}
        {escala !== 1 && b.type !== 'imagem' && b.type !== 'grafico' ? <div style={{ zoom: escala }}>{content}</div> : content /* imagem e gráfico já vêm no tamanho do SMath */}
      </div>
    );
  };

  const sel = regions.find((r) => selected.has(r.id));
  const graphSel = sel && selected.size === 1 && sel.seg.type === 'grafico' && isGraph2DBody(sel.seg.body) ? sel : null;
  const graphTool = useGraphTools(graphSel ? { body: graphSel.seg.body, write: (nb) => writeBody(graphSel.id, nb) } : null);
  const fns = regions.filter((r) => r.seg.type === 'funcao');
  const lhsLatex = (body: string) => { try { const l = parseLinear(body.trim().split('\n')[0]); return l.kind === 'def' ? nodeLatex(l.lhs) : ''; } catch { return ''; } };
  const unitMarkup = (u: string) => { try { return unitLatex(parseUnit(u)); } catch { return `\\mathrm{${u}}`; } };

  const command = (v: string) => {
    const ir = /^ir\s+(.+)$/.exec(v);
    if (v === 'calcular') run('calc.tudo');
    else if (ir) {
      const f = resolveLink(ir[1].trim(), doc.path); // mesma regra dos [[links]]: projeto, mesma pasta, caminho relativo
      if (f) void openFile(f); else setMsg(`Arquivo "${ir[1]}" não encontrado.`);
    } else set({ status: `Comando "${v}": ainda não disponível nesta versão` });
  };

  const sheetView = (
    <div className={s.sheetScroll}>
      <div ref={sheet} className={s.sheet} style={{ width: pageW, height: pageH }} tabIndex={0} aria-label="Folha"
        onPointerDown={onSheetDown} onKeyDown={onSheetKey}
        // Ctrl+C, Ctrl+X e Ctrl+V com a folha em foco (sem região em edição); dentro de um campo vale o do campo (F14)
        onCopy={(e) => { if (e.target !== sheet.current || !selected.size) return; e.preventDefault(); copyRegions([...selected], false, (t) => e.clipboardData.setData('text/plain', t)); }}
        onCut={(e) => { if (e.target !== sheet.current || !selected.size) return; e.preventDefault(); copyRegions([...selected], true, (t) => e.clipboardData.setData('text/plain', t)); }}
        onPaste={(e) => { if (e.target !== sheet.current) return; e.preventDefault(); pasteRegions(e.clipboardData.getData('text/plain')); }}
        onContextMenu={(e) => { // área vazia: colar no ponto do clique (F14) e formato do documento (F-CONFIG)
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          const p = at(e);
          setMenu({ x: e.clientX, y: e.clientY, items: [
            { label: 'Colar', run: () => pasteFromMenu({ x: pos(p.x), y: pos(p.y) }) },
            { label: 'Formato do documento...', run: () => set({ formatDialog: { scope: 'doc', docId: doc.id } }) },
          ] });
        }}>
        {regions.filter((r) => r.seg.type !== 'area' && r.seg.type !== 'fim-area' && !hidden(r.id)).map(regionView)}
        {areas.map((a) => {
          const top = a.top - shiftAt(a.top, a.region.id) + (areaDrag?.id === a.region.id ? areaDrag.dy : 0);
          return (
            <div key={a.region.key} data-area={a.region.id} className={s.area} style={{ top, height: a.collapsed ? AREA_HEAD : a.bottom - a.top }} onContextMenu={(e) => areaMenu(e, a)}>
              <div className={s.areaHead} onPointerDown={(e) => onAreaDown(e, a)} /* arrastar o título leva a área (F17) */>
                <button type="button" className={s.areaToggle} aria-label={a.collapsed ? 'Expandir área' : 'Recolher área'} aria-expanded={!a.collapsed}
                  onPointerDown={(e) => e.stopPropagation()} onClick={() => setAttr(a.region.id, 'recolhida', a.collapsed ? null : true)}>
                  <Icon name="chevron" size={14} stroke={2} className={a.collapsed ? undefined : s.areaOpen} />
                </button>
                <span className={s.areaTitle}>{a.titulo}</span>
                {a.locked && <Icon name="lock" size={12} stroke={2} />}
              </div>
            </div>
          );
        })}
        {cross && <div className={s.cross} style={{ left: cross.x, top: cross.y }} aria-hidden="true" />}
        {band && <div className={s.band} style={{ left: Math.min(band.x0, band.x1), top: Math.min(band.y0, band.y1), width: Math.abs(band.x1 - band.x0), height: Math.abs(band.y1 - band.y0) }} />}
      </div>
    </div>
  );

  return (
    <>
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      <LeftPanel doc={doc} className={s.left}>
        <PanelHeader title="Variáveis" aside={vars.length} />
        <div className={s.varsHead}><span>Nome</span><span>Valor</span><span>Unid.</span></div>
        {vars.map((v, i) => (
          <div key={v.name + i} className={s.varsRow}>
            <span><MathMarkup latex={idLatex(v.name)} theme="dark" /></span>
            <span>{fmtNumber(v.value)}</span>
            <span>{v.unit && <MathMarkup latex={unitMarkup(v.unit)} theme="dark" />}</span>
          </div>
        ))}
        <div className={s.gap} />
        <PanelHeader title="Funções nesta folha" />
        <div className={s.list}>
          {fns.length === 0 && <div className={s.note}>Nenhuma função definida aqui.</div>}
          {fns.map((f) => <Row key={f.key}><MathMarkup latex={lhsLatex(f.seg.body)} theme="dark" /></Row>)}
        </div>
      </LeftPanel>

      <main className={s.center}>
        {showSource ? <div className={s.withSource}>{sheetView}<SourceView doc={doc} /></div> : sheetView}
        <div className={s.cmdline}>
          <span>{msg}</span>
          <label>Comando:
            <input type="text" placeholder="digite um comando, ex.: ir string-3" aria-label="Comando"
              onKeyDown={(e) => { if (e.key === 'Enter' && e.currentTarget.value.trim()) { command(e.currentTarget.value.trim()); e.currentTarget.value = ''; } }} />
          </label>
        </div>
      </main>

      <aside className={s.right}>
        <PanelSplitter side="direito" />
        <PanelHeader title="Propriedades da região" />
        {sel ? <PropGrid rows={[['Região', sel.id], ...blockProps(sel.seg).filter(([k]) => !['Id', 'x', 'y', 'largura', 'altura'].includes(k)), ['Posição X', `${num(sel.seg, 'x')} px`], ['Posição Y', `${num(sel.seg, 'y')} px`], ['Selecionadas', String(selected.size)]]} />
          : <div className={s.note}>Clique numa região para editar. Arraste pela moldura para mover; arraste na área vazia para selecionar várias; Delete apaga.</div>}
      </aside>
    </>
  );
}
