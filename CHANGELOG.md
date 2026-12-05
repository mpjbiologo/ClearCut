# Histórico de mudanças

## 2026-12-05 — Limpeza automática da máscara da IA

- **Remover fragmentos soltos:** depois da remoção, a máscara passa por uma limpeza automática que mantém só o maior recorte e apaga pedaços de fundo desconectados (ex.: restos de letreiro e objetos soltos), além de preencher buracos fechados dentro do recorte. O alfa original dos pixels mantidos é preservado.
- **Controle na aba Refinar:** a caixa "Remover fragmentos soltos" vem ligada por padrão; desmarcar volta à máscara original da IA (e apaga as edições do pincel, como o botão de redefinir). Trocar a limpeza pode ser desfeito com Desfazer.
- **Limite conhecido:** fragmentos que tocam o recorte principal não são removidos pela limpeza — nesses casos, use o pincel ou suba o "Limite da máscara". O ISNet foi treinado em fotos; desenhos e fundos cheios de objetos são os casos mais difíceis para ele.
- **Correção (validação com o modelo real):** a limpeza detectava fragmentos só a partir de alfa 128, e o modelo devolve os restos de fundo semitransparentes — o núcleo era apagado, mas o contorno ficava como fantasma. O corte de detecção baixou para 32, então o fragmento inteiro (núcleo e contorno) é apagado.
- **Resultado da validação no desenho do Marcos (2 rodadas, modelo real):** a limpeza NÃO removeu os restos do fundo nessa imagem — o letreiro, as bolas e os pedacinhos perto da orelha continuam visíveis, fracos e semitransparentes, mesmo com o corte em 32. O modelo devolve esses restos com alfa muito baixo e contorno suave, sem uma fronteira limpa para o corte separar. A limpeza ajuda em fotos, onde os fragmentos saem sólidos e desconectados, mas o recorte de desenhos com fundo cheio de objetos segue limitado pelo modelo ISNet. Próximo passo possível: testar outro modelo (BiRefNet).
- Testes: novo teste automatizado de limpeza com 13 verificações (ilhas, buraco, fragmento semitransparente, liga/desliga e desfazer); os 22 testes de fumaça continuam passando.

## 2026-12-05 — Remoção de fundo com IA no editor principal

- **Remoção com IA (etapa 01 no editor):** o botão "Remover fundo com IA" executa o modelo ISNet int8 (~44 MB, baixado na primeira vez) em Web Worker, com WebGPU quando disponível e fallback automático para WASM. A máscara é aplicada na pré-visualização, no fundo escolhido e na exportação.
- **Refinar recorte (etapa 03 no editor):** nova aba Refinar, habilitada após a remoção, com pincel para apagar ou restaurar áreas, tamanho do pincel, limite da máscara, suavização da borda, desfazer/refazer (também por Ctrl/Cmd+Z) e redefinição da máscara gerada pela IA.
- **Restaurar original:** a imagem original pode ser restaurada a qualquer momento, descartando a máscara.
- **Segurança:** se o modelo ou a inferência falhar, a imagem original é mantida e a interface informa o erro; nada é exportado como recorte falso. O modelo não fica guardado entre visitas e não há validação de hash dos pesos em tempo de execução (ver `docs/ISNET-BENCHMARK.md`).
- **Correção:** a tentativa de fallback para WASM após falha do WebGPU travava com o botão desabilitado; a nova tentativa agora é liberada corretamente (defeito encontrado pelos testes automatizados).
- Testes automatizados de fumaça ampliados para 22 verificações, cobrindo remoção, exportação com máscara, pincel, desfazer e o caminho de falha.

## 2026-12-05 — Fundo, ajustes, zoom e exportação em PNG/JPG

- **Trocar fundo (etapa 02 concluída):** transparente, branco, preto, verde escuro, três gradientes prontos e cor personalizada. O fundo aparece na pré-visualização e é aplicado na exportação.
- **Ajustes de imagem:** brilho, contraste e saturação com pré-visualização ao vivo e aplicação na exportação, com botão para redefinir.
- **Zoom da pré-visualização:** de 50% a 200%, com botão para ajustar à tela.
- **Exportação:** escolha entre PNG e JPG (o JPG usa fundo branco quando o fundo é transparente), tamanho original, metade ou um quarto, e botão para copiar a imagem como PNG para a área de transferência.
- **Interface mais simples:** as ferramentas agora ficam em abas (Fundo, Ajustes e Exportar), mostrando um grupo de cada vez; as funções futuras aparecem só como uma linha de "em breve".
- **Visual:** barra superior fixa, novos tokens de cor, estados de seleção nas ferramentas, sliders estilizados e controles de exportação em segmentos.

## 2026-11-30 — Correção da seleção livre e dos controles

- Corrigido o encerramento do contorno: o último ponto do ponteiro agora é incluído antes de validar a seleção.
- Ao terminar o desenho, o modo de seleção é encerrado sem apagar o contorno; os botões de aplicar ficam habilitados e a seleção não é sobrescrita por um novo traço acidental.
- O botão da ferramenta alterna entre desenhar e cancelar, e passa a indicar quando já existe uma seleção pronta.
- Corrigido o atalho Escape, que antes era ignorado quando pressionado sem Ctrl/Cmd.
- Removido um listener duplicado de pointerdown e melhorado o tratamento de cancelamento/captura do ponteiro.
- Ações globais da máscara e redefinição limpam seleções pendentes para evitar estados conflitantes.
- Mantidos mouse, toque, zoom e histórico de desfazer/refazer.


Todas as alterações relevantes do projeto serão registradas aqui.

## 2026-11-30 — Seleção livre para editar a máscara

- Adicionada ferramenta de seleção à mão livre no refinador ISNet.
- O contorno da seleção é desenhado diretamente sobre a imagem e acompanha o zoom.
- Permite apagar a área delimitada ou manter somente a área delimitada, removendo o exterior.
- A aplicação da seleção é registrada no histórico de desfazer/refazer; Escape cancela a seleção em andamento.
- A seleção é processada localmente e não altera os pixels originais.

## 2026-11-30 — Teste WASM automático e novas ferramentas de máscara

- Ao carregar uma imagem no laboratório, o teste WASM é iniciado automaticamente; o usuário não precisa acionar o botão manualmente.
- O botão de WebGPU permanece disponível apenas em navegadores que expõem essa capacidade.
- Adicionadas ações rápidas para inverter a máscara, preencher toda a imagem, limpar toda a máscara e suavizar as bordas.
- Todas as ações rápidas entram no histórico e podem ser desfeitas/refeitas; a máscara original continua disponível em Redefinir.
- Mantido o processamento local e a exportação PNG com transparência.

## 2026-11-18 — Pesquisa e seleção preliminar do motor de IA

- Documentada a avaliação de BiRefNet Lite Web (MIT) como candidato principal para protótipo ONNX Runtime Web.
- Registrada estratégia WebGPU com fallback WASM, execução em Worker, validação SHA-256 e cache local.
- Documentadas limitações conhecidas e alternativa ISNet int8 (Apache-2.0).
- Nenhum motor foi ativado ainda: a integração depende de testes reais de compatibilidade, desempenho, memória e qualidade.

## 2026-11-18 — Fundação inicial

- Criada a estrutura inicial do ClearCut.
- Adicionada interface responsiva em português.
- Implementados carregamento por seletor e arrastar/soltar.
- Adicionadas pré-visualização local e exportação PNG.
- Criados manifesto PWA e cache inicial do shell para acesso offline.
- Definidos os princípios de privacidade e processamento local.
- A remoção por IA permanece explicitamente pendente da validação do modelo e da licença.

## 2026-11-18 — Correção do workflow de publicação

- Atualizadas as actions do GitHub Pages para versões compatíveis com Node.js 24.
- Fixado o runner em Ubuntu 24.04 para evitar mudanças automáticas de imagem durante os builds.
- Mantida a configuração de permissões necessária para publicação pelo GitHub Actions.
- A primeira ativação do GitHub Pages ainda precisa ser feita nas configurações do repositório; o token padrão do workflow não tem permissão administrativa para criar o site.


## 2026-11-27 — Correção do runtime WASM no laboratório ISNet

- Configurados os caminhos explícitos dos artefatos `.mjs` e `.wasm` do ONNX Runtime Web 1.22.0 via jsDelivr, mantendo a mesma versão do runtime.
- Limitado o WASM a um thread para evitar dependência de `SharedArrayBuffer` no GitHub Pages.
- O Worker é reiniciado após falha de backend, evitando reutilizar uma instância do ONNX Runtime cujo WASM tenha falhado na inicialização.
- Atualizada a versão do cache do service worker para disponibilizar os arquivos corrigidos.
- WebGPU continua opcional; quando indisponível, o teste WASM permanece como alternativa.


## 2026-11-27 — Refinamento experimental de máscara e pré-visualização

- Adicionados pincéis de remoção e restauração diretamente sobre a máscara ISNet, sem alterar a imagem original.
- Incluídos tamanho, dureza e força do pincel, histórico de desfazer/refazer e redefinição da máscara.
- Adicionadas opções de prévia quadriculada, branca, preta, cinza e cor personalizada, além de sobreposição da máscara.
- Incluídos ajustes de limite da máscara, suavização de borda e opacidade do recorte; esses ajustes afetam a prévia e a exportação PNG transparente.
- Exportação continua sem incorporar o fundo de referência.
- Corrigido o mapeamento da máscara para preservar a proporção original, usando preenchimento neutro no espaço restante do modelo 1024 × 1024.
- Recurso restrito ao laboratório experimental; o editor principal permanece inalterado até validação de qualidade e desempenho.


## 2026-11-27 — Cursor visual do pincel e atalhos de histórico

- Adicionado cursor circular que acompanha o ponteiro sobre a imagem e representa o diâmetro real do pincel, respeitando o zoom e a escala exibida.
- O contorno muda de cor conforme o modo Remover ou Restaurar e não interfere na imagem exportada.
- Implementados atalhos Ctrl+Z / Cmd+Z para desfazer, Ctrl+Shift+Z / Cmd+Shift+Z e Ctrl+Y / Cmd+Y para refazer.
- Atalhos não interceptam a digitação em campos de formulário.


## 2026-11-27 — Correção do posicionamento do pincel e do histórico

- Corrigido o mapeamento entre coordenadas do ponteiro na tela e pixels reais do canvas, considerando a escala efetivamente renderizada.
- Movido o indicador circular para fora do contêiner com rolagem, evitando deslocamentos causados pelo contexto de posicionamento e recorte do editor.
- O canvas mantém suas dimensões durante os traços, evitando reinicializações desnecessárias enquanto o ponteiro está capturado.
- O atalho de desfazer/refazer passou a escutar em captura e não é bloqueado quando o foco permanece em controles de ajuste como os sliders; campos de texto continuam protegidos.
- A área de edição recebe foco ao iniciar um traço, tornando os atalhos previsíveis.


## 2026-11-30 — Zoom real do editor e alinhamento do cursor

- Corrigida a área de visualização para respeitar o tamanho em pixels definido pelo zoom, removendo limites CSS que comprimiam a imagem e impediam ampliar acima da área disponível.
- Aumentado o zoom máximo para 400%, com rolagem horizontal e vertical para navegar em imagens ampliadas.
- Adicionados comandos para ajustar a imagem à área visível e retornar a 100%.
- O cursor circular usa a escala horizontal e vertical efetiva do canvas e permanece em coordenadas da janela, sobre a posição real do ponteiro.
- O pincel continua atuando nas coordenadas correspondentes da imagem original, independentemente do zoom e da rolagem.
