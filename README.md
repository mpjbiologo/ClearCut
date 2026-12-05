# ClearCut

**Editor gratuito de imagens com remoção de fundo por IA, executada localmente no navegador.**

ClearCut será uma aplicação web estática, hospedada no GitHub Pages. O objetivo é oferecer uma alternativa gratuita e privada para remover fundos, editar imagens e exportar resultados sem contas, assinaturas, APIs pagas ou processamento em servidores.

## Princípios do projeto

- Processamento de imagens no próprio dispositivo.
- Nenhum upload automático de imagens.
- Nenhuma API paga ou chave secreta no frontend.
- Armazenamento local sob controle do usuário.
- Sem cadastro obrigatório, marca-d'água ou limite artificial de imagens.
- Interface responsiva para computadores, tablets e celulares.
- Código aberto, com licenças de dependências e modelos verificadas.

## Estado atual

**Fase atual — editor com remoção de fundo por IA (ISNet int8) integrada.**

Já estão sendo preparados:
- Interface responsiva em português.
- Seleção de arquivos, arrastar e soltar e pré-visualização.
- Exportação local de imagem.
- Troca de fundo (transparente, cores, gradientes e cor personalizada) com aplicação na exportação.
- Ajustes de brilho, contraste e saturação, zoom da pré-visualização e exportação em PNG ou JPG, em tamanho original, metade ou um quarto, além de cópia como PNG para a área de transferência.
- Estrutura PWA e cache do shell da aplicação.
- Laboratório experimental ISNet int8 para comparar WASM e WebGPU.
- Remoção de fundo com IA no editor principal (botão "Remover fundo com IA"), com WebGPU quando disponível e fallback automático para WASM, executada em Web Worker sem bloquear a interface.
- Refinamento do recorte com pincel (remover/restaurar), desfazer/refazer, limite da máscara e suavização da borda, além de limpeza automática que apaga fragmentos soltos de fundo e preenche buracos no recorte.
- Coleta de tempo de download, criação da sessão, inferência e estimativa de memória.\n- Checklist de avaliação visual e protocolo documentado antes da integração definitiva.

**Atenção:** a remoção por IA baixa o modelo ISNet (~44 MB, licença Apache-2.0) na primeira vez, a partir do Hugging Face, e o runtime ONNX a partir do jsDelivr; sem rede na primeira execução, a remoção falha e a imagem original é mantida. O modelo não fica guardado entre visitas (baixa de novo a cada sessão) e não há validação de hash dos pesos em tempo de execução. A qualidade varia por imagem: cabelo, vidro e fundos complexos podem precisar do pincel de refinamento — e fragmentos de fundo que tocam o recorte principal não são apagados pela limpeza automática. O laboratório ISNet continua disponível para comparar WASM e WebGPU e registrar métricas. A interface principal não simulará uma remoção que ainda não ocorreu.

## Tecnologias planejadas

- HTML, CSS e JavaScript nativos.
- Canvas API para edição e exportação.
- IndexedDB para projetos e preferências locais.
- ONNX Runtime Web para inferência local, após validação do modelo.
- WebGPU quando disponível, com fallback WASM.
- Service Worker para recursos offline.

## Desenvolvimento

O projeto será desenvolvido em etapas documentadas no histórico de mudanças. Consulte o arquivo CHANGELOG.md para acompanhar as entregas.

## Privacidade

As imagens selecionadas são processadas na memória do navegador nesta versão. O ClearCut não envia imagens para um servidor. O cache local da aplicação não substitui um backup: limpar os dados do navegador pode apagar projetos e arquivos locais.

## Licenças

Antes de adicionar bibliotecas, pesos de modelos ou outros recursos de terceiros, suas licenças e condições de redistribuição deverão ser verificadas e documentadas.
