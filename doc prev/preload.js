const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('docPrev', {
  reconhecer: imagem => ipcRenderer.invoke('ocr-local', imagem),
  listarImpressoras: () => ipcRenderer.invoke('listar-impressoras'),
  imprimir: nome => ipcRenderer.invoke('imprimir-processo', nome),
  abrirSessao: () => ipcRenderer.invoke('sessao-abrir'),
  salvarSessao: dados => ipcRenderer.invoke('sessao-salvar', dados),
  salvarSessaoComo: dados => ipcRenderer.invoke('sessao-salvar-como', dados),
  listarScanners: () => ipcRenderer.invoke('listar-scanners'),
  listarFontes: id => ipcRenderer.invoke('listar-fontes-scanner', id),
  digitalizar: (id, fonte, duplex) => ipcRenderer.invoke('digitalizar', id, fonte, Boolean(duplex)),
  exportar: dados => ipcRenderer.invoke('exportar-processo', dados)
});
