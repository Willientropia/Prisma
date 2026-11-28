// Paginação do caderno em A4 na tela (ADENDO 07, G1.2): mede os elementos do fluxo e aplica o espaço de quebra.
import { useEffect, useState, type RefObject } from 'react';
import type { Editor } from '@tiptap/react';
import { setPageBreaks } from '../TextEditor';
import { geometry, pageBreaks, type Pagina } from './pagina';

type Flow = { el: HTMLElement; ed?: Editor; pos?: number };

/** Elementos do fluxo, na ordem: os blocos e, dentro de cada texto, os parágrafos, títulos e listas. */
function flowOf(art: HTMLElement): Flow[] {
  const out: Flow[] = [];
  for (const child of Array.from(art.children) as HTMLElement[]) {
    const ed = (child.querySelector('.ProseMirror') as (HTMLElement & { editor?: Editor }) | null)?.editor; // o TipTap guarda o editor no elemento
    if (!ed || ed.isDestroyed) { out.push({ el: child }); continue; }
    ed.state.doc.forEach((_node, pos) => {
      const el = ed.view.nodeDOM(pos);
      if (el instanceof HTMLElement) out.push({ el, ed, pos });
    });
  }
  return out;
}

const extraOf = (el: HTMLElement) => Number(el.dataset.quebra || 0);

function setBlockBreak(el: HTMLElement, px: number) {
  if (extraOf(el) === px) return;
  el.style.marginTop = px ? `${px}px` : '';
  if (px) el.dataset.quebra = String(px);
  else delete el.dataset.quebra;
}

/**
 * Liga a paginação no artigo do caderno quando o modo é A4 e devolve quantas folhas desenhar atrás dele.
 * Recalcula quando a altura do artigo muda (texto novo, bloco novo, imagem carregada); sem mudança, não escreve nada.
 */
export function usePagination(ref: RefObject<HTMLElement | null>, pagina: Pagina): number {
  const [pages, setPages] = useState(1);
  const key = `${pagina.a4}:${pagina.margins.join(',')}`;
  useEffect(() => {
    const art = ref.current;
    if (!art || !pagina.a4) return;
    const g = geometry(pagina);
    let frame = 0;
    // guarda de progresso: quebras que mudam a cada passada sem parar (um elemento que oscila na borda) param depois
    // de 20 passadas seguidas; a contagem recomeça quando uma passada não muda nada
    let streak = 0;
    const run = () => {
      frame = 0;
      if (streak > 20) return;
      const base = art.getBoundingClientRect().top;
      const flow = flowOf(art);
      const rects = flow.map((f) => f.el.getBoundingClientRect()); // lê tudo antes de escrever: um só cálculo de layout
      const need = pageBreaks(flow.map((f, i) => ({ top: rects[i].top - base, height: rects[i].height, extra: extraOf(f.el) })), g);
      const changed = flow.some((f, i) => extraOf(f.el) !== need[i]);
      streak = changed ? streak + 1 : 0;
      const byEditor = new Map<Editor, { pos: number; px: number }[]>();
      flow.forEach((f, i) => {
        if (!f.ed) return setBlockBreak(f.el, need[i]);
        const l = byEditor.get(f.ed) ?? [];
        if (need[i]) l.push({ pos: f.pos!, px: need[i] });
        byEditor.set(f.ed, l);
      });
      byEditor.forEach((l, ed) => setPageBreaks(ed, l));
      setPages(Math.max(1, Math.ceil(art.offsetHeight / g.step)));
    };
    const ro = new ResizeObserver(() => { if (!frame) frame = requestAnimationFrame(run); });
    ro.observe(art);
    run();
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      for (const f of flowOf(art)) if (f.ed) setPageBreaks(f.ed, []); else setBlockBreak(f.el, 0); // de volta ao contínuo
    };
    // a geometria muda só com o modo e as margens (key); pagina não entra para não reiniciar a cada render
  }, [ref, key]);
  return pages;
}
