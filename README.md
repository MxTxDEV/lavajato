# LavaJato

SaaS multiempresa para pequenos lava-jatos: agenda, fila de lavagem, clientes e veículos, caixa e WhatsApp (manual e automático), com um painel separado de Super Admin. Feito para o celular de quem trabalha sozinho: abrir **Hoje**, ver os carros e avançar o atendimento em poucos toques.

- **Stack:** Next.js 16 (App Router, Server Actions) · TypeScript · PostgreSQL · Drizzle ORM (migrações SQL versionadas) · Better Auth (e-mail/senha + TOTP) · Zod · Tailwind CSS 4 · Vitest · Playwright.
- **Dependências fixadas** em `package.json` (versões exatas) e `package-lock.json`.

## Sumário

1. [Funcionalidades](#funcionalidades)
2. [Rodando localmente](#rodando-localmente)
3. [Docker](#docker)
4. [Vercel](#vercel)
5. [Primeiro Super Admin](#primeiro-super-admin)
6. [Configuração (variáveis de ambiente)](#configuração)
7. [WhatsApp](#whatsapp)
8. [Processador da fila](#processador-da-fila)
9. [Segurança e isolamento](#segurança-e-isolamento)
10. [Testes](#testes)
11. [Diagnóstico de falhas](#diagnóstico-de-falhas)
12. [Estrutura do código](#estrutura-do-código)

## Funcionalidades

**Super Admin** (`/admin`, login próprio em `/admin/entrar`)
- Lista e pesquisa lava-jatos com situação e métricas agregadas (equipe, clientes, atendimentos em 30 dias, última atividade, convites pendentes). Não exibe dados pessoais de clientes.
- Cadastra empresa (nome, slug, fuso, contato), convida o dono, reenvia (gera novo link e invalida o anterior) ou revoga convite.
- Suspende (pausa acesso operacional e cancela envios automáticos pendentes, preservando dados) e reativa (não dispara notificações antigas). Tudo vai para a auditoria.
- Verificação em duas etapas (TOTP) em `/admin/seguranca`; obrigatória em produção (`SUPER_ADMIN_REQUIRE_MFA`).

**Dono e atendente** (`/app`)
- Convite de uso único com validade de 7 dias; a pessoa cria a própria senha. Não há cadastro público nem senha padrão.
- Menu no celular: **Hoje · Agenda · Clientes · Caixa · Mais**. Caixa aparece para quem tem permissão. No desktop, menu lateral.
- **Hoje:** próximos horários, carros em atendimento, prontos para retirada e pagamentos pendentes, com o botão da próxima etapa em cada cartão e o CTA **Novo atendimento**.
- **Fluxo:** Agendado → Chegou → Em lavagem → Pronto → Entregue; Cancelado e Não compareceu são saídas registradas. Cada mudança entra no histórico. Dá para voltar uma etapa por engano. *Entregue não significa Pago.*
- **Agenda:** vistas **Dia**, **Semana** e **Por etapas**, filtros de status e remarcação pelas vagas disponíveis. O dia escolhido ao iniciar um agendamento acompanha o cadastro de um cliente novo. Exibe horários de funcionamento por dia, bloqueios, capacidade simultânea (padrão 1), horários livres calculados, remarcação, cancelamento, falta e chegada sem agendamento. Dupla reserva é impedida no servidor (trava por empresa na transação) e o clique duplo não cria dois atendimentos (chave de idempotência).
- **Serviços:** nome, duração, preço por porte (pequeno/médio/grande), extras e desativação. O atendimento guarda preço e duração combinados.
- **Clientes:** nome + WhatsApp (único por empresa, normalizado em E.164), veículos (modelo, porte, placa opcional), histórico e registro de autorização para mensagens automáticas.
- **Caixa:** valor combinado × recebido × saldo; Pix, dinheiro ou cartão; parcial ou total; observação e responsável. Correção é **estorno auditado** (o pagamento nunca é apagado). Não aceita valor acima do saldo. Resumo por meio de pagamento, pendências e histórico por período, sempre pelo momento do recebimento, em centavos e no fuso da empresa.
- **Equipe:** o dono convida e remove atendentes e libera ou retira o acesso ao caixa.
- Estados de vazio, carregando, sem permissão, erro e sucesso nas telas.

Fora do escopo desta versão: portal ou agendamento público, gateway de pagamento, nota fiscal e contabilidade.

## Rodando localmente

Requisitos: Node 22+ e PostgreSQL 14+.

```bash
npm ci
```

```bash
cp .env.example .env
```

Preencha no `.env` pelo menos `DATABASE_URL` e `BETTER_AUTH_SECRET` (`openssl rand -base64 32`). Para testar o WhatsApp automático sem conta Meta, use `WHATSAPP_PROVIDER=simulator` e gere `WHATSAPP_TOKEN_ENCRYPTION_KEY`.

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run dev
```

Em outro terminal, o processador da fila (só é necessário para mensagens automáticas):

```bash
npm run worker
```

O seed cria **dados fictícios**: duas empresas isoladas (Brilho Total e Espuma Express), serviços, clientes com telefones da faixa fictícia `+55 11 90000-xxxx`, atendimentos de hoje em vários estados e as contas abaixo. A senha de todas é `demo-lavajato-2026`. Com `DEMO_MODE=true` a tela de login mostra atalhos para elas.

| Conta | E-mail |
|---|---|
| Super Admin (demo) | admin@plataforma.exemplo |
| Dono · Brilho Total | dono@brilhototal.exemplo |
| Atendente · Brilho Total (sem caixa) | atendente@brilhototal.exemplo |
| Dono · Espuma Express | dono@espumaexpress.exemplo |

O seed recusa rodar com `NODE_ENV=production`. Para recriar: `npm run db:seed -- --reset`.

## Docker

O `Dockerfile` é multi-stage (dependências → build → runtime mínimo), roda como usuário sem privilégios (`uid 1001`), tem `HEALTHCHECK` em `/api/health` e um entrypoint com papéis:

| Comando | O que faz |
|---|---|
| `web` (padrão) | aplica migrações (se `MIGRATE_ON_START=true`), cria o primeiro Super Admin quando configurado e sobe o app |
| `worker` | processador da fila de mensagens |
| `migrate` | só aplica as migrações |
| `create-super-admin --email ...` | cria um Super Admin |

Com o `compose.yaml` (Postgres com volume + app + worker):

```bash
cp .env.example .env
```

```bash
docker compose up -d --build
```

O app fica em http://localhost:3000. Variáveis úteis do compose: `POSTGRES_PASSWORD`, `NODE_IMAGE` e `POSTGRES_IMAGE` (para usar um espelho de registro, p.ex. `mirror.gcr.io/library/postgres:16-alpine`). Atrás de proxy com CA própria, passe o certificado como secret de build: `docker build --secret id=extra_ca,src=/caminho/ca.crt .`

## Vercel

O app roda na Vercel sem Docker. O processador contínuo não existe lá; a fila é processada pela rota de cron.

1. **Banco:** em *Storage*, conecte um Postgres (Neon) ao projeto, para *Production* e *Preview*. A integração cria `DATABASE_URL`. Prefira a URL com *pooling*.
2. **Variáveis** (*Settings › Environment Variables*): `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `WHATSAPP_PROVIDER=disabled` e, se for usar o WhatsApp automático, `CRON_SECRET` e `WHATSAPP_TOKEN_ENCRYPTION_KEY`. `BETTER_AUTH_URL` só é necessária com domínio próprio.
3. **Branch de produção:** em *Settings › Git*, use `main`.
4. **Deploy:** a Vercel roda `npm run vercel-build`, que em produção aplica as migrações antes do `next build` (prévias não tocam no banco) e falha com mensagem clara se `DATABASE_URL` não existir.
5. **Primeiro Super Admin:** sem acesso local ao banco, crie as variáveis secretas `BOOTSTRAP_SUPER_ADMIN_EMAIL` e `BOOTSTRAP_SUPER_ADMIN_PASSWORD` (mín. 12 caracteres) e faça um deploy de produção: o build cria o Super Admin uma única vez (só se ainda não existir nenhum). Depois apague as duas variáveis. Ou, na sua máquina, com a `DATABASE_URL` de produção (sem colar em chat ou commit):

   ```bash
   DATABASE_URL='...' npm run admin:create -- --email voce@suaempresa.com.br
   ```

6. **Fila de mensagens:** o Vercel Cron chama `GET /api/cron/process-messages` com `Authorization: Bearer $CRON_SECRET`. No plano Hobby o cron roda no máximo uma vez por dia, o que não serve para lembretes; use o plano Pro (adicione `"crons": [{ "path": "/api/cron/process-messages", "schedule": "* * * * *" }]` ao `vercel.json`) ou um agendador externo que chame a rota a cada minuto.

Na Vercel o pool de conexões usa até 3 conexões por instância (ajuste com `DATABASE_POOL_MAX`).

## Primeiro Super Admin

Em Docker, inclusive no Coolify, defina `SUPER_ADMIN_EMAIL` e `SUPER_ADMIN_PASSWORD` (mínimo de 12 caracteres) como variáveis de execução do serviço web. O container cria a primeira conta depois das migrações. Se já houver um Super Admin, a inicialização preserva a conta e a senha existentes. Depois que a conta for criada, você pode remover essas duas variáveis.

Não existe cadastro público. O primeiro Super Admin é criado por um script que exige acesso ao servidor e ao banco. A senha é lida da entrada padrão (não fica no histórico do shell) ou de `SUPER_ADMIN_PASSWORD`, com no mínimo 12 caracteres:

```bash
npm run admin:create -- --email voce@suaempresa.com.br --name "Seu nome"
```

No Docker:

```bash
docker compose exec -T app sh ./entrypoint.sh create-super-admin --email voce@suaempresa.com.br
```

Depois entre em `/admin/entrar` e ative a verificação em duas etapas em **Segurança**. Em produção o painel fica bloqueado até o 2FA estar ativo. Contas de Super Admin não podem ter vínculo com empresas.

## Configuração

Veja `.env.example`. Obrigatórias: `DATABASE_URL`, `BETTER_AUTH_SECRET` e `BETTER_AUTH_URL` (URL pública, usada nos links de convite e para ativar cookies `Secure` com https; na Vercel pode ficar vazia, e o app usa o domínio de produção do projeto). Todas as outras são opcionais:

| Variável | Para quê |
|---|---|
| `SUPER_ADMIN_REQUIRE_MFA` | Exige TOTP do Super Admin (padrão `true` em produção). |
| `WHATSAPP_PROVIDER` | `disabled` (padrão: só o manual), `evolution` (QR Code), `meta` (Cloud API) ou `simulator` (testes; recusado em produção). |
| `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` | Endereço e chave do servidor Evolution API. Necessárias com `WHATSAPP_PROVIDER=evolution`, no app e no worker. |
| `WHATSAPP_TOKEN_ENCRYPTION_KEY` | Chave AES-256 (32 bytes em base64) para cifrar os tokens Meta. Fica fora do banco; guarde em cofre de segredos. |
| `META_APP_SECRET` | Segredo do app Meta da plataforma; valida a assinatura do webhook. |
| `META_WEBHOOK_VERIFY_TOKEN` | Token que você escolhe e informa à Meta ao cadastrar o webhook. |
| `META_GRAPH_VERSION` | Versão da Graph API (padrão `v23.0`). |
| `WORKER_INTERVAL_SECONDS` | Intervalo do worker (padrão 30). |
| `CRON_SECRET` | Habilita `POST /api/cron/process-messages` para agendadores externos. |
| `CRON_GITHUB_REPOSITORY` | `dono/repositorio` cujo GitHub Actions pode chamar o processador da fila com token OIDC (sem segredo). |
| `DEMO_MODE` | Atalhos de login das contas do seed. Recusado em produção. |

O servidor valida a configuração ao iniciar e se recusa a subir em produção com `WHATSAPP_PROVIDER=simulator` ou `DEMO_MODE=true`.

## WhatsApp

### Manual: funciona desde o primeiro dia, sem conta Meta

No atendimento, **Abrir WhatsApp** (ou **Avisar cliente**, quando está Pronto) abre `https://wa.me/<número E.164>?text=<texto escapado>` com a mensagem preenchida. O lavador revisa e envia no próprio WhatsApp. **Abrir o link não marca nada como enviado.** O dono edita os modelos em **Mais › WhatsApp**, com prévia ao vivo. Variáveis permitidas: `{{cliente}}`, `{{lava_jato}}`, `{{data}}`, `{{hora}}`, `{{veiculo}}`, `{{servico}}`; variáveis desconhecidas são recusadas.

### Automático por QR Code: Evolution API

1. No servidor, defina `WHATSAPP_PROVIDER=evolution`, `EVOLUTION_API_URL` e `EVOLUTION_API_KEY` e faça um novo deploy. Um servidor Evolution atende todos os lava-jatos, e pode ser compartilhado com outros sistemas: cada empresa usa a própria instância, `lavajato_<id da empresa>`, criada sozinha no primeiro QR Code.
2. O dono abre **Mais › WhatsApp**, toca em **Conectar com QR Code** e lê o código em *WhatsApp › Aparelhos conectados*.
3. Ainda na tela, marca quais mensagens saem sozinhas (confirmação, lembrete, remarcação, cancelamento, carro pronto) e ajusta os textos. São os mesmos textos do botão manual.

Valem a mesma fila, a autorização do cliente e as mesmas garantias descritas abaixo. Diferenças: não há template para aprovar, o status para em **Enviada** (sem Entregue/Lida) e a resposta `PARAR` não revoga a autorização sozinha; revogue na ficha do cliente. A Evolution não é a API oficial da Meta: envio em massa pode levar ao bloqueio do número.

### Automático: opcional, por empresa, via WhatsApp Business Platform (Cloud API oficial)

Com `WHATSAPP_PROVIDER=meta`. Usa um único **app Meta da plataforma**, e cada lava-jato informa o número dele.

**Configurar o app da plataforma (uma vez, pelo operador):**
1. Em developers.facebook.com, crie um app do tipo *Business* e adicione o produto **WhatsApp**.
2. Em *Configurações › Básico*, copie a **Chave secreta do app** para `META_APP_SECRET` (no servidor, nunca no Git).
3. Em *WhatsApp › Configuração › Webhook*, cadastre a URL `https://SEU_DOMINIO/api/webhooks/whatsapp`, use como token de verificação o valor de `META_WEBHOOK_VERIFY_TOKEN` e assine o campo **messages**.
4. Defina `WHATSAPP_PROVIDER=meta` e `WHATSAPP_TOKEN_ENCRYPTION_KEY` e reinicie o app e o worker.

**Conectar um lava-jato (feito pelo dono, em Mais › WhatsApp):**
1. No Gerenciador do WhatsApp (business.facebook.com), anote o **Phone Number ID** e o **ID da conta do WhatsApp Business (WABA)**.
2. Gere um **token de usuário do sistema** com as permissões `whatsapp_business_messaging` e `whatsapp_business_management`, com acesso à WABA. Cole o token **apenas no campo da tela**: não envie por e-mail ou chat. Ele é cifrado (AES-256-GCM) antes de ir para o banco e nunca volta para a interface (só os 4 últimos caracteres) nem para os logs.
3. Clique em **Validar conexão**: o app consulta o número na Meta e sincroniza os templates. Um mesmo número não pode estar em duas empresas.
4. Crie e aprove templates (categoria *Utility*) no Gerenciador. Em cada automação, escolha um template **APPROVED**, mapeie as variáveis `{{1}}, {{2}}…` e ligue.

**Automações:** confirmação ao agendar, lembrete antes do horário (antecedência configurável), remarcação, cancelamento e **carro pronto**. Todas começam desligadas e são ligadas uma a uma. O envio automático só acontece quando há **integração conectada + template aprovado + autorização do cliente + empresa ativa**. Faltando qualquer um deles, o envio fica como "Não enviada" com o motivo, e o botão manual continua disponível. Mensagens automáticas usam sempre templates aprovados, que valem também fora da janela de 24 horas de atendimento. Editar o texto aqui não substitui a aprovação da Meta: para mudar o texto, edite o template no Gerenciador e aguarde a aprovação. A sincronização desliga automações cujo template deixou de estar aprovado.

**Autorização do cliente:** registrada (com origem e responsável) no cadastro ou na ficha do cliente, e revogável a qualquer momento. Se o cliente responder `PARAR`, `SAIR` ou `STOP`, o webhook registra a revogação. Após a revogação, nenhum envio automático sai.

**Fila e garantias**
- Fila persistente no Postgres (`message_jobs`), deduplicada por `empresa:evento:atendimento:versão`. Reenviar o mesmo evento não duplica.
- Remarcar incrementa a versão do atendimento e cancela confirmação e lembrete antigos; cancelar ou marcar falta cancela os pendentes.
- Na hora do envio tudo é revalidado: empresa ativa, versão, situação do atendimento, horário ainda futuro (lembrete), automação, integração, template aprovado e autorização.
- Retentativas limitadas (3, com espera crescente) **apenas** para erros seguros (limite de taxa, falha antes de conectar). Timeout, conexão interrompida ou erro 5xx são tratados como **resultado incerto**: não há reenvio automático, e o dono pode reenviar com confirmação explícita. Um job travado há mais de 10 minutos vira "incerto". Envios com mais de 6 horas de atraso expiram.
- Histórico com status reais: Agendada, Enviada, Entregue, Lida ou Falhou, atualizados pelo webhook (assinatura HMAC-SHA256 sobre o corpo bruto, eventos deduplicados, roteamento pelo `phone_number_id` da empresa e status que nunca regride).

**Simulador** (`WHATSAPP_PROVIDER=simulator`): aceita qualquer Phone Number ID numérico e token com 10+ caracteres, oferece templates aprovados de exemplo e **não envia nada de verdade**. Destinos terminados em `0000` simulam falha permanente, `9999` resultado incerto e `7777` erro temporário. Na tela do atendimento há botões para simular "entregue" e "lida", que passam pelo mesmo código do webhook.

## Processador da fila

Escolha uma das opções:

- **Worker contínuo** (recomendado): `npm run worker` (ou o serviço `worker` do compose). Pode rodar em mais de uma instância: os jobs são reivindicados com `FOR UPDATE SKIP LOCKED`.
- **Uma passada** (cron do sistema): `npm run worker -- --once`.
- **HTTP** (agendador da hospedagem): `POST /api/cron/process-messages` com `Authorization: Bearer $CRON_SECRET`, a cada minuto.
- **GitHub Actions** (grátis em repositório público, sem segredo): o workflow `.github/workflows/fila-whatsapp.yml` chama o endpoint a cada 5 minutos com o token OIDC que o GitHub assina a cada execução. Na hospedagem, defina `CRON_GITHUB_REPOSITORY=dono/repositorio`; o app confere emissor, público (`lavajato-fila`), repositório e evento (`schedule` ou `workflow_dispatch`). Para outra URL, crie a variável de repositório `LAVAJATO_URL`. O GitHub pode atrasar execuções agendadas em horário de pico e pausa agendamentos de repositórios públicos sem atividade há 60 dias.

Além disso, confirmação, remarcação, cancelamento e "carro pronto" são processados logo após a ação que os gerou (`after()` do Next.js), então saem na hora. O processador agendado cobre os lembretes e qualquer envio que tenha ficado para trás.

Sem processador, o app funciona normalmente; os envios automáticos ficam como "Agendada".

## Segurança e isolamento

- Cada ação é autorizada no servidor. A empresa vem da **sessão + vínculo ativo** (`resolveTenantContext`); o cookie de "empresa atual" é só uma preferência e é revalidado a cada requisição. Toda consulta, escrita, relatório, job e webhook filtra por `company_id`.
- Papéis: **dono** (tudo na empresa) e **atendente** (agenda, clientes, veículos e fila; caixa só com permissão dada pelo dono).
- Super Admin vê métricas agregadas e dados da equipe. Para conferir um lava-jato por dentro, usa o **modo suporte** (botão **Entrar como Super Admin** na página da empresa): opera com poderes de dono sem janela de duas horas adicional ao login, com faixa de aviso em todas as telas. O cookie guarda só o id do registro em `support_sessions`, revalidado a cada requisição (mesmo usuário, aberto, dentro da validade, ainda Super Admin com 2FA, empresa ativa). Entrada, saída e ações sensíveis do suporte ficam apenas na auditoria interna, com o Super Admin como autor. Operações administrativas ficam na auditoria (`/admin/auditoria`). Ações sensíveis da empresa (pagamentos, estornos, equipe, consentimento, WhatsApp) também são auditadas.
- Senhas com hash (Better Auth), mínimo de 10 caracteres (12 para Super Admin), limite de tentativas em produção, convites guardados apenas como hash SHA-256.
- Cabeçalhos de segurança (`X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`).

## Testes

```bash
npm run lint
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

Os testes de integração (`tests/`) usam um Postgres real (`TEST_DATABASE_URL`, padrão `postgres://lavajato:lavajato@localhost:5432/lavajato_test`; o banco é recriado a cada execução) e o provedor simulado. Eles cobrem o fluxo de aceite completo, acesso cruzado (leitura, escrita, relatórios, jobs forjados e webhook com número de outra empresa), suspensão e reativação, dupla reserva concorrente e clique duplo, preço congelado, pagamento parcial, bloqueio acima do saldo, estorno, reenvio sem duplicação, remarcação cancelando o lembrete anterior, revogação de consentimento e permissões da equipe.

Teste ponta a ponta pela interface (viewport de iPhone), com o app rodando em modo de desenvolvimento com `WHATSAPP_PROVIDER=simulator` e `SUPER_ADMIN_REQUIRE_MFA=false` e com um Super Admin criado:

```bash
BASE_URL=http://localhost:3000 ADMIN_EMAIL=voce@exemplo.com ADMIN_PASSWORD='...' npm run e2e
```

## Diagnóstico de falhas

- **Saúde:** `GET /api/health` responde `{"status":"ok"}` ou 503 se o banco não responder.
- **Mensagem automática não saiu:** veja **Mais › WhatsApp › Histórico** ou a seção "Mensagens automáticas" do atendimento. O motivo aparece ao lado: sem autorização, template não aprovado, WhatsApp não conectado, automação desligada, atendimento remarcado, empresa suspensa…
- **Ficou "Agendada" para sempre:** o processador da fila não está rodando. Confira os logs do worker (linhas `[fila]`).
- **"Resultado incerto":** a Meta pode ter recebido a mensagem. Confirme com o cliente antes de usar **Tentar de novo**.
- **Validação da conexão falhou:** a mensagem da Meta aparece na tela (token expirado, permissão faltando, ID errado). Gere outro token e salve de novo.
- **Webhook não atualiza status:** confira `META_APP_SECRET` (respostas 401 indicam assinatura inválida), a URL cadastrada e a assinatura do campo `messages`.
- **Falhas e reenvios** também ficam em `audit_logs` (escopo `system`/`tenant`).

## Estrutura do código

```
src/
  app/               rotas (App Router): /admin, /app, /convite, /api
  components/        UI acessível (formulários com aria-live, botões grandes)
  lib/               utilidades puras: dinheiro, telefone E.164, fuso, modelos de mensagem
  server/
    db/              schema Drizzle e conexão
    auth/            Better Auth (servidor e cliente)
    services/        regras de negócio, sempre recebendo o contexto da empresa
    whatsapp/        provedores (Evolution, Meta, simulador), fila, processador e webhook
    context.ts       resolução de empresa/papel a partir da sessão
drizzle/             migrações SQL
scripts/             migrar, seed, criar Super Admin, worker, empacotamento
tests/               testes de integração (Vitest + Postgres)
e2e/                 teste ponta a ponta (Playwright)
docker/              entrypoint do container
```

### Cliente rápido no atendimento

Em **Novo atendimento**, busque um cliente existente ou preencha nome e telefone no próprio formulário. Endereço, modelo e autorização de mensagens são opcionais. Confirme o porte antes de salvar: ele define o preço. Cadastro e reserva são gravados juntos; se a vaga não estiver disponível, nenhum cliente é criado. Números duplicados na mesma empresa direcionam à busca, sem atualizar a ficha por engano. O endereço pode ser completado em **Clientes → Dados do cliente**.
