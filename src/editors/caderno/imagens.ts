// Imagens no texto do caderno (ADENDO 07, G3): cópia em <nome>_arquivos/, ao lado do caderno, e Markdown ![](...).
import { platform } from '../../platform';
import { dirname, joinPath, stem } from '../../format/display';

/** Os mesmos tipos que o Rust aceita (src-tauri/src/files.rs, IMAGES). */
export const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'bmp'];
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' };
export const extOf = (name: string) => (/\.([^./\\]+)$/.exec(name)?.[1] ?? '').toLowerCase();
/** Extensão do arquivo colado ou arrastado, pelo tipo; null se não for uma imagem aceita. */
export const extOfType = (type: string) => Object.entries(MIME).find(([, m]) => m === type)?.[0] ?? null;

/** Próximo nome livre: imagem-1, imagem-2... (o número não repete entre extensões diferentes). */
export function nextImageName(existing: string[], ext: string): string {
  const taken = new Set(existing.map((f) => f.replace(/\.[^.]+$/, '').toLowerCase()));
  let n = 1;
  while (taken.has(`imagem-${n}`)) n++;
  return `imagem-${n}.${ext}`;
}

/** Copia a imagem (base64) para <nome>_arquivos/ e devolve o caminho relativo que vai no Markdown. */
export async function saveImage(docPath: string, base64: string, ext: string): Promise<string> {
  const folder = `${stem(docPath)}_arquivos`;
  const abs = joinPath(dirname(docPath), folder);
  const existing = await platform.listDir(abs).catch(() => [] as string[]); // pasta ainda não existe: começa do 1
  const name = nextImageName(existing, ext);
  await platform.writeBase64(joinPath(abs, name), base64);
  return `${folder}/${name}`.replace(/ /g, '%20'); // no Markdown o espaço quebraria o link ![](...)
}

/** A imagem como data: URL, para mostrar no texto (o caminho no arquivo é relativo ao caderno). */
export async function imageDataUrl(docPath: string, rel: string): Promise<string> {
  let path: string;
  try { path = decodeURI(rel); } catch { path = rel; } // % solto num ![](...) escrito à mão
  // só caminho relativo dentro da pasta do caderno: absoluto ou com ".." não é lido (revisão da v0.10.0)
  if (/^([a-z]:|[\\/])/i.test(path) || path.split(/[\\/]/).includes('..')) throw new Error(`Caminho de imagem fora da pasta do caderno: ${path}`);
  const b = await platform.readBase64(joinPath(dirname(docPath), path));
  return `data:${MIME[extOf(rel)] ?? 'image/png'};base64,${b}`;
}

export const fileToBase64 = (file: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});
