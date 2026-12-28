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
- lê o `package.json` do projeto, para os botões de comando;
- lê o `~/.claude.json` a cada minuto, só pelos números dos limites de uso;
- lê, em `~/.claude`, os registros das sessões abertas do Claude Code para saber a cor de cada uma, e digita `/color <cor>` uma vez em cada sessão nova.

## Desenvolvimento

`python3 scripts/sync.py` copia o GX7 em uso para este repositório e tira o que é da máquina. Se existir um `scripts/private.txt` (uma palavra por linha, fora do git), a cópia para quando encontrar alguma delas.

## Créditos

Baseado no [Factory](https://github.com/realtonypark/herdr-factory), do Tony Park. Detalhes e licenças em [NOTICE.md](NOTICE.md).
