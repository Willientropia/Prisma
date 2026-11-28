// Conversor entre a sintaxe linear do arquivo (SPEC 3.4) e o LaTeX do MathLive (ADENDO 02, B2 e B9).
// Mais de 300 linhas: os dois leitores (linear e LaTeX) e os dois escritores dividem a mesma árvore e precisam mudar juntos (MANUTENCAO-01, decisão do usuário em 12/11).
// O arquivo guarda "S := 4 mm^2"; a tela mostra S ≔ 4 mm². toLinear(toLatex(x)) === x para a forma canônica.

// ---------- árvore comum ----------
export type UnitTerm = { name: string; exp?: string; div: boolean };
export type Unit = { one: boolean; terms: UnitTerm[] }; // one: começa com "1/" (ex.: 1/°C)
export type Node =
  | { t: 'num'; v: string } // sempre com ponto decimal
  | { t: 'id'; name: string } // V_mp, ρ_cu, ΔV
  | { t: 'qty'; n: Node; u: Unit } // 4 mm^2
  | { t: 'unit'; u: Unit } // unidade solta, com apóstrofo: x*'m, 'A/100 (F04); nome sem apóstrofo é sempre variável
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'neg'; a: Node }
  | { t: 'paren'; a: Node }
  | { t: 'call'; f: string; args: Node[] }
  | { t: 'mat'; rows: Node[][] }
  | { t: 'str'; v: string } // texto entre aspas (ADENDO 05, E4.1)
  | { t: 'idx'; a: Node; i: Node[] } // elemento de vetor ou matriz: v[2], M[2, 3] (ADENDO 05, E2.3)
  | { t: 'set'; a: Node; b: Node }; // atribuição dentro de argumento: for(i, range(1, 8), v[i] := i^2) (F05)
export type Line =
  | { kind: 'def'; lhs: Node; rhs: Node; show?: boolean; unit?: Unit; conv?: Node } // show: "x := expr = ?" (ADENDO 05, E2.1)
  | { kind: 'eval'; expr: Node; unit?: Unit; conv?: Node } // conv: conversão por expressão, "= ? 10^-6" (E4.3)
  | { kind: 'expr'; expr: Node };

export class MathSyntaxError extends Error {}
const fail = (msg: string): never => { throw new MathSyntaxError(msg); };

const REL = ['<', '<=', '>', '>=', '==', '!='];
const PREC: Record<string, number> = { '||': 0, '<': 1, '<=': 1, '>': 1, '>=': 1, '==': 1, '!=': 1, '+': 2, '-': 2, '*': 3, '/': 3, '^': 5 };
const prec = (n: Node): number => (n.t === 'bin' ? PREC[n.op] : n.t === 'neg' ? 4 : n.t === 'set' ? -1 : 6);

/** Funções nativas: nome reto na tela (SPEC 8.6). */
export const BUILTINS = new Set(['sqrt', 'abs', 'exp', 'ln', 'log', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'min', 'max', 'round', 'ceil', 'floor', 'sum', 'mean', 'root', 'integral', 'deriv', 'interp', 'polyroots', 'solve', 'det', 'inv', 'transpose', 'diff', 'nthroot']);

// ---------- linear: leitura ----------
type Tok = { k: 'num' | 'id' | 'op' | 'ws' | 'str'; v: string };
// nome: letras e algarismos; depois do primeiro "_" (índice) aceita também ponto: Relação_invest.Lucro (ADENDO 05);
// índice com qualquer outro caractere vai entre aspas: batata_"alo,oi" (A6-3). "||" é o ou (A6-3)
const TOKEN = /"[^"]*"|\s+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|:=|<=|>=|!=|==|\|\||[\p{L}°∞‰][\p{L}\p{N}%]*(?:_(?:"[^"]*"|[\p{L}\p{N}_.%]*))?|%|[+\-*/^()[\],;<>=?']/uy;

function lex(src: string): Tok[] {
  const s = src.replace(/[·×]/g, '*').replace(/−/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/≠/g, '!=').replace(/≔/g, ':=');
  const out: Tok[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < s.length) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(s);
    if (!m) fail(`Caractere inesperado: ${s[at]}`);
    const v = m![0];
    out.push(v.startsWith('"') ? { k: 'str', v: v.slice(1, -1) } : { k: /^\s/.test(v) ? 'ws' : /^\d/.test(v) ? 'num' : /^[\p{L}°%∞‰]/u.test(v) ? 'id' : 'op', v });
  }
  return out;
}

class LinearParser {
  i = 0;
  constructor(private toks: Tok[]) {}
  private skip() { while (this.toks[this.i]?.k === 'ws') this.i++; }
  peek(): Tok | undefined { this.skip(); return this.toks[this.i]; }
  isOp(v: string) { const t = this.peek(); return t?.k === 'op' && t.v === v; }
  eat(v: string) { if (!this.isOp(v)) fail(`Esperava "${v}"`); this.i++; }
  atEnd() { return this.peek() === undefined; }

  /** O que vem depois de "= ?": unidade ("mV", "%", "deg") ou, se não for, expressão ("10^-6"). */
  target(): { unit?: Unit; conv?: Node } {
    if (this.atEnd()) return {};
    const save = this.i;
    try { const unit = this.unit(); if (this.atEnd()) return { unit }; } catch { /* não é unidade */ }
    this.i = save;
    return { conv: this.expr() };
  }

  line(): Line {
    const e = this.expr();
    if (this.isOp(':=')) {
      this.i++;
      const rhs = this.expr();
      if (this.isOp('=')) { this.i++; this.eat('?'); const t = this.target(); this.end(); return { kind: 'def', lhs: e, rhs, show: true, ...t }; }
      this.end();
      return { kind: 'def', lhs: e, rhs };
    }
    if (this.isOp('=')) {
      this.i++;
      this.eat('?');
      const t = this.target();
      this.end();
      return { kind: 'eval', expr: e, ...t };
    }
    this.end();
    return { kind: 'expr', expr: e };
  }
  private end() { if (!this.atEnd()) fail(`Sobrou: ${this.toks.slice(this.i).map((t) => t.v).join('')}`); }

  /** Argumento de função: expressão ou atribuição ("v[i] := i^2" no corpo do for, F05). */
  private arg(): Node {
    const a = this.expr();
    if (!this.isOp(':=')) return a;
    this.i++;
    return { t: 'set', a, b: this.expr() };
  }

  private depth = 0; // aninhamento de parênteses e de "-"/"^" em cadeia: 2 000 "(" estouravam a pilha ao ler (F12, B17)
  private deeper<T>(f: () => T): T {
    if (++this.depth > MAX_DEPTH) fail('Expressão longa demais');
    try { return f(); } finally { this.depth--; }
  }
  expr(): Node {
    return this.deeper(() => {
      let a = this.rel();
      for (let t = this.peek(); t?.k === 'op' && t.v === '||'; t = this.peek()) { this.i++; a = { t: 'bin', op: '||', a, b: this.rel() }; }
      return a;
    });
  }
  private rel(): Node {
    const a = this.add();
    const t = this.peek();
    if (t?.k === 'op' && REL.includes(t.v)) { this.i++; return { t: 'bin', op: t.v, a, b: this.add() }; }
    return a;
  }
  private add(): Node {
    let a = this.mul();
    for (let t = this.peek(); t?.k === 'op' && (t.v === '+' || t.v === '-'); t = this.peek()) { this.i++; a = { t: 'bin', op: t.v, a, b: this.mul() }; }
    return a;
  }
  private mul(): Node {
    let a = this.implicit();
    for (let t = this.peek(); t?.k === 'op' && (t.v === '*' || t.v === '/'); t = this.peek()) { this.i++; a = { t: 'bin', op: t.v, a, b: this.implicit() }; }
    return a;
  }
  /**
   * Produto implícito, na ordem do math.js (A6-FIX2): "2x/3y" é (2x)/(3y) e "a/2x" é a/(2x); só número/número
   * seguido de nome ou "(" fica de fora do produto: 1/2x é (1/2)*x. BUG-020: número colado em nome (5A, 9j) é produto,
   * como o que se digita (F04); "5 A", com espaço, segue sendo quantidade. A6-LEITOR: 3(x), 2 sin(x), 2(a+b) e (a+b)(c+d) também.
   */
  private implicit(): Node {
    let a = this.unary();
    const neg = a.t === 'neg' && a.a.t === 'num'; // -2x é -(2*x)
    if (neg) a = (a as { a: Node }).a;
    let last: 'num' | 'paren' | 'other' = a.t === 'num' ? 'num' : a.t === 'paren' ? 'paren' : 'other';
    const tk = (o: number) => this.toks[this.i + o];
    const sep = () => (tk(0)?.k === 'ws' ? 1 : 0); // espaço entre os dois fatores
    let r2 = false;
    const w = tk(2)?.k === 'ws' ? 1 : 0; // "1/2 sin(x)": com espaço, só "(" ou função (nome seguido de "(") fica fora do produto; "1/2 x" é quantidade
    const open = (o: number) => tk(o)?.k === 'op' && tk(o).v === '(';
    if (last === 'num' && this.isOp('/') && tk(1)?.k === 'num' && (w ? open(3) || (tk(3)?.k === 'id' && open(4)) : tk(2)?.k === 'id' || open(2))) { // regra 2 do math.js
      this.i++;
      a = { t: 'bin', op: '/', a: neg ? { t: 'neg', a } : a, b: this.atom() };
      r2 = true;
    }
    // %, ‰ e ° colados no número são unidade (5% é 5 %, 5‰ é 5 ‰, 25°C é 25 °C), não o produto 5*%
    const t0 = tk(0);
    if (!r2 && last === 'num' && t0?.k === 'id' && (t0.v === '%' || t0.v === '‰' || t0.v.startsWith('°'))) {
      a = { t: 'qty', n: a, u: this.unit() };
      last = 'other';
    }
    for (;;) {
      const t = tk(sep());
      const call = tk(sep() + 1)?.k === 'op' && tk(sep() + 1).v === '(';
      const open = t?.k === 'op' && t.v === '(';
      // depois de número: nome colado, "(" ou função com espaço (2 sin(x)); depois de ")": "(", nome colado ou função
      if (last === 'other' || !(open || (t?.k === 'id' && (sep() === 0 || call)))) break;
      this.i += sep();
      const b = this.unary();
      a = { t: 'bin', op: '*', a, b };
      last = b.t === 'paren' ? 'paren' : 'other';
    }
    return neg && !r2 ? { t: 'neg', a } : a;
  }
  private unary(): Node {
    if (this.isOp('-')) { this.i++; return this.deeper(() => ({ t: 'neg', a: this.unary() })); }
    const a = this.atom();
    if (this.isOp('^')) { this.i++; return this.deeper(() => ({ t: 'bin', op: '^', a, b: this.unary() })); }
    return a;
  }
  /** Átomo seguido de índices: v[2], M[2, 3], v[range(2, 7)] (o "[" colado; "[1, 2]" sozinho é matriz). */
  private atom(): Node {
    let a = this.atom0();
    while (this.toks[this.i]?.k === 'op' && this.toks[this.i].v === '[') {
      this.i++;
      const idx = [this.expr()];
      while (this.isOp(',')) { this.i++; idx.push(this.expr()); }
      this.eat(']');
      a = { t: 'idx', a, i: idx };
    }
    return a;
  }
  private atom0(): Node {
    const t = this.peek();
    if (!t) return fail('Expressão incompleta');
    if (t.k === 'str') { this.i++; return { t: 'str', v: t.v }; }
    if (t.k === 'op' && t.v === "'") { // unidade explícita (um só termo; o expoente fica com o ^ do operador)
      this.i++;
      const id = this.toks[this.i];
      if (id?.k !== 'id') return fail('Unidade esperada');
      this.i++;
      return { t: 'unit', u: { one: false, terms: [{ name: id.v, div: false }] } };
    }
    if (t.k === 'num') {
      this.i++;
      const n: Node = { t: 'num', v: t.v };
      // número, espaço e unidade: "25 m", "0.0179 Ω*mm^2/m", "0.00393 1/°C"
      const ws = this.toks[this.i]?.k === 'ws';
      const nx = this.toks[this.i + 1];
      const unitAhead = nx && (nx.k === 'id' || (nx.k === 'num' && nx.v === '1' && this.toks[this.i + 2]?.v === '/'));
      if (ws && unitAhead && this.toks[this.i + 2]?.v !== '(') { this.i++; return { t: 'qty', n, u: this.unit() }; }
      return n;
    }
    if (t.k === 'id') {
      this.i++;
      if (this.toks[this.i]?.k === 'op' && this.toks[this.i].v === '(') {
        this.i++;
        const args: Node[] = [];
        if (!this.isOp(')')) { do { args.push(t.v === 'for' ? this.arg() : this.expr()); } while (this.isOp(',') && ++this.i); }
        this.eat(')');
        return { t: 'call', f: t.v, args };
      }
      return { t: 'id', name: t.v };
    }
    if (t.v === '(') { this.i++; const a = this.expr(); this.eat(')'); return { t: 'paren', a }; }
    if (t.v === '[') {
      this.i++;
      const rows: Node[][] = [[]];
      if (!this.isOp(']')) {
        for (;;) {
          rows[rows.length - 1].push(this.expr());
          if (this.isOp(',')) { this.i++; continue; }
          if (this.isOp(';')) { this.i++; rows.push([]); continue; }
          break;
        }
      }
      this.eat(']');
      // [[1, 2], [3, 4]] (forma do math.js, usada nos golden): cada vetor-linha é uma linha da matriz (F12, B16)
      const r0 = rows[0];
      if (rows.length === 1 && r0.length && r0.every((x) => x.t === 'mat' && x.rows.length === 1)) return { t: 'mat', rows: r0.map((x) => (x as { rows: Node[][] }).rows[0]) };
      return { t: 'mat', rows };
    }
    return fail(`Inesperado: ${t.v}`);
  }
  /** Unidade sem espaços: mm^2, Ω*mm^2/m, h/dia, 1/°C, %. */
  unit(): Unit {
    this.skip();
    const u: Unit = { one: false, terms: [] };
    let div = false;
    if (this.toks[this.i]?.v === '1' && this.toks[this.i + 1]?.v === '/') { u.one = true; div = true; this.i += 2; }
    for (;;) {
      const t = this.toks[this.i];
      if (t?.k !== 'id') return fail('Unidade esperada');
      this.i++;
      const term: UnitTerm = { name: t.v, div };
      if (this.toks[this.i]?.v === '^') {
        this.i++;
        let e = '';
        if (this.toks[this.i]?.v === '-') { e = '-'; this.i++; }
        const n = this.toks[this.i];
        if (n?.k !== 'num') return fail('Expoente da unidade');
        this.i++;
        term.exp = e + n.v;
      }
      u.terms.push(term);
      const op = this.toks[this.i];
      if (op?.k === 'op' && (op.v === '*' || op.v === '/') && this.toks[this.i + 1]?.k === 'id') { div = op.v === '/'; this.i++; continue; }
      return u;
    }
  }
}

// Escrita, LaTeX e motor descem a árvore por recursão: árvore funda demais (soma de milhares de termos) estouraria a pilha,
// e onde estoura muda com o JIT. O limite explícito garante a mensagem de linha ilegível sempre (A6-ROBUSTEZ-04).
const MAX_DEPTH = 600; // níveis da árvore (uns 600 termos numa soma); no Node o estouro começava entre 1000 e 2000 termos
function limitDepth<T>(root: T): T {
  const stack: [unknown, number][] = [[root, 0]];
  while (stack.length) { // sem recursão: a própria verificação não estoura
    const [n, d] = stack.pop()!;
    if (d > MAX_DEPTH) fail('Expressão longa demais');
    for (const v of Object.values(n as object)) if (v && typeof v === 'object') stack.push([v, d + 1]);
  }
  return root;
}
export const parseLinear = (s: string): Line => limitDepth(new LinearParser(lex(s)).line());
export const parseUnit = (s: string): Unit => { const p = new LinearParser(lex(s)); const u = p.unit(); if (!p.atEnd()) fail('Unidade inválida'); return u; };

// ---------- linear: escrita (forma canônica) ----------
const needParens = (child: Node, op: string, right: boolean) => {
  const cp = prec(child), pp = PREC[op];
  if (cp < pp) return true;
  if (cp === pp && right && (op === '-' || op === '/' || PREC[op] === 1)) return true;
  if (op === '^' && !right && cp === pp) return true;
  return false;
};

export function unitToLinear(u: Unit): string {
  return u.terms.map((t, i) => `${i === 0 ? (t.div ? '1/' : '') : t.div ? '/' : '*'}${t.name}${t.exp ? `^${t.exp}` : ''}`).join('');
}

/** 5 kV * 'A: grandeza vezes ou dividida por unidade solta continua grandeza (5 kV*A). Qualquer outro caso é operação comum. */
export function mulUnit(a: Node, op: string, b: Node): Node {
  if (a.t !== 'qty' || b.t !== 'unit' || (op !== '*' && op !== '/')) return { t: 'bin', op, a, b };
  return { t: 'qty', n: a.n, u: { one: a.u.one, terms: [...a.u.terms, ...b.u.terms.map((x) => ({ ...x, div: x.div !== (op === '/') }))] } };
}

/** Unidade solta na forma linear: cada termo leva o seu apóstrofo ('Ω*'mm^2/'m), porque o apóstrofo vale para um nome só. */
const unitMarked = (u: Unit) => u.terms.map((t, i) => `${i === 0 ? (t.div ? '1/' : '') : t.div ? '/' : '*'}'${t.name}${t.exp ? `^${t.exp}` : ''}`).join('');

export function nodeToLinear(n: Node): string {
  const wrap = (c: Node, op: string, right: boolean) => (needParens(c, op, right) ? `(${nodeToLinear(c)})` : nodeToLinear(c));
  switch (n.t) {
    case 'num': return n.v;
    case 'str': return `"${n.v}"`;
    case 'id': return n.name;
    case 'qty': return `${nodeToLinear(n.n)} ${unitToLinear(n.u)}`;
    case 'unit': return unitMarked(n.u);
    case 'neg': return `-${prec(n.a) < 4 ? `(${nodeToLinear(n.a)})` : nodeToLinear(n.a)}`;
    case 'paren': return `(${nodeToLinear(n.a)})`;
    case 'call': return `${n.f}(${n.args.map(nodeToLinear).join(', ')})`;
    case 'idx': return `${prec(n.a) < 6 ? `(${nodeToLinear(n.a)})` : nodeToLinear(n.a)}[${n.i.map(nodeToLinear).join(', ')}]`;
    case 'mat': return `[${n.rows.map((r) => r.map(nodeToLinear).join(', ')).join('; ')}]`;
    case 'set': return `${nodeToLinear(n.a)} := ${nodeToLinear(n.b)}`;
    case 'bin': {
      const a = wrap(n.a, n.op, false), b = wrap(n.b, n.op, true);
      return n.op === '*' || n.op === '/' || n.op === '^' ? `${a}${n.op}${b}` : `${a} ${n.op} ${b}`;
    }
  }
}

/** A linha sem o "= ?" e sem a conversão: definição com resultado volta a ser só definição; avaliação vira a expressão (BUG-040). */
export function withoutResult(l: Line): Line {
  if (l.kind === 'def') return { kind: 'def', lhs: l.lhs, rhs: l.rhs };
  if (l.kind === 'eval') return { kind: 'expr', expr: l.expr };
  return l;
}

export function lineToLinear(l: Line): string {
  const tgt = (x: { unit?: Unit; conv?: Node }) => (x.unit ? ` ${unitToLinear(x.unit)}` : x.conv ? ` ${nodeToLinear(x.conv)}` : '');
  if (l.kind === 'def') return `${nodeToLinear(l.lhs)} := ${nodeToLinear(l.rhs)}${l.show ? ` = ?${tgt(l)}` : ''}`;
  if (l.kind === 'eval') return `${nodeToLinear(l.expr)} = ?${tgt(l)}`;
  return nodeToLinear(l.expr);
}

// ---------- LaTeX: escrita ----------
const GREEK: [string, string][] = [
  ['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ε', 'varepsilon'], ['ζ', 'zeta'], ['η', 'eta'], ['θ', 'theta'],
  ['ι', 'iota'], ['κ', 'kappa'], ['λ', 'lambda'], ['μ', 'mu'], ['ν', 'nu'], ['ξ', 'xi'], ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'],
  ['τ', 'tau'], ['υ', 'upsilon'], ['φ', 'varphi'], ['χ', 'chi'], ['ψ', 'psi'], ['ω', 'omega'],
  ['Γ', 'Gamma'], ['Δ', 'Delta'], ['Θ', 'Theta'], ['Λ', 'Lambda'], ['Ξ', 'Xi'], ['Π', 'Pi'], ['Σ', 'Sigma'], ['Υ', 'Upsilon'], ['Φ', 'Phi'], ['Ψ', 'Psi'], ['Ω', 'Omega'],
];
const TO_CMD = new Map(GREEK);
const FROM_CMD = new Map<string, string>([...GREEK.map(([c, n]) => [n, c] as [string, string]), ['epsilon', 'ε'], ['phi', 'φ']]);
/** Ctrl+G (SMath): letra latina para a grega correspondente. */
export const LATIN_TO_GREEK: Record<string, string> = {
  a: 'α', b: 'β', g: 'γ', d: 'δ', e: 'ε', z: 'ζ', h: 'η', q: 'θ', i: 'ι', k: 'κ', l: 'λ', m: 'μ', n: 'ν', x: 'ξ', p: 'π', r: 'ρ', s: 'σ', t: 'τ', u: 'υ', f: 'φ', c: 'χ', y: 'ψ', w: 'ω',
  G: 'Γ', D: 'Δ', Q: 'Θ', L: 'Λ', X: 'Ξ', P: 'Π', S: 'Σ', U: 'Υ', F: 'Φ', Y: 'Ψ', W: 'Ω',
};
export const greekLatex = (ch: string) => (TO_CMD.has(ch) ? `\\${TO_CMD.get(ch)} ` : ch);

const chars = (s: string) => [...s].map((c) => (TO_CMD.has(c) ? `\\${TO_CMD.get(c)} ` : c === '%' ? '\\%' : c === '°' ? '\\degree ' : c === '∞' ? '\\infty ' : c === 'µ' ? '\\mu ' : c)).join('').trim();
/** Nome com índice reto: V_mp -> V_{\mathrm{mp}}. */
export function idLatex(name: string): string {
  const i = name.indexOf('_');
  return i <= 0 ? chars(name) : `${chars(name.slice(0, i))}_{\\mathrm{${chars(name.slice(i + 1).replace(/^"(.*)"$/, '$1'))}}}`;
}

/** defined: variáveis e funções já definidas (motor); isUnit: unidade conhecida (math.js). B4, reconhecimento de unidades. */
/** before: nomes definidos ANTES desta linha na ordem de avaliação (o "=" inteligente do ADENDO 05, E2.1). */
export type LatexCtx = { defined?: Set<string>; params?: Set<string>; isUnit?: (name: string) => boolean; before?: (name: string) => boolean };

const unitTermLatex = (t: UnitTerm) => `\\mathrm{${chars(t.name)}}${t.exp ? `^{${t.exp}}` : ''}`;
/** Unidade em azul (classe u) e divisão sempre como fração (B3). */
export function unitLatex(u: Unit): string {
  const num = u.terms.filter((t) => !t.div).map(unitTermLatex).join('\\cdot ');
  const den = u.terms.filter((t) => t.div).map(unitTermLatex).join('\\cdot ');
  return `\\class{u}{${den ? `\\frac{${num || '1'}}{${den}}` : num}}`;
}

/** 2e3 vira 2\text{e}3: o e reto marca o expoente; "e3" solto na tela seria o nome e3 (A6-FIX2). Com \mathrm{e} o MathLive troca por \times10^ ao digitar o operador seguinte. */
function numLatex(v: string) {
  const m = /^(.*?)([eE])([+-]?\d+)$/.exec(v);
  return (m ? m[1] : v).replace('.', '{,}') + (m ? `\\text{${m[2]}}${m[3]}` : '');
}

/** Há chamada de função do usuário (não nativa) em algum ponto da árvore? (BUG-028) */
const hasUserCall = (n: unknown): boolean =>
  !!n && typeof n === 'object' && (((n as Node).t === 'call' && !BUILTINS.has((n as { f: string }).f)) || Object.values(n).some(hasUserCall));

export function nodeLatex(n: Node, ctx: LatexCtx = {}): string {
  const L = (c: Node) => nodeLatex(c, ctx);
  const strip = (c: Node) => (c.t === 'paren' ? c.a : c);
  const wrap = (c: Node, op: string, right: boolean) => (needParens(c, op, right) ? `\\left(${L(c)}\\right)` : L(c));
  switch (n.t) {
    case 'num': return numLatex(n.v);
    case 'str': return `\\text{"${n.v.replace(/[\\{}]/g, '')}"}`; // reto, entre aspas
    case 'id': {
      const user = ctx.defined?.has(n.name) || ctx.params?.has(n.name) || ctx.before?.(n.name); // before vem do texto da folha: vale mesmo antes do motor responder (2.5: x5 depois de x=)
      if (n.name === 'i' && !user) return '\\mathbf{i}'; // unidade imaginária: negrito reto (ADENDO 05, E2.3)
      if (n.name === '𝐢' || n.name === '𝐞') return `\\class{imag}{\\mathbf{${n.name === '𝐢' ? 'i' : 'e'}}}`; // símbolo próprio
      const known = !ctx.defined || user || n.name === 'pi' || n.name === 'π' || n.name === 'e'; // o motor lê π como pi (BUG-024)
      return known ? idLatex(n.name) : `\\class{undef}{${idLatex(n.name)}}`;
    }
    case 'qty': {
      // "2 x" com x variável definida (ou parâmetro): variável, como o motor lê (F04: variável definida vence a unidade);
      // senão, nome que não é unidade conhecida é variável (não definida, se for o caso); o resto é unidade
      const single = n.u.terms.length === 1 && !n.u.one && !n.u.terms[0].exp ? n.u.terms[0].name : null;
      const asVar = single && (ctx.defined?.has(single) || ctx.params?.has(single));
      const unknown = single && !asVar && ctx.isUnit && !ctx.isUnit(single);
      return `${L(n.n)}\\,${asVar ? idLatex(single!) : unknown ? L({ t: 'id', name: single! }) : unitLatex(n.u)}`;
    }
    case 'unit': return unitLatex(n.u);
    case 'neg': return `-${prec(n.a) < 4 ? `\\left(${L(n.a)}\\right)` : L(n.a)}`;
    case 'paren': return `\\left(${L(n.a)}\\right)`;
    case 'mat': return `\\begin{bmatrix}${n.rows.map((r) => r.map(L).join('&')).join('\\\\')}\\end{bmatrix}`;
    case 'idx': return `{${L(n.a)}}_{\\lbrack ${n.i.map(L).join(';\\,')}\\rbrack}`; // índice de elemento: colchetes finos (E5)
    case 'set': return `${L(n.a)}\\;\\coloneq\\;${L(n.b)}`; // no corpo do for: v[i] ≔ i² (F05)
    case 'call': {
      if (n.f === 'sqrt' && n.args.length === 1) return `\\sqrt{${L(strip(n.args[0]))}}`;
      if (n.f === 'abs' && n.args.length === 1) return `\\left\\lvert ${L(n.args[0])}\\right\\rvert`;
      if (n.f === 'nthroot' && n.args.length === 2) return `\\sqrt[${L(strip(n.args[1]))}]{${L(strip(n.args[0]))}}`;
      // A6-2 (2.2): integral e soma com variável viram a estrutura visual; a variável é do cálculo, nunca "não definida"
      const [body, v, lo, hi] = n.args;
      if ((n.f === 'integral' || n.f === 'sum') && n.args.length === 4 && v.t === 'id') {
        const inner = { ...ctx, params: new Set([...(ctx.params ?? []), v.name]) };
        const B = (x: Node) => nodeLatex(x, inner);
        if (n.f === 'integral') return `\\int_{${L(lo)}}^{${L(hi)}}${B(body)}\\mathrm{d}${idLatex(v.name)}`;
        return `\\sum_{${idLatex(v.name)}=${L(lo)}}^{${L(hi)}}${prec(body) < 3 ? `\\left(${B(body)}\\right)` : B(body)}`;
      }
      // BUG-028: o campo do MathLive pareia errado \operatorname{sin}( com g(t) dentro (some o "(" de g); \left( \right) ele desenha certo
      const [o, c] = (BUILTINS.has(n.f) || n.f === 'for') && n.args.some(hasUserCall) ? ['\\left(', '\\right)'] : ['(', ')']; // for: \operatorname{for}, como as nativas
      // diff(f, x[, ponto]) na tela é o operador d/dx (ADENDO 06, 4.7; A6-5), com barra de avaliação no ponto; x é do cálculo (BUG-026)
      if (n.f === 'diff' && (n.args.length === 2 || n.args.length === 3) && v.t === 'id') {
        const B = (x: Node) => nodeLatex(x, { ...ctx, params: new Set([...(ctx.params ?? []), v.name]) });
        const d = `\\frac{\\mathrm{d}}{\\mathrm{d}${idLatex(v.name)}}\\left(${B(strip(body))}\\right)`;
        return lo ? `\\left.${d}\\right|_{${idLatex(v.name)}=${L(lo)}}` : d;
      }
      if (n.f === 'for' && n.args.length === 3 && body.t === 'id') { // for(i, range, corpo): i é a variável do laço, não a unidade imaginária (F05)
        const B = (x: Node) => nodeLatex(x, { ...ctx, params: new Set([...(ctx.params ?? []), body.name]) });
        return `\\operatorname{for}${o}${n.args.map(B).join(';\\,')}${c}`;
      }
      const name = BUILTINS.has(n.f) ? `\\operatorname{${n.f}}` : idLatex(n.f);
      return `${name}${o}${n.args.map(L).join(';\\,')}${c}`; // ΔV(L; I; S): ponto e vírgula separa argumentos (B4)
    }
    case 'bin': {
      if (n.op === '/') return `\\frac{${L(strip(n.a))}}{${L(strip(n.b))}}`;
      if (n.op === '^') return `${wrap(n.a, '^', false)}^{${L(strip(n.b))}}`;
      const a = wrap(n.a, n.op, false), b = wrap(n.b, n.op, true);
      const op = { '*': '\\cdot ', '+': '+', '-': '-', '<': '<', '>': '>', '<=': '\\le ', '>=': '\\ge ', '==': '=', '!=': '\\ne ', '||': '\\lor ' }[n.op] ?? n.op;
      return `${a}${op}${b}`;
    }
  }
}

const paramsOf = (lhs: Node) => new Set(lhs.t === 'call' ? lhs.args.flatMap((a) => (a.t === 'id' ? [a.name] : [])) : []);

const tgtLatex = (x: { unit?: Unit; conv?: Node }) => (x.unit ? `\\,${unitLatex(x.unit)}` : x.conv ? `\\,${nodeLatex(x.conv)}` : '');

export function lineToLatex(l: Line, ctx: LatexCtx = {}): string {
  if (l.kind === 'def') {
    const inner = { ...ctx, params: new Set([...(ctx.params ?? []), ...paramsOf(l.lhs)]) };
    const lhs = l.lhs.t === 'id' ? idLatex(l.lhs.name) : nodeLatex(l.lhs, { ...inner, defined: undefined });
    return `${lhs}\\;\\coloneq\\;${nodeLatex(l.rhs, inner)}${l.show ? `=?${tgtLatex(l)}` : ''}`;
  }
  if (l.kind === 'eval') return `${nodeLatex(l.expr, ctx)}=?${tgtLatex(l)}`;
  return nodeLatex(l.expr, ctx);
}

// ---------- LaTeX: leitura (o que o MathLive produz) ----------
type LTok = { k: 'cmd' | 'ch' | 'open' | 'close' | 'sup' | 'sub' | 'amp'; v: string };
const SPACES = new Set([',', ';', ':', '!', ' ', 'quad', 'qquad', 'thinspace', 'enspace']);

function llex(src: string): LTok[] {
  const out: LTok[] = [];
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+|.)/.exec(src.slice(i));
      if (!m) return fail('Comando incompleto: \\ no fim'); // "a\" colado: era TypeError (F12, B17)
      i += m[0].length;
      if (/^[a-zA-Z]/.test(m[1])) while (src[i] === ' ') i++;
      if (!SPACES.has(m[1])) out.push({ k: 'cmd', v: m[1] });
      // \text{...}: o espaço é parte do texto ("3º Harmônica"), não separador (T03)
      if (m[1] === 'text' && src[i] === '{') {
        out.push({ k: 'open', v: '{' });
        for (i++; i < src.length && src[i] !== '}'; i++) {
          if (src[i] === '\\' && /[ {}\\]/.test(src[i + 1] ?? '')) i++; // "\ " é espaço; "\{" e "\\" são o próprio caractere
          out.push({ k: 'ch', v: /\s|~/.test(src[i]) ? ' ' : src[i] });
        }
        out.push({ k: 'close', v: '}' });
        i++;
      }
      continue;
    }
    i++;
    if (/\s|~/.test(c)) continue;
    out.push(c === '{' ? { k: 'open', v: c } : c === '}' ? { k: 'close', v: c } : c === '^' ? { k: 'sup', v: c } : c === '_' ? { k: 'sub', v: c } : c === '&' ? { k: 'amp', v: c } : { k: 'ch', v: c });
  }
  return out;
}

const isLetter = (t?: LTok) => !!t && ((t.k === 'ch' && /^[\p{L}°‰]$/u.test(t.v)) || (t.k === 'cmd' && (FROM_CMD.has(t.v) || t.v === 'degree' || t.v === 'mu')));
const letterOf = (t: LTok) => (t.k === 'ch' ? t.v : t.v === 'degree' ? '°' : FROM_CMD.get(t.v) ?? (t.v === 'mu' ? 'μ' : ''));
const isDigit = (t?: LTok) => t?.k === 'ch' && /^\d$/.test(t.v);
const OPS: Record<string, string> = { '+': '+', '-': '-', '−': '-', '*': '*', cdot: '*', times: '*', '/': '/', '<': '<', '>': '>', le: '<=', leq: '<=', ge: '>=', geq: '>=', ne: '!=', neq: '!=', lt: '<', gt: '>', '≤': '<=', '≥': '>=', '≠': '!=', '=': '==', lor: '||', vee: '||', '∨': '||' };
const opOf = (t?: LTok) => (t ? OPS[t.v] : undefined);
const isColoneq = (t?: LTok) => !!t && ((t.k === 'cmd' && (t.v === 'coloneq' || t.v === 'coloneqq')) || (t.k === 'ch' && (t.v === '≔' || t.v === ':')));

class LatexParser {
  i = 0;
  constructor(private t: LTok[], private depth = 0) {}
  peek(o = 0) { return this.t[this.i + o]; }
  next() { return this.t[this.i++]; }
  atEnd() { return this.i >= this.t.length; }
  /** Conteúdo de {grupo} (ou um token só). */
  group(): LTok[] {
    const t = this.next();
    if (!t) return fail('Grupo esperado');
    if (t.k !== 'open') return [t];
    let depth = 1;
    const start = this.i;
    while (this.i < this.t.length) {
      const x = this.t[this.i++];
      if (x.k === 'open') depth++;
      else if (x.k === 'close' && --depth === 0) return this.t.slice(start, this.i - 1);
    }
    return fail('Chave sem fechamento');
  }
  sub(toks: LTok[]) { // cada grupo aninhado é um nível: limite como o da leitura linear (F12, B17)
    if (this.depth >= MAX_DEPTH) fail('Expressão longa demais');
    return new LatexParser(toks, this.depth + 1);
  }

  line(): Line {
    const e = this.expr();
    if (isColoneq(this.peek())) {
      if (this.peek()!.v === ':' && this.peek(1)?.v === '=') this.i++;
      this.i++;
      const rhs = this.expr();
      if (this.peek()?.v === '=' && this.peek(1)?.v === '?') {
        this.i += 2;
        return { kind: 'def', lhs: e, rhs, show: true, ...this.done(this.targetFrom()) };
      }
      return { kind: 'def', lhs: e, rhs: this.done(rhs) };
    }
    if (this.peek()?.v === '=' && this.peek(1)?.v === '?') {
      this.i += 2;
      return { kind: 'eval', expr: e, ...this.done(this.targetFrom()) };
    }
    return { kind: 'expr', expr: this.done(e) };
  }
  private done<T>(x: T): T { if (!this.atEnd()) fail('Expressão incompleta'); return x; }
  /** Depois de "=?": unidade ou expressão de conversão (E4.3). */
  targetFrom(): { unit?: Unit; conv?: Node } {
    if (this.atEnd()) return {};
    const save = this.i;
    try { const unit = this.unitFrom(); if (this.atEnd()) return { unit }; } catch { /* não é unidade */ }
    this.i = save;
    return { conv: this.expr() };
  }

  expr(): Node {
    let a = this.rel();
    for (let op = opOf(this.peek()); op === '||'; op = opOf(this.peek())) { this.i++; a = { t: 'bin', op, a, b: this.rel() }; }
    return a;
  }
  private rel(): Node {
    const a = this.add();
    const op = opOf(this.peek());
    if (op && PREC[op] === 1 && !(this.peek()!.v === '=' && this.peek(1)?.v === '?')) { this.i++; return { t: 'bin', op, a, b: this.add() }; }
    return a;
  }
  private add(): Node {
    let a = this.mul();
    for (let op = opOf(this.peek()); op === '+' || op === '-'; op = opOf(this.peek())) { this.i++; a = { t: 'bin', op, a, b: this.mul() }; }
    return a;
  }
  /** O class{...} que começa aqui tem esta classe (u, undef, imag)? Não consome nada. */
  private classIs(name: string): boolean {
    const save = this.i;
    try { this.i++; return this.sub(this.group()).plain() === name; } catch { return false; } finally { this.i = save; }
  }
  private startsAtom(t?: LTok) {
    if (!t) return false;
    if (t.k === 'close' || t.k === 'amp' || t.k === 'sup' || t.k === 'sub') return false;
    if (opOf(t) || isColoneq(t)) return false;
    if (t.k === 'ch' && (t.v === ')' || t.v === ']' || t.v === '|' || t.v === ',' || t.v === ';' || t.v === '?')) return false;
    if (t.k === 'cmd' && ['right', 'end', '\\'].includes(t.v)) return false;
    return true;
  }
  private mul(): Node {
    let a = this.unary();
    for (let last = -1; ; ) {
      if (this.i === last) return fail('Expressão inválida'); // guarda de progresso (T01)
      last = this.i;
      const op = opOf(this.peek());
      if (op === '*' || op === '/') { this.i++; a = mulUnit(a, op, this.unary()); continue; }
      if (this.startsAtom(this.peek())) { a = { t: 'bin', op: '*', a, b: this.unary() }; continue; } // justaposição: 2(x+1)
      return a;
    }
  }
  private nest = 0; // "-" e \sin em cadeia não passam por sub(): contam aqui, somados aos grupos (revisão da v0.9.0)
  private deeper<T>(f: () => T): T {
    if (this.depth + ++this.nest > MAX_DEPTH) fail('Expressão longa demais');
    try { return f(); } finally { this.nest--; }
  }
  private unary(): Node {
    if (opOf(this.peek()) === '-') { this.i++; return this.deeper(() => ({ t: 'neg', a: this.unary() })); }
    let a = this.atom();
    while (this.peek()?.k === 'sup') { this.i++; a = { t: 'bin', op: '^', a, b: this.sub(this.group()).exprAll() }; }
    return a;
  }
  /** Argumento de \sin sem parênteses: o fator seguinte; número colado em nome vai junto (\sin 2x é sin(2x)). */
  fnArg(): Node {
    return this.deeper(() => {
      const a = this.unary();
      return a.t === 'num' && isLetter(this.peek()) ? { t: 'bin', op: '*', a, b: this.unary() } : a;
    });
  }
  exprAll(): Node { const e = this.expr(); return this.done(e); }
  /** Argumento de função: expressão ou atribuição com ≔ fora de chaves e parênteses (corpo do for, F05). */
  argAll(): Node {
    let d = 0;
    for (let k = 0; k < this.t.length; k++) {
      const x = this.t[k];
      if (x.k === 'open' || (x.k === 'ch' && (x.v === '(' || x.v === '[')) || (x.k === 'cmd' && x.v === 'left')) d++;
      else if (x.k === 'close' || (x.k === 'ch' && (x.v === ')' || x.v === ']')) || (x.k === 'cmd' && x.v === 'right')) d--;
      else if (d === 0 && isColoneq(x)) {
        const skip = x.v === ':' && this.t[k + 1]?.v === '=' ? 2 : 1;
        return { t: 'set', a: this.sub(this.t.slice(0, k)).exprAll(), b: this.sub(this.t.slice(k + skip)).exprAll() };
      }
    }
    return this.exprAll();
  }

  /** Nome: letras seguidas (ΔV, HSP), com índice opcional (_{mp}). */
  private name(): string {
    let s = '';
    for (;;) {
      const t = this.peek();
      if (isLetter(t)) { s += letterOf(this.next()); continue; }
      if (s && isDigit(t)) { s += this.next().v; continue; } // R1, xy2pol, log10: dígito depois de letra faz parte do nome (T02)
      if (s && t?.k === 'cmd' && t.v === '%') { this.i++; s += '%'; continue; } // Z%_modulo: % depois de letra é parte do nome, como no arquivo (F05)
      if (t?.k === 'cmd' && (t.v === 'mathrm' || t.v === 'operatorname' || t.v === 'text' || t.v === 'mathit' || t.v === 'mathbf')) { this.i++; s += this.sub(this.group()).plain(); continue; }
      break;
    }
    if (this.peek()?.k === 'sub') { this.i++; const idx = this.sub(this.group()).plain(); s += /^[\p{L}\p{N}_.%]*$/u.test(idx) ? `_${idx}` : `_"${idx}"`; }
    return s;
  }
  /** Texto de um grupo (índice, \mathrm{...}): letras, dígitos e gregas. */
  plain(): string {
    let s = '';
    while (!this.atEnd()) {
      const t = this.next();
      if (t.k === 'ch') s += t.v;
      else if (t.k === 'cmd' && (t.v === 'mathrm' || t.v === 'text' || t.v === 'operatorname')) s += this.sub(this.group()).plain();
      else if (t.k === 'cmd' && FROM_CMD.has(t.v)) s += FROM_CMD.get(t.v);
      else if (t.k === 'cmd' && t.v === 'degree') s += '°';
      else if (t.k === 'cmd' && t.v === '%') s += '%';
      else if (t.k === 'open' || t.k === 'close') continue;
      else fail(`Inesperado no nome: \\${t.v}`);
    }
    return s;
  }
  /** Unidade a partir daqui: \class{u}{...}, \unit{...}, ou letras (4mm^2 digitado sem classificação). */
  unitFrom(): Unit {
    const t = this.peek();
    if (t?.k === 'cmd' && t.v === 'class') { this.i++; this.group(); return this.unitPow(this.sub(this.group()).unitBody()); }
    if (t?.k === 'cmd' && t.v === 'unit') { this.i++; return this.unitPow(this.sub(this.group()).unitBody()); }
    return this.unitBody(true);
  }
  /** Expoente digitado fora do grupo da unidade: \class{u}{\mathrm{mm}}^{2}. */
  private unitPow(u: Unit): Unit {
    if (this.peek()?.k === 'sup' && u.terms.length) { this.i++; u.terms[u.terms.length - 1].exp = this.sub(this.group()).plain(); }
    return u;
  }
  unitBody(stopAtOps = false): Unit {
    const u: Unit = { one: false, terms: [] };
    const term = (div: boolean) => {
      const t = this.peek();
      let name = '';
      if (t?.k === 'cmd' && t.v === '%') { this.i++; name = '%'; }
      else if (t?.k === 'cmd' && t.v === 'mathrm') { this.i++; name = this.sub(this.group()).plain(); }
      else while (isLetter(this.peek())) name += letterOf(this.next());
      if (!name) fail('Unidade esperada');
      const tt: UnitTerm = { name, div };
      if (this.peek()?.k === 'sup') { this.i++; tt.exp = this.sub(this.group()).plain(); }
      u.terms.push(tt);
    };
    const t = this.peek();
    if (t?.k === 'cmd' && t.v === 'frac') {
      this.i++;
      const num = this.sub(this.group()).unitBody();
      const den = this.sub(this.group()).unitBody();
      if (num.terms.length === 0) u.one = true;
      u.terms.push(...num.terms, ...den.terms.map((x) => ({ ...x, div: !x.div })));
      return u;
    }
    if (isDigit(t) && t!.v === '1' && this.peek(1)?.v === '/') { this.i += 2; u.one = true; term(true); }
    else if (isDigit(t) && t!.v === '1' && this.t.length === 1) { this.i++; return u; } // numerador "1" de \frac{1}{°C}
    else term(false);
    if (stopAtOps) return u;
    for (;;) {
      const op = opOf(this.peek());
      if (op === '*' || op === '/') { this.i++; term(op === '/'); continue; }
      if (isLetter(this.peek()) || this.peek()?.v === 'mathrm') { term(false); continue; }
      return u;
    }
  }

  /** Expoente da notação científica logo depois do número: \text{e}3, \text{e}-3 (A6-FIX2). Sem dígitos, não consome nada. */
  private sciExp(): string {
    const t = this.t, i = this.i;
    if (!(t[i]?.k === 'cmd' && ['text', 'mathrm', 'operatorname'].includes(t[i].v) && t[i + 1]?.k === 'open' && /^[eE]$/.test(t[i + 2]?.v ?? '') && t[i + 3]?.k === 'close')) return '';
    let j = i + 4, sign = '';
    if (t[j]?.v === '+' || t[j]?.v === '-' || t[j]?.v === '−') sign = t[j++].v === '+' ? '+' : '-';
    if (!isDigit(t[j])) return '';
    let d = '';
    while (isDigit(t[j])) d += t[j++].v;
    this.i = j;
    return t[i + 2].v + sign + d;
  }

  private atom(): Node {
    const t = this.peek();
    if (!t) return fail('Expressão incompleta');
    if (t.k === 'cmd' && t.v === 'placeholder') return fail('Expressão incompleta');
    // número: 11,5 / 11.5 / 11{,}5, opcionalmente seguido de unidade
    if (isDigit(t) || (t.k === 'ch' && t.v === '.')) {
      let v = '';
      for (;;) {
        const x = this.peek();
        if (isDigit(x)) { v += this.next().v; continue; }
        if ((x?.v === '.' || x?.v === ',') && isDigit(this.peek(1))) { this.i++; v += '.'; continue; }
        if (x?.k === 'open' && this.peek(1)?.v === ',' && this.peek(2)?.k === 'close' && isDigit(this.peek(3))) { this.i += 3; v += '.'; continue; }
        break;
      }
      if (!/\d/.test(v)) return fail('Número incompleto'); // "." solto não consome nada: sem isto o mul() girava para sempre (T01)
      v += this.sciExp();
      const n: Node = { t: 'num', v };
      const nx = this.peek();
      // F04: só unidade marcada (\class{u}, \unit), % e grau depois do número; letras soltas são um nome (9j = 9·j)
      const unitNext = (nx?.k === 'cmd' && ((nx.v === 'class' && this.classIs('u')) || nx.v === 'unit' || nx.v === '%' || nx.v === 'degree')) || (nx?.k === 'ch' && nx.v === '°');
      if (unitNext) {
        const save = this.i;
        const nameAhead = isLetter(nx) ? this.sub(this.t.slice(this.i)).nameLen() : 0;
        // letras seguidas de "(" são chamada de função (2 f(x)), não unidade
        if (!(nameAhead && (this.t[this.i + nameAhead]?.v === '(' || (this.t[this.i + nameAhead]?.v === 'left')))) {
          try { const u = this.unitFrom(); if (this.i - save >= nameAhead) return { t: 'qty', n, u }; } catch { /* não é unidade */ } // 2R1: nome com dígito não é unidade (T02)
          this.i = save;
        }
      }
      return n;
    }
    if (t.k === 'cmd') {
      switch (t.v) {
        case 'frac': {
          this.i++;
          const num = this.group(), den = this.group();
          const dv = derivVar(num, den);
          const nx = this.peek();
          // sem corpo logo depois (fim, operador, ·), é divisão: a variável d sobre dx continua d/dx (revisão da v0.8.0)
          const bodyNext = !!nx && !opOf(nx) && !['close', 'sup', 'sub', 'amp'].includes(nx.k) && !(nx.k === 'cmd' && ['cdot', 'times', 'right', 'coloneq', 'coloneqq'].includes(nx.v)) && !(nx.k === 'ch' && [')', ']', ';', ','].includes(nx.v));
          if (dv && bodyNext) { // d/dx: derivada (A6-5); corpo entre parênteses, ou digitado sem eles, até o fim do termo
            const body = (nx?.k === 'ch' && nx.v === '(') || (nx?.k === 'cmd' && nx.v === 'left') ? this.atom() : this.mul();
            return { t: 'call', f: 'diff', args: [body.t === 'paren' ? body.a : body, { t: 'id', name: this.sub(dv).nameAll() }] };
          }
          return { t: 'bin', op: '/', a: this.sub(num).exprAll(), b: this.sub(den).exprAll() };
        }
        case 'sqrt': {
          this.i++;
          if (this.peek()?.k === 'ch' && this.peek()!.v === '[') { // raiz n-ésima: \sqrt[n]{x}
            this.i++;
            const from = this.i;
            while (!this.atEnd() && !(this.peek()!.k === 'ch' && this.peek()!.v === ']')) this.i++;
            const n = this.sub(this.t.slice(from, this.i)).exprAll();
            this.i++;
            return { t: 'call', f: 'nthroot', args: [this.sub(this.group()).exprAll(), n] };
          }
          return { t: 'call', f: 'sqrt', args: [this.sub(this.group()).exprAll()] };
        }
        case 'int': case 'sum': return this.bigOp(t.v);
        case 'infty': this.i++; return { t: 'id', name: '∞' };
        case 'class': {
          this.i++;
          const cls = this.sub(this.group()).plain();
          const body = this.group();
          if (cls === 'imag') return { t: 'id', name: body.some((x) => x.k === 'ch' && x.v === 'e') ? '𝐞' : '𝐢' };
          if (cls === 'u') return { t: 'unit', u: this.unitPow(this.sub(body).unitBody()) }; // unidade solta: 'm (F04)
          return this.sub(body).exprAll();
        }
        case 'left': return this.fence();
        case 'lvert': case 'vert': { this.i++; const a = this.until((x) => x.k === 'cmd' && (x.v === 'rvert' || x.v === 'vert')); return { t: 'call', f: 'abs', args: [a] }; }
        case 'begin': {
          this.i++;
          this.group();
          const rows: Node[][] = [[]];
          let cell: LTok[] = [];
          const push = () => { if (cell.length) rows[rows.length - 1].push(this.sub(cell).exprAll()); cell = []; };
          while (!this.atEnd()) {
            const x = this.next();
            if (x.k === 'cmd' && x.v === 'end') { this.group(); break; }
            if (x.k === 'amp') { push(); continue; }
            if (x.k === 'cmd' && x.v === '\\') { push(); rows.push([]); continue; }
            cell.push(x);
          }
          push();
          return { t: 'mat', rows: rows.filter((r) => r.length) };
        }
      }
      if (isLetter(t) || ['mathrm', 'operatorname', 'mathit', 'text', 'mathbf'].includes(t.v)) return this.named(); // \mathbf{i}: BUG-007
      if (['sin', 'cos', 'tan', 'ln', 'log', 'exp', 'min', 'max', 'det', 'arcsin', 'arccos', 'arctan'].includes(t.v)) {
        this.i++;
        const f = t.v.replace(/^arc/, 'a');
        // \sin x colado de outro programa: o argumento sem parênteses é o fator seguinte (era sin(), F12, B16)
        const nx = this.peek();
        if (!nx) return fail(`Argumento esperado depois de \\${t.v}`);
        if (!((nx.k === 'ch' && nx.v === '(') || (nx.k === 'cmd' && nx.v === 'left'))) return { t: 'call', f, args: [this.fnArg()] };
        return this.callArgs(f);
      }
      return fail(`Comando não suportado: \\${t.v}`);
    }
    if (isLetter(t)) return this.named();
    if (t.k === 'ch' && t.v === '(') { this.i++; const a = this.until((x) => x.k === 'ch' && x.v === ')'); return { t: 'paren', a }; }
    if (t.k === 'ch' && t.v === '|') { this.i++; const a = this.until((x) => x.k === 'ch' && x.v === '|'); return { t: 'call', f: 'abs', args: [a] }; }
    if (t.k === 'open') return this.sub(this.group()).exprAll();
    return fail(`Inesperado: ${t.v}`);
  }
  /** ∫_a^b f dx -> integral(f, x, a, b); Σ_{i=a}^b f -> sum(f, i, a, b) (o corpo da soma vai até o fim do termo). */
  private bigOp(kind: 'int' | 'sum'): Node {
    this.i++;
    let lo: LTok[] | null = null, hi: LTok[] | null = null;
    for (let k = 0; k < 2; k++) {
      const t = this.peek();
      if (t?.k === 'sub' && !lo) { this.i++; lo = this.group(); } else if (t?.k === 'sup' && !hi) { this.i++; hi = this.group(); }
    }
    if (!lo || !hi) return fail('Limites esperados');
    if (kind === 'sum') {
      const eq = lo.findIndex((x) => x.k === 'ch' && x.v === '=');
      if (eq < 0) return fail('Índice da soma esperado: i = início');
      const v = this.sub(lo.slice(0, eq)).nameAll();
      const a = this.sub(lo.slice(eq + 1)).exprAll(), b = this.sub(hi).exprAll();
      const body = this.mul();
      return { t: 'call', f: 'sum', args: [body.t === 'paren' ? body.a : body, { t: 'id', name: v }, a, b] };
    }
    // procura o \mathrm{d} que fecha esta integral (as de dentro têm o seu); só fora de chaves, para não confundir com a unidade "dia".
    // O MathLive junta a variável digitada ao d: \mathrm{dx}.
    let depth = 0, braces = 0, j = this.i;
    for (; j < this.t.length; j++) {
      const x = this.t[j];
      braces += x.k === 'open' ? 1 : x.k === 'close' ? -1 : 0;
      if (x.k === 'cmd' && x.v === 'int') depth++;
      if (braces === 0 && x.k === 'cmd' && x.v === 'mathrm' && this.t[j + 1]?.k === 'open' && this.t[j + 2]?.v === 'd') { if (depth === 0) break; depth--; }
    }
    if (j >= this.t.length) return fail('Integral sem dx');
    const body = this.sub(this.t.slice(this.i, j)).exprAll();
    let end = j + 3, v = '';
    while (end < this.t.length && this.t[end].k !== 'close') end++; // letras coladas ao d, dentro do \mathrm{...}
    if (end > j + 3) v = this.sub(this.t.slice(j + 3, end)).plain();
    this.i = end + 1;
    return { t: 'call', f: 'integral', args: [body, { t: 'id', name: v || this.nameAll(true) }, this.sub(lo).exprAll(), this.sub(hi).exprAll()] };
  }
  /** Nome que ocupa todo o resto (variável do cálculo); com `rest`, só o que vem agora. */
  private nameAll(rest = false): string {
    const s = this.name();
    if (!s || (!rest && !this.atEnd())) fail('Nome da variável esperado');
    return s;
  }
  nameLen(): number { const s = this.i; this.name(); return this.i - s; }
  private named(): Node {
    const n = this.name();
    if (!n) return fail('Nome esperado'); // \mathrm{} vazio virava nome vazio (F12, B16)
    const nx = this.peek();
    if ((nx?.k === 'ch' && nx.v === '(') || (nx?.k === 'cmd' && nx.v === 'left' && this.peek(1)?.v === '(')) return this.callArgs(n);
    return { t: 'id', name: n };
  }
  private callArgs(f: string): Node {
    const open = this.next();
    if (open.k === 'cmd' && open.v === 'left') this.next();
    const isClose = (x: LTok) => (x.k === 'ch' && x.v === ')') || (x.k === 'cmd' && x.v === 'right');
    const toks: LTok[] = [];
    let depth = 0;
    while (!this.atEnd()) {
      const x = this.next();
      if ((x.k === 'cmd' && x.v === 'left') || (x.k === 'ch' && x.v === '(')) depth++;
      if (isClose(x)) { if (depth === 0) { if (x.k === 'cmd') this.next(); break; } depth--; }
      toks.push(x);
    }
    // argumentos separados por ";" (tela) ou "," fora de número
    const args: LTok[][] = [[]];
    let d = 0;
    toks.forEach((x, k) => {
      if (x.k === 'open' || (x.k === 'cmd' && x.v === 'left') || (x.k === 'ch' && x.v === '(')) d++;
      if (x.k === 'close' || (x.k === 'cmd' && x.v === 'right') || (x.k === 'ch' && x.v === ')')) d--;
      const sepComma = x.v === ',' && !(isDigit(toks[k - 1]) && isDigit(toks[k + 1]));
      if (d === 0 && x.k === 'ch' && (x.v === ';' || sepComma)) args.push([]); else args[args.length - 1].push(x);
    });
    const filled = args.filter((a) => a.length);
    if (f === 'el' && filled.length < 2) return fail('Índice esperado entre os colchetes'); // {v}_{\lbrack \rbrack} virava el(v) (F12, B16)
    return { t: 'call', f, args: filled.map((a) => (f === 'for' ? this.sub(a).argAll() : this.sub(a).exprAll())) }; // atribuição só no corpo do for
  }
  private fence(): Node {
    this.i++; // \left
    const open = this.next();
    if (open.v === 'lvert' || open.v === '|' || open.v === 'vert') { const a = this.until((x) => x.k === 'cmd' && x.v === 'right', true); return { t: 'call', f: 'abs', args: [a] }; }
    const a = this.until((x) => x.k === 'cmd' && x.v === 'right', true);
    // \left. d/dx(f) \right|_{x=ponto}: derivada no ponto (A6-5); outro \left. ... \right continua parênteses
    if (open.v === '.' && this.peek()?.k === 'sub' && a.t === 'call' && a.f === 'diff' && a.args.length === 2) {
      this.i++;
      const g = this.group();
      const eq = g.findIndex((x) => x.k === 'ch' && x.v === '=');
      if (eq < 0) return fail('Ponto da derivada esperado: x = valor');
      const name = this.sub(g.slice(0, eq)).nameAll();
      if (a.args[1].t !== 'id' || name !== a.args[1].name) return fail(`O ponto é de ${name}, mas a derivada é em ${a.args[1].t === 'id' ? a.args[1].name : '?'}`);
      return { ...a, args: [...a.args, this.sub(g.slice(eq + 1)).exprAll()] };
    }
    return { t: 'paren', a };
  }
  /** Lê até o fechamento (respeitando aninhamento de \left/\right) e devolve a expressão interna. */
  private until(isEnd: (t: LTok) => boolean, rightCmd = false): Node {
    const toks: LTok[] = [];
    let depth = 0;
    while (!this.atEnd()) {
      const x = this.next();
      if (rightCmd && x.k === 'cmd' && x.v === 'left') depth++;
      if (isEnd(x)) {
        if (depth === 0) { if (rightCmd) this.next(); return this.sub(toks).exprAll(); }
        depth--;
      }
      toks.push(x);
    }
    return fail('Parêntese sem fechamento');
  }
}

/**
 * \frac{d}{dx} (d reto ou não; o MathLive cola a variável ao d: \mathrm{dx}): devolve os tokens da variável x,
 * ou null se a fração é uma divisão comum (\frac{d}{x}, \frac{d}{d}).
 */
function derivVar(num: LTok[], den: LTok[]): LTok[] | null {
  const isD = (x?: LTok) => x?.k === 'ch' && x.v === 'd';
  const roman = (t: LTok[]) => t[0]?.k === 'cmd' && t[0].v === 'mathrm' && t[1]?.k === 'open';
  const numIsD = (num.length === 1 && isD(num[0])) || (num.length === 4 && roman(num) && isD(num[2]) && num[3].k === 'close');
  if (!numIsD) return null;
  let rest: LTok[];
  if (isD(den[0])) rest = den.slice(1);
  else if (roman(den) && isD(den[2])) { const end = den.findIndex((x, k) => k > 2 && x.k === 'close'); rest = [...den.slice(3, end), ...den.slice(end + 1)]; } // \mathrm{d}x ou \mathrm{dx}
  else return null;
  return rest.length && isLetter(rest[0]) ? rest : null;
}

/**
 * Índice de elemento na tela, {v}_{\lbrack i\rbrack}: antes de ler vira \operatorname{el}(v; i) e, depois,
 * volta a ser v[i] (o "el" do SMath, ADENDO 05).
 */
function indexToEl(latex: string): string {
  const MARK = '}_{\\lbrack ';
  // digitado: v[2] chega como v_{\lbrack 2\rbrack}, sem as chaves em volta do nome
  let s = latex.replace(/_\{\\lbrack\s*/g, '_{\\lbrack ').replace(/(\\[A-Za-z]+\s?|(?<![\p{L}\d\\])\p{L}[\p{L}\d]*)_\{\\lbrack /gu, '{$1}_{\\lbrack ');
  for (let k = s.indexOf(MARK); k >= 0; k = s.indexOf(MARK)) {
    let depth = 0, open = -1; // chave que abre o {v}
    for (let j = k; j >= 0; j--) { if (s[j] === '}') depth++; else if (s[j] === '{' && --depth === 0) { open = j; break; } }
    const end = s.indexOf('\\rbrack}', k);
    if (open < 0 || end < 0) break;
    s = `${s.slice(0, open)}\\operatorname{el}\\left(${s.slice(open + 1, k)};${s.slice(k + MARK.length, end)}\\right)${s.slice(end + '\\rbrack}'.length)}`;
  }
  return s;
}
/** el(v, i) -> v[i] em toda a árvore. */
function elToIndex(n: Node): Node {
  const r = (x: Node): Node => elToIndex(x);
  switch (n.t) {
    case 'call': return n.f === 'el' && n.args.length >= 2 ? { t: 'idx', a: r(n.args[0]), i: n.args.slice(1).map(r) } : { ...n, args: n.args.map(r) };
    case 'bin': case 'set': return { ...n, a: r(n.a), b: r(n.b) };
    case 'neg': case 'paren': return { ...n, a: r(n.a) };
    case 'qty': return { ...n, n: r(n.n) };
    case 'idx': return { ...n, a: r(n.a), i: n.i.map(r) };
    case 'mat': return { ...n, rows: n.rows.map((row) => row.map(r)) };
    default: return n;
  }
}
export const latexToLine = (latex: string): Line => {
  const l = limitDepth(new LatexParser(llex(indexToEl(latex))).line());
  if (l.kind === 'def') return { ...l, lhs: elToIndex(l.lhs), rhs: elToIndex(l.rhs), ...(l.conv ? { conv: elToIndex(l.conv) } : {}) };
  return { ...l, expr: elToIndex(l.expr), ...('conv' in l && l.conv ? { conv: elToIndex(l.conv) } : {}) } as Line;
};
/** Unidade digitada no campo do marcador (B5): "mV", "\%", "\mathrm{kWh}". */
/** Conversão digitada no marcador (E4.3): unidade ou, se não for, expressão ("10^{-6}"). */
export function latexToTarget(latex: string): { unit?: Unit; conv?: Node } {
  const p = new LatexParser(llex(latex));
  const t = p.targetFrom();
  if (!p.atEnd()) fail('Conversão inválida');
  return t;
}
export function latexToUnit(latex: string): Unit {
  const p = new LatexParser(llex(latex));
  const u = p.unitFrom();
  if (!p.atEnd()) fail('Unidade inválida');
  return u;
}

// ---------- API ----------
export const toLatex = (linear: string, ctx?: LatexCtx) => lineToLatex(parseLinear(linear), ctx);
export const toLinear = (latex: string) => lineToLinear(latexToLine(latex));

/** Separa "# comentário" do fim da linha. */
export function splitComment(raw: string): [string, string] {
  const i = raw.indexOf('#');
  return i < 0 ? [raw, ''] : [raw.slice(0, i), raw.slice(i)];
}

/** Unidade do math.js ("(ohm mm^2) / m", "kWh") para a forma do arquivo ("Ω*mm^2/m"). */
export function unitFromMathjs(u: string): string {
  return u.replace(/[()]/g, '').replace(/\s*\/\s*/g, '/').trim().replace(/\s+/g, '*').replace(/ohm/g, 'Ω').replace(/degC/g, '°C').replace(/degF/g, '°F');
}
