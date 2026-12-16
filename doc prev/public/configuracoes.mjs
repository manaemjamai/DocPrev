const CHAVE = 'docprev.configuracoes.v1';

export function obterConfiguracao() {
  try { return { impressora: '', scanner: '', fonte: 'alimentador', duplex: false, ...JSON.parse(localStorage.getItem(CHAVE) || '{}') }; }
  catch { return { impressora: '', scanner: '', fonte: 'alimentador', duplex: false }; }
}

export function salvarConfiguracao(config) {
  const atual = { ...obterConfiguracao(), ...config };
  localStorage.setItem(CHAVE, JSON.stringify(atual));
  return atual;
}

export function instalarConfiguracoes({ botao, mensagem }) {
  const dialogo = document.createElement('dialog');
  dialogo.className = 'scanner-dialogo';
  dialogo.innerHTML = `<form method="dialog"><h2>Configurações de dispositivos</h2>
    <p>Escolha os dispositivos usados automaticamente pelo Doc Prev.</p>
    <label>Impressora padrão<select id="cfg-impressora"></select></label>
    <label>Scanner padrão<select id="cfg-scanner"></select></label>
    <label>Origem padrão<select id="cfg-fonte"><option value="vidro">Vidro do scanner</option><option value="alimentador">Alimentador de documentos</option></select></label>
    <label class="config-check"><input id="cfg-duplex" type="checkbox"> Frente e verso no alimentador</label>
    <p class="scanner-status" id="cfg-status" role="status"></p>
    <div class="dialog-acoes"><button type="button" class="btn" id="cfg-atualizar">Atualizar dispositivos</button><button class="btn" value="cancelar">Cancelar</button><button class="btn primario" value="salvar">Salvar configurações</button></div>
  </form>`;
  document.body.append(dialogo);
  const imp = dialogo.querySelector('#cfg-impressora'), scan = dialogo.querySelector('#cfg-scanner'), fonte = dialogo.querySelector('#cfg-fonte'), duplex = dialogo.querySelector('#cfg-duplex'), status = dialogo.querySelector('#cfg-status');
  const atualizar = dialogo.querySelector('#cfg-atualizar');
  async function carregar() {
    const atual = obterConfiguracao(); atualizar.disabled = true; status.textContent = 'Procurando dispositivos…';
    try {
      const [impressoras, scanners] = await Promise.all([window.docPrev.listarImpressoras(), window.docPrev.listarScanners()]);
      imp.replaceChildren(); for (const d of impressoras) imp.add(new Option(d.exibicao + (d.padrao ? ' · padrão' : ''), d.nome));
      scan.replaceChildren(); for (const d of scanners) scan.add(new Option(d.nome || 'Scanner', d.id));
      if (atual.impressora && [...imp.options].some(o => o.value === atual.impressora)) imp.value = atual.impressora;
      if (atual.scanner && [...scan.options].some(o => o.value === atual.scanner)) scan.value = atual.scanner;
      fonte.value = atual.fonte; duplex.checked = Boolean(atual.duplex);
      status.textContent = 'Selecione os dispositivos e salve.';
    } catch (e) { status.textContent = e.message || 'Não foi possível consultar os dispositivos.'; }
    finally { atualizar.disabled = false; }
  }
  atualizar.addEventListener('click', () => void carregar());
  botao.addEventListener('click', () => { dialogo.returnValue = 'cancelar'; dialogo.addEventListener('close', () => { if (dialogo.returnValue === 'salvar') { salvarConfiguracao({ impressora: imp.value, scanner: scan.value, fonte: fonte.value, duplex: duplex.checked }); mensagem.textContent = 'Configurações de dispositivos salvas.'; } }, { once: true }); dialogo.showModal(); void carregar(); });
}
