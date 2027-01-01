#!/bin/sh
# Diz ao Herdr como retomar esta sessão se o terminal se perder (Mac reiniciado,
# núcleo parado, queda). Usa o OSC 7577: o Herdr guarda o comando e o roda quando
# recria o terminal. Ao sair do Claude por conta própria, o Herdr esquece sozinho.
# Nunca atrapalha o Claude: sem Herdr, ou se algo faltar, sai em silêncio.
entrada=$(cat)
[ -n "$OSC7577_TOKEN" ] || exit 0

campo() {
  printf '%s' "$entrada" | /usr/bin/plutil -extract "$1" raw -o - - 2>/dev/null
}
b64() { printf '%s' "$1" | /usr/bin/base64 | tr -d '\n'; }

id=$(campo session_id) || exit 0
case $id in '' | *[!0-9a-fA-F-]*) exit 0 ;; esac

# O processo do Claude e o terminal dele, subindo a partir deste gancho.
pid=$PPID
while :; do
  [ "${pid:-0}" -gt 1 ] || exit 0
  set -- $(/bin/ps -o ppid=,tty=,comm= -p "$pid")
  case ${3##*/} in claude | [0-9]*.[0-9]*.[0-9]*) break ;; esac
  pid=$1
done
# Um claude sem terminal (claude -p dentro de um script) não conta.
case $2 in tty*) terminal=/dev/$2 ;; *) exit 0 ;; esac

claude=$(command -v claude) || exit 0
case $claude in /*) ;; *) exit 0 ;; esac
comando=$(b64 "$claude")

# Uma sessão ainda sem mensagem não existe no disco: nesse caso volta um Claude novo.
if [ "$(campo hook_event_name)" = UserPromptSubmit ] || [ -s "$(campo transcript_path)" ]; then
  comando=$comando,$(b64 --resume),$(b64 "$id")
fi

# Volta no modo em que estava. O modo sem nenhuma permissão fica de fora de
# propósito: esse só a pessoa liga.
modo=$(campo permission_mode)
# Ao abrir, o Claude ainda não diz o modo: vale o que veio na linha de comando.
[ -n "$modo" ] || modo=$(/bin/ps -ww -o args= -p "$pid" | sed -n 's/.* --permission-mode \([A-Za-z]*\).*/\1/p')
case $modo in auto | acceptEdits | plan) comando=$comando,$(b64 --permission-mode),$(b64 "$modo") ;; esac

# O claude --resume só acha a sessão a partir da pasta do projeto dela.
pasta=${CLAUDE_PROJECT_DIR:-$(campo cwd)}
corpo="pid=$pid:time=$(date +%s):argv=$comando"
[ -d "$pasta" ] && corpo="$corpo:cwd=$(b64 "$pasta")"
assinatura=$(printf '%s:%s' "$corpo" "$OSC7577_TOKEN" | /usr/bin/shasum -a 256 | cut -d' ' -f1)
printf '\033]7577;%s:mac=%s\033\\' "$corpo" "$assinatura" 2>/dev/null >"$terminal"
exit 0
