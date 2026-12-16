const chave = 'docprev.exemplos.v1';
const limite = 240;
const encoder = new TextEncoder();
const palavrasComuns = new Set('para como este esta pelo pela pelos pelas nome data documento assinado assinatura pagina folha brasil estado municipio prefeitura'.split(' '));

function lerModelo() {
  try {
    const salvo = JSON.parse(localStorage.getItem(chave));
    if (salvo?.sal && Array.isArray(salvo.exemplos)) return salvo;
  } catch {
    // Um perfil novo ou ilegível começa com as regras básicas.
  }
  return { sal: crypto.randomUUID(), exemplos: [] };
}

const modelo = lerModelo();

async function hash(valor) {
  const dados = typeof valor === 'string' ? encoder.encode(valor) : valor;
  const digest = await crypto.subtle.digest('SHA-256', dados);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function extrairPadrao(texto) {
  const palavras = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .match(/[a-z]{4,}/g)?.slice(0, 120) || [];
  const termos = [...new Set(palavras.filter(palavra => !palavrasComuns.has(palavra)))];
  return Promise.all(termos.map(termo => hash(modelo.sal + termo)));
}

function similaridade(a, b) {
  const intersecao = b.filter(termo => a.has(termo)).length;
  return intersecao / (a.size + b.length - intersecao);
}

export function prever(padrao, processo) {
  if (padrao.length < 4) return null;
  const termos = new Set(padrao);
  const notas = new Map();
  for (const exemplo of modelo.exemplos) {
    if (exemplo.processo !== processo) continue;
    const nota = similaridade(termos, exemplo.padrao);
    notas.set(exemplo.posicao, Math.max(notas.get(exemplo.posicao) || 0, nota));
  }
  const [primeiro, segundo] = [...notas].sort((a, b) => b[1] - a[1]);
  if (!primeiro || primeiro[1] < 0.55 || primeiro[1] - (segundo?.[1] || 0) < 0.15) return null;
  return primeiro[0];
}

export async function ensinar(doc, processo, posicao) {
  if (doc.padrao.length < 4) return false;
  const id = await hash(await doc.blob.arrayBuffer());
  const exemplos = modelo.exemplos.filter(exemplo => exemplo.id !== id || exemplo.processo !== processo);
  exemplos.push({ id, processo, posicao, padrao: doc.padrao });
  const proximo = { sal: modelo.sal, exemplos: exemplos.slice(-limite) };
  localStorage.setItem(chave, JSON.stringify(proximo));
  modelo.exemplos = proximo.exemplos;
  return true;
}
