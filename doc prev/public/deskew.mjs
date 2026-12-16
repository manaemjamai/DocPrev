const RAD = Math.PI / 180;

/** Estimate the angle of text lines using their horizontal projections. */
export function estimarInclinacao(pixels, largura, altura) {
  const margemX = Math.floor(largura * 0.08);
  const margemY = Math.floor(altura * 0.08);
  const pontos = [];
  for (let y = margemY; y < altura - margemY; y++) {
    for (let x = margemX; x < largura - margemX; x++) {
      const i = (y * largura + x) * 4;
      const luminancia = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
      if (luminancia < 155) pontos.push([x - largura / 2, y]);
    }
  }
  const area = (largura - 2 * margemX) * (altura - 2 * margemY);
  if (pontos.length < 250 || pontos.length / area > 0.22) return 0;

  function pontuacao(angulo) {
    const linhas = new Uint32Array(altura + Math.ceil(largura * 0.5));
    const deslocamento = Math.floor(largura * 0.25);
    const inclinacao = Math.tan(angulo * RAD);
    for (const [x, y] of pontos) linhas[Math.round(y - inclinacao * x) + deslocamento]++;
    let soma = 0;
    for (const valor of linhas) soma += valor * valor;
    return soma;
  }

  const inicial = pontuacao(0);
  let melhor = inicial;
  let anguloMelhor = 0;
  for (let angulo = -12; angulo <= 12; angulo += 0.5) {
    if (!angulo) continue;
    const valor = pontuacao(angulo);
    if (valor > melhor) {
      melhor = valor;
      anguloMelhor = angulo;
    }
  }
  if (Math.abs(anguloMelhor) < 0.5 || melhor < inicial * 1.12) return 0;
  return -anguloMelhor;
}

/**
 * Apply coarse orientation and fine alignment without clipping the document.
 * Returns the corrected image and detected fine rotation in degrees.
 */
export async function alinharPagina(blob, orientacao = 0) {
  const imagem = await createImageBitmap(blob);
  try {
    const giro = ((orientacao % 360) + 360) % 360;
    const lateral = giro === 90 || giro === 270;
    const largura = lateral ? imagem.height : imagem.width;
    const altura = lateral ? imagem.width : imagem.height;
    const escala = Math.min(1, 1000 / Math.max(largura, altura));
    const pequena = document.createElement('canvas');
    pequena.width = Math.max(1, Math.round(largura * escala));
    pequena.height = Math.max(1, Math.round(altura * escala));
    const contexto = pequena.getContext('2d', { alpha: false, willReadFrequently: true });
    contexto.fillStyle = 'white';
    contexto.fillRect(0, 0, pequena.width, pequena.height);
    contexto.translate(pequena.width / 2, pequena.height / 2);
    contexto.rotate(giro * RAD);
    contexto.drawImage(imagem, -imagem.width * escala / 2, -imagem.height * escala / 2,
      imagem.width * escala, imagem.height * escala);
    const pixels = contexto.getImageData(0, 0, pequena.width, pequena.height).data;
    const correcao = estimarInclinacao(pixels, pequena.width, pequena.height);
    if (!giro && !correcao) return { blob, correcao: 0 };

    const seno = Math.abs(Math.sin(correcao * RAD));
    const cosseno = Math.abs(Math.cos(correcao * RAD));
    const saida = document.createElement('canvas');
    saida.width = Math.ceil(largura * cosseno + altura * seno);
    saida.height = Math.ceil(altura * cosseno + largura * seno);
    const ctx = saida.getContext('2d', { alpha: false });
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, saida.width, saida.height);
    ctx.translate(saida.width / 2, saida.height / 2);
    ctx.rotate((giro + correcao) * RAD);
    ctx.drawImage(imagem, -imagem.width / 2, -imagem.height / 2);
    const corrigido = await new Promise(resolve => saida.toBlob(resolve, 'image/png'));
    if (!corrigido) throw new Error('Não foi possível alinhar a página.');
    return { blob: corrigido, correcao };
  } finally {
    imagem.close();
  }
}
