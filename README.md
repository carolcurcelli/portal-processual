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
