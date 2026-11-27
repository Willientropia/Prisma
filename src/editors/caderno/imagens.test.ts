// ADENDO 07, G3: nome das imagens copiadas para <nome>_arquivos/.
import { describe, expect, it } from 'vitest';
import { extOf, extOfType, nextImageName } from './imagens';

describe('[G-06] nome da imagem copiada', () => {
  it('imagem-1, imagem-2...; o número não repete entre extensões', () => {
    expect(nextImageName([], 'png')).toBe('imagem-1.png');
    expect(nextImageName(['imagem-1.png', 'imagem-2.JPG', 'foto.png'], 'jpg')).toBe('imagem-3.jpg');
  });
  it('extensão pelo nome e pelo tipo; tipo não aceito dá null', () => {
    expect(extOf('C:/fotos/Painel.JPEG')).toBe('jpeg');
    expect(extOfType('image/png')).toBe('png');
    expect(extOfType('image/svg+xml')).toBeNull();
  });
});
