# TTBurger Validade

Controle de validade de alimentos da cozinha, com etiqueta adesiva na **Bematech MP-4200 HS** e aviso quando algo estiver perto de vencer.

- **App web instalável (PWA)**: funciona no navegador do PC, Android e iPhone ("Adicionar à Tela de Início").
- **Supabase**: login, banco de dados, atualização em tempo real e notificações push.
- **Agente de impressão**: programa pequeno num PC da loja que recebe as etiquetas da fila e manda para a impressora pela rede (IP fixo, porta 9100). Assim dá para imprimir de qualquer aparelho, de qualquer lugar.

```
Celular / tablet / PC ──► Supabase (fila de impressão) ──► Agente no PC da loja ──► MP-4200 HS (IP:9100)
```

## Funcionalidades

- Cadastro rápido: escolhe o produto, a validade é calculada pela validade padrão do produto (pode ajustar), **Salvar e imprimir**.
- Lista por status: **vencido**, **vencendo** (dentro da janela de aviso do produto) e **no prazo**; marcar como usado ou descartado; reimprimir.
- Catálogo de produtos com validade padrão e antecedência do aviso (só administrador altera).
- Etiqueta desenhada como imagem (fonte e tamanho livres) com prévia na tela; tamanho, margens, fonte e campos configuráveis em **Ajustes**.
- Notificações push no celular/PC (rotina no servidor a cada 15 min) + aviso local enquanto o app está aberto.
- Sem configuração nenhuma o app abre em **modo demonstração** (dados só no aparelho, impressão pela janela do navegador).

## Passo a passo para colocar no ar

### 1. Supabase (banco e login) — grátis
1. Crie uma conta em https://supabase.com e um projeto (região São Paulo).
2. Em **SQL Editor**, cole e rode o conteúdo de [`supabase/schema.sql`](supabase/schema.sql).
3. Em **Project Settings > API**, copie a *Project URL* e a *anon public key*.
4. Em **Authentication > Sign In / Providers > Email**, desligue *Confirm email* (para os funcionários entrarem sem precisar confirmar e-mail).
5. **O primeiro usuário que criar conta vira administrador.** Crie a sua conta primeiro pelo app. Depois que a equipe estiver cadastrada, você pode desligar *Allow new users to sign up* e passar a criar contas em **Authentication > Users > Add user**.

### 2. Notificações push
1. Em **Edge Functions > Deploy a new function > Via editor**, crie a função `notify-expiring` com o conteúdo de [`supabase/functions/notify-expiring/index.ts`](supabase/functions/notify-expiring/index.ts).
2. Nas configurações da função, **desligue "Verify JWT"** (o agendador chama sem chave; a função só lê e avisa).
3. Rode [`supabase/cron.sql`](supabase/cron.sql) no SQL Editor (troque o id do projeto).

As chaves VAPID são geradas automaticamente pela função na primeira execução e guardadas na tabela `vapid_keys` (só o servidor lê). O app busca a chave pública em `.../functions/v1/notify-expiring?vapid=1`.

### 3. Publicar o app (Vercel ou Netlify) — grátis
1. Importe este repositório em https://vercel.com/new (framework: Vite).
2. Não precisa de variáveis: o endereço e a chave pública do Supabase estão em [`src/config.ts`](src/config.ts). (Para outro projeto, troque ali ou use as variáveis de [`.env.example`](.env.example). Para o modo demonstração, `VITE_DEMO=1`.)
3. Deploy. O endereço gerado (ex.: `ttburger-validade.vercel.app`) é o que os funcionários abrem.

### 4. Impressora e agente de impressão (PC da loja)
1. Na MP-4200 HS, deixe o **modo de comandos em ESC/POS** (pelo utilitário de configuração da Bematech ou pelo autoteste) e confirme o IP fixo (o autoteste imprime a configuração de rede).
2. No Supabase, crie um usuário só para o agente (**Authentication > Users > Add user**, ex.: `impressora@ttburger.local`).
3. No PC (Windows) que fica ligado na mesma rede: instale o Node.js LTS (https://nodejs.org), copie a pasta [`agente-impressao`](agente-impressao), renomeie `.env.example` para `.env` e preencha.
4. Rode `testar-impressora.bat`: deve sair um papel escrito "TESTE".
5. Rode `iniciar-agente.bat` (deixe aberto). Para iniciar sozinho com o Windows, coloque um atalho dele em `shell:startup`.

### 5. Ajustar a etiqueta
No app, **Ajustes > Etiqueta** (como administrador): informe largura e altura da etiqueta e o espaço entre elas, ajuste a fonte e os campos, e use **Imprimir teste**. Se a impressão "andar" (começar fora da etiqueta), corrija com **Ajuste vertical** e **Espaço entre etiquetas**.

> Observação: a MP-4200 HS é uma impressora de cupom e, até onde sabemos, não detecta o espaço entre etiquetas; o app avança um comprimento fixo (altura + espaço) por etiqueta. Por isso a medida precisa ser exata e a bobina bem alinhada. Deixe a guilhotina desligada nos ajustes.

## Desenvolvimento

```
npm install
npm run dev      # sem .env.local abre em modo demonstração
npm run build
```

Estrutura:
- `src/` app React (telas em `App.tsx`, etiqueta em `labelRender.ts`, ESC/POS em `escpos.ts`)
- `public/sw.js` service worker (offline + push)
- `supabase/` esquema do banco, função de notificação e agendamento
- `agente-impressao/` agente de impressão (Node.js)
