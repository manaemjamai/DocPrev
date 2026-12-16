export function iniciarSessoes({ obterEstado, aplicarEstado, definirSomenteLeitura, definirBloqueado = () => {}, operacaoEmCurso = () => false }) {
  let servidor = { nome: '', cpf: '', nascimento: '', cargo: '', secretaria: '', admissao: '' };
  let arquivoAberto = false;
  let leitura = false;
  let alterada = false;
  let salvando = false;

  const barra = document.createElement('div');
  barra.className = 'sessoes-barra';
  barra.innerHTML = '<button class="btn" id="sessao-abrir">Abrir sessão</button><button class="btn" id="sessao-salvar">Salvar sessão</button><button class="btn" id="sessao-salvar-como">Salvar como</button><button class="btn" id="sessao-dados">Dados do servidor</button><span id="sessao-status" role="status"></span>';
  document.querySelector('.topo').after(barra);
  const status = barra.querySelector('#sessao-status');
  const dialogo = document.createElement('dialog');
  dialogo.innerHTML = `
    <form id="servidor-form">
      <h2>Dados do servidor</h2>
      <div class="servidor-campos">
        <label>Nome do servidor *<input name="nome" required maxlength="160"></label>
        <label>CPF *<input name="cpf" required maxlength="18" inputmode="numeric"></label>
        <label>Data de nascimento<input name="nascimento" type="date"></label>
        <label>Cargo ou função<input name="cargo" maxlength="160"></label>
        <label>Secretaria<input name="secretaria" maxlength="160"></label>
        <label>Data de admissão<input name="admissao" type="date"></label>
      </div>
      <div class="dialog-acoes"><button type="button" class="btn" id="servidor-cancelar">Cancelar</button><button type="submit" class="btn primario">Confirmar</button></div>
    </form>`;
  document.body.append(dialogo);
  const estilo = document.createElement('style');
  estilo.textContent = `.sessoes-barra { display:flex; gap:.5rem; flex-wrap:wrap; align-items:center; padding:.65rem 1.6rem; background:#162638; } #sessao-status { color:#b5c8d6; font-size:.8rem; } .servidor-campos { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.7rem; margin:1rem 0; } .servidor-campos label { display:grid; gap:.3rem; font-size:.85rem; } .servidor-campos input { border:1px solid #536c80; border-radius:.4rem; padding:.5rem; background:#1d3043; color:#fff; min-width:0; } @media(max-width:560px){.servidor-campos{grid-template-columns:1fr} }`;
  document.head.append(estilo);

  function exibirStatus(texto) { status.textContent = texto; }
  function marcarAlterada() {
    if (!leitura) {
      alterada = true;
      if (arquivoAberto) exibirStatus('Alterações não salvas');
    }
  }
  function pedirDados() {
    if (leitura) return Promise.resolve(servidor.nome && servidor.cpf ? { ...servidor } : null);
    return new Promise(resolve => {
      const form = dialogo.querySelector('form');
      for (const [campo, valor] of Object.entries(servidor)) form.elements[campo].value = valor || '';
      const aoFechar = () => {
        dialogo.removeEventListener('close', aoFechar);
        resolve(dialogo.returnValue === 'confirmar' ? { ...servidor } : null);
      };
      dialogo.addEventListener('close', aoFechar);
      form.onsubmit = event => {
        event.preventDefault();
        const dados = Object.fromEntries(new FormData(form));
        dados.nome = dados.nome.trim();
        dados.cpf = dados.cpf.trim();
        if (!dados.nome || !dados.cpf) return;
        servidor = dados;
        marcarAlterada();
        dialogo.close('confirmar');
      };
      dialogo.querySelector('#servidor-cancelar').onclick = () => dialogo.close('cancelar');
      dialogo.returnValue = 'cancelar';
      dialogo.showModal();
    });
  }

  async function salvar(como) {
    if (salvando || operacaoEmCurso() || leitura && !como) return;
    salvando = true;
    definirBloqueado(true);
    barra.querySelectorAll('button').forEach(botao => { botao.disabled = true; });
    try {
      const dadosServidor = await pedirDados();
      if (!dadosServidor) return;
      exibirStatus('Salvando sessão…');
      const dados = { versao: 1, servidor: dadosServidor, ...await obterEstado() };
      let resultado;
      if (!arquivoAberto || como || leitura) resultado = await window.docPrev.salvarSessaoComo(dados);
      else { await window.docPrev.salvarSessao(dados); resultado = { nome: 'Sessão salva' }; }
      if (!resultado) { exibirStatus('Salvamento cancelado'); return; }
      arquivoAberto = true;
      leitura = false;
      definirSomenteLeitura(false);
      alterada = false;
      exibirStatus('Sessão salva');
    } catch (error) {
      exibirStatus('Falha ao salvar. As alterações continuam abertas.');
      alert('Não foi possível salvar a sessão. Verifique o acesso ao local e tente novamente.');
    } finally { salvando = false; definirBloqueado(false); barra.querySelectorAll('button').forEach(botao => { botao.disabled = false; }); }
  }

  barra.querySelector('#sessao-abrir').onclick = async () => {
    if (salvando || operacaoEmCurso()) return;
    if (alterada && !confirm('Há alterações não salvas. Abrir outra sessão e descartar essas alterações?')) return;
    salvando = true;
    definirBloqueado(true);
    barra.querySelectorAll('button').forEach(botao => { botao.disabled = true; });
    try {
      const resultado = await window.docPrev.abrirSessao();
      if (!resultado || resultado.repetida) return;
      await aplicarEstado(resultado.dados);
      servidor = resultado.dados.servidor;
      arquivoAberto = true;
      leitura = resultado.somenteLeitura;
      definirSomenteLeitura(leitura);
      alterada = false;
      exibirStatus(leitura ? 'Somente leitura · sessão em edição em outro computador' : 'Sessão aberta');
    } catch {
      exibirStatus('Não foi possível abrir a sessão.');
    } finally { salvando = false; definirBloqueado(false); barra.querySelectorAll('button').forEach(botao => { botao.disabled = false; }); }
  };
  barra.querySelector('#sessao-salvar').onclick = () => void salvar(false);
  barra.querySelector('#sessao-salvar-como').onclick = () => void salvar(true);
  barra.querySelector('#sessao-dados').onclick = () => {
    if (!leitura) { void pedirDados(); return; }
    const campos = [
      ['Nome', servidor.nome], ['CPF', servidor.cpf], ['Nascimento', servidor.nascimento],
      ['Cargo ou função', servidor.cargo], ['Secretaria', servidor.secretaria],
      ['Admissão', servidor.admissao]
    ];
    alert(campos.map(([titulo, valor]) => titulo + ': ' + (valor || '—')).join('\n'));
  };
  window.addEventListener('beforeunload', event => {
    if (alterada && !leitura) { event.preventDefault(); event.returnValue = ''; }
  });
  return {
    dadosServidor: () => ({ ...servidor }),
    pedirDados,
    somenteLeitura: () => leitura,
    marcarAlterada
  };
}
