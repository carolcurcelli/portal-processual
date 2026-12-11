# Portal Processual

Aplicação web em português para consulta de processos com número e senha individual. O advogado cadastra os processos, edita a situação atual e publica movimentações em um painel separado. O portal exibe as informações registradas no painel. A atualização é manual.

## Executar localmente

Use Node.js 24 ou superior e rode os comandos na pasta deste projeto. Nenhuma dependência externa precisa ser instalada.

Configure a senha administrativa em um terminal com Bash.

```sh
read -rsp 'Senha administrativa: ' SENHA_PORTAL && printf '%s\n' "$SENHA_PORTAL" | node admin.mjs
unset SENHA_PORTAL
node server.mjs
```

Digite uma senha de pelo menos 12 caracteres quando o terminal pedir. O mesmo procedimento troca a senha administrativa e encerra as sessões administrativas anteriores. Para desenvolvimento, teste com dados fictícios.

- Painel do advogado em [localhost:3000/admin](http://localhost:3000/admin).
- Consulta do cliente em [localhost:3000](http://localhost:3000).

Cadastre um processo no painel e defina uma senha para compartilhar com o cliente. Em **Editar processo**, ajuste o resumo e a situação atual ou use **Publicar atualização** para adicionar uma movimentação ao histórico. O cliente pode informar o número com ou sem pontuação. Trocar a senha de um processo encerra suas consultas já autenticadas.

## Dados e hospedagem

Por padrão, os dados ficam em `data/portal.sqlite`. As senhas são armazenadas como hashes com salt e o aplicativo mantém as sessões em memória. Reiniciar o processo encerra as sessões.

Para uso com clientes reais, hospede uma instância atrás de HTTPS, configure `SECURE_COOKIES=1` e use um volume persistente com acesso restrito. Use `PORTAL_DB` para apontar para o banco nesse volume, `HOST` para ajustar a interface de escuta e `PORT` para ajustar a porta. Execute o comando de configuração da senha administrativa com o mesmo `PORTAL_DB` do servidor. A limitação de tentativas no aplicativo usa o endereço da conexão. Atrás de um proxy, configure também a limitação por IP de origem no próprio proxy.

### Publicação no Render

O [Blueprint](https://render.com/docs/infrastructure-as-code) em `render.yaml` configura um serviço Node e um disco persistente de 1 GB para o SQLite. No Render, crie um **Blueprint** conectado ao repositório GitHub deste projeto. O plano Starter e o disco são cobrados conforme a [tabela do Render](https://render.com/pricing).

Quando o serviço estiver ativo, abra a aba **Shell** no serviço. Execute os comandos abaixo para configurar a senha administrativa na instância de produção.

```sh
read -rsp 'Senha administrativa: ' SENHA_PORTAL && printf '%s\n' "$SENHA_PORTAL" | node admin.mjs
unset SENHA_PORTAL
```

O domínio HTTPS aparece no painel do serviço. Abra a raiz do domínio para consultar processos e acrescente `/admin` para entrar no painel do advogado. Antes de compartilhar o endereço, faça uma consulta de ponta a ponta com um processo fictício.

### Publicação gratuita no Cloudflare Workers

O Worker usa D1 para guardar processos, movimentações e sessões. O repositório inclui a configuração de deploy e a migração inicial. A instância exige dois secrets do Worker, disponíveis em **Settings → Variables and Secrets**.

- `ADMIN_PASSWORD` é a senha administrativa. Use uma senha exclusiva de pelo menos 16 caracteres. Trocar esse secret invalida as sessões administrativas anteriores.
- `PASSWORD_PEPPER` é uma chave aleatória de uso interno para proteger os verificadores das senhas dos processos. Guarde uma cópia protegida da chave. Sua troca invalida as senhas de consulta cadastradas com a chave anterior.

#### Executar localmente com Workers e D1

Com Node.js 24 e npm, use `npm ci` e `npm run db:local`. Crie um arquivo `.dev.vars` com valores fictícios para os dois secrets e execute `npm run dev`.

#### Implantar uma nova instância

Entre na conta com `npx wrangler login --device`. Crie o banco no plano gratuito com `npx wrangler d1 create portal-processual` e coloque o ID retornado no campo `database_id` do arquivo `wrangler.jsonc`. Execute `npm run deploy` para aplicar as migrações e publicar o Worker. Depois de configurar os dois secrets, o endereço `workers.dev` exibido no painel leva ao portal, e `/admin` abre o painel administrativo.

Ative a integração com o mesmo repositório GitHub em **Settings → Builds** se quiser deploys automáticos. Use `npm run deploy` como comando de deploy.
