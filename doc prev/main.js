const { app, BrowserWindow, ipcMain, session, protocol, net, Menu, dialog } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { criarSessoes } = require('./sessions.cjs');
const { registrarExportacao } = require('./exportacao.cjs');
const { digitalizar, listarScanners, listarFontes } = require('./scanner.cjs');
const { registrarImpressoras } = require('./impressoras.cjs');
const { createWorker } = require('tesseract.js');

protocol.registerSchemesAsPrivileged([{
  scheme: 'docprev',
  privileges: { standard: true, secure: true, supportFetchAPI: true }
}]);

const origem = 'docprev://app';
const recursos = {
  'pdfjs': path.join(__dirname, 'node_modules', 'pdfjs-dist'),
  'jspdf': path.join(__dirname, 'node_modules', 'jspdf')
};

function servirArquivo(request) {
  const url = new URL(request.url);
  if (url.host !== 'app') return new Response(null, { status: 404 });
  const nome = decodeURIComponent(url.pathname).slice(1);
  if (nome === 'classificacao.js') {
    return net.fetch(pathToFileURL(path.join(__dirname, nome)).href);
  }
  const [prefixo, ...segmentos] = nome.split('/');
  const raiz = recursos[prefixo] || path.join(__dirname, 'public');
  const arquivo = path.resolve(raiz, recursos[prefixo] ? segmentos.join('/') : nome);
  if (!arquivo.startsWith(raiz + path.sep)) return new Response(null, { status: 404 });
  return net.fetch(pathToFileURL(arquivo).href);
}

let worker;
function obterMotor() {
  if (!worker) {
    worker = createWorker('por', 1, {
      langPath: path.dirname(require.resolve('@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz')),
      cacheMethod: 'none'
    }).catch(error => {
      worker = undefined;
      throw error;
    });
  }
  return worker;
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('docprev', servirArquivo);
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] },
    (_request, callback) => callback({ cancel: true }));
  const janela = new BrowserWindow({
    title: 'Doc Prev · ExtremozPrev',
    width: 1160,
    height: 850,
    webPreferences: { preload: path.join(__dirname, 'preload.js') }
  });
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', event => event.preventDefault());
  ipcMain.handle('ocr-local', async (event, imagem) => {
    if (event.sender !== janela.webContents || !(imagem instanceof ArrayBuffer)
      || imagem.byteLength > 20 * 1024 * 1024) {
      throw new Error('Imagem inválida.');
    }
    const motor = await obterMotor();
    const { data } = await motor.recognize(Buffer.from(imagem));
    return { texto: data.text, confianca: data.confidence };
  });
  registrarImpressoras(ipcMain, janela);
  const sessoes = criarSessoes({ dialog, janela });
  app.on('will-quit', () => sessoes.limparAoSair());
  function validar(event) {
    if (event.sender !== janela.webContents) throw new Error('Origem inválida.');
  }
  ipcMain.handle('sessao-abrir', event => { validar(event); return sessoes.abrir(); });
  ipcMain.handle('sessao-salvar', (event, dados) => { validar(event); return sessoes.gravar(dados); });
  ipcMain.handle('sessao-salvar-como', (event, dados) => { validar(event); return sessoes.salvarComo(dados); });
  ipcMain.handle('listar-scanners', event => { validar(event); return listarScanners(); });
  ipcMain.handle('listar-fontes-scanner', (event, id) => { validar(event); return listarFontes(id); });
  ipcMain.handle('digitalizar', (event, id, fonte, duplex) => { validar(event); return digitalizar(id, fonte, duplex); });
  registrarExportacao(ipcMain, janela);
  janela.loadURL(origem + '/index.html');
});

app.on('window-all-closed', () => app.quit());
