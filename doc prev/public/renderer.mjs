import { criarSeletorImpressora } from '/impressoras.mjs';
import { iniciarSessoes } from '/sessoes.mjs';
import { instalarScanner } from '/scanner.mjs';
import { instalarConfiguracoes, obterConfiguracao, salvarConfiguracao } from '/configuracoes.mjs';
import { alinharPagina } from '/deskew.mjs';
import * as PDFJS from '/pdfjs/build/pdf.min.mjs';
import { extrairPadrao, prever, ensinar } from '/aprendizado.mjs';
PDFJS.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs';

const { tipos, roteiros, sugerir } = globalThis.classificacao;
const processo = document.getElementById('processo');
const ordenar = document.getElementById('ordenar');
const status = document.getElementById('status');
const mensagem = document.getElementById('mensagem');
const lote = document.getElementById('lote');
let ocupado = false;
let adquirindo = false;
let ordemManual = false;
let preparandoSaida = false;

const zone = document.getElementById('zone');
const input = document.getElementById('arquivo');
const progressWrap = document.getElementById('progressWrap');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const grid = document.getElementById('grid');
const btnSavePdf = document.getElementById('btnSavePdf');
const imprimir = document.getElementById('imprimir');
const configuracoes = document.getElementById('config-dispositivos');
const modal = document.getElementById('modal');
const modalImg = document.getElementById('modalImg');
const modalClose = document.getElementById('modalClose');
const zoomMenos = document.getElementById('zoomMenos');
const zoomMais = document.getElementById('zoomMais');
const zoomAjustar = document.getElementById('zoomAjustar');
const zoomValor = document.getElementById('zoomValor');
let zoomAtual = 1;
function aplicarZoom(valor = zoomAtual) {
  zoomAtual = Math.min(4, Math.max(.25, valor));
  modalImg.classList.toggle('ampliado', zoomAtual > 1);
  modalImg.style.width = zoomAtual > 1 ? `${zoomAtual * 100}%` : '';
  modalImg.style.height = zoomAtual > 1 ? 'auto' : '';
  zoomValor.textContent = Math.round(zoomAtual * 100) + '%';
}

let documents = [];
let nextId = 1;
const selecionados = new Set();

function genId() { return 'doc-' + crypto.randomUUID(); }

async function* paginas(file) {
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    if (!/\.(jpe?g|png|webp|gif)$/i.test(file.name) && !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      throw new Error('Formato incompatível.');
    }
    yield { blob: file, origem: file.name, pagina: 1, totalPaginas: 1 };
    return;
  }

  const carregamento = PDFJS.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
    isEvalSupported: false
  });
  try {
    const pdf = await carregamento.promise;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(3, 2400 / Math.max(original.width, original.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      let texto = '';
      try {
        const conteudo = await page.getTextContent();
        texto = conteudo.items.map(item => item.str).join(' ');
      } catch {
        // Uma camada de texto ilegível ainda pode ser analisada por OCR.
      }
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
      if (!blob) throw new Error('Não foi possível renderizar a página.');
      yield { blob, texto, origem: file.name + ' · página ' + i, pdf: true, pagina: i, totalPaginas: pdf.numPages };
    }
  } finally {
    await carregamento.destroy();
  }
}

async function reconhecer(blob) {
  const imagem = await createImageBitmap(blob);
  try {
    const escala = Math.min(2, 1850 / Math.max(imagem.width, imagem.height));
    const largura = Math.max(1, Math.round(imagem.width * escala));
    const altura = Math.max(1, Math.round(imagem.height * escala));
    const canvas = document.createElement('canvas');

    async function tentativa(angulo) {
      const lateral = angulo % 180 !== 0;
      canvas.width = lateral ? altura : largura;
      canvas.height = lateral ? largura : altura;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(angulo * Math.PI / 180);
      ctx.drawImage(imagem, -largura / 2, -altura / 2, largura, altura);
      const entrada = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
      if (!entrada) throw new Error('Imagem ilegível.');
      const leitura = await globalThis.docPrev.reconhecer(await entrada.arrayBuffer());
      const palavras = leitura.texto.match(/\p{L}{3,}/gu)?.length || 0;
      const pontos = palavras < 2 ? 0 : leitura.confianca + Math.min(palavras, 20);
      return { ...leitura, angulo, pontos, palavras };
    }

    const inicial = await tentativa(0);
    if (inicial.confianca >= 87 && inicial.palavras >= 4) return inicial;
    let melhor = inicial;
    for (const angulo of [90, 270, 180]) {
      const leitura = await tentativa(angulo);
      if (leitura.pontos > melhor.pontos) melhor = leitura;
    }
    if (melhor.confianca >= 62 && melhor.pontos >= inicial.pontos + 12) return melhor;
    return inicial;
  } finally {
    imagem.close();
  }
}

async function analisarPagina(blob) {
  const image = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 800 / Math.max(image.width, image.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(image.width * scale));
    c.height = Math.max(1, Math.round(image.height * scale));
    const ctx = c.getContext('2d', { alpha: false, willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(image, 0, 0, c.width, c.height);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    let escuros = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.min(pixels[i], pixels[i+1], pixels[i+2]) < 215) escuros++;
    }
    const branco = escuros / (pixels.length / 4) < 0.001;
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    return { branco, hash };
  } finally { image.close(); }
}

function montarChecklist() {
  const lista = document.getElementById('check-lista');
  const pendencias = documents.filter(doc => doc.posicao === null);
  const painel = document.getElementById('pendencias');
  painel.hidden = pendencias.length === 0;
  document.getElementById('pendencias-titulo').textContent = pendencias.length + ' página(s) para classificar';
  const links = pendencias.map(doc => {
    const li = document.createElement('li');
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.textContent = doc.origem;
    botao.addEventListener('click', () => {
      const seletor = document.querySelector(`[data-id="${doc.id}"] select`);
      seletor?.scrollIntoView({ block: 'center' });
      seletor?.focus({ preventScroll: true });
    });
    li.append(botao);
    return li;
  });
  document.getElementById('check-pendencias').replaceChildren(...links);

  const contagens = new Map();
  for (const doc of documents) {
    if (doc.posicao === null) continue;
    if (!contagens.has(doc.posicao)) contagens.set(doc.posicao, new Set());
    contagens.get(doc.posicao).add(doc.grupoLote || doc.id);
  }
  let presentes = 0;
  let faltantes = 0;
  const roteiro = roteiros[processo.value];
  const itens = roteiro.map(item => {
    const quantidade = contagens.get(item.posicao)?.size || 0;
    const exigidos = item.rotulo === '3 contracheques' ? 3 : 1;
    const opcional = item.tipo === 'gratificacao';
    const grupo = ['pessoal', 'dependentes'].includes(item.tipo);
    const estado = quantidade >= exigidos ? 'presente' : quantidade ? 'parcial' : opcional || grupo ? 'opcional' : 'falta';
    const detalhes = exigidos > 1 ? quantidade + '/' + exigidos : estado === 'presente' ? 'Presente' :
      opcional ? 'Se houver' : grupo ? 'Seção' : 'Faltando';
    if (estado === 'presente') presentes++;
    if (estado === 'falta' || estado === 'parcial') faltantes++;
    const li = document.createElement('li');
    li.className = estado;
    const sinal = document.createElement('span');
    sinal.className = 'check-sinal';
    sinal.setAttribute('aria-hidden', 'true');
    sinal.textContent = estado === 'presente' ? '✓' : estado === 'parcial' ? '◐' : '○';
    const nome = document.createElement('span');
    nome.className = 'check-texto';
    nome.textContent = item.rotulo;
    const rotulo = document.createElement('span');
    rotulo.className = 'check-estado';
    rotulo.textContent = detalhes;
    li.append(sinal, nome, rotulo);
    return li;
  });
  lista.replaceChildren(...itens);
  document.getElementById('check-resumo').textContent = presentes + ' presentes · ' + faltantes + ' faltando';
}

async function registrarExemplo(doc, tipoProcesso) {
  try {
    mensagem.textContent = await ensinar(doc, tipoProcesso, doc.posicao)
      ? 'Exemplo salvo para próximas classificações.'
      : 'Classificação mantida. A página tem pouco texto para treinar.';
  } catch {
    mensagem.textContent = 'Classificação mantida. Não foi possível salvar o exemplo.';
  }
}

async function definirCategoria(doc, valor) {
  const tipoProcesso = processo.value;
  const posicao = valor === '' ? null : Number(valor);
  const categoria = roteiros[tipoProcesso][posicao];
  const paginas = documents.filter(item => item !== doc && doc.pdf && item.arquivoId === doc.arquivoId);
  let selecionadas = [doc];
  if (categoria && paginas.some(item => item.posicao !== posicao)) {
    document.getElementById('lote-texto').textContent =
      `Aplicar “${categoria.rotulo}” também às outras ${paginas.length} página(s) deste arquivo?`;
    lote.returnValue = 'pagina';
    const escolha = new Promise(resolve => lote.addEventListener('close', () => resolve(lote.returnValue), { once: true }));
    lote.showModal();
    if (await escolha === 'todas') selecionadas = [doc, ...paginas];
  }
  for (const item of selecionadas) {
    item.posicao = posicao;
    item.tipo = categoria?.tipo ?? null;
    item.fonte = categoria ? 'manual' : null;
    item.grupoLote = selecionadas.length > 1 ? doc.id : null;
  }
  aplicarOrdem();
  if (categoria) await registrarExemplo(doc, tipoProcesso);
}

function aplicarOrdem() {
  if (!ordemManual) {
    documents.sort((a, b) => (a.posicao ?? -1) - (b.posicao ?? -1));
  }
  renderGrid();
}

function updateProgress(current, total, text) {
  const pct = total ? Math.round((current / total) * 100) : 0;
  progressFill.style.width = pct + '%';
  progressText.textContent = text || `Analisando ${current} de ${total}…`;
}

function renderGrid() {
  grid.replaceChildren();
  montarChecklist();
  btnSavePdf.disabled = imprimir.disabled = ocupado || adquirindo || preparandoSaida || !documents.length;
  ordenar.hidden = !ordemManual;
  ordenar.disabled = ocupado || !documents.length;
  const contagensHash = new Map();
  for (const doc of documents) contagensHash.set(doc.hash, (contagensHash.get(doc.hash) || 0) + 1);
  document.getElementById('apagar-selecao').disabled = ocupado || !selecionados.size;
  status.textContent = documents.length
    ? `${documents.length} página(s) · ${documents.filter(doc => doc.posicao === null).length} para revisar`
    : '';
  documents.forEach(doc => {
    const el = document.createElement('div');
    el.className = doc.posicao === null ? 'grid-item revisao' : 'grid-item';
    el.draggable = true;
    el.dataset.id = doc.id;
    el.innerHTML = `
      <div class="thumb-wrap">
        <img src="${doc.thumbUrl}" alt="" class="${doc.rotation % 180 ? 'girada' : ''}" style="transform: rotate(${doc.rotation}deg)">
        <div class="actions">
          <button type="button" class="btn-rotar" title="Rotacionar">↻</button>
          <button type="button" class="btn-ampliar" title="Ampliar">🔍</button>
          <button type="button" class="btn-apagar" title="Apagar">✕</button>
        </div>
        <button type="button" class="drag-handle" title="Arrastar">⋮⋮</button>
      </div>
      <div class="title-wrap">
<label class="selecionar"><input type="checkbox" class="marcar"> Selecionar página</label><select aria-label="Classificação da página"></select><small class="origem"></small><small class="alertas"></small>
      </div>
    `;
    const marcar = el.querySelector('.marcar');
    marcar.checked = selecionados.has(doc.id);
    marcar.addEventListener('change', () => {
      if (marcar.checked) selecionados.add(doc.id); else selecionados.delete(doc.id);
      document.getElementById('apagar-selecao').disabled = !selecionados.size;
    });
    const alertas = [];
    if (doc.branco) alertas.push('Possível página em branco');
    if (doc.hash && contagensHash.get(doc.hash) > 1) alertas.push('Possível duplicada');
    el.querySelector('.alertas').textContent = alertas.join(' · ');
    const seletor = el.querySelector('select');
    const pendente = doc.tipo ? tipos[doc.tipo][0] + ' · conferir posição' : 'Documento a identificar';
    seletor.add(new Option(pendente, ''));
    for (const item of roteiros[processo.value]) seletor.add(new Option(item.rotulo, String(item.posicao)));
    seletor.value = doc.posicao ?? '';
    el.querySelector('.origem').textContent = doc.origem;
    seletor.addEventListener('change', () => { void definirCategoria(doc, seletor.value); });
    if (doc.posicao !== null && doc.fonte !== 'manual') {
      const confirmar = document.createElement('button');
      confirmar.type = 'button';
      confirmar.className = 'confirmar';
      confirmar.textContent = doc.fonte === 'aprendida' ? 'Confirmar sugestão aprendida' : 'Confirmar classificação';
      confirmar.addEventListener('click', () => {
        doc.fonte = 'manual';
        renderGrid();
        void registrarExemplo(doc, processo.value);
      });
      el.querySelector('.title-wrap').append(confirmar);
    }
    el.querySelector('.btn-rotar').addEventListener('click', (e) => {
      e.stopPropagation();
      doc.rotation = ((doc.rotation || 0) + 90) % 360;
      renderGrid();
    });
    el.querySelector('.btn-ampliar').addEventListener('click', (e) => {
      e.stopPropagation();
      modalImg.src = doc.thumbUrl;
      modalImg.style.transform = `rotate(${doc.rotation || 0}deg)`;
      aplicarZoom(1);
      modal.classList.add('visible');
    });
    el.querySelector('.btn-apagar').addEventListener('click', (e) => {
      e.stopPropagation();
      documents = documents.filter(d => d.id !== doc.id);
      selecionados.delete(doc.id);
      revokeDoc(doc);
      renderGrid();
    });
    el.addEventListener('dragstart', onDragStart);
    el.addEventListener('dragend', onDragEnd);
    el.addEventListener('dragover', onDragOver);
    el.addEventListener('drop', onDrop);
    grid.appendChild(el);
  });
}

function revokeDoc(doc) {
  if (doc.thumbUrl && doc.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(doc.thumbUrl);
}

let draggedId = null;
function onDragStart(e) {
  draggedId = e.currentTarget.dataset.id;
  e.currentTarget.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', draggedId);
}
function onDragEnd(e) {
  e.currentTarget.classList.remove('dragging');
  draggedId = null;
}
function onDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
}
function onDrop(e) {
  e.preventDefault();
  const target = e.currentTarget;
  if (!draggedId || target.dataset.id === draggedId) return;
  const fromIdx = documents.findIndex(d => d.id === draggedId);
  const toIdx = documents.findIndex(d => d.id === target.dataset.id);
  if (fromIdx === -1 || toIdx === -1) return;
  const [doc] = documents.splice(fromIdx, 1);
  documents.splice(toIdx, 0, doc);
  ordemManual = true;
  renderGrid();
}

function openFilePicker() {
  input.value = '';
  input.click();
}

document.getElementById('btnAdd').addEventListener('click', (e) => { e.preventDefault(); openFilePicker(); });
zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
async function importar(files) {
  if (!files.length || ocupado || adquirindo || preparandoSaida || sessoes.somenteLeitura()) return false;
  ocupado = true;
  processo.disabled = true;
  document.getElementById('btnAdd').disabled = true;
  document.getElementById('digitalizar').disabled = true;
  ordenar.disabled = true;
  btnSavePdf.disabled = imprimir.disabled = true;
  progressWrap.classList.remove('error');
  progressWrap.classList.add('visible');
  const falhas = [];
  let paginasAdicionadas = 0;
  let revisoesOcr = 0;
  try {
    for (const [indice, file] of files.entries()) {
      const arquivoId = genId();
      updateProgress(indice, files.length, 'Analisando ' + file.name + '…');
      try {
        for await (const item of paginas(file)) {
          updateProgress(item.pagina - 1, item.totalPaginas, 'Analisando ' + file.name + ' · página ' + item.pagina + ' de ' + item.totalPaginas + '…');
          let texto = item.texto || '';
          let rotation = 0;
          try {
            const leitura = await reconhecer(item.blob);
            rotation = leitura.angulo;
            if (!texto || !sugerir(texto, processo.value).tipo) {
              if (leitura.confianca >= 45) texto = leitura.texto;
            }
          } catch {
            revisoesOcr++;
          }
          let blobFinal = item.blob;
          try {
            const alinhada = await alinharPagina(item.blob, rotation);
            blobFinal = alinhada.blob;
            rotation = 0;
          } catch { /* Preserva a página original em caso de falha. */ }
          const { branco, hash } = await analisarPagina(item.blob);
          const padrao = await extrairPadrao(texto);
          const resultado = sugerir(texto, processo.value);
          const aprendida = prever(padrao, processo.value);
          const categoria = roteiros[processo.value][aprendida];
          const unica = categoria && roteiros[processo.value].filter(item => item.tipo === categoria.tipo).length === 1;
          const documento = {
            id: genId(),
            arquivoId,
            branco, hash,
            pdf: item.pdf,
            thumbUrl: URL.createObjectURL(blobFinal),
            blob: blobFinal,
            origem: item.origem,
            padrao,
            tipo: categoria?.tipo ?? resultado.tipo,
            posicao: categoria ? (unica ? aprendida : null) : resultado.posicao,
            fonte: categoria ? 'aprendida' : 'regra',
            rotation
          };
          if (ordemManual && documento.posicao === null) documents.unshift(documento);
          else documents.push(documento);
          paginasAdicionadas++;
          sessoes.marcarAlterada();
          aplicarOrdem();
          updateProgress(item.pagina, item.totalPaginas, 'Concluída página ' + item.pagina + ' de ' + item.totalPaginas + ' · ' + file.name);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      } catch (error) {
        const motivo = error.name === 'PasswordException' ? 'PDF protegido por senha' : 'falha ao abrir';
        falhas.push(file.name + ' (' + motivo + ')');
      }
    }
  } finally {
    ocupado = false;
    processo.disabled = false;
    document.getElementById('btnAdd').disabled = false;
    document.getElementById('digitalizar').disabled = false;
    ordenar.disabled = false;
    const avisos = [...falhas];
    if (revisoesOcr) avisos.push('OCR indisponível em ' + revisoesOcr + ' página(s). Selecione a categoria manualmente.');
    progressWrap.classList.toggle('error', avisos.length > 0);
    progressWrap.classList.toggle('visible', avisos.length > 0);
    progressText.textContent = avisos.join(' · ');
    aplicarOrdem();
  }
  return paginasAdicionadas > 0;
}

function selecionarOnde(teste) {
  selecionados.clear();
  for (const doc of documents) if (teste(doc)) selecionados.add(doc.id);
  renderGrid();
}
document.getElementById('selecionar-todos').addEventListener('click', () => selecionarOnde(() => true));
document.getElementById('selecionar-brancos').addEventListener('click', () => selecionarOnde(doc => doc.branco));
document.getElementById('selecionar-duplicados').addEventListener('click', () => {
  const vistos = new Set();
  selecionarOnde(doc => {
    if (!doc.hash) return false;
    if (vistos.has(doc.hash)) return true;
    vistos.add(doc.hash);
    return false;
  });
});
document.getElementById('agrupar-selecao').addEventListener('click', () => {
  const escolhidos = documents.filter(doc => selecionados.has(doc.id));
  if (escolhidos.length < 2 || escolhidos[0].posicao === null ||
      escolhidos.some(doc => doc.posicao !== escolhidos[0].posicao)) {
    mensagem.textContent = 'Selecione ao menos duas páginas da mesma categoria para agrupá-las.';
    return;
  }
  const grupo = genId();
  for (const doc of escolhidos) doc.grupoLote = grupo;
  sessoes.marcarAlterada();
  mensagem.textContent = 'Páginas agrupadas para exportação.';
  renderGrid();
});
document.getElementById('limpar-selecao').addEventListener('click', () => selecionarOnde(() => false));
document.getElementById('apagar-selecao').addEventListener('click', () => {
  if (!selecionados.size || ocupado) return;
  if (!confirm('Apagar ' + selecionados.size + ' página(s) selecionada(s) desta sessão?')) return;
  for (const doc of documents) if (selecionados.has(doc.id)) revokeDoc(doc);
  documents = documents.filter(doc => !selecionados.has(doc.id));
  selecionados.clear();
  renderGrid();
});

zone.addEventListener('drop', event => {
  event.preventDefault();
  zone.classList.remove('dragover');
  void importar([...event.dataTransfer.files]);
});
input.addEventListener('change', () => {
  void importar([...input.files]);
  input.value = '';
});
ordenar.addEventListener('click', () => {
  ordemManual = false;
  aplicarOrdem();
});
processo.addEventListener('change', () => {
  ordemManual = false;
  for (const doc of documents) {
    const opcoes = roteiros[processo.value].filter(item => item.tipo === doc.tipo);
    doc.posicao = opcoes.length === 1 ? opcoes[0].posicao : null;
    doc.fonte = 'regra';
  }
  aplicarOrdem();
});

async function prepararSaida(acao) {
  if (!documents.length || ocupado || adquirindo || preparandoSaida) return;
  preparandoSaida = true;
  btnSavePdf.disabled = imprimir.disabled = true;
  document.getElementById('digitalizar').disabled = true;
  const paginas = documents.map(doc => ({ ...doc }));
  try {
    await acao(paginas);
  } finally {
    preparandoSaida = false;
    btnSavePdf.disabled = imprimir.disabled = ocupado || !documents.length;
    document.getElementById('digitalizar').disabled = ocupado || leituraAtiva || sessaoBloqueada;
  }
}

const selecionarImpressora = criarSeletorImpressora();

imprimir.addEventListener('click', () => {
  void prepararSaida(async paginas => {
    const folhas = document.getElementById('folhas-impressao');
    try {
      const salvo = obterConfiguracao();
      let impressora = salvo.impressora;
      if (!impressora) impressora = await selecionarImpressora();
      if (!impressora) return;
      salvarConfiguracao({ impressora });
      for (const doc of paginas) {
        const imagem = await blobToRotatedDataUrl(doc.blob, doc.rotation);
        const folha = document.createElement('div');
        folha.className = 'folha-impressao';
        const img = new Image();
        img.src = imagem.dataUrl;
        await img.decode();
        folha.append(img);
        folhas.append(folha);
      }
      await globalThis.docPrev.imprimir(impressora);
    } catch (erro) {
      mensagem.textContent = 'Não foi possível abrir a impressão. ' + (erro.message || '');
    } finally {
      folhas.replaceChildren();
    }
  });
});

async function gerarPdf(paginas) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF('p', 'mm', 'a4');
  for (const [indice, doc] of paginas.entries()) {
    if (indice > 0) pdf.addPage();
    const imagem = await blobToRotatedDataUrl(doc.blob, doc.rotation);
    const larguraPagina = pdf.internal.pageSize.getWidth();
    const alturaPagina = pdf.internal.pageSize.getHeight();
    const escala = Math.min(larguraPagina / imagem.largura, alturaPagina / imagem.altura);
    const largura = imagem.largura * escala;
    const altura = imagem.altura * escala;
    pdf.addImage(imagem.dataUrl, 'JPEG', (larguraPagina - largura) / 2, (alturaPagina - altura) / 2, largura, altura, undefined, 'FAST');
  }
  return pdf.output('arraybuffer');
}

btnSavePdf.addEventListener('click', () => {
  void prepararSaida(async paginasOrdenadas => {
    try {
      const servidor = await sessoes.pedirDados();
      if (!servidor) return;
      const grupos = new Map();
      for (const doc of paginasOrdenadas) {
        if (doc.posicao === null) continue;
        const chave = doc.posicao + ':' + (doc.grupoLote || doc.arquivoId || doc.id);
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(doc);
      }
      const avulsos = [];
      for (const paginas of grupos.values()) {
        avulsos.push({ nome: roteiros[processo.value][paginas[0].posicao].rotulo, pdf: await gerarPdf(paginas) });
      }
      const principal = await gerarPdf(paginasOrdenadas);
      const destino = await globalThis.docPrev.exportar({ nome: servidor.nome, principal, avulsos });
      if (destino) mensagem.textContent = 'Processo exportado para ' + destino;
    } catch (error) {
      mensagem.textContent = 'Não foi possível exportar. ' + (error.message || '');
    }
  });
});

function blobToRotatedDataUrl(blob, rotation) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const deg = ((rotation % 360) + 360) % 360;
      const rad = (deg * Math.PI) / 180;
      const cw = deg === 90 || deg === 270 ? img.height : img.width;
      const ch = deg === 90 || deg === 270 ? img.width : img.height;
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.translate(cw / 2, ch / 2);
      ctx.rotate(rad);
      ctx.drawImage(img, -img.width / 2, -img.height / 2, img.width, img.height);
      URL.revokeObjectURL(url);
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.94), largura: cw, altura: ch });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Erro ao carregar imagem')); };
    img.src = url;
  });
}

modalClose.addEventListener('click', () => modal.classList.remove('visible'));
zoomMenos.addEventListener('click', () => aplicarZoom(zoomAtual - .25));
zoomMais.addEventListener('click', () => aplicarZoom(zoomAtual + .25));
zoomAjustar.addEventListener('click', () => aplicarZoom(1));
modalImg.addEventListener('wheel', event => { if (!modal.classList.contains('visible')) return; event.preventDefault(); aplicarZoom(zoomAtual + (event.deltaY < 0 ? .15 : -.15)); }, { passive: false });
modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('visible'); });

let leituraAtiva = false;
let sessaoBloqueada = false;
function atualizarBloqueio() {
  document.querySelector('main').inert = leituraAtiva || sessaoBloqueada;
  processo.disabled = leituraAtiva || sessaoBloqueada || ocupado || adquirindo;
}
const sessoes = iniciarSessoes({
  operacaoEmCurso: () => ocupado || preparandoSaida || adquirindo,
  definirBloqueado(bloqueado) { sessaoBloqueada = bloqueado; atualizarBloqueio(); },
  async obterEstado() {
    const dados = [];
    for (const doc of documents) {
      const { blob, thumbUrl, ...metadados } = doc;
      const conteudo = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      dados.push({ ...metadados, conteudo });
    }
    return { processo: processo.value, ordemManual, documentos: dados };
  },
  async aplicarEstado(estado) {
    if (!roteiros[estado.processo]) throw new Error('Tipo de processo inválido.');
    const ids = new Set();
    const carregados = [];
    for (const item of estado.documentos) {
      if (!item.id || ids.has(item.id) || !Number.isInteger(item.rotation) ||
          (item.posicao !== null && (!Number.isInteger(item.posicao) || !roteiros[estado.processo][item.posicao]))) {
        throw new Error('Dados de página inválidos.');
      }
      ids.add(item.id);
      const { conteudo, ...metadados } = item;
      const partes = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(conteudo);
      if (!partes) throw new Error('Página inválida no arquivo da sessão.');
      const binario = atob(partes[2]);
      const bytes = Uint8Array.from(binario, caractere => caractere.charCodeAt(0));
      const blob = new Blob([bytes], { type: partes[1] });
      carregados.push({ ...metadados, blob, thumbUrl: URL.createObjectURL(blob) });
    }
    documents.forEach(revokeDoc);
    documents = carregados;
    selecionados.clear();
    processo.value = estado.processo;
    ordemManual = Boolean(estado.ordemManual);
    renderGrid();
  },
  definirSomenteLeitura(leitura) {
    leituraAtiva = leitura;
    atualizarBloqueio();
  }
});
instalarScanner({
  botao: document.getElementById('digitalizar'), importar, mensagem,
  obterConfiguracao,
  definirAquisicao(ativa) {
    adquirindo = ativa;
    document.getElementById('btnAdd').disabled = ativa || ocupado || leituraAtiva || sessaoBloqueada;
    document.getElementById('digitalizar').disabled = ativa || ocupado || leituraAtiva || sessaoBloqueada || preparandoSaida;
    btnSavePdf.disabled = imprimir.disabled = ativa || ocupado || preparandoSaida || !documents.length;
    atualizarBloqueio();
  }
});
instalarConfiguracoes({ botao: configuracoes, mensagem });
document.querySelector('main').addEventListener('change', () => sessoes.marcarAlterada());
document.querySelector('main').addEventListener('click', e => {
  if (e.target.closest('.btn-rotar,.btn-apagar,#apagar-selecao,.confirmar')) sessoes.marcarAlterada();
});
grid.addEventListener('drop', () => sessoes.marcarAlterada());
processo.addEventListener('change', () => sessoes.marcarAlterada());
renderGrid();
