// Texto do caderno editado já formatado (ADENDO 02, B1 e B7): TipTap, gravado como Markdown.
import { useEffect, useRef } from 'react';
import { useEditor, EditorContent, Extension, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { Markdown } from 'tiptap-markdown';
import { useWorkspace } from '../store/workspace';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

/**
 * Quebras de página do caderno em A4 (ADENDO 07, G1.2): espaço em cima de um parágrafo, título ou lista para ele
 * começar na página seguinte. Vai como decoração do ProseMirror, que não reescreve o Markdown nem entra no desfazer.
 */
const breaksKey = new PluginKey<{ list: string; set: DecorationSet }>('quebras');
const PageBreaks = Extension.create({
  name: 'quebras',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: breaksKey,
      state: {
        init: () => ({ list: '', set: DecorationSet.empty }),
        apply(tr, old) {
          const next = tr.getMeta(breaksKey) as { pos: number; px: number }[] | undefined;
          if (!next) return { list: old.list, set: old.set.map(tr.mapping, tr.doc) };
          const deco = next.flatMap(({ pos, px }) => {
            const node = tr.doc.nodeAt(pos);
            return node ? [Decoration.node(pos, pos + node.nodeSize, { style: `margin-top: ${px}px`, 'data-quebra': String(px) })] : [];
          });
          return { list: JSON.stringify(next), set: DecorationSet.create(tr.doc, deco) };
        },
      },
      props: { decorations: (state) => breaksKey.getState(state)?.set },
    })];
  },
});

/**
 * Imagem no texto do caderno (ADENDO 07, G3): no arquivo o caminho é relativo ao caderno (`cabos-cc_arquivos/imagem-1.png`);
 * para mostrar, `resolve` devolve a imagem pronta (data: URL). Sem resolver, mostra o aviso no lugar.
 */
const DocImage = Image.extend<{ resolve: ((src: string) => Promise<string>) | null; inline: boolean; allowBase64: boolean; HTMLAttributes: Record<string, unknown> }>({
  addOptions() { return { inline: false, allowBase64: false, HTMLAttributes: {}, resolve: null }; }, // as da extensão de imagem, mais o resolve
  // Sem desenhador de nó (addNodeView): com ele o TipTap desenha o documento inteiro duas vezes ao criar cada editor,
  // e um caderno de 1 MB passava a abrir em 1,2 s em vez de 0,44 s (C7-02 barrou a release da v0.10.0).
  // O img sai com o caminho em data-src; o complemento abaixo põe a imagem pronta depois de cada atualização.
  renderHTML({ HTMLAttributes }) {
    const { src, ...rest } = HTMLAttributes as { src?: string };
    return ['img', { ...rest, 'data-src': src ?? '', class: 'doc-image', draggable: 'false' }];
  },
  addProseMirrorPlugins() {
    const resolve = this.options.resolve;
    const fill = (root: HTMLElement) => {
      for (const img of root.querySelectorAll<HTMLImageElement>('img.doc-image[data-src]')) {
        const src = img.dataset.src ?? '';
        if (img.dataset.shown === src) continue; // já resolvida (o ProseMirror reaproveita o img enquanto o nó não muda)
        img.dataset.shown = src;
        if (!resolve || /^(data|https?):/.test(src)) { img.src = src; continue; }
        resolve(src).then((u) => { if (img.dataset.shown === src) img.src = u; }, () => { if (img.dataset.shown === src) { img.removeAttribute('src'); img.alt = `Imagem não encontrada: ${safeDecode(src)}`; } });
      }
    };
    return [new Plugin({ view: (view) => { fill(view.dom); return { update: (v) => fill(v.dom) }; } })];
  },
});

/** decodeURI sem lançar: um % solto num ![](...) escrito à mão fica como está. */
const safeDecode = (s: string) => { try { return decodeURI(s); } catch { return s; } };

/** Põe uma imagem no ponto do cursor do editor (Inserir > Imagem, G3). */
export function insertImage(ed: Editor, src: string): void {
  ed.chain().focus().setImage({ src }).run();
}

/** Aplica as quebras de página de um editor (posição do nó no documento e espaço em px); só despacha se mudou. */
export function setPageBreaks(ed: Editor, breaks: { pos: number; px: number }[]): void {
  if (ed.isDestroyed || breaksKey.getState(ed.state)?.list === JSON.stringify(breaks)) return;
  ed.view.dispatch(ed.state.tr.setMeta(breaksKey, breaks).setMeta('addToHistory', false));
}

/** Editor com foco mais recente: os botões do grupo Texto do ribbon agem nele. */
export let activeTextEditor: Editor | null = null;

/** [[nota]] / [[nota#id]] / [[nota|rótulo]] viram links prisma: no editor e voltam ao gravar. */
const toEditor = (md: string) => md.replace(/\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) => `[${label ?? target.split('#')[0]}](prisma:${encodeURI(target)})`);
const fromEditor = (md: string) =>
  md.replace(/\[([^\]]*)\]\(prisma:([^)]+)\)/g, (_, label: string, href: string) => {
    const target = decodeURI(href);
    return label === target.split('#')[0] ? `[[${target}]]` : `[[${target}|${label}]]`;
  });

type Props = {
  markdown: string;
  className?: string;
  autoFocus?: boolean;
  typedBefore?: () => string; // texto que a pessoa digitou antes do campo ter foco (A6-3): entra no fim, ao ganhar o foco automático
  onChange: (md: string) => void; // só quando o usuário edita
  resolveLink?: (target: string) => string | null;
  onOpenLink?: (target: string) => void;
  imageUrl?: (src: string) => Promise<string>; // imagem do texto pronta para mostrar (G3)
  onImageFile?: (file: File) => Promise<string | null>; // imagem colada ou arrastada: grava a cópia e devolve o caminho
};

export function TextEditor({ markdown, className, autoFocus, typedBefore, onChange, resolveLink, onOpenLink, imageUrl, onImageFile }: Props) {
  const cb = useRef({ onChange, resolveLink, onOpenLink, imageUrl, onImageFile });
  cb.current = { onChange, resolveLink, onOpenLink, imageUrl, onImageFile };
  const timer = useRef(0);
  const typedOnce = useRef(false);
  // último Markdown que editor e arquivo têm em comum: comparar com ele evita serializar o texto todo
  // a cada render (num .prsm de 1 MB isso sozinho passava de 400 ms, C7-02)
  const synced = useRef(markdown);

  const markLinks = (ed: Editor) => {
    ed.view.dom.querySelectorAll('a[href^="prisma:"]').forEach((a) => {
      const ok = cb.current.resolveLink?.(decodeURI(a.getAttribute('href')!.slice(7))) ?? true;
      a.classList.toggle('broken-link', !ok);
      a.setAttribute('title', ok ? 'Ctrl+clique para abrir' : 'Arquivo não encontrado');
    });
  };

  const dropImages = (view: EditorView, files: File[], pos: number, event: Event) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length || !cb.current.onImageFile) return false;
    event.preventDefault();
    void (async () => {
      for (const f of images) {
        const src = await cb.current.onImageFile!(f);
        if (!src || view.isDestroyed) continue;
        const node = view.state.schema.nodes.image.create({ src });
        view.dispatch(view.state.tr.insert(Math.min(pos, view.state.doc.content.size), node));
        pos += node.nodeSize;
      }
    })().catch((e: unknown) => useWorkspace.getState().set({ status: `Não foi possível inserir a imagem: ${e instanceof Error ? e.message : String(e)}` }));
    return true;
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Link.configure({ openOnClick: false, autolink: false, protocols: ['prisma'] }),
      Markdown.configure({ html: false, linkify: false, breaks: false, transformPastedText: true }),
      PageBreaks,
      DocImage.configure({ inline: true, resolve: (src) => cb.current.imageUrl?.(src) ?? Promise.reject(new Error('sem pasta')) }),
    ],
    content: toEditor(markdown),
    onCreate: ({ editor: ed }) => markLinks(ed),
    onFocus: ({ editor: ed }) => { activeTextEditor = ed; },
    onUpdate: ({ editor: ed }) => {
      markLinks(ed);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const md = fromEditor((ed.storage as { markdown: { getMarkdown(): string } }).markdown.getMarkdown());
        synced.current = md;
        cb.current.onChange(md);
      }, 300);
    },
    editorProps: {
      // imagem colada (Ctrl+V) ou arrastada para o texto: grava a cópia e põe no ponto (G3)
      // Word e Excel mandam, junto com o texto, uma imagem do trecho copiado: com texto no que foi colado, vale o texto
      handlePaste: (view, event) => (event.clipboardData?.types.some((t) => t === 'text/plain' || t === 'text/html') ? false : dropImages(view, [...(event.clipboardData?.files ?? [])], view.state.selection.from, event)),
      handleDrop: (view, event) => dropImages(view, [...(event.dataTransfer?.files ?? [])], view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.from, event),
      handleClickOn: (_view, _pos, _node, _nodePos, event) => {
        const a = (event.target as HTMLElement).closest('a');
        const href = a?.getAttribute('href');
        if (href?.startsWith('prisma:') && (event.ctrlKey || event.metaKey)) { cb.current.onOpenLink?.(decodeURI(href.slice(7))); return true; }
        return false;
      },
    },
  });

  // mudança vinda de fora (outra edição, arquivo alterado no disco): só aplica fora de edição
  useEffect(() => {
    if (!editor || editor.isFocused) return;
    if (markdown !== synced.current) { editor.commands.setContent(toEditor(markdown), false); synced.current = markdown; }
    markLinks(editor);
  }, [markdown, editor]);

  useEffect(() => {
    if (!autoFocus || !editor || editor.isFocused) return;
    // O TipTap só foca no quadro seguinte. As teclas guardadas são pegas quando o foco chega: pegas antes, a guarda
    // acabava e a tecla digitada nesse intervalo não ia para lugar nenhum (BUG-039: "batata casa" virava "batata asa").
    const take = () => {
      if (typedOnce.current) return; // uma vez só: o efeito pode rodar de novo antes do foco pegar
      typedOnce.current = true;
      const extra = typedBefore?.();
      if (extra) editor.commands.insertContent({ type: 'text', text: extra }); // como nó de texto: em string o HTML tiraria o espaço do começo
    };
    editor.once('focus', take);
    editor.commands.focus('end');
    return () => { editor.off('focus', take); };
  }, [autoFocus, editor]);

  useEffect(() => () => { clearTimeout(timer.current); if (activeTextEditor === editor) activeTextEditor = null; }, [editor]);

  return <EditorContent editor={editor} className={`prose-editor ${className ?? ''}`} />;
}
