# Voz & Organiza – Assistente Pessoal Inteligente

Aplicativo web full-stack e instalável (**PWA**) que funciona como uma **secretária virtual pessoal inteligente por voz**, construído com **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, **PostgreSQL** e **Drizzle ORM**.

## Funcionalidades Implementadas

1. **Assistente por Voz & Conversação Natural (`pt-BR`)**:
   - Reconhecimento de voz via **Web Speech API** (`pt-BR`) e síntese de voz (**SpeechSynthesis**).
   - Compreensão de linguagem natural em português brasileiro com suporte a múltiplas intenções, extração de datas/horários/assuntos/participantes/produtos/quantidades, diálogo multi-turno (perguntas quando falta horário ou assunto), memória de contexto (ex.: *"coloque também detergente"*) e pedido de confirmação antes de exclusões ou limpeza de listas.
2. **Módulo de Agendamentos e Compromissos**:
   - Calendário mensal interativo, filtros por Hoje / Esta Semana / Este Mês / Todos, busca por compromissos antigos e futuros, participantes, local, duração e lembretes personalizados.
3. **Sistema Inteligente de Notificações**:
   - Agendamento automático de avisos (**1 dia antes**, **1 hora antes**, **15 minutos antes** ou horários personalizados por usuário/compromisso).
   - **Web Push API + Service Worker** (`/sw.js`) com chaves VAPID persistentes, funcionando mesmo com o aplicativo fechado em dispositivos compatíveis.
   - Integração opcional preparada para **WhatsApp** (Meta WhatsApp Cloud API ou Twilio) e **SMS** (Twilio).
4. **Módulo de Lista de Supermercado Inteligente**:
   - Múltiplas listas (`Supermercado`, `Farmácia`, listas personalizadas), categorização automática (*Alimentação*, *Hortifruti*, *Limpeza*, *Higiene*, *Bebidas*, *Outros*), detecção de quantidades e unidades, deduplicação inteligente, separação entre pendentes e comprados e baixa por voz (*"Já comprei o leite e o café"*).
5. **Módulo de Tarefas e Lembretes**:
   - Tarefas pessoais e profissionais, prioridades (*Alta*, *Média*, *Baixa*), prazos e notificações programadas.
6. **Segurança & Multi-usuário**:
   - Cadastro e login com hash `bcryptjs` e sessão JWT em cookie `HttpOnly`, com dados isolados por usuário no PostgreSQL.
   - Conta demo pronta para experimentação imediata (`Entrar na Conta Demo`).

---

## Variáveis de Ambiente e Credenciais Externas

O sistema funciona integralmente **out-of-the-box** apenas com `DATABASE_URL` configurado (o motor de NLP em português, chaves JWT e chaves VAPID são auto-gerados e persistidos no servidor caso não sejam fornecidos manualmente). Para habilitar serviços externos opcionais, configure no `.env` do servidor:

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
| `TWILIO_WHATSAPP_FROM` | Opcional | Número remetente Twilio para WhatsApp |
| `WHATSAPP_CLOUD_TOKEN` | Opcional | Token permanente da Meta WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | Opcional | Phone Number ID da Meta WhatsApp Cloud API |
| `CRON_SECRET` | Opcional | Token Bearer para proteger o endpoint de agendamento `/api/cron/notifications` |

---

## Agendador de Notificações em Segundo Plano (Cron)

Para garantir o envio de Web Push, WhatsApp e SMS mesmo quando nenhum usuário estiver com o aplicativo aberto no navegador, configure um cron (a cada 1 minuto) apontando para:

```bash
curl -X POST https://SEU_DOMINIO/api/cron/notifications \
  -H "Authorization: Bearer SEU_CRON_SECRET"
```

---

## Executando Localmente

```bash
npm install
npx drizzle-kit push
npm run dev
```
