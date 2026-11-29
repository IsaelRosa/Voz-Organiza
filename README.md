# Voz & Organiza – Assistente Pessoal Inteligente

Aplicativo web full-stack e instalável (**PWA**) que funciona como uma **secretária virtual pessoal inteligente por voz**, construído com **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, **PostgreSQL** e **Drizzle ORM**.

## Funcionalidades Implementadas

1. **Assistente por Voz & Conversação Natural (`pt-BR`)**:
   - Reconhecimento de voz via **Web Speech API** (`pt-BR`) e síntese de voz (**SpeechSynthesis**).
   - Compreensão de linguagem natural em português brasileiro com suporte a múltiplas intenções, extração de datas/horários/assuntos/participantes/produtos/quantidades, diálogo em etapas, memória de contexto (ex.: *"coloque também detergente"*) e pedido de confirmação antes de exclusões ou limpeza de listas.
   - Diga *"Coloque leite e pão na lista do supermercado"* ou *"Tarefa: enviar o relatório amanhã às 15h"*. Se disser só *"Adicionar à lista do supermercado"* ou *"Tarefa"*, o assistente pergunta o que incluir e espera a sua resposta.
2. **Módulo de Agendamentos e Compromissos**:
   - Calendário mensal interativo, filtros por Hoje / Esta Semana / Este Mês / Todos, busca por compromissos antigos e futuros, participantes, local, duração e lembretes personalizados.
3. **Sistema Inteligente de Notificações**:
   - Agendamento automático de avisos (**1 dia antes**, **1 hora antes**, **15 minutos antes** ou horários personalizados por usuário/compromisso). Ao criar pelo assistente, se nenhuma antecedência ainda puder ser usada e o compromisso for futuro, o app programa um lembrete **na hora** e informa isso na confirmação.
   - **Web Push API + Service Worker** (`/sw.js`) com chaves VAPID persistentes, funcionando mesmo com o aplicativo fechado em dispositivos compatíveis.
   - Integração opcional para **Telegram**, **WhatsApp** (Meta WhatsApp Cloud API ou Twilio) e **SMS** (Twilio).
4. **Módulo de Lista de Supermercado Inteligente**:
   - Múltiplas listas (`Supermercado`, `Farmácia`, listas personalizadas), categorização automática (*Alimentação*, *Hortifruti*, *Limpeza*, *Higiene*, *Bebidas*, *Outros*), detecção de quantidades e unidades, deduplicação inteligente, separação entre pendentes e comprados e baixa por voz (*"Já comprei o leite e o café"*).
   - Para incluir um item em uma lista existente, diga *"Adicionar na lista de Dezembro arroz"* ou *"Coloque feijão na lista da Semana"*. Para criar listas, use **Nova Lista** na aba Supermercado.
5. **Módulo de Tarefas e Lembretes**:
   - Tarefas pessoais e profissionais, prioridades (*Alta*, *Média*, *Baixa*), prazos e notificações programadas.
6. **Segurança & Multi-usuário**:
   - Cadastro e login com hash `bcryptjs` e sessão JWT em cookie `HttpOnly`, com dados isolados por usuário no PostgreSQL.
   - Conta demo pronta para experimentação imediata (`Entrar na Conta Demo`).

---

## Variáveis de Ambiente e Credenciais Externas

Agenda, listas e tarefas funcionam com `DATABASE_URL`. As chaves JWT e VAPID são geradas e armazenadas no banco quando não são fornecidas. Para avisos com o app fechado e integrações externas, use as variáveis de ambiente do servidor (veja [`.env.example`](.env.example)). Nunca publique um `.env` preenchido:

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DATABASE_URL` | Sim | String de conexão PostgreSQL (ex.: `postgresql://postgres:postgres@127.0.0.1:5432/app_db`) |
| `JWT_SECRET` | Opcional | Segredo HS256 para assinar sessões (gerado automaticamente no banco se omitido) |
| `OPENAI_API_KEY` | Opcional | Chave de API OpenAI para refinamento conversacional opcional (`gpt-4o-mini`) |
| `OPENAI_MODEL` | Opcional | Modelo OpenAI (padrão: `gpt-4o-mini`) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Opcional | Chave pública VAPID para Web Push (auto-gerada e persistida se omitida) |
| `VAPID_PRIVATE_KEY` | Opcional | Chave privada VAPID para Web Push (auto-gerada e persistida se omitida) |
| `VAPID_SUBJECT` | Opcional | E-mail de contato VAPID (ex.: `mailto:suporte@vozorganiza.app`) |
| `TWILIO_ACCOUNT_SID` | Opcional | SID da conta Twilio para envio real de SMS / WhatsApp |
| `TWILIO_AUTH_TOKEN` | Opcional | Token de autenticação Twilio |
| `TWILIO_SMS_FROM` | Opcional | Número remetente Twilio para SMS |
| `TWILIO_WHATSAPP_FROM` | Para Twilio WhatsApp | Número remetente autorizado, no formato internacional |
| `TWILIO_WHATSAPP_CONTENT_SID` | Para Twilio WhatsApp | Content SID (`HX…`) de um modelo aprovado |
| `WHATSAPP_CLOUD_TOKEN` | Para Meta WhatsApp | Token de servidor da WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | Para Meta WhatsApp | ID do número remetente registrado na Meta |
| `WHATSAPP_TEMPLATE_NAME` | Para Meta WhatsApp | Nome de um modelo aprovado com uma variável posicional (`{{1}}`) |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Opcional | Idioma do modelo na Meta (padrão `pt_BR`) |
| `WHATSAPP_GRAPH_API_VERSION` | Opcional | Versão da Graph API disponível para o app (padrão `v27.0`) |
| `WHATSAPP_ALLOWED_RECIPIENTS` | Para WhatsApp | Pares `email-do-cadastro=+numero-internacional`, separados por vírgula. Autorize só destinatários que consentiram. |
| `TELEGRAM_BOT_TOKEN` | Para Telegram | Token do bot criado no @BotFather, apenas no servidor |
| `TELEGRAM_BOT_USERNAME` | Para Telegram | Nome público do bot, sem `@` (ex.: `VozOrganizaBot`) |
| `TELEGRAM_WEBHOOK_SECRET` | Para Telegram | Segredo aleatório para autenticar o webhook, separado do `CRON_SECRET` |
| `APP_URL` | Para o agendador e o webhook do Telegram | Endereço HTTPS definitivo do app (ex.: `https://organiza.seudominio.com.br`) |
| `CRON_SECRET` | Para o agendador | Segredo aleatório enviado no cabeçalho `Authorization: Bearer` de `POST /api/cron/notifications` |

---

## Notificações no celular

- O sino e o histórico mostram avisos **registrados no app**; isso não confirma que o aparelho recebeu um Push.
- No **iPhone/iPad com iOS/iPadOS 16.4 ou posterior**, abra o endereço definitivo no Safari, toque em **Compartilhar → Adicionar à Tela de Início** e abra pelo ícone criado. Entre no app, vá a **Notificações**, toque em **Ativar Push neste Dispositivo**, permita os avisos e use **Enviar Notificação de Teste**. A aba comum do Safari no iPhone não recebe esse Web Push.
- Use um domínio HTTPS fixo. Túnel temporário expira e trocar de domínio exige instalar e ativar novamente. Para processar lembretes com o app fechado, mantenha o servidor e o agendador ativos.

## Lembretes pelo WhatsApp

A hospedagem não fornece o envio pelo WhatsApp. Configure a [API oficial da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) **ou** [WhatsApp na Twilio](https://www.twilio.com/docs/whatsapp/tutorial/send-whatsapp-notification-messages-templates), com conta Business, remetente registrado e modelo aprovado. A API do app não usa WhatsApp Web, QR code nem texto livre para lembretes agendados fora da janela de atendimento.

1. Crie e submeta um modelo **Utilidade** em português brasileiro, com uma única variável posicional no corpo. Exemplo para avaliação do provedor: `Lembrete agendado no Voz & Organiza: {{1}} Confira sua agenda no aplicativo.` O app envia a mensagem do lembrete em `{{1}}`.
2. Cadastre as variáveis do provedor e os pares e-mail/telefone autorizados em `WHATSAPP_ALLOWED_RECIPIENTS` no servidor. Comece apenas com o seu cadastro e número de teste. O remetente da API e o destinatário do aviso são campos distintos. Não inclua dados sensíveis nos lembretes de teste.
3. Em **Notificações**, preencha o número destinatário, marque a autorização de WhatsApp e salve. SMS tem configuração separada. O botão de teste da tela verifica **Push**, não WhatsApp; para testar o WhatsApp já configurado, crie um compromisso de teste com um aviso futuro.

A resposta do provedor indica que ele aceitou o pedido, não que a mensagem chegou ao aparelho. O envio pode ter cobrança do provedor. Mantenha a implantação privada para uso pessoal; para abrir a outros usuários, verifique a posse dos números e controle o volume dos envios.

## Lembretes pelo Telegram

O canal usa a [API oficial de bots](https://core.telegram.org/bots). Não exige um modelo de mensagem aprovado nem o telefone no Voz & Organiza. Só recebe lembretes quem vincula voluntariamente um **chat privado** ao próprio cadastro; a Conta Demo não pode ser vinculada.

1. Converse com [@BotFather](https://t.me/BotFather) no Telegram, envie `/newbot` e crie um bot exclusivo para o app. Guarde o token como senha, nas variáveis do servidor, e anote o nome público do bot.
2. Em um servidor com Node.js 22.18+ ou 24, publique esta versão em HTTPS, com as tabelas `telegram_connections` e `telegram_link_codes` do schema aplicadas ao PostgreSQL do app. Configure `APP_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` e `TELEGRAM_WEBHOOK_SECRET` (gere um valor aleatório, por exemplo com `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`). Não publique os segredos nem cole o token no chat. A rota `/api/telegram/webhook` deve ser alcançável pelo Telegram sem login HTTP; ela autentica o cabeçalho secreto próprio do Telegram.
3. Registre o webhook (uma vez por implantação/domínio): `node --env-file=/caminho/privado/.env scripts/configure-telegram-webhook.mjs`. O script verifica o bot e não substitui o webhook de outro endereço. O túnel temporário protegido por senha não serve como destino do webhook.
4. Entre com o seu cadastro no app, vá a **Notificações → Vincular Telegram**, abra o link e toque em **Iniciar** no bot. Volte, toque em **Verificar vínculo** e **Enviar teste pelo Telegram**. O link é pessoal, de uso único e expira em 10 minutos.
5. Mantenha o agendador abaixo ativo para receber os próximos lembretes mesmo com o app fechado. Use **Desvincular Telegram** no app ou `/stop` no bot para interromper os avisos por esse canal; o Push e os outros canais não são alterados.

## Hospedagem e agendador na Hostinger

- **Business/Unlimited ou Cloud com Web App Node.js:** publique o Next.js em um domínio HTTPS e conecte um **PostgreSQL externo**, por exemplo [Supabase](https://www.hostinger.com/support/connecting-a-supabase-database-to-a-hostinger-node-js-application/). O MySQL do hPanel não substitui o PostgreSQL deste projeto.
- **VPS:** permite instalar Node.js e PostgreSQL e usar o cron do sistema. **Premium sem Web App Node.js** não executa o backend deste projeto.

No hPanel, use o preset **Next.js** e mantenha `npm run build`. O script usa Webpack porque o Turbopack desta versão do Next.js [requer uma versão de glibc mais nova que a dos servidores de build da Hostinger](https://www.hostinger.com/support/how-to-fix-next-js-16-turbopack-build-errors-on-hostinger/).

Configure as variáveis de ambiente e aplique o schema no PostgreSQL dedicado ao aplicativo. O `drizzle.config.json` original aponta para o banco local, não para uma implantação na Hostinger. Não execute a inicialização em um banco de outro site; para preservar dados existentes, faça backup e planeje a migração separadamente.

Para a URL **Session pooler** do Supabase (`*.pooler.supabase.com`, porta `5432`), o app usa a CA oficial do Supabase para verificar o certificado e o nome do servidor. Não é necessário cadastrar outro certificado no hPanel nem desabilitar a verificação TLS. Se a URL tiver um `sslrootcert` explícito, o app usa a configuração informada em vez da CA integrada.

Abra `/api/health` no site para testar a conexão. Se retornar `{"ok":false}`, procure `[db:health]` nos **Logs de execução** do hPanel. A linha mostra apenas um código e, quando disponível, uma categoria de erro; não registra a URL do banco nem os parâmetros da consulta.

O agendador precisa chamar o servidor mesmo se ninguém estiver usando o app. Configure `APP_URL` e `CRON_SECRET` e execute a cada minuto:

```bash
node --env-file=/caminho/privado/.env scripts/dispatch-notifications.mjs
```

No [Cron Jobs de um Web App Node.js na Hostinger](https://www.hostinger.com/support/how-to-run-cron-jobs-for-node-js-websites-at-hostinger/), use o caminho absoluto de Node.js e do script no deployment. Use Node.js 22 ou 24 e inclua `--env-file` com o caminho das variáveis da aplicação no hPanel, pois elas não são herdadas automaticamente. O script faz um `POST` autenticado e não imprime credenciais. Sem `CRON_SECRET`, a rota de agendamento não processa envios.

---

## Executando Localmente

```bash
npm install
npx drizzle-kit push
npm run dev
```
