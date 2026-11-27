# Prisma: instruções permanentes do agente

Lido em toda sessão, por qualquer modelo. Siga sempre.

## Como trabalhar (protocolo enxuto, decisão do usuário em 12/11: agilidade primeiro)

- Uma sessão, uma pasta, vários tickets em sequência. Sem worktree nova por ticket e sem sessão orquestradora: cada worktree custa 3 a 4 GB de disco e disputa a porta 1420.
- Tickets em `docs/TICKETS-CADERNO.md` (lote atual, 27/11) e `docs/TICKETS-FOLHA.md`. Leia só o ticket e os arquivos que ele cita; dos documentos, só a seção indicada (índice abaixo).
- Não varra o repositório. Para achar algo, use Grep ou o subagente `explorador`.
- Sonnet por padrão. Opus com plano só para desenho grande (ribbon, gráfico 2D, importação do `.sm`).
- Resposta final curta: o que mudou, arquivos, testes rodados. Sem recapitular passos.
- Onde paramos, pendências e preferências do usuário: `docs/CONTINUAR.md`. Leia no início de uma sessão nova.

## Disco: o projeto nunca passa de 60 GB (regra absoluta, decisão do usuário em 19/11)

O Prisma roda num VPS. A pasta do projeto, com `node_modules`, `src-tauri/target`, `test-results` e tudo o mais, **nunca** pode passar de 60 GB. Não há exceção, nem com pedido de pressa.

- `npm run espaco` mostra o tamanho. O `verify`, o `verify:full` e o `test:app` medem antes de começar e **param em 55 GB**: os 5 GB de folga são para uma compilação do Rust, que cresce GB de uma vez.
- Antes de qualquer compilação (`cargo`, `tauri build`, `tauri dev`) ou instalação (`npm install`, navegadores do Playwright), rode `npm run espaco`. A partir de 45 GB, limpe antes de seguir.
- Limpeza, da maior para a menor: `cargo clean --manifest-path src-tauri/Cargo.toml` (o `target` passa de 10 GB; ele se refaz na próxima compilação), `test-results/`, `playwright-report/`, `.vitest/`, `dist/`. O `verify` já guarda só as 5 últimas falhas do Playwright.
- Proibido: worktree, segunda cópia do repositório, `git clone` dentro do projeto, guardar instalador, `.zip`, vídeo ou dump dentro da pasta, e desligar ou contornar a medição dos scripts.
- Se não der para ficar abaixo de 55 GB sem apagar algo do usuário ou do git, pare e pergunte. Nunca apague arquivo versionado nem arquivo do usuário para ganhar espaço.
- A garantia física (pasta montada numa imagem de 60 GB) está em `docs/CONTINUAR.md`, seção "VPS".

## Índice dos documentos (na raiz)

SPEC · ADENDO-01 formatos · 02 edição visual · 03 testes · 04 abas · 05 semântica SMath ·
06 teclado/assistente/ribbon/gráficos · 07 caderno como documento (A4, estilos, imagens) · MANUTENCAO-01 engenharia · MANUTENCAO-02 robustez ·
`referencia-*.dc.html` (visual exato).
Conflito entre adendos: vale o de número maior. MANUTENCAO-* valem sempre e não mudam comportamento.

## Fluxo de cada ticket

1. Bug: primeiro o teste `BUG-<nº>` que falha, depois a correção na causa raiz. Funcionalidade: teste junto com o código (o essencial, não um por linha de tabela).
2. Durante o trabalho, rode direto na sessão só os testes ligados à mudança: `npx vitest related --run <arquivos>` e o spec do Playwright da área (`npx playwright test <arquivo>`). Sem subagente `testador` por ticket.
3. Anote em `CHANGELOG.md` (seção "Em andamento") uma linha do que mudou e do que ficou pendente. `tests/MATRIZ.md` e `docs/adendo-*.md` só quando muda comportamento combinado nos documentos; o `check-matriz` é aviso, não bloqueia.
4. Commit local `<ticket>: <resumo>`. O hook de pre-commit roda tipos e testes de unidade (segundos).
5. **Por versão, não por ticket:** quando o usuário pedir release ou push, rode `npm run verify:full`, o `revisor` no diff da versão e, se ele quiser, o Fable. Os achados viram uma lista para resolver de uma vez.
6. **Push só com autorização do usuário.**

## VPS: desenvolve, verifica e lança versão (decisão do usuário em 19/11; o PC dele fica fora)

- No Linux, o `verify` deixa para o Windows o que só vale lá: os testes de tempo (marcados `@tempo`; liste com `grep -rn @tempo src tests`), o `cargo test` e o `test:app`. O relatório mostra essas etapas como "só no Windows: roda no release.yml"; não são testes pulados. Nenhum limite muda.
- Imagens visuais por sistema: as do Windows em `tests/visual/__snapshots__/`, as do Linux em `tests/visual/__snapshots__/linux/`. Imagem nova ou trocada, de qualquer sistema, só com aprovação do usuário. As do Windows saem de um run do `.github/workflows/imagens-windows.yml` (artefato; `gh run download`).
- **Fechamento de versão no VPS = `npm run verify:full` do Linux verde + o run do `release.yml` verde.** O `release.yml` (windows-latest) roda o `cargo test`, os testes `@tempo`, os visuais do Windows e o `test:app` antes do `tauri build`; se algo falhar, a release não sai. Confira com `gh run list --workflow release.yml` e `gh run view <id> --log-failed` (os resultados ficam no artefato `test-results`), corrija e publique a tag de novo.
- Não instale Rust nem WebKitGTK no VPS. O Chromium do Playwright usa bibliotecas extraídas sem root em `~/.local/pw-libs` (`LD_LIBRARY_PATH`, já no `~/.bashrc` e no `.claude/settings.local.json`).

## Proibido sem autorização explícita do usuário

- Apagar, pular (`.skip`, `.only`, `fixme`) ou enfraquecer teste: tolerância, valor esperado, imagem aprovada. Se achar que o teste está errado, explique e pergunte.
- Mudar cor, medida ou texto de interface fora dos documentos.
- Mudar o formato dos arquivos do usuário ou tocar nos `.sm` originais.
- Emoji ou caractere como ícone (exceção: símbolos matemáticos nos botões que os inserem, ADENDO 06, 4.7).
- Ajustar o motor para imitar o SMath sem entender a causa. Divergência: investigue e explique antes (ex.: `fft` e a variável `i` do laço, ADENDO 05). Em dúvida, escreva o experimento e peça ao usuário para rodar no SMath. Não chute.

## Regras de código

- `<button>`, `<input>`, `<select>` só em `src/components/`; componentes recebem props, não acessam o store.
- Respeitar `scripts/check-camadas.ts` quando existir (MANUTENCAO-01, M5). Prettier e knip limpos. Arquivo com mais de 300 linhas só com justificativa no topo.
- Laço de parser com avanço garantido ou guarda de progresso; recursão com limite de profundidade.
- Nada chamado a cada tecla demora mais que alguns milissegundos, para qualquer entrada.
- `window.addEventListener` sempre com remoção garantida e prazo.
- Cores só de `src/styles/tokens.css`. Interface em pt-BR; código em inglês (exceto termos do formato).
- Na tela nunca aparecem `:=`, `^`, `_` ou `?` dentro de expressões.
- Arquivos do usuário: UTF-8 sem BOM, LF, ida e volta byte a byte idêntica.