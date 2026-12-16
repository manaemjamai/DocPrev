export function instalarScanner({ botao, importar, mensagem, definirAquisicao = () => {}, obterConfiguracao = () => ({}) }) {
  const dialogo = document.createElement('dialog');
  dialogo.className = 'scanner-dialogo';
  dialogo.innerHTML = `
    <form method="dialog">
      <h2>Digitalizar documento</h2>
      <p>Escolha o scanner e onde o documento foi colocado.</p>
      <label for="scanner-selecionado">Scanner</label>
      <select id="scanner-selecionado"></select>
      <label for="scanner-fonte">Origem do papel</label>
      <select id="scanner-fonte"></select>
      <p class="scanner-status" role="status"></p>
      <div class="dialog-acoes">
        <button type="button" class="btn scanner-atualizar">Atualizar lista</button>
        <button type="submit" class="btn" value="cancelar">Cancelar</button>
        <button type="submit" class="btn primario scanner-iniciar" value="digitalizar">Digitalizar</button>
      </div>
    </form>`;
  document.body.append(dialogo);

  const lista = dialogo.querySelector('#scanner-selecionado');
  const fonte = dialogo.querySelector('#scanner-fonte');
  const status = dialogo.querySelector('.scanner-status');
  const atualizar = dialogo.querySelector('.scanner-atualizar');
  const iniciar = dialogo.querySelector('.scanner-iniciar');
  let geracao = 0;
  let ocupado = false;
  let selecionado = '';
  let fonteSelecionada = '';

  async function carregarFontes(id) {
    const atual = ++geracao;
    fonte.replaceChildren();
    fonte.disabled = true;
    iniciar.disabled = true;
    if (!id) return;
    status.textContent = 'Consultando fontes do scanner…';
    try {
      const fontes = await window.docPrev.listarFontes(id);
      if (atual !== geracao) return;
      if (!Array.isArray(fontes)) throw new Error('Não foi possível consultar as fontes do scanner.');
      for (const item of fontes) {
        if (!['vidro', 'alimentador', 'padrao'].includes(item.id)) continue;
        fonte.add(new Option(item.nome || (item.id === 'vidro' ? 'Vidro' : item.id === 'alimentador' ? 'Alimentador' : 'Padrão do scanner'), item.id));
      }
      if (fonteSelecionada && [...fonte.options].some(opcao => opcao.value === fonteSelecionada)) {
        fonte.value = fonteSelecionada;
      }
      fonte.disabled = !fonte.options.length;
      iniciar.disabled = !fonte.options.length;
      status.textContent = fonte.options.length ? '' : 'O scanner não informou uma fonte disponível.';
    } catch (erro) {
      if (atual !== geracao) return;
      status.textContent = erro.message || 'Não foi possível consultar as fontes do scanner.';
    }
  }

  async function carregar() {
    const atual = ++geracao;
    atualizar.disabled = true;
    iniciar.disabled = true;
    lista.disabled = true;
    fonte.disabled = true;
    lista.replaceChildren();
    fonte.replaceChildren();
    status.textContent = 'Procurando scanners…';
    try {
      const dispositivos = await window.docPrev.listarScanners();
      if (atual !== geracao) return;
      if (!Array.isArray(dispositivos)) throw new Error('Lista de scanners inválida.');
      for (const dispositivo of dispositivos) {
        if (typeof dispositivo.id !== 'string' || !dispositivo.id) continue;
        lista.add(new Option(dispositivo.nome || 'Scanner', dispositivo.id));
      }
      if (selecionado && [...lista.options].some(opcao => opcao.value === selecionado)) lista.value = selecionado;
      lista.disabled = !lista.options.length;
      if (!lista.options.length) {
        status.textContent = 'Nenhum scanner encontrado. Verifique se está conectado, ligado e instalado no Windows.';
        return;
      }
      await carregarFontes(lista.value);
    } catch (erro) {
      if (atual !== geracao) return;
      status.textContent = erro.message || 'Não foi possível procurar scanners.';
    } finally {
      atualizar.disabled = false;
    }
  }

  atualizar.addEventListener('click', () => void carregar());
  lista.addEventListener('change', () => void carregarFontes(lista.value));

  async function digitalizarConfigurado(config) {
    mensagem.textContent = 'Digitalizando documento...';
    const imagem = await window.docPrev.digitalizar(config.scanner, config.fonte, Boolean(config.duplex));
    const paginas = Array.isArray(imagem?.paginas) ? imagem.paginas : [imagem];
    const arquivos = paginas.map((pagina, indice) => {
      const bytes = pagina?.dados ?? pagina;
      if (!bytes?.byteLength) return null;
      const mime = ['application/pdf', 'image/jpeg', 'image/png', 'image/bmp'].includes(pagina?.mime) ? pagina.mime : 'image/png';
      const extensao = mime === 'application/pdf' ? 'pdf' : mime === 'image/jpeg' ? 'jpg' : mime === 'image/bmp' ? 'bmp' : 'png';
      return new File([bytes], 'Digitalizacao ' + (indice + 1) + '.' + extensao, { type: mime });
    });
    const arquivosValidos = arquivos.filter(Boolean);
    if (!arquivosValidos.length) throw new Error(imagem?.aviso || 'O scanner nao retornou paginas.');
    definirAquisicao(false);
    const adicionada = await importar(arquivosValidos);
    mensagem.textContent = adicionada ? (imagem?.aviso || (arquivosValidos.length + ' pagina(s) digitalizada(s) adicionada(s).')) : 'Nao foi possivel adicionar as paginas.';
  }

  botao.addEventListener('click', async () => {
    if (ocupado) return;
    ocupado = true;
    definirAquisicao(true);
    try {
      const configDireta = obterConfiguracao();
      if (configDireta.scanner && configDireta.fonte) {
        await digitalizarConfigurado(configDireta);
        return;
      }
      const escolha = new Promise(resolve => {
        dialogo.addEventListener('close', () => {
          geracao++;
          resolve(dialogo.returnValue === 'digitalizar' ? { id: lista.value, fonte: fonte.value } : null);
        }, { once: true });
      });
      dialogo.returnValue = 'cancelar';
      dialogo.showModal();
      const configuracaoRapida = obterConfiguracao();
      const carregamento = carregar();
      if (configuracaoRapida.scanner && configuracaoRapida.fonte) {
        await carregamento;
        if ([...lista.options].some(opcao => opcao.value === configuracaoRapida.scanner)) {
          lista.value = configuracaoRapida.scanner;
          await carregarFontes(lista.value);
          if ([...fonte.options].some(opcao => opcao.value === configuracaoRapida.fonte)) {
            fonte.value = configuracaoRapida.fonte;
            dialogo.close('digitalizar');
          }
        }
      }
      const escolhaFeita = await escolha;
      const configurado = obterConfiguracao();
      const escolhaFinal = escolhaFeita?.id && escolhaFeita.fonte
        ? { ...escolhaFeita, duplex: false }
        : (configurado.scanner && configurado.fonte ? { id: configurado.scanner, fonte: configurado.fonte, duplex: Boolean(configurado.duplex) } : null);
      if (!escolhaFinal?.id || !escolhaFinal.fonte) return;
      selecionado = escolhaFinal.id;
      fonteSelecionada = escolhaFinal.fonte;
      mensagem.textContent = 'Digitalizando documento. Aguarde…';
      const imagem = await window.docPrev.digitalizar(escolhaFinal.id, escolhaFinal.fonte, escolhaFinal.duplex);
      const paginas = Array.isArray(imagem?.paginas) ? imagem.paginas : [imagem];
      const arquivos = paginas.map((pagina, indice) => {
        const bytes = pagina?.dados ?? pagina;
        if (!bytes?.byteLength) return null;
        const mime = pagina?.mime === 'application/pdf' ? 'application/pdf' : pagina?.mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const extensao = mime === 'application/pdf' ? 'pdf' : mime === 'image/jpeg' ? 'jpg' : 'png';
        return new File([bytes], 'Digitalização ' + (indice + 1) + '.' + extensao, { type: mime });
      });
      const arquivosValidos = arquivos.filter(Boolean);
      if (!arquivosValidos.length) throw new Error(imagem?.aviso || 'O scanner não retornou nenhuma página.');
      mensagem.textContent = 'Analisando páginas digitalizadas…';
      definirAquisicao(false);
      const adicionada = await importar(arquivosValidos);
      mensagem.textContent = adicionada
        ? (imagem?.aviso || (arquivosValidos.length + ' página(s) digitalizada(s) adicionada(s).'))
        : 'Não foi possível adicionar as páginas digitalizadas.';
    } catch (erro) {
      mensagem.textContent = (erro.message || 'Não foi possível digitalizar.')
        .replace(/^Error invoking remote method '[^']+': Error: /, '');
    } finally {
      ocupado = false;
      definirAquisicao(false);
    }
  });

  return { emAndamento: () => ocupado };
}
