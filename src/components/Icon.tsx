// Caminhos da SPEC seção 4.4. Todo ícone do app é traço SVG, nunca caractere.
export const ICONS = {
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', // ADENDO 04, D3
  open: 'M3 7h6l2 2h10v10H3z',
  save: 'M5 3h12l2 2v16H5zM8 3v6h8V3M8 21v-7h8v7',
  undo: 'M9 7l-5 5 5 5M4 12h10a6 6 0 016 6',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 00-6 6',
  print: 'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z',
  text: 'M5 5h14M12 5v14M9 19h6',
  calc: 'M4 8l6 8M10 8l-6 8M14 10h6M14 14h6',
  fn: 'M15 4c-3 0-4 2-4 5v11M7 10h8',
  plot: 'M4 4v16h16M7 15l4-5 3 3 5-6',
  check: 'M4 12l5 5L20 6',
  table: 'M3 5h18v14H3zM3 10h18M9 5v14',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6',
  ruler: 'M3 15L15 3l6 6L9 21zM7 11l2 2M10 8l2 2M13 5l2 2',
  run: 'M7 5v14l11-7z',
  stop: 'M6 6h12v12H6z',
  lib: 'M5 4h4v16H5zM10 4h4v16h-4zM15.5 5l3.5-1 2.5 15.5-3.5 1z',
  import: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  export: 'M12 15V3M7 8l5-5 5 5M4 21h16',
  section: 'M4 6h16M4 12h10M4 18h12',
  sigma: 'M18 4H6l6 8-6 8h12',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  insert: 'M4 4h10v10H4zM14 14l6 6M20 14v6h-6',
  book: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11',
  zoom: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  grid: 'M4 4h16v16H4zM4 12h16M12 4v16',
  align: 'M4 4v16M8 7h12M8 12h8M8 17h10',
  code: 'M8 6l-5 6 5 6M16 6l5 6-5 6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  tree: 'M6 3v18M6 8h8M6 16h8M14 5h6v6h-6zM14 13h6v6h-6z',
  clean: 'M4 20h16M7 16l9-9 3 3-9 9H7z',
  test: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3',
  close: 'M6 6l12 12M18 6L6 18',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4', // Fase 4: biblioteca de fábrica
  chevron: 'M9 6l6 6-6 6', // ADENDO 05, E6: recolher área
  bold: 'M7 4h6a4 4 0 010 8H7zM7 12h7a4 4 0 010 8H7z',
  italic: 'M10 4h8M6 20h8M14 4l-4 16',
  heading: 'M6 4v16M18 4v16M6 12h12',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  varbox: 'M4 4h16v16H4zM10 9l4.5 6M15.5 9l-6.5 6', // assistente (ADENDO 06, 3.2): x itálico no quadrado
  fnbox: 'M4 4h16v16H4zM15.5 8c-2 0-2.6 1-3 3l-1.4 6M9.5 11.5h5', // f itálico no quadrado
  fnboxup: 'M4 4h16v16H4zM14.5 8c-1.8 0-2.5.8-2.5 3v6M9.5 11.5h5', // f reto no quadrado
  panelLeft: 'M3 5h18v14H3zM9 5v14', // painéis (pedido do usuário, 14/11)
  panelRight: 'M3 5h18v14H3zM15 5v14',
  panelBottom: 'M3 5h18v14H3zM3 15h18',
  ribbonUp: 'M3 5h18v6H3zM8 17l4-3 4 3',
  focus: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  frame: 'M3 3h18v18H3zM7 7h10v10H7z', // moldura das regiões
  moon: 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z', // página escura do caderno
  fontUp: 'M3 19l5-14 5 14M5 14h6M18 10V4M15 7l3-3 3 3', // ADENDO 07: aumentar fonte
  fontDown: 'M3 19l5-14 5 14M5 14h6M18 4v6M15 7l3 3 3-3', // diminuir fonte
  page: 'M6 2h12v20H6zM9 6h6M9 10h6M9 14h4', // página A4
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 24, stroke = 1.6, className }: { name: IconName; size?: number; stroke?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Ícones de estrutura do ribbon matemático (ADENDO 06, 4.7): f = quadradinhos de posição, s = traço. Caminhos do objeto I da referência. */
export const STRUCT_ICONS = {
  frac: { f: 'M9 3h6v6H9zM9 15h6v6H9z', s: 'M5 12h14' },
  pow: { f: 'M4 9h9v11H4zM15 3h6v6h-6z', s: '' },
  sub: { f: 'M4 4h9v11H4zM15 15h6v6h-6z', s: '' },
  sqrt: { f: 'M13 8h7v8h-7z', s: 'M2 13l3-2 3 9 4-17h10' },
  nroot: { f: 'M13 8h7v8h-7zM2 4h4v4H2z', s: 'M2 13l3-2 3 9 4-17h10' },
  abs: { f: 'M8 8h8v8H8z', s: 'M5 4v16M19 4v16' },
  paren: { f: 'M9 8h6v8H9z', s: 'M8 3c-4 5-4 13 0 18M16 3c4 5 4 13 0 18' },
  cases: { f: 'M12 6h8v4h-8zM12 14h8v4h-8z', s: 'M10 3c-3 0-3 2-3 5s-1 4-3 4c2 0 3 1 3 4s0 5 3 5' },
  fx: { f: '', s: 'M11 4c-3 0-3 2-3 5v11M5 10h7M14 12l6 7M20 12l-6 7' },
  matrix: { f: 'M6 6h5v5H6zM13 6h5v5h-5zM6 13h5v5H6zM13 13h5v5h-5z', s: 'M6 3H3v18h3M18 3h3v18h-3' },
  vector: { f: 'M5 12h12v8H5z', s: 'M4 7h15M15 3l4 4-4 4' },
  elem: { f: 'M3 4h10v12H3z', s: 'M15 13h2v8h-2M21 13h-2v8h2' },
  prog: { f: 'M6 8h12v3H6zM6 14h12v3H6z', s: 'M3 4v16' },
  // Ferramentas de gráfico (ADENDO 06, 4.6), da referência
  rotate: { f: '', s: 'M4 12a8 8 0 0114-5M20 12a8 8 0 01-14 5M18 3v4h-4M6 21v-4h4' },
  move: { f: '', s: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3' },
  zoom: { f: '', s: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4M8 11h6M11 8v6' },
  reset: { f: '', s: 'M4 12a8 8 0 108-8M4 4v5h5' },
  points: { f: 'M5 15h3v3H5zM11 9h3v3h-3zM17 5h3v3h-3z', s: 'M3 21h18M3 3v18' },
  lines: { f: '', s: 'M3 21h18M3 3v18M6 16l5-6 4 3 5-8' },
  grid: { f: '', s: 'M4 4h16v16H4zM4 12h16M12 4v16M4 8h16M4 16h16M8 4v16M16 4v16' },
  legend: { f: 'M4 6h4v3H4zM4 14h4v3H4z', s: 'M11 7.5h9M11 15.5h9' },
  axes: { f: '', s: 'M4 20h17M4 20V3M4 20l-1-1M8 20v2M12 20v2M16 20v2M4 16H2M4 12H2M4 8H2' },
} as const;

export type StructIcon = keyof typeof STRUCT_ICONS;

export function StructIconView({ name, size, stroke }: { name: StructIcon; size: number; stroke: number }) {
  const { f, s } = STRUCT_ICONS[name];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {f && <path d={f} fill="var(--accent-light)" opacity={0.55} />}
      {s && <path d={s} fill="none" stroke="var(--text-2)" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
