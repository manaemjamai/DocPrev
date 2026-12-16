const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

function criarSessoes({ dialog, janela }) {
  let caminho = null;
  let trava = null;
  let somenteLeitura = false;
  const token = crypto.randomUUID();

  async function adquirir(arquivo) {
    const lockPath = arquivo + '.lock';
    let handle;
    try {
      handle = await fs.open(lockPath, 'wx');
      await handle.writeFile(JSON.stringify({ token, computador: os.hostname(), usuario: (process.env.USERNAME || 'usuário'), iniciado: new Date().toISOString() }));
      await handle.close();
      return lockPath;
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => {});
        await fs.unlink(lockPath).catch(() => {});
      }
      if (error.code === 'EEXIST') return null;
      throw error;
    }
  }

  async function liberar() {
    if (!trava) return;
    const atual = trava;
    const conteudo = JSON.parse(await fs.readFile(atual, 'utf8'));
    if (conteudo.token !== token) throw new Error('A trava da sessão foi alterada.');
    await fs.unlink(atual);
    trava = null;
  }

  async function trocar(arquivo, leitura, novaTrava) {
    try {
      await liberar();
    } catch (error) {
      if (novaTrava) await fs.unlink(novaTrava).catch(() => {});
      throw error;
    }
    caminho = arquivo;
    somenteLeitura = leitura;
    trava = novaTrava;
  }

  async function abrir() {
    const resposta = await dialog.showOpenDialog(janela, {
      title: 'Abrir sessão Doc Prev',
      properties: ['openFile'],
      filters: [{ name: 'Sessão Doc Prev', extensions: ['docprev'] }]
    });
    if (resposta.canceled || !resposta.filePaths.length) return null;
    const arquivo = resposta.filePaths[0];
    if (arquivo === caminho && !somenteLeitura) return { repetida: true };
    const novaTrava = await adquirir(arquivo);
    try {
      const dados = JSON.parse(await fs.readFile(arquivo, 'utf8'));
      if (dados.versao !== 1 || !dados.servidor || !Array.isArray(dados.documentos)) throw new Error('Arquivo de sessão inválido.');
      await trocar(arquivo, !novaTrava, novaTrava);
      return { dados, somenteLeitura: !novaTrava, nome: path.basename(arquivo) };
    } catch (error) {
      if (novaTrava) await fs.unlink(novaTrava).catch(() => {});
      throw error;
    }
  }

  async function gravar(dados) {
    if (!caminho || !trava || somenteLeitura) throw new Error('A sessão está aberta somente para leitura.');
    const lock = JSON.parse(await fs.readFile(trava, 'utf8'));
    if (lock.token !== token) throw new Error('A trava de edição da sessão foi perdida.');
    const temporario = caminho + '.' + crypto.randomUUID() + '.tmp';
    try {
      await fs.writeFile(temporario, JSON.stringify(dados), { flag: 'wx' });
      await fs.rename(temporario, caminho);
    } finally {
      await fs.unlink(temporario).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }

  async function salvarComo(dados) {
    const resposta = await dialog.showSaveDialog(janela, {
      title: 'Salvar sessão Doc Prev', defaultPath: (dados.servidor.nome || 'sessao') + '.docprev',
      filters: [{ name: 'Sessão Doc Prev', extensions: ['docprev'] }],
      properties: ['showOverwriteConfirmation']
    });
    if (resposta.canceled || !resposta.filePath) return null;
    const arquivo = resposta.filePath;
    if (arquivo === caminho && trava) {
      await gravar(dados);
      return { nome: path.basename(arquivo) };
    }
    const novaTrava = await adquirir(arquivo);
    if (!novaTrava) throw new Error('A sessão está em edição em outro computador.');
    const anterior = { caminho, trava, somenteLeitura };
    caminho = arquivo;
    trava = novaTrava;
    somenteLeitura = false;
    try {
      await gravar(dados);
    } catch (error) {
      caminho = anterior.caminho;
      trava = anterior.trava;
      somenteLeitura = anterior.somenteLeitura;
      await fs.unlink(novaTrava).catch(() => {});
      throw error;
    }
    if (anterior.trava) {
      const conteudo = JSON.parse(await fs.readFile(anterior.trava, 'utf8'));
      if (conteudo.token === token) await fs.unlink(anterior.trava);
    }
    return { nome: path.basename(arquivo) };
  }

  function limparAoSair() {
    if (!trava) return;
    try {
      const dados = JSON.parse(fsSync.readFileSync(trava, 'utf8'));
      if (dados.token === token) fsSync.unlinkSync(trava);
    } catch { /* Em caso de perda de rede, a trava permanece para proteção. */ }
  }

  return { abrir, gravar, salvarComo, liberar, limparAoSair };
}
module.exports = { criarSessoes };
