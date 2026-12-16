function registrarImpressoras(ipcMain, janela) {
  function validar(evento) {
    if (evento.sender !== janela.webContents) throw new Error('Origem inválida.');
  }

  ipcMain.handle('listar-impressoras', async evento => {
    validar(evento);
    const dispositivos = await janela.webContents.getPrintersAsync();
    return dispositivos.map(dispositivo => ({
      nome: dispositivo.name,
      exibicao: dispositivo.displayName || dispositivo.name,
      padrao: Boolean(dispositivo.isDefault)
    }));
  });

  ipcMain.handle('imprimir-processo', async (evento, nome) => {
    validar(evento);
    if (typeof nome !== 'string' || !nome) throw new Error('Escolha uma impressora.');
    const dispositivos = await janela.webContents.getPrintersAsync();
    if (!dispositivos.some(dispositivo => dispositivo.name === nome)) {
      throw new Error('A impressora selecionada não está disponível. Atualize a lista.');
    }
    return new Promise((resolve, reject) => {
      janela.webContents.print({ silent: false, pageSize: 'A4', deviceName: nome }, (sucesso, erro) => {
        if (sucesso) resolve({ impressa: true });
        else if (erro === 'Print job canceled') resolve({ impressa: false });
        else reject(new Error(erro || 'Falha na impressão.'));
      });
    });
  });
}

module.exports = { registrarImpressoras };
