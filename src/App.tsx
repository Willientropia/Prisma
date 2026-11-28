import { useEffect } from 'react';
import { AppMenu, ChoiceDialog, DocTabs, ExportDialog, FunctionSearch, StatusBar, TitleBar } from './shell/Shell';
import { Ribbon } from './shell/Ribbon';
import { CatalogHost } from './shell/CatalogHost';
import { FormatDialogHost } from './shell/FormatDialogHost';
import { Home } from './home/Home';
import { Caderno } from './editors/caderno/Caderno';
import { Folha } from './editors/folha/Folha';
import { Latex } from './editors/latex/Latex';
import { Biblioteca } from './editors/biblioteca/Biblioteca';
import { byShortcut, shortcutOf } from './commands/registry';
import { useWorkspace, activeDoc } from './store/workspace';
import s from './App.module.css';
import { applyPaineis, paineisOf } from './shell/paineis';

const EDITORS = { caderno: Caderno, folha: Folha, tex: Latex, lib: Biblioteca };

const editing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['MATH-FIELD', 'INPUT', 'TEXTAREA'].includes(t.tagName));

export function App() {
  const doc = useWorkspace(activeDoc);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { useWorkspace.getState().set({ menuOpen: false, exportOpen: false, fnSearchOpen: false, formatDialog: null }); return; }
      const cmd = byShortcut(shortcutOf(e));
      // Ctrl+Z e Ctrl+Y dentro de um campo (matemática, texto, linha de comando): o desfazer é o do próprio campo
      if ((cmd?.id === 'app.desfazer' || cmd?.id === 'app.refazer') && editing(e.target)) return;
      if (cmd?.run) { e.preventDefault(); cmd.run(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const config = useWorkspace((x) => x.config);
  useEffect(() => applyPaineis(paineisOf(config)), [config]); // larguras e painéis escondidos (pedido do usuário, 14/11)
  useEffect(() => void document.documentElement.toggleAttribute('data-caderno-escuro', config.caderno_escuro === true), [config]); // tokens.css
  useEffect(() => void document.documentElement.toggleAttribute('data-sem-grade', config.folha_grade === false), [config]); // editors.module.css

  const Editor = doc && EDITORS[doc.type];
  return (
    <div className={s.app}>
      {/* ADENDO 04: abas sempre logo abaixo da barra de título; o ribbon vem embaixo delas */}
      <TitleBar />
      <DocTabs />
      <Ribbon />
      <div className={s.body}>{doc && Editor ? <Editor key={doc.id} doc={doc} /> : <Home />}</div>
      <StatusBar />
      <AppMenu />
      <ExportDialog />
      <ChoiceDialog />
      <FormatDialogHost />
      <FunctionSearch />
      <CatalogHost />
    </div>
  );
}
