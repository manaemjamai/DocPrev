# Doc Prev

Página web para enviar uma **foto** ou **PDF** e receber do **Gemini** a classificação do tipo de documento.

## Como rodar

1. Instale as dependências:
   ```bash
   npm install
   ```

2. Suba o servidor:
   ```bash
   npm start
   ```

3. Abra no navegador: **http://localhost:3000**

4. Envie uma imagem (JPEG, PNG, WebP, GIF) ou PDF; o Gemini responderá em português dizendo que tipo de documento é e uma breve descrição.

## Segurança

- A chave da API Gemini fica no arquivo `.env` e **não** é exposta no frontend.
- O `.env` está no `.gitignore` — não faça commit da chave no repositório.
