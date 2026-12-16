(() => {
  const tipos = {
    capa: ['Capa de processo TCE', 'capa de processo', 'capa processual'],
    requerimento: ['Requerimento', 'requerimento de aposentadoria', 'requerimento de pensao', 'requerimento'],
    pessoal: ['Documentação pessoal', 'documentacao pessoal'],
    identidade: ['RG / CPF', 'carteira de identidade', 'registro geral', 'documento de identidade', 'comprovante de inscricao no cpf', 'rg cpf', 'identidade civil'],
    titulo: ['Título eleitoral', 'titulo eleitoral', 'titulo de eleitor'],
    civil: ['Certidão de casamento/nascimento', 'certidao de casamento', 'certidao de nascimento'],
    residencia: ['Comprovante de residência', 'comprovante de residencia', 'energia eletrica', 'fatura de agua', 'conta de agua', 'conta de energia'],
    trabalho: ['Carteira de trabalho', 'carteira de trabalho', 'ctps'],
    diploma: ['Documentação comprobatória – diploma', 'diploma', 'certificado de conclusao'],
    gratificacao: ['Publicações de gratificação (caso tenha)', 'publicacao de gratificacao', 'concessao de gratificacao', 'gratificacao incorporada'],
    contracheque: ['Contracheque', 'contracheque', 'contra cheque', 'holerite', 'demonstrativo de pagamento'],
    rais: ['RAIS', 'relacao anual de informacoes sociais', 'rais'],
    relacoes: ['Relações previdenciárias', 'relacoes previdenciarias'],
    financeira: ['Ficha financeira', 'ficha financeira'],
    cts: ['CTS RH', 'cts rh', 'certidao de tempo de servico'],
    cnis: ['CNIS', 'cadastro nacional de informacoes sociais', 'cnis'],
    ctc: ['CTC', 'certidao de tempo de contribuicao', 'ctc'],
    posse: ['Termo de posse', 'termo de posse'],
    declaracoes: ['Declarações / certidões', 'declaracao', 'certidao'],
    ato: ['Publicação do ato', 'publicacao do ato'],
    historico: ['Histórico funcional', 'historico funcional'],
    averbacao: ['Parecer de averbação', 'parecer de averbacao'],
    juridico: ['Parecer jurídico', 'parecer juridico'],
    apostila: ['Apostila', 'apostila'],
    portaria: ['Portaria', 'portaria'],
    pubAposentadoria: ['Publicação da aposentadoria', 'publicacao da aposentadoria', 'publicacao de aposentadoria'],
    aceitacao: ['Termo de aceitação', 'termo de aceitacao'],
    inatividade: ['Contracheque da inatividade', 'contracheque da inatividade', 'contracheque de inatividade', 'demonstrativo de pagamento da inatividade'],
    controle: ['Parecer controle interno', 'parecer controle interno', 'parecer do controle interno'],
    administrativo: ['Processo administrativo', 'processo administrativo'],
    despacho: ['Despacho para TCE', 'despacho para tce', 'despacho ao tce', 'despacho ao tribunal de contas'],
    obito: ['Certidão de óbito', 'certidao de obito', 'registro de obito'],
    dependentes: ['Documentação dos dependentes', 'documentacao dos dependentes'],
    pubPortaria: ['Publicação da portaria', 'publicacao da portaria', 'publicacao de portaria']
  };

  const ordem = {
    aposentadoria: [
      'capa', 'requerimento', 'pessoal', 'identidade', 'civil', 'residencia', 'trabalho', 'diploma',
      'gratificacao', ['contracheque', '3 contracheques'], 'rais', 'relacoes', 'financeira', 'cts',
      'cnis', 'ctc', 'posse', 'declaracoes', 'ato', 'historico', 'averbacao', 'juridico', 'apostila',
      'portaria', 'pubAposentadoria', 'aceitacao', 'inatividade', 'controle', 'administrativo', 'despacho'
    ],
    pensao: [
      'requerimento', 'pessoal', ...['identidade', 'titulo', 'civil', 'residencia', 'trabalho'].map(tipo => [tipo, tipos[tipo][0] + ' – documentação pessoal']),
      'obito', 'dependentes', ...['identidade', 'titulo', 'civil', 'residencia', 'trabalho'].map(tipo => [tipo, tipos[tipo][0] + ' – dependentes']),
      ['contracheque', 'Contracheques'], 'rais', 'financeira', 'cts', 'cnis', 'ctc', 'posse', ['portaria', 'Portarias'],
      'declaracoes', 'ato', 'historico', 'averbacao', 'juridico', 'apostila', 'portaria', 'pubPortaria',
      'aceitacao', 'inatividade', 'administrativo', 'despacho'
    ]
  };

  const roteiros = Object.fromEntries(Object.entries(ordem).map(([processo, itens]) => [
    processo,
    itens.map((item, posicao) => {
      const [tipo, rotulo] = Array.isArray(item) ? item : [item, tipos[item][0]];
      return { tipo, rotulo, posicao };
    })
  ]));

  function normalizar(texto) {
    return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function identificar(texto, processo) {
    const conteudo = ' ' + normalizar(texto) + ' ';
    const candidatos = new Set(roteiros[processo].map(item => item.tipo));
    const pontuacoes = [...candidatos].map(tipo => {
      const [, ...termos] = tipos[tipo];
      const pontos = termos.reduce((melhor, termo) => {
        const indice = conteudo.indexOf(' ' + termo + ' ');
        if (indice < 0) return melhor;
        const palavras = termo.split(' ').length;
        return Math.max(melhor, palavras * 4 + (indice < 160 ? 3 : 0));
      }, 0);
      return { tipo, pontos };
    }).sort((a, b) => b.pontos - a.pontos);
    const [primeiro, segundo] = pontuacoes;
    if (!primeiro.pontos || primeiro.pontos - segundo.pontos < 3) return null;
    return primeiro.tipo;
  }

  function sugerir(texto, processo) {
    const tipo = identificar(texto, processo);
    const opcoes = roteiros[processo].filter(item => item.tipo === tipo);
    return { tipo, posicao: opcoes.length === 1 ? opcoes[0].posicao : null };
  }

  const classificacao = { tipos, roteiros, sugerir };
  if (typeof module === 'object') module.exports = classificacao;
  else globalThis.classificacao = classificacao;
})();
