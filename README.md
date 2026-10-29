# Wondryx File Manager 0.8.0 — Foundry VTT v14

> **0.8.0:** **GM e assistentes não digitam o token de novo**: com *Lembrar neste navegador* a chave fica salva no navegador deles (nunca num documento do mundo: o Foundry envia até documentos "ocultos" aos jogadores). Num navegador novo, um GM/assistente pede a chave e qualquer GM/assistente online que a tenha a entrega **cifrada** (ECDH + AES-GCM, pelos flags do usuário); o papel vem do documento do usuário, que o jogador não consegue alterar. **Só o GM** altera permissões (assistente não). **Cada jogador enxerga só a pasta da própria ficha**, criada sozinha em `worlds/<mundo>/Players/<nome do actor>` quando ele vira dono de um actor; o GM libera outras pastas com *+ pasta* em *Permissões*. A chave limitada do jogador (serviço 0.6.0) vale para várias pastas e é renovada sozinha quando as pastas dele mudam.
>
> **0.7.0:** **arquivos só do mundo ativo** (`worlds/<id>`; dá para desligar na janela de Permissões) e **jogadores podem excluir/mover/renomear** quando o mestre marcar *Excluir / mover* para eles. Serviço 0.5.0: tokens limitados (`mint`/`revoke`, só o token mestre emite) valem 3 h, só dentro da pasta do mundo, só para list/mkdir/copy/move/rename/delete, com as travas e a lixeira de sempre. O mestre entrega a chave ao jogador pelo socket do Foundry (precisa estar online com os recursos completos ligados). Excluir vai para a lixeira, que só o mestre esvazia.
>
> **0.6.1:** **acesso para jogadores.** O mestre libera usuários em *Configurações → Módulos → Wondryx File Manager → Quem pode usar* (ou no botão **Permissões** do próprio gerenciador). Quem for liberado ganha o ícone na barra lateral e o atalho, e o Wondryx passa a **abrir no lugar do seletor de arquivos do Foundry** (imagem da ficha, mapas, cenas, sons…), com escolha por duplo clique e envio de arquivos; dá para desligar isso na mesma janela. Jogadores usam só o modo nativo (navegar, enviar, criar pasta, copiar): o token do serviço é exclusivo do mestre e mover/renomear/excluir continuam só com ele. O Foundry segue mandando: a função do jogador precisa de “navegar” e “enviar” arquivos nas permissões do mundo. Seletores de *Core Data* (`icons/`, `ui/`…), tiles e S3 continuam com o seletor original.
>
> **0.6.0:** o `id` do módulo passa a ser **`wondryx-file-manager`** (pasta `Data/modules/wondryx-file-manager`; a rota do serviço passa a `/wondryx-files-api/api`, e a antiga `/arcane-files-api/api` continua respondendo como alias no compose). Novidades: **pop-ups no estilo do módulo** (confirmações, seletor de pasta, lixeira, conexão); **cores e etiquetas** em pastas/arquivos (botão *Cor e etiqueta*, menu de contexto e barra de seleção); **Personalizar**: imagem de fundo desfocada, com degradê e opacidade ajustáveis. Cores, etiquetas e fundo ficam no navegador (localStorage), como os favoritos.
>
> Migração do 0.5.x: instale a pasta nova, desative o módulo antigo (`arcane-file-manager`) e ative este no mundo.
>
> **0.5.0:** nome **Wondryx File Manager**. Novidades: ícone próprio na barra lateral do Foundry (no lugar do File Manager antigo, que foi desativado); **modo Selecionar** (marque vários itens e use *Copiar para…*, *Mover para…* ou *Excluir*, com seletor de pasta de destino); **correção do botão X** e demais controles do cabeçalho da janela (o CSS apagava a fonte de ícones); correção da janela da Lixeira.

> **0.4.0 — modo restrito + lixeira.** Pensado para apagar só coisas pequenas e irrelevantes:
> - **Lixeira:** "Excluir" move para `_lixeira/` (na raiz gerenciada). O botão **Lixeira** permite *Restaurar* (volta ao local original), *Excluir de vez* e *Esvaziar*. Nada some sem passar por ali.
> - **Itens fixos** (`AFM_PINNED`, padrão `*,worlds/*`): cada pasta de primeiro nível da Data e cada pasta de mundo **não podem ser excluídas, movidas ou renomeadas** (o conteúdo delas pode).
> - **Itens protegidos** (`AFM_PROTECT`, padrão `modules,systems,worlds/*/data,worlds/*/packs,worlds/*/world.json`): somente leitura, nem as pastas acima delas (como `worlds`) saem do lugar. `*` casa um nível.
> - **Limite por exclusão** (`AFM_MAX_DELETE_ENTRIES`, padrão 2000 itens): pastas enormes são recusadas (413).
> - Variáveis novas: `AFM_TRASH=0` (exclusão direta, sem lixeira), `AFM_TRASH_DIR` (padrão `_lixeira`). 76/76 testes em Linux.
> - Links simbólicos continuam sendo removidos direto (só o link).
>
> **0.3.2:** pasta Data inteira gerenciável, com **pastas protegidas** (somente leitura) configuráveis em `AFM_PROTECT` — padrão `modules`: nada nelas (nem acima delas) é excluído, movido ou renomeado, e nada é criado dentro; listar e copiar *de* lá continuam permitidos. A interface desativa Excluir/Renomear/Recortar para itens protegidos. 69/69 testes em Linux.
>
> **0.3.1:** corrige a rota do Traefik (faltava remover o prefixo `/wondryx-files-api` antes do serviço, o que devolvia 404) e inclui `deploy/` com um Docker Compose pronto (serviço + instalação do módulo + autoteste). Validado em VPS real: serviço com 64/64 testes em Linux e copiar/renomear/mover/**excluir** arquivo e pasta no volume do Foundry v14.

Explorador de arquivos para a pasta **Data** do Foundry, com interface própria (janela nativa `ApplicationV2`): navegar, enviar, criar pasta, copiar, pré-visualizar, baixar e — com o serviço opcional — mover, renomear e excluir.

## Dois modos

| Função | **Modo nativo** (padrão, zero configuração) | **Recursos completos** (serviço opcional) |
|---|---|---|
| Navegar pelas pastas reais, miniaturas, prévia, favoritos | ✅ | ✅ |
| Criar pasta, enviar (inclusive arrastando) | ✅ | ✅ |
| Copiar arquivos e pastas | ✅ (o navegador lê e reenvia pelo upload do Foundry) | ✅ (direto no disco) |
| Tamanho e data de modificação | — (o Foundry não informa) | ✅ |
| **Mover, renomear, excluir** | ❌ (o Foundry não tem API para isso) | ✅ |

Instalou o módulo e ativou: já funciona no modo nativo. Para **excluir, renomear e mover**, clique em **Ativar recursos completos** e conecte ao serviço (`server/`). Se o serviço não responder, o módulo avisa e continua no modo nativo.

> O serviço roda na mesma máquina do Foundry (não funciona em hospedagens sem acesso à máquina, como a Forge). Em VPS com Docker + Traefik há um script pronto: `server/afm-docker-setup.sh`.

## Requisitos
- Foundry v14, usuário **GM**.
- Modo nativo: nada além do módulo.
- Recursos completos: Linux com Node.js 20+ e `/proc/self/fd` (testado em Node 22), sem dependências npm; proxy reverso na **mesma origem** do Foundry; serviço com o **mesmo usuário** do Foundry.

## Instalação
**Modo nativo:** só o passo 1. **Recursos completos:** passos 1 a 4.

1. **Módulo:** copie a pasta `wondryx-file-manager` para `<UserData>/Data/modules/` (deve existir `Data/modules/wondryx-file-manager/module.json`). Ative no mundo.
2. **Serviço:** copie a pasta `server/` para a VPS (ex.: `/opt/wondryx-file-manager/server`) e configure:
   ```bash
   cp server/wondryx-file-manager.env.example /etc/wondryx-file-manager.env   # edite: pasta, token, AFM_PUBLIC_BASE
   chmod 600 /etc/wondryx-file-manager.env
   cp server/wondryx-file-manager.service /etc/systemd/system/                # edite: usuário e caminhos
   systemctl daemon-reload && systemctl enable --now wondryx-file-manager
   journalctl -u wondryx-file-manager -f                                      # auditoria das operações
   ```
   Teste sem systemd: `AFM_DATA_DIR=... AFM_API_TOKEN=$(openssl rand -hex 32) AFM_PUBLIC_BASE=/ node server/index.js`
   **Docker + Traefik (ex.: Hostinger):** `bash server/afm-docker-setup.sh` (simulação) e depois `bash server/afm-docker-setup.sh --apply`. Ele descobre pasta de dados, usuário, rede e domínio do Foundry, cria o contêiner `afm`, a rota no Traefik e imprime o token. Use `SUBDIR=assets` para limitar a pasta gerenciada.
   **Docker Compose (sem terminal; serve para o painel/conector da Hostinger):** `deploy/afm.compose.yml` cria o serviço, instala os arquivos do módulo no volume do Foundry e registra a rota no Traefik. Ele baixa os arquivos de um `afm-bundle.json` (gerado com os arquivos deste pacote) por `AFM_BUNDLE_URL`; defina `AFM_API_TOKEN` (≥ 32 bytes) como variável do projeto, nunca dentro de um arquivo público. Ajuste `AFM_DATA_DIR`/`AFM_PUBLIC_BASE` (pasta gerenciada), o nome do volume do Foundry (`docker volume ls`) e o `Host()`. `deploy/selftest.compose.yml` roda a suíte de testes em Linux, sem tocar nos dados. Depois de instalar o módulo pela primeira vez, **reinicie o Foundry** para ele aparecer na lista.
3. **Proxy reverso** (Nginx; com Traefik o script acima já faz isso):
   ```nginx
   location = /wondryx-files-api/api {
       proxy_pass http://127.0.0.1:37841/api;
       proxy_set_header Host $host;
       client_max_body_size 64k;
   }
   ```
   Foundry em Docker? `127.0.0.1` dentro do contêiner não é o host: use o IP/rede do serviço. **Nunca** exponha a porta 37841 na internet.
4. **No Foundry (GM):** *Configurações → Módulos → Wondryx File Manager → Abrir gerenciador*, ou tecle **Alt+Shift+F**, ou use o botão na barra de ferramentas da cena (grupo Tokens). Clique em **Ativar recursos completos**, mantenha `/wondryx-files-api/api` e cole o token.

### `AFM_PROTECT`
Lista (separada por vírgulas, relativa a `AFM_DATA_DIR`; `*` casa um nível) de itens somente leitura. Padrão: `modules,systems,worlds/*/data,worlds/*/packs,worlds/*/world.json`. Ex.: `AFM_PROTECT=modules,systems,worlds/meumundo/data` também protege os sistemas e o banco do mundo. Vazio (`AFM_PROTECT=`) desliga a proteção. **Aviso:** sem proteção extra, é possível excluir mundos, `Config`, sistemas e o banco de dados do mundo — faça backup.

### `AFM_PUBLIC_BASE` (importante)
Diz ao módulo onde `AFM_DATA_DIR` aparece na URL do Foundry. Sem ele, navegar/copiar/mover/excluir funcionam, mas **miniaturas, pré-visualização, download e upload ficam desativados**.
- `AFM_DATA_DIR` = a pasta `Data` inteira → `AFM_PUBLIC_BASE=/`
- `AFM_DATA_DIR` = `Data/assets` → `AFM_PUBLIC_BASE=/assets/`
- Foundry com prefixo de rota (`routePrefix`)? Inclua-o na URL pública; o módulo o remove ao montar o caminho de upload.

## Uso
Clique/Ctrl/Shift para selecionar · duplo clique abre (imagem/áudio/vídeo em prévia) · arrastar para uma pasta **move** (Ctrl = copia) · arrastar arquivos do computador **envia** · botão direito abre o menu (inclui *Copiar caminho do Foundry*, útil para colar em campos de imagem).

| Tecla | Ação | Tecla | Ação |
|---|---|---|---|
| Ctrl+C / X / V | copiar / mover / colar | Delete | excluir (pede confirmação) |
| F2 | renomear | Enter | abrir |
| Ctrl+A | selecionar tudo | Backspace / Alt+↑ | subir uma pasta |
| Setas (+Shift) | mover seleção | `/` ou Ctrl+F | filtrar |
| F5 | atualizar | Esc | limpar seleção / fechar |

O token fica só na memória; "Lembrar nesta aba" o guarda em `sessionStorage` (some ao fechar a aba). Favoritos, visão e endpoint ficam no navegador.

## Limites e avisos
- **No modo nativo** os nomes vêm decodificados da API do Foundry; pastas com `%` literal no nome podem aparecer errado. Copiar pasta é limitado a 2000 itens e pode ficar parcial se falhar no meio.
- **Excluir vai para a lixeira** (`_lixeira/`, padrão da 0.4.0); só *Excluir de vez* / *Esvaziar* apagam de fato (e isso é permanente). Com `AFM_TRASH=0`, excluir é direto e permanente. Faça backup. Uma falha no meio de uma exclusão definitiva pode deixá-la parcial.
- **Mover/renomear é instantâneo** no mesmo volume (`link`+`unlink` / `rename`, sem sobrescrever). Entre volumes diferentes cai para cópia exclusiva + remoção (precisa de espaço e não é atômico).
- Renomear/mover **não atualiza referências** em atores, cenas, itens ou diários.
- Links simbólicos **não aparecem** na listagem e não são seguidos; copiar pasta que contenha link é recusado (mover e excluir levam/removem só o link).
- A autenticação é **só o token**; o serviço não valida a sessão do Foundry. Esconder o botão dos jogadores é apenas conveniência. Não compartilhe o token.
- Proteção de caminhos não substitui isolamento do sistema: use pasta dedicada, usuário sem privilégios e uma instância por pasta.
- Uploads herdam as regras do Foundry (tipos de arquivo permitidos, permissão de upload). Arquivo existente é sobrescrito após confirmação.
- Listagens não têm paginação (pastas com dezenas de milhares de itens ficam lentas).

## Testes
```bash
node --test tests/*.test.mjs     # serviço real (HTTP + disco) e funções da interface
```
A interface também foi exercitada em Chromium com o serviço real e um Foundry **simulado** (modo nativo, recursos completos e fallback: 28 verificações na v0.3.0). **Não foi testada em um Foundry v14 real**: faça o primeiro uso com uma pasta de teste e arquivos descartáveis.


## Wondryx — autoria e licença de uso

Projeto de Fernando Marques, Gustavo Arcanjo e Francisco Taylor. Site: https://wondryx.cloud. Consulte [LICENSE.md](LICENSE.md), [AUTHORS.md](AUTHORS.md) e [CREDITS.md](CREDITS.md).

Após o fim da assinatura, o cliente pode continuar usando as versões legitimamente baixadas, mas perde acesso a novos downloads e atualizações. Não é autorizada a redistribuição, o compartilhamento de credenciais ou a alteração de código protegido sem autorização, ressalvadas configurações permitidas e direitos legais/de terceiros.
