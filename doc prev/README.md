# Doc Prev

Aplicativo offline para organizar processos de aposentadoria e pensão por morte.

Escolha o tipo de processo, adicione PDFs ou imagens ou use **Digitalizar** para adquirir uma página por vez com um scanner WIA instalado no Windows. Revise as classificações, a orientação, as páginas possivelmente em branco e as duplicatas idênticas antes de apagar ou exportar.

**Salvar sessão** solicita nome e CPF e permite guardar também nascimento, cargo, secretaria e admissão. Escolha uma pasta local ou compartilhada. Enquanto a sessão estiver aberta para edição em um computador, outros a abrem somente para leitura. Após o editor fechar, abra novamente para adquirir a edição. Se a rede falhar ou o aplicativo for encerrado inesperadamente, o arquivo de trava pode permanecer ao lado da sessão. Verifique com os outros usuários que ninguém está editando antes de removê-lo manualmente.

Na exportação, escolha a pasta de destino. O aplicativo cria uma pasta com o nome do servidor, contendo o PDF completo e a pasta **doc avulsos**. Páginas do mesmo arquivo e categoria são agrupadas. Para agrupar páginas vindas de arquivos diferentes, selecione-as e use **Agrupar páginas selecionadas**.

O reconhecimento de branco e de duplicatas é uma sugestão. A detecção de duplicatas compara arquivos de página idênticos, por isso imagens semelhantes obtidas em digitalizações diferentes podem não ser reconhecidas. A correção de inclinação funciona melhor com linhas de texto.

Para compilar, execute npm ci e npm run build:win nesta pasta. O executável estará em dist/DocPrev.exe.
