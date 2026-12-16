const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

let digitalizando = false;
function executarScanner(acao, id, destino, fonte, duplex) {
  if (process.platform !== 'win32') throw new Error('A digitalização está disponível no Windows.');
  const script = path.join(__dirname.replace(/app\.asar(?=\\|$)/, 'app.asar.unpacked'), 'scanner.ps1');
  const executavel = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script, '-Acao', acao];
  if (id) args.push('-Id', id);
  if (destino) args.push('-Caminho', destino);
  if (fonte) args.push('-Fonte', fonte);
  if (duplex) args.push('-Duplex', duplex);
  return new Promise((resolve, reject) => {
    execFile(executavel, args, { windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || 'Não foi possível acessar o scanner. Verifique a conexão e tente novamente.'));
      else resolve(stdout);
    });
  });
}
async function listarScanners() {
  const resultado = JSON.parse(await executarScanner('listar'));
  if (!Array.isArray(resultado)) throw new Error('Lista de scanners inválida.');
  return resultado;
}
async function listarFontes(id) {
  if (typeof id !== 'string' || !id.trim() || id.length > 4096) throw new Error('Selecione um scanner.');
  const resultado = JSON.parse(await executarScanner('fontes', id));
  if (!Array.isArray(resultado)) throw new Error('Lista de fontes inválida.');
  return resultado;
}
async function digitalizar(id, fonte, duplex = false) {
  if (typeof id !== 'string' || !id.trim() || id.length > 4096) throw new Error('Selecione um scanner.');
  if (!['vidro', 'alimentador', 'padrao'].includes(fonte)) throw new Error('Selecione uma fonte válida.');
  if (digitalizando) throw new Error('Já há uma digitalização em andamento.');
  digitalizando = true;
  let pasta;
  let preservar = false;
  try {
    pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'docprev-scanner-'));
    let dados;
    let erroDigitalizacao;
    let idAquisição = id;
    if (duplex && /^SWD\\EsclUsb\\/i.test(id)) {
      const scanners = await listarScanners();
      const alternativo = scanners.find(scanner => /WSD\/WIA/i.test(scanner.nome) && /HP/i.test(scanner.nome));
      if (!alternativo) throw new Error('Não foi encontrada uma interface WIA com duplex para este scanner.');
      idAquisição = alternativo.id;
    }
    try {
      dados = JSON.parse(await executarScanner('digitalizar', idAquisição, pasta, fonte, duplex ? 'true' : 'false'));
    } catch (error) {
      erroDigitalizacao = error;
    }
    const nomes = (await fs.readdir(pasta)).filter(nome => /^pagina-\d{6}\.[a-z0-9]+$/i.test(nome)).sort();
    if (!nomes.length && erroDigitalizacao) throw erroDigitalizacao;
    const paginas = [];
    for (const nome of nomes) {
      try {
        const extensao = path.extname(nome).toLowerCase();
        const mime = extensao === '.jpg' || extensao === '.jpeg' ? 'image/jpeg' : extensao === '.bmp' ? 'image/bmp' : 'image/png';
        const bytes = new Uint8Array(await fs.readFile(path.join(pasta, nome)));
        if (bytes.byteLength === 0) continue;
        paginas.push({ dados: bytes, mime });
      } catch (error) {
        preservar = true;
        throw new Error('Não foi possível recuperar todas as páginas digitalizadas. Os arquivos permanecem em ' + pasta + '. ' + error.message);
      }
    }
    const aviso = erroDigitalizacao
      ? 'A digitalização foi interrompida após ' + paginas.length + ' página(s). ' + erroDigitalizacao.message
      : dados?.aviso || '';
    return { paginas, aviso };
  } finally {
    if (pasta && !preservar) await fs.rm(pasta, { recursive: true, force: true });
    digitalizando = false;
  }
}
module.exports = { digitalizar, listarScanners, listarFontes };
