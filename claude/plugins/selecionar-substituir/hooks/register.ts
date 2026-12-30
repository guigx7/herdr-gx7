// No prompt, digitar ou colar com um texto selecionado troca esse texto.
//
// O Claude Code já apaga a seleção com Backspace, no lugar certo, mas ignora a
// seleção ao digitar. Um mod não pode trocar uma tecla por outra, então a letra
// fica retida (a seleção continua viva), o Herdr aperta um Backspace de verdade
// neste terminal, e a letra entra onde o texto estava. (`hc keys` não serve:
// espera 3 s de silêncio depois da última tecla da pessoa.)
//
// `$.ui.selection()` lembra a última seleção mesmo depois de desfeita. Por isso
// quem decide é o próprio Backspace: se ele viraria um apagar comum
// (`prompt.edit`), não havia seleção viva, e ele é descartado.
import type { Engine, Register } from 'claude-code'

const PAUSA = 500 // ms sem digitar para a mesma seleção valer de novo
const ESPERA = 400 // ms até desistir do Backspace

const junta = (texto: string) => texto.replace(/\s+/g, '')

// A letra que a tecla escreve, ou null se ela não escreve nada.
function letra(e: { key: string; ctrl?: true; meta?: true }): string | null {
  if (e.ctrl || e.meta) return null
  if (e.key === 'space') return ' '
  return [...new Intl.Segmenter().segment(e.key)].length === 1 && !/\p{Cc}/u.test(e.key) ? e.key : null
}

const semUltima = (texto: string) => [...new Intl.Segmenter().segment(texto)].slice(0, -1).map((s) => s.segment).join('')

let espera = '' // o que foi digitado enquanto a seleção sai
let trocando: Promise<void> | null = null
let saiu: ((como: 'seleção' | 'comum') => void) | null = null
let apagar = 0 // Backspaces da pessoa que ainda valem para o texto novo
let apertou = false // o primeiro Backspace da troca já passou
let enviar = false // veio um Enter no meio da troca
let vista = '' // a última seleção já resolvida
let ultima = 0 // quando foi a última tecla

// Aperta uma tecla neste terminal, como se viesse do teclado.
const tecla = ($: Engine, terminal: string, keys: string) =>
  $.process.run(['herdr-app', 'do', 'terminal.send_key', JSON.stringify({ keys, terminal })], { timeoutMs: 2000 })

function apaga() {
  if (espera) espera = semUltima(espera)
  else apagar++
}

// Se pode haver uma seleção no prompt. Na dúvida, sim: o Backspace confirma.
async function viva($: Engine, parado: number): Promise<boolean> {
  const selecao = await $.ui.selection()
  if (!selecao?.text.trim() || selecao.requestId) return false
  if (selecao.text === vista && parado < PAUSA) return false
  const { text } = await $.prompt.read()
  if (!junta(text).includes(junta(selecao.text))) return false
  if (!(await $.env.get('HC_TERMINAL_ID'))) return false
  vista = selecao.text
  return true
}

function troca($: Engine, texto: string) {
  espera = texto
  apagar = 0
  apertou = enviar = false
  trocando = (async () => {
    try {
      const terminal = (await $.env.get('HC_TERMINAL_ID'))!
      const fim = new Promise<void>((pronto) => { saiu = () => pronto() })
      const aperto = tecla($, terminal, 'backspace')
      await Promise.race([fim, aperto.then((r) => (r.exitCode === 0 ? $.clock.sleep(ESPERA) : undefined), () => {})])
    } catch {
      // Sem o Backspace, a letra só entra onde o cursor está.
    } finally {
      saiu = null
    }
    const teto = Date.now() + 3000 // nunca prende o teclado
    while ((espera || apagar > 0) && Date.now() < teto) {
      const { text, cursor } = await $.prompt.read()
      if (espera) {
        const agora = espera
        espera = ''
        await $.prompt.fill({ text: agora, mode: 'insert' })
      } else if (apagar > 0) { // a espera pode ter esvaziado durante a leitura
        apagar--
        const antes = semUltima(text.slice(0, cursor))
        await $.prompt.fill({ text: antes + text.slice(cursor), cursor: antes.length })
      }
      // A caixa leva um instante para mostrar o texto novo; a próxima letra
      // entraria no lugar antigo.
      for (let i = 0; i < 10 && (await $.prompt.read()).text === text; i++) await $.clock.sleep(10)
      await $.clock.sleep(20)
    }
  })().catch(() => {}).finally(async () => {
    trocando = null
    ultima = Date.now()
    if (!enviar) return
    enviar = false
    const terminal = await $.env.get('HC_TERMINAL_ID')
    if (terminal) await tecla($, terminal, 'enter').catch(() => {})
  })
}

export const register: Register = (on) => {
  on('ui.key', { component: 'Prompt' }, async ($, e, next) => {
    const agora = Date.now(), parado = agora - ultima
    const texto = letra(e)
    if (trocando) {
      if (texto !== null) { espera += texto; return {} }
      if (e.key === 'backspace' && !apertou) { apertou = true; return next(e) }
      // O segundo já é da pessoa: vale para o que ela acabou de digitar.
      if (e.key === 'backspace') { apaga(); return {} }
      // Sem isto, o Enter enviaria o texto antes de a letra entrar.
      if (e.key === 'return' && !e.shift && !e.meta && !e.ctrl) { enviar = true; return {} }
      await Promise.race([trocando, $.clock.sleep(40)])
      return next(e)
    }
    ultima = agora
    if (texto === null || !(await viva($, parado))) return next(e)
    troca($, texto)
    return {}
  })

  on('prompt.edit', async ($, e, next) => {
    const igual = { text: e.text, cursor: e.cursor }
    if (saiu && e.key?.key === 'backspace') { saiu('comum'); return igual }
    if (trocando && e.key?.key === 'backspace') { apaga(); return igual }
    // Uma letra que esperava a anterior chega aqui sem passar por `ui.key`.
    if (trocando && e.key && e.inputText && e.start === e.end) { espera += e.inputText; return igual }
    // Colagem, ou teclas lidas de uma vez. Textos longos e imagens viram uma
    // etiqueta que só o Claude Code sabe abrir: esses entram como sempre.
    if (e.key || !e.inputText || e.start !== e.end || /\[(Pasted text|Image|\.\.\.Truncated)/.test(e.inputText)) return next(e)
    if (trocando) { espera += e.inputText; return igual }
    const parado = Date.now() - ultima
    ultima = Date.now()
    if (!(await viva($, parado))) return next(e)
    troca($, e.inputText)
    return igual
  })

  on('prompt.change', ($, e, next) => {
    if (e.origin.kind === 'engine') saiu?.('seleção')
    return next(e)
  })
}
