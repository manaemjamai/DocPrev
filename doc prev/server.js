require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const app = express();
const PORT = 3000;

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Armazenamento em memória (multer.memoryStorage) para não gravar no disco
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (req, file, cb) => {
    const allowed = [
      'image/jpeg', 'image/png', 'image/webp', 'image/gif',
      'application/pdf'
    ];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Tipo de arquivo não permitido. Use imagem (JPEG, PNG, WebP, GIF) ou PDF.'));
    }
  }
});

app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/classificar', upload.single('arquivo'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ erro: 'Nenhum arquivo enviado.' });
  }

  const mimeType = req.file.mimetype;
  const buffer = req.file.buffer;
  const base64 = buffer.toString('base64');

  const prompt = `Analise este documento e responda APENAS com o tipo do documento em português, em uma frase curta.
Exemplos: "Identidade", "CPF", "Certificado de conclusão do ensino médio", "Comprovante de residência", "Nota fiscal".
NÃO inclua nomes, números de documento, datas nem qualquer dado pessoal. Apenas o tipo do documento.`;

  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-2.5-flash-lite' });

    const part = {
      inlineData: {
        mimeType,
        data: base64
      }
    };

    const result = await model.generateContent([part, prompt]);
    const response = result.response;
    const text = response.text();

    return res.json({ tipo: 'ok', resposta: text });
  } catch (err) {
    console.error('Erro Gemini:', err);
    const msg = err.message || 'Erro ao analisar o documento.';
    return res.status(500).json({ tipo: 'erro', resposta: msg });
  }
});

app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
