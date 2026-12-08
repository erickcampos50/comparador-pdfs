# ParPDF

Comparador visual de dois PDFs no navegador, desenvolvido com JavaScript, Vite e PDF.js. Os arquivos são processados localmente; o projeto não possui backend nem envia os PDFs a um servidor.

## Requisitos e execução

- Node.js **20.19 ou superior na série 20**, ou **22.12 ou superior**.
- npm e um navegador moderno.

```bash
npm install
npm run dev
```

Abra no navegador o endereço informado pelo Vite, normalmente `http://localhost:5173/`. Para gerar e testar a versão de produção:

```bash
npm run build
npm run preview
```

O build é gerado em `dist/` e precisa ser servido por um servidor HTTP. `node_modules/` e `dist/` não são versionados.

## Publicação no GitHub Pages

1. Crie um repositório no GitHub e envie a branch `main` para ele:

   ```bash
   git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
   git push -u origin main
   ```

2. No GitHub, abra **Settings → Pages** e selecione **GitHub Actions** como origem em **Build and deployment**.
3. A publicação é executada automaticamente em cada envio à branch `main`. Também pode ser iniciada manualmente em **Actions → Publicar no GitHub Pages → Run workflow**. Acompanhe o resultado na aba **Actions**.

O endereço publicado é informado pela ação; para um repositório comum, costuma ser `https://SEU-USUARIO.github.io/SEU-REPOSITORIO/`. A configuração do Vite usa caminhos relativos para funcionar também nesse subdiretório. A publicação depende de o repositório e a conta permitirem o uso do Pages.

O código e os arquivos incluídos no build de um site público ficam acessíveis a visitantes. **Não adicione PDFs privados ao repositório.** Os PDFs selecionados durante o uso continuam sendo processados no navegador. Os dados do `localStorage` da versão local não são compartilhados com o domínio do GitHub Pages.

## Como comparar

1. Carregue ou arraste o PDF anterior em **A** e o novo em **B**. Os arquivos de exemplo em `samples/` podem ser usados para experimentar.
2. Escolha **Lado a lado** ou **Sobreposto**. No modo sobreposto, ajuste a visibilidade e a opacidade de cada camada e o modo de mescla. Use **Arrastar B** ou as setas para ajustar a posição.
3. Ajuste o zoom geral e, se necessário, a escala e a rotação de cada arquivo. **Igualar largura** ajusta a escala de B; com uma âncora definida, usa as páginas em que ela foi criada.
4. Para alinhar um detalhe comum, clique em **Calibrar âncora**, escolha as páginas nos campos **A p.** e **B p.** e clique no mesmo ponto primeiro em A e depois em B. Ao alterar escala ou rotação, o alinhamento pela âncora é recalculado.

Ao arrastar B ou usar as setas para movê-lo, o ponto de referência de B é atualizado para refletir o novo alinhamento; a sincronização e os ajustes posteriores de escala ou rotação usam essa nova referência. Com deslocamentos grandes, esse ponto pode ficar fora da folha. Sem âncora definida, o movimento altera apenas a posição da camada.

Por exemplo, para comparar A com 10 páginas e B com 2 páginas, marque a âncora em **A p. 7 ↔ B p. 1**. O par seguinte será **A p. 8 ↔ B p. 2**. As demais páginas de A continuam acessíveis; onde não existir página correspondente, B fica oculto na sobreposição. Uma âncora define uma correspondência sequencial fixa entre páginas, não um mapeamento arbitrário para cada folha.

## Comparação por cores

No modo **Sobreposto**, abra **Mescla → Comparação por cores** e escolha:

- **PDF B vermelho**: A em tons de cinza e B em vermelho.
- **PDF A vermelho**: A em vermelho e B em tons de cinza.
- **A azul / B vermelho**: A em azul e B em vermelho.

A transformação preserva o branco e a intensidade dos traços (incluindo bordas suavizadas) e combina as camadas por multiplicação. Com as duas camadas visíveis a 100% e alinhadas, traços pretos coincidentes aparecem pretos; traços exclusivos assumem a cor da respectiva camada. Tons intermediários, fotos e traços originalmente coloridos podem produzir outras tonalidades. Ao entrar em um modo por cores a opacidade de ambas as camadas passa a 100%; os controles continuam ajustáveis e mantêm seus valores ao sair do modo. Para retornar às cores originais, escolha um dos modos de mescla anteriores.

A cor é aplicada somente à exibição dos canvases no modo sobreposto. Os PDFs, as miniaturas de anotações e a visualização lado a lado não são modificados. A escolha é persistida junto das demais preferências de comparação. O recurso é visual: deslocamento, diferenças de espessura e antialiasing podem produzir franjas coloridas mesmo em elementos semelhantes.

## Anotações e persistência

Use **Marcar área** para desenhar um retângulo e, no painel de anotações, escolher cor, escrever uma nota ou fixar o trecho na sobreposição. As marcações são camadas do aplicativo: **não alteram o PDF original**.

As anotações, a calibração e as preferências são armazenadas no `localStorage` do navegador. Os PDFs não são armazenados: após recarregar a página, selecione-os novamente.

As configurações de comparação, incluindo âncora, escalas, rotações e deslocamento, são recuperadas pelos **nomes exatos** dos arquivos em A e B, nessa ordem. Alterações no tamanho ou na data dos PDFs não impedem a recuperação. Arquivos diferentes com o mesmo nome em cada posição compartilham essas configurações; confira a âncora caso o conteúdo tenha mudado. Configurações antigas são recuperadas quando os arquivos ainda têm os mesmos metadados originais.

As anotações continuam identificadas por nome, tamanho e data de modificação; mudanças nesses dados podem impedir sua recuperação.

É possível exportar e importar anotações em JSON. **A importação substitui as anotações atuais e não restaura a calibração**, mesmo que o arquivo exportado contenha dados de âncora. Guarde cópias do JSON e confira os arquivos abertos antes de importar. Limpar os dados do navegador pode apagar as informações locais.

## Capturas para relatório

Com os dois PDFs abertos, clique em **Capturar área**, arraste sobre o trecho e ajuste o recorte movendo-o ou arrastando os cantos. Com o recorte em foco, use as setas para mover em passos de um pixel e **Shift + setas** para redimensionar. Clique em **Registrar captura** para guardar os recortes das páginas correspondentes.

Em **Capturas**, selecione um item em **Capturas salvas** na lateral. Escolha a sobreposição original, desloque B na sobreposição ou coloque os recortes lado a lado, com seta e contornos opcionais. O PNG é gerado a partir dos PDFs e preserva a geometria e as definições de comparação registradas. Os recortes e a apresentação escolhida ficam salvos no navegador (IndexedDB) e podem ser reabertos sem carregar novamente os PDFs.

Com dois PDFs abertos, a lista mostra as capturas do par, pelos nomes exatos dos arquivos em A e B. Com um ou nenhum PDF aberto, a lista mostra todas as capturas. Use a lixeira ao lado de um registro para excluí-lo.

## Limitações conhecidas

- A comparação é visual e manual; não há detecção automática de diferenças nem exportação de PDF anotado.
- O ajuste automático usa a largura das páginas carregadas. Se uma prancha for muito maior que a outra, uma delas pode ficar pequena; use zoom e escala independentes.
- Uma correspondência com deslocamento positivo pode deixar páginas iniciais de B inacessíveis no modo sobreposto.
- O mesmo PDF aberto simultaneamente em A e B pode ter anotações sobrescritas, pois ambos compartilham a chave de armazenamento. Evite essa configuração enquanto o problema não for corrigido.
- Uma edição recente pode ser perdida se o PDF for substituído antes de a gravação adiada terminar. Aguarde antes de trocar o arquivo.

## Estrutura

- `index.html`: interface.
- `src/main.js`: carregamento e renderização dos PDFs, calibração, navegação e anotações.
- `src/style.css`: estilos da interface.
- `samples/`: PDFs sintéticos de exemplo.
- `vite.config.js`: configuração do Vite.

Não há suíte de testes automatizados configurada em `package.json`. Antes de distribuir alterações, execute o build e teste a abertura, a navegação e a renderização com PDFs de diferentes tamanhos e rotações.
