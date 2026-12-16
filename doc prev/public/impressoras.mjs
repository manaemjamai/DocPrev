export function criarSeletorImpressora() {
  const dialogo = document.createElement('dialog');
  dialogo.innerHTML = `
    <form method="dialog">
      <h2>Impressora</h2>
      <p>Selecione uma impressora instalada no Windows.</p>
      <label for="impressora-dispositivo">Impressora</label>
      <select id="impressora-dispositivo"></select>
      <p id="impressora-status" role="status"></p>
      <div class="dialog-acoes">
        <button type="button" class="btn" id="impressora-atualizar">Atualizar lista</button>
        <button type="submit" class="btn" value="cancelar">Cancelar</button>
        <button type="submit" class="btn primario" value="continuar" id="impressora-continuar">Continuar</button>
      </div>
    </form>`;
  document.body.append(dialogo);
  const lista = dialogo.querySelector('#impressora-dispositivo');
  const estado = dialogo.querySelector('#impressora-status');
  const atualizar = dialogo.querySelector('#impressora-atualizar');
  const continuar = dialogo.querySelector('#impressora-continuar');
  let geracao = 0;

  async function buscar() {
    const atual = ++geracao;
    atualizar.disabled = true;
    continuar.disabled = true;
    lista.replaceChildren();
    estado.textContent = 'Procurando impressoras…';
    try {
      const dispositivos = await window.docPrev.listarImpressoras();
      if (atual !== geracao) return;
      for (const dispositivo of dispositivos) {
        const opcao = new Option(dispositivo.exibicao + (dispositivo.padrao ? ' · padrão' : ''), dispositivo.nome);
        lista.add(opcao);
        if (dispositivo.padrao) opcao.selected = true;
      }
      continuar.disabled = dispositivos.length === 0;
      estado.textContent = dispositivos.length ? '' : 'Nenhuma impressora encontrada. Verifique a instalação no Windows.';
    } catch {
      if (atual !== geracao) return;
      estado.textContent = 'Não foi possível consultar as impressoras. Tente atualizar a lista.';
    } finally {
      if (atual === geracao) atualizar.disabled = false;
    }
  }

  atualizar.addEventListener('click', () => void buscar());

  return function selecionarImpressora() {
    return new Promise(resolve => {
      dialogo.returnValue = 'cancelar';
      dialogo.addEventListener('close', () => {
        geracao++;
        resolve(dialogo.returnValue === 'continuar' && lista.value ? lista.value : null);
      }, { once: true });
      dialogo.showModal();
      void buscar();
    });
  };
}
