# Study Routine Web

Aplicação web responsiva do Study Routine, feita com Vue 3, TypeScript e Vite.

## Requisitos

- Node.js 24 ou superior
- npm
- API Study Routine em execução

## Desenvolvimento local

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

O Vite inicia em `http://localhost:5173`. Configure `VITE_API_URL` no `.env` para apontar à API. O valor local padrão é `http://localhost:3000`.

## Autenticação

O cadastro é privado e exige o código de convite configurado na API. Tokens de acesso duram uma hora e ficam somente na memória da página. A API mantém a sessão por até 30 dias em um cookie `HttpOnly`, `Secure` em produção, e emite um novo token de acesso ao recarregar; nenhum token ou dado pessoal de autenticação é salvo em `localStorage`. O navegador precisa aceitar cookies entre sites para manter a sessão no GitHub Pages e no Render.

## Concursos

Na página **Concursos**, crie, selecione, renomeie e exclua áreas de estudo e
defina o prazo de inscrição e a data da prova. A conta precisa manter pelo
menos um concurso. Conteúdo, planejamento, revisões e questões são separados
por concurso; os dados existentes permanecem em **UFC — Pré-edital**.

Você também pode copiar disciplinas, tópicos e materiais de outro concurso sem
alterar a origem nem duplicar itens existentes. Para uma matriz própria, cole a
grade do edital, gere uma prévia com a IA configurada no worker local e revise-a
antes de importar. A geração usa Ollama local ou Gemini, conforme a configuração
do worker; se Gemini estiver configurado, o texto enviado poderá ser processado
pelo serviço do Google. A matriz UFC pré-cadastrada também está disponível nessa
página. Questões e tentativas seguem separadas por concurso e privadas por conta.

## Conteúdo de estudo

Na página **Conteúdo**, você pode criar e editar disciplinas, arquivá-las e reativá-las, organizar tópicos por disciplina e salvar anotações gerais ou específicas. O estado do tópico aparece nessa lista, mas é atualizado pelo fluxo do Planejamento; o botão de reset no tópico permite voltar para **Não iniciado** e limpar o lembrete de revisão. Adicione materiais à disciplina ou diretamente ao tópico selecionado. Videoaulas aparecem em uma lista própria com miniaturas do YouTube (ou URL de miniatura informada), descrição e professor; leis e normas ficam separadas e usam o brasão da República como miniatura. Esse brasão é um recurso local da interface, obtido do [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Brazil.svg), onde está identificado como domínio público no Brasil. Os demais links e referências aparecem junto ao tópico e na lista de materiais. Remoções pedem confirmação e informam que dados associados também serão removidos.

A busca considera disciplinas e tópicos sem diferenciar maiúsculas, minúsculas ou acentos. Os filtros de estado do tópico e tipo de material podem ser combinados e ajustados independentemente. Os dados são persistidos pela API; o site precisa de conexão para carregar e salvar alterações.

O progresso da disciplina é a proporção de tópicos no estado **Estudado** em relação ao total de tópicos. Tópicos em **Revisão pendente** continuam fora da contagem de concluídos até que o estado seja atualizado.

No detalhe do tópico, abra pelo botão flutuante no canto inferior direito o
**Assistente de estudos local**. Ele pode buscar e indexar fontes web, responder
perguntas com citações, gerar flashcards e mapas mentais, além de criar questões
objetivas com alternativas para o banco de questões. As questões são vinculadas
ao tópico e aparecem na aba **Questões**, com um atalho para abri-las filtradas
por assunto. Após gerar um mapa, você pode visualizá-lo e escolher **Salvar mapa
mental** para guardá-lo nos materiais do tópico e reabri-lo depois. O chat pode
ser recolhido; o menu de três pontos oferece as ações de buscar/baixar e
indexar, ou reindexar os materiais do tópico. O frontend encaminha as ações
autenticadas à API; Ollama e LanceDB rodam no worker local do usuário. Para usar
esses recursos, a API precisa estar configurada com a URL e o segredo do worker.
Se o computador ou o túnel estiver offline, a tela apresenta o erro sem expor o
segredo ao navegador. Durante a geração de flashcards, mapas e questões, o assistente
mostra uma estimativa de tokens em tempo real e, ao concluir, as contagens
exatas do prompt, da resposta e do total.
Além dos trechos curtos e textos/anotações salvos, o worker extrai
temporariamente texto de links de materiais HTML e PDF, mesmo quando o material
já contém anotações; os arquivos originais não são armazenados novamente.

## Banco de questões

Em **Questões**, adicione uma questão autorizada ou um resumo próprio, vincule-a a um tópico e registre alternativas, gabarito, explicação, banca, concurso, cargo, ano, número e link da fonte. Questões geradas pela IA ficam identificadas como **Gerada pela IA** e não recebem links fictícios. Ao resolver, marque uma alternativa e confira a resposta; o gabarito e a explicação cadastrada aparecem depois da correção. Cada resposta submetida é salva e restaurada ao recarregar a página, alimentando o painel de desempenho. A tesourinha elimina/restaura alternativas durante a tentativa. Questões anuladas ou desatualizadas ficam identificadas e fora da lista padrão de prática. Links do QConcursos e de outras fontes são guardados como referências e abertos no site original; a aplicação não importa nem copia o conteúdo dessas plataformas.

O painel **Seu progresso** resume questões respondidas, taxa de acerto e questões
que precisam de revisão. O detalhamento por tópico destaca os assuntos com mais
erros e considera a resposta mais recente de cada questão, respeitando os
filtros de disciplina, tópico e situação.

## Verificações

```powershell
npm run lint
npm run format:check
npm test
npm run build
npm run preview
```

## Publicação

O workflow `.github/workflows/deploy-pages.yml` publica automaticamente a branch `main` no GitHub Pages depois de executar lint, formatação, testes e build. Usa navegação por hash para que atualização e links diretos funcionem no Pages.

1. Crie o repositório GitHub `study-routine-web` e envie a branch `main`.
2. Em **Settings → Pages → Build and deployment**, selecione **GitHub Actions**.
3. Em **Settings → Secrets and variables → Actions → Variables**, adicione `VITE_API_URL` com a URL HTTPS pública do serviço Render, sem `/` no final (por exemplo, `https://study-routine-api.onrender.com`).
4. Execute o workflow **Deploy to GitHub Pages** em **Actions** ou envie um novo commit para `main`.
5. O endereço será `https://<usuario>.github.io/study-routine-web/`.

O site do Pages é público, mesmo quando o código-fonte estiver em um repositório privado. Em contas GitHub Free, a publicação do Pages requer um repositório público. Não coloque segredos no frontend: `VITE_API_URL` é uma variável pública incorporada ao bundle.

## Planejamento

Na página **Planejamento**, crie perfis nomeados dentro do concurso ativo e escolha no seletor qual seguir. Cada perfil mantém seus próprios dias, tempo disponível, data-alvo, ajustes manuais e sessões; o perfil anterior continua salvo e pode ser reativado. Conteúdos, estados dos tópicos e progresso são compartilhados entre perfis do mesmo concurso, mas não entre concursos. Cada novo perfil começa com a disponibilidade padrão. O plano semanal distribui tópicos pendentes, indica o que não coube na capacidade e permite ajustes manuais. Ao iniciar o cronômetro, o tópico passa para **Em andamento**; ao finalizar, esse estado é mantido e a sessão conserva os segundos medidos. Use **Concluir tópico** quando terminar o conteúdo: ele passa para **Estudado**, continua visível no mesmo dia do planejamento sem consumir a capacidade futura e conta no progresso da disciplina. As bordas laterais dos tópicos indicam o estado: cinza para não iniciado, azul para em andamento, verde para estudado e amarelo para revisão pendente. Sete dias depois, passa automaticamente para **Revisão pendente**; ao registrar a revisão, volta para **Estudado** e recebe um novo lembrete em sete dias. Sessões manuais continuam registradas em minutos. Se o envio do cronômetro falhar, ele fica pausado para tentar novamente.

A visão geral apresenta um resumo do plano da semana atual, o progresso geral e as revisões pendentes. O MVP usa planejamento semanal (não uma grade mensal); a semana completa e seus ajustes ficam na página **Planejamento**.

## PWA e uso offline

A aplicação oferece manifest, ícones e service worker para instalação e abertura do shell estático sem conexão. O cache contém apenas os arquivos públicos versionados da interface; respostas da API, dados de estudo e credenciais não são armazenados offline. Login, leitura e gravação exigem conexão com a API. A primeira abertura precisa de conexão para instalar o shell; use HTTPS ou `localhost` para os recursos PWA. A instalação é oferecida pelo navegador quando disponível.

O layout adapta navegação, formulários e painéis para celular, tablet e desktop. Quando o navegador informa que o dispositivo está offline, a aplicação exibe um aviso de que os dados não podem ser consultados ou alterados.

## Validação de publicação e rollback

Após cada publicação, confirme:

1. A página inicial e o acesso direto a `https://emanoel-alves.github.io/study-routine-web/#/login` respondem por HTTPS.
2. O manifest e os ícones carregam em `/study-routine-web/manifest.webmanifest`, `/study-routine-web/icon-192.png` e `/study-routine-web/icon-512.png`.
3. A API responde em `GET /api/health`; preflight CORS para `PATCH` deve autorizar apenas a origem configurada do Pages.
4. Com uma conta de teste autorizada, entre, crie disciplina e tópico, configure a disponibilidade, consulte o planejamento, recarregue e confira a persistência. Remova os dados de teste ao final.
5. Se o navegador suportar instalação, verifique a opção de instalar. Depois de carregar o aplicativo ao menos uma vez, teste que o shell abre offline e que a interface deixa claro que login, leitura e gravação precisam de conexão. O cache não deve conter respostas da API nem dados pessoais.

Sem uma conta de teste autorizada, não tente contornar o convite nem use dados pessoais. Login e gravação em produção devem ser verificados pelo responsável pela conta.

Para reverter uma publicação, crie um commit `git revert <commit>` e envie-o a `main`; o pipeline valida e publica novamente. Evite editar artefatos diretamente no GitHub Pages ou reescrever o histórico. O serviço de API pode demorar a responder depois de períodos sem uso, conforme os limites do plano Render; o banco, custos e retenção de backup são administrados separadamente no MongoDB Atlas.
