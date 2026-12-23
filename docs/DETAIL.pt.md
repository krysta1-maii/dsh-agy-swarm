![Um coordenador distribui tarefas por função para executores paralelos em um mural compartilhado, com verificação independente antes da entrega final.](preview.svg)

### 1. Duas formas de iniciar

- **Comando `/swarm` sob demanda**: envie `/swarm <tarefa>` no chat (use `/swarm start <tarefa>` se o texto começar com uma palavra de subcomando como `board`, `status` ou `stop`; anexe arquivos ou imagens diretamente na mesma mensagem) ou inicie pela aba vazia **Whale Pod** da sessão. Se a tarefa corresponder a uma predefinição ativa com alocação automática ligada, a equipe é escalada imediatamente; caso contrário, o coordenador divide o objetivo e monta a equipe.
- **Chave permanente no seletor de modelos**: abra o **seletor de modelos** abaixo da caixa de entrada e ative **Enable Whale Pod cooperation**. Novas tarefas abrem um mural automaticamente — predefinições compatíveis sugerem a equipe candidata ao coordenador sob demanda, enquanto perguntas comuns ou respostas curtas como “continue” não abrem rodadas extras. Desativar a chave não interrompe uma rodada em andamento.

### 2. Papéis distintos e ciclo de verificação

1. **Coordenador** (`@coordinator`): conduz a divisão geral e o encerramento. Define limites claros de responsabilidade e caminhos de arquivos sem sobreposição para cada executor, realizando a checagem integrada e o resumo final após todas as entregas serem aprovadas.
2. **Executores** (`@frontend`, `@backend`, `@debugger`, `@tester`, `@docs`, etc.): trabalham em paralelo em contextos isolados e publicam **relatórios** numerados no mural compartilhado (relatórios próximos no tempo são agrupados brevemente antes de acionar o coordenador).
3. **Verificadores independentes** (`@verifier-*`): conferem cada relatório segundo os critérios de aceite e registram **aprovado** (`pass`) ou **ajustes solicitados** (`changes`); a rodada só termina quando todas as tarefas ativas passam pela verificação.

### 3. Predefinições de tarefas, modelos e esforço de raciocínio

Em **Configurações → Whale Pod**, personalize o fluxo multiagente para cada cenário:

- **Predefinições prontas e personalizadas**: escolha entre seis modelos de equipe integrados — **Lean delivery** (dev + testes), **Full-stack team** (frontend + backend + testes + revisão), **Frontend experience**, **Quality delivery** (com revisão de segurança), **Docs and research** e **Maintenance** (depuração + refatoração + regressão) — ou crie regras próprias combinando 10 funções especializadas por tipo de tarefa e palavras-chave.
- **Modelo e esforço de raciocínio por função**: defina um modelo compartilhado para a equipe ou **atribua provedor, modelo e esforço de raciocínio específicos a cada papel** — por exemplo, um modelo de raciocínio profundo com esforço alto para depuração de causa-raiz ou revisão de código, e um modelo leve e veloz para edições simples ou documentação. Campos em branco herdam automaticamente o modelo da sessão ou o padrão de subagentes.
- **Limites de escala e segurança**: configure o **máximo de executores por rodada**, o intervalo de verificação silenciosa e a **lista de bloqueio de modelos**.

### 4. Gestão visual de tarefas e mural de discussão

Abra a aba **Whale Pod** no cabeçalho ou na barra lateral direita da sessão para acompanhar e intervir por meio de quatro visões:

- **Overview**: exibe o objetivo da rodada, o progresso geral, a próxima ação pendente e a cadeia **Tarefa · Relatório · Revisão** de cada membro, com cópia rápida de resumo e exportação de comprovante (além da árvore de tarefas quando o plugin **Linha do tempo** está ativo).
- **Board**: todas as atribuições, relatórios e revisões ficam registrados publicamente por `#número`, com filtro por membro ou palavra-chave. O campo inferior oferece dois modos:
  - **Public post**: publica no mural e aciona destinatários com `@membro` (ou `@grupo`, `@workers`, `@verifiers`, `@all`);
  - **Direct message**: envia orientações privadas a um membro já iniciado sem publicar no mural aberto.
- **Members**: mostra o avatar de personagem, status ao vivo, modelo e esforço de raciocínio de cada função; permite retomar com um clique membros pausados por cota ou rede, revisar instruções ou removê-los.
- **Graph**: apresenta nós e conexões de delegação, menções e relações de verificação, com reprodução histórica passo a passo e tela cheia.

### 5. Referência de comandos e pré-requisitos

| Comando | Descrição |
| --- | --- |
| `/swarm <tarefa>` / `/swarm start <tarefa>` | Iniciar uma nova rodada de colaboração Whale Pod |
| `/swarm board [aPartirDe] [@membro]` | Ver mensagens do mural no chat (a partir de `#nº` ou filtradas por `@membro`) |
| `/swarm status` | Consultar o status dos membros e o avanço da verificação |
| `/swarm post @membro <mensagem>` | Publicar no mural e acionar o membro ou grupo mencionado |
| `/swarm tell @membro <mensagem>` | Enviar mensagem privada a um membro já iniciado |
| `/swarm revise @membro <novaTarefa>` | Atualizar a tarefa de um membro e exigir nova verificação |
| `/swarm model @membro <provedor> <modelo>` | Trocar o modelo de um membro em espera ou pausado |
| `/swarm remove @membro` / `/swarm stop` | Remover um membro ou encerrar a rodada atual (o mural permanece somente leitura) |
| `/swarm help` | Exibir a ajuda completa de comandos |

**Pré-requisitos:**
- **Repositório Git para tarefas que alteram arquivos**: edições paralelas usam árvores de trabalho do Git para isolar os arquivos atribuídos a cada função; perguntas, pesquisas e análises somente leitura funcionam sem Git.
- **Autorização para modelos explícitos**: herdar o modelo padrão funciona imediatamente. Ao definir modelos explícitos para funções específicas, autorize-os antes em **Plugins → Subagentes**.
