const { dialog } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

function nomeSeguro(nome) {
  let resultado = String(nome).normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[ .]+$/g, '').trim().slice(0, 120);
  if (!resultado || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(resultado)) resultado = 'Documento ' + resultado;
  return resultado;
}

function registrarExportacao(ipcMain, janela) {
  ipcMain.handle('exportar-processo', async (event, dados) => {
    if (event.sender !== janela.webContents) throw new Error('Origem inválida.');
    const pasta = await dialog.showOpenDialog(janela, { title: 'Selecione o local para salvar', properties: ['openDirectory', 'createDirectory'] });
    if (pasta.canceled) return null;
    const destino = path.join(pasta.filePaths[0], nomeSeguro(dados.nome));
    await fs.mkdir(destino);
    const avulsos = path.join(destino, 'doc avulsos');
    await fs.mkdir(avulsos);
    await fs.writeFile(path.join(destino, 'Processo organizado.pdf'), Buffer.from(dados.principal), { flag: 'wx' });
    const usados = new Set();
    for (const doc of dados.avulsos) {
      const nome = nomeSeguro(doc.nome);
      let candidato = nome;
      let numero = 2;
      while (usados.has(candidato.toLocaleLowerCase('pt-BR'))) candidato = nome + ' (' + numero++ + ')';
      usados.add(candidato.toLocaleLowerCase('pt-BR'));
      await fs.writeFile(path.join(avulsos, candidato + '.pdf'), Buffer.from(doc.pdf), { flag: 'wx' });
    }
    return destino;
  });
}
module.exports = { registrarExportacao };
