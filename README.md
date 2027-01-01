# GX7 para o Herdr

Um layout para o [Herdr](https://herdr.dev) feito para quem trabalha com **vários projetos e várias sessões de agentes ao mesmo tempo**. Vem em duas versões:

- **GX7 Darkblood**: fundo translúcido com desfoque e as cores do tema Dracula Darkblood.
- **GX7**: a versão original, opaca, em preto e vermelho-sangue.

## O que tem

- **Projetos como cartões**, com logo, cor própria, sessões e worktrees agrupadas.
- **Sessões em duas linhas**: o nome e o que o agente está fazendo agora.
- **Cor da sessão em sincronia com o `/color` do Claude Code**, no ícone, no cabeçalho e na borda.
- **Terminal do projeto**, como no VS Code: um painel por projeto, com abas e divisão.
- **Botões de comando**: `dev`, `test` e `build` do `package.json` rodam direto no painel; os outros ficam no menu `···`.
- **Limites do Claude no rodapé**: 5 horas e 7 dias, em barrinhas.
- **Bordas que mostram o estado**: a linha do cabeçalho respira enquanto o agente trabalha, e a borda fica vermelha quando ele espera você.
- **Brilho do projeto** *(Darkblood)*: uma luz fraca na cor do projeto atrás dos painéis.
- **Sons por projeto**: "terminou" e "preciso de você", em seis timbres; cada projeto ganha um, e dá para trocar ou calar no botão direito.
- **Monaspace Neon** no terminal *(Darkblood)*, incluída.
- **Tela inicial viva** (⌘⇧H): saudação, hora, um cartão por projeto com o que cada agente fez por último, e a caixa para começar uma sessão.
- **Agentes** (⌘⇧O): um mapa vivo em que nada se sobrepõe. Cada projeto é uma ilha na sua cor, com as sessões em volta; os subagentes rodando ficam ao lado, com nome e ferramenta, e os terminados viram luas em órbita da sessão. Passe o mouse para os detalhes, clique para ir, arraste, use a roda para o zoom e "Fit" para arrumar tudo de novo. Em "Cards", o fim do que cada terminal mostra.
- **Projeto › sessão** no topo, alinhado com o terminal; clique no nome da sessão para renomear.
- **Abrir projeto** (o `+` de Projects): busca nas pastas em que você já trabalhou, vindas do Claude Code e do Zed, e um botão para escolher no Finder.
- **Arquivo ao lado da sessão**: ⌘-clique em Files (ou o botão no topo do arquivo) abre o arquivo num painel com abas, que se atualiza quando o agente edita; Markdown aparece formatado.
- **PRs e CI**: o cartão do projeto mostra os PRs abertos e o estado dos checks do branch; clique abre no GitHub.
- **PRs esperando a sua revisão** (o botão de PR na barra lateral, com contador): uma lista por projeto, com busca e filtros por branch de destino, autor, checks e primeira revisão ou nova rodada. Os que você já revisou voltam para a lista quando a sua revisão é derrubada, ou quando chegam commits depois de você pedir mudanças ou só comentar. Revise um PR, os marcados ou o projeto todo: abre uma sessão do Claude Code rodando `/pr-review` com os números, e abre o projeto antes, se ele não estiver na barra. Precisa que o projeto (ou o seu `~/.claude`) tenha o comando `/pr-review`.
- **Meus PRs** (a segunda aba da mesma tela): os seus PRs abertos, com o estado da revisão, conflitos, conversas abertas e checks. Os aprovados têm o botão de merge, com confirmação e dentro das regras do repositório; os que têm mudanças pedidas, conflito ou CI falhando têm o de corrigir, que abre uma sessão do Claude Code para planejar e corrigir, responder aos comentários e pedir a revisão de novo.
- **Boneco do Claude**: o ícone de cada sessão do Claude Code encena o que ela está fazendo: pensa, busca com uma lupa, lê, digita num notebook, roda um comando ao lado de uma engrenagem ou rege os subagentes. Também acena quando precisa de você, comemora quando termina, toma café quando está pronto e dorme depois de uma hora parado.
- **O PR aberto ali mesmo** (o olho em cada linha das duas abas): conversa com as revisões e os comentários no código, quem já revisou e com que resultado, commits, checks e o diff de cada arquivo com os comentários no lugar. É só leitura; os botões de revisar, mergear e corrigir são os da lista, e responder continua no GitHub.
- **PR da sessão**: uma linha embaixo do estado, com o PR em que a sessão do Claude Code trabalha: vermelho com mudanças pedidas, laranja esperando review, verde aprovado e roxo mergeado (cinza quando você volta a escrever na sessão depois do merge). Com vários PRs, os abertos vêm na frente e os outros viram contadores coloridos; clique abre no GitHub.
- **Arrastar projetos**: o cartão acompanha o mouse e os outros abrem espaço; a lista rola nas bordas, as worktrees vão junto, e soltar longe da barra cancela.
- **Apelido, cor e ícone por projeto**: botão direito no projeto.
- **Files** com os ícones do Material Icon Theme e busca, e **Changes** com os mesmos ícones.

## Instalar

Precisa do Herdr para macOS (é onde ele é usado e testado) e do Python 3.

```sh
git clone https://github.com/guigx7/herdr-gx7.git
cd herdr-gx7
python3 scripts/install.py
herdr-app do layout.switch '{"name":"gx7-darkblood"}'
```

O instalador guarda em `~/.config/herdr-app-backups` tudo o que substituir, e os seus atalhos têm prioridade sobre os do GX7.

## Mods do Claude Code

A pasta `claude/` traz três mods do Claude Code, à parte do layout:

- **selecionar-substituir**: no prompt, digitar ou colar com um texto selecionado troca esse texto. Precisa do Herdr, que é quem aperta o Backspace, e do Claude Code em tela cheia (`/tui fullscreen`).
- **pr-review-placar**: um placar fixo acima do prompt com os PRs da rodada e a etapa de cada um. Quem o preenche é a sua skill `/pr-review`, pela ferramenta `placar`.
- **voltar-sessao**: depois de reiniciar o Mac (ou se o núcleo do Herdr cair), cada terminal volta com a sessão do Claude que estava nele, na mesma pasta e no mesmo modo. Quem sai do Claude com `/exit` fica só com o terminal.

```sh
claude plugin marketplace add ./claude
claude plugin install selecionar-substituir@mods-pessoais
claude plugin install pr-review-placar@mods-pessoais
claude plugin install voltar-sessao@mods-pessoais
```

Para o ⌘Z desfazer no prompt, ponha em `~/.claude/keybindings.json`:

```json
{ "bindings": [{ "context": "Chat", "bindings": { "cmd+z": "chat:undo" } }] }
```

## Atalhos

| Atalho | O que faz |
|---|---|
| ``⌃` `` / `⌘J` | abre, foca ou esconde o terminal do projeto |
| ``⌃⇧` `` | novo terminal no projeto |
| `⌘D` / `⌘W` | divide / fecha: o terminal do projeto, se o foco estiver nele, ou a sessão |
| `⌘⇧F` | busca de arquivos |
| `⌘⇧A` | próximo agente que precisa de você |
| `⌘⇧H` / `⌘⇧J` | tela inicial / sessões |
| `⌘B` | recolhe a barra lateral |

## O que ele acessa

Mods do Herdr são código com acesso ao seu computador. O GX7:

- roda `git` (listas de arquivos, raiz do projeto), `sips` (reduz o logo do projeto) e `hc` (cria e encerra os terminais do painel);
- lê, em `~/.claude/projects`, as fichas dos subagentes das sessões abertas (nome, tipo, modelo, última ferramenta) e o fim da tela dos terminais dos agentes, só com a aba de agentes aberta;
- troca, no `settings.json` do Herdr, os dois sons de aviso por um arquivo mudo (se você não tiver escolhido outros), porque quem toca é o GX7. Em outro layout os avisos ficam mudos: apague `sounds.done` e `sounds.blocked` para voltar aos originais;
- roda `gh pr list` nos projetos abertos, a cada 90 segundos e só com a janela à vista (usa a rede e o seu login do `gh`; sem `gh`, nada aparece);
- pergunta ao GitHub, com `gh api graphql`, a cada 2 minutos e só com a janela à vista, quais PRs pedem a sua revisão e como estão os seus; só faz merge (`gh pr merge`) quando você clica e confirma; o PR aberto pelo olho é lido na hora e a cada minuto, e o diff dele (`gh api`) só quando você abre os arquivos; com essa tela aberta, lê os remotos do `git` das pastas em que você já trabalhou, para saber onde cada repositório está;
- lê, nos registros das sessões abertas do Claude Code, os links dos PRs de cada uma, e roda `gh pr view` neles (os 12 mais recentes de cada sessão), a cada minuto e só com a janela à vista (os já mergeados não são consultados de novo);
- lê, a cada 1,5 segundo e só com a janela à vista, o fim do registro das sessões do Claude Code que estão trabalhando, para saber a ferramenta em uso (nada sai da máquina);
- lê o arquivo que você abre ao lado de novo a cada 3 segundos;
- lê, ao abrir o `+` de Projects, a lista de projetos do `~/.claude.json` e as pastas recentes no banco do Zed (com `sqlite3`, só leitura);
- lê o `package.json` do projeto, para os botões de comando;
- lê o `~/.claude.json` a cada minuto, só pelos números dos limites de uso;
- lê, em `~/.claude`, os registros das sessões abertas do Claude Code para saber a cor de cada uma, e digita `/color <cor>` uma vez em cada sessão nova.

## Desenvolvimento

`python3 scripts/sync.py` copia o GX7 em uso para este repositório e tira o que é da máquina. Se existir um `scripts/private.txt` (uma palavra por linha, fora do git), a cópia para quando encontrar alguma delas.

## Créditos

Baseado no [Factory](https://github.com/realtonypark/herdr-factory), do Tony Park. Detalhes e licenças em [NOTICE.md](NOTICE.md).
