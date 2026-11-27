# ADENDO 07: caderno como documento (página A4, estilos e imagens)

Decisões do usuário em 27/11/2026. Conflito com adendos anteriores: vale este (número maior).
Objetivo: o caderno fica mais parecido com um documento do Word, mais fácil e intuitivo de usar,
sem deixar de ser texto aberto (Markdown com blocos de cálculo, SPEC 3).

## G1. Dois modos de página, alternáveis

- **A4**: páginas separadas na tela, uma embaixo da outra, como no Word. Ao chegar ao fim da área útil
  de uma página, o conteúdo segue na próxima. É o padrão de caderno **novo**.
- **Contínuo**: a página branca sem quebras de hoje, para textos longos. É o modo dos cadernos que já existem.
  A página tem pelo menos a altura de uma folha A4 na mesma largura e cresce com o texto (pedido do usuário, 27/11).
- Alterna em **Exibir → Página A4** (botão ligado ou desligado). A escolha fica no arquivo e vale por documento.

### G1.1 Medidas do A4

| Medida | Valor | Na tela (96 px por polegada) |
|---|---|---|
| Papel | 210 × 297 mm | 794 × 1123 px |
| Margens | cima 1,2 cm, direita 1,4 cm, baixo 1,2 cm, esquerda 1,4 cm (a margem do caderno de antes; o usuário trocou a ABNT por ela em 27/11) | 45, 53, 45, 53 px |
| Outras margens | podem ser gravadas no arquivo (por exemplo ABNT: `margens: [3, 2, 2, 3]`) | |
| Espaço entre páginas na tela | | 24 px |

### G1.2 Quebras

- Um bloco (cálculo, função, verificação, gráfico) nunca é cortado: se não cabe no resto da página, começa
  na próxima. Um bloco mais alto que a página inteira começa numa página nova e passa da margem.
- O texto quebra entre parágrafos, títulos e itens de lista: um parágrafo que não cabe começa na próxima página.
  (Quebrar um parágrafo no meio, linha a linha, fica para depois.)
- As quebras só existem na tela e na impressão: o arquivo não guarda onde cada página começa.

## G2. Estilos do documento (Arial 12)

- O cabeçalho do arquivo guarda o estilo do documento: fonte e tamanho do corpo do texto.
- Padrão ABNT: **Arial 12 pt**, espaçamento 1,5, texto justificado, recuo de 1,25 cm na primeira linha do parágrafo.
  Títulos em negrito, na mesma fonte (nível 1: 14 pt; nível 2: 12 pt).
- **Início → Fonte**: Aumentar fonte e Diminuir fonte mudam o tamanho do corpo do documento inteiro,
  de 1 em 1 pt, entre 8 e 20 pt. Os títulos acompanham.
- Vale nos dois modos. Caderno sem estilo no cabeçalho continua com o visual de hoje.
- Fora do Windows, a Arial pode faltar: a tela usa a Liberation Sans ou a Arimo, que têm as mesmas medidas.
- Variações pontuais (cor, alinhamento de um parágrafo) entram depois como atributos curtos, num ticket próprio.

## G3. Imagens no texto

- Três jeitos de inserir: **Inserir → Imagem** (escolher o arquivo), **colar** (Ctrl+V de uma imagem copiada)
  e **arrastar** um arquivo de imagem para o texto.
- A imagem é copiada para a pasta `<nome do caderno>_arquivos/`, ao lado do caderno (a mesma pasta que a
  importação do SMath já usa na folha), com nome `imagem-1.png`, `imagem-2.jpg`... O arquivo original não é tocado.
- No texto fica a linha Markdown padrão: `![](cabos-cc_arquivos/imagem-1.png)`.
- Na página, a imagem ocupa no máximo a largura útil, mantendo a proporção.
- Caderno ainda não salvo (sem pasta): pede para salvar antes, porque a imagem precisa de uma pasta.
- Tamanho, legenda e alinhamento da imagem ficam para um ticket depois.

## G4. Formato no arquivo

Cabeçalho (frontmatter), duas linhas novas e opcionais:

```yaml
pagina: {formato: A4, margens: [1.2, 1.4, 1.2, 1.4]}   # cm: cima, direita, baixo, esquerda
estilo: {fonte: Arial, tamanho: 12}            # pt
```

- `pagina: {formato: continuo}` ou nenhuma linha `pagina`: modo contínuo.
- Sem `estilo`: o visual de hoje.
- Caderno novo nasce com as duas linhas (A4 e Arial 12).
- Caderno antigo continua com os mesmos bytes até a pessoa mudar o modo ou a fonte: aí só a linha muda.
- Imagem: Markdown padrão `![](caminho relativo)`.

## G5. Testes

| ID | Critério |
|---|---|
| G-01 | Caderno novo nasce em A4 com Arial 12; o cabeçalho tem `pagina` e `estilo` |
| G-02 | Exibir → Página A4 alterna entre A4 e contínuo e grava só a linha `pagina`; o resto do arquivo fica igual byte a byte |
| G-03 | No A4, conteúdo maior que uma página continua na próxima; nenhum bloco de cálculo cruza a quebra |
| G-04 | Caderno antigo (sem `pagina`) abre contínuo, igual a hoje |
| G-05 | Aumentar e Diminuir fonte mudam `estilo.tamanho` e o texto na tela, entre 8 e 20 pt |
| G-06 | Inserir → Imagem copia o arquivo para `<nome>_arquivos/` e grava `![](...)`; a imagem aparece na página |
| G-07 | Colar uma imagem (Ctrl+V) faz o mesmo que G-06 |
| G-08 | Caderno sem pasta: inserir imagem pede para salvar antes |
