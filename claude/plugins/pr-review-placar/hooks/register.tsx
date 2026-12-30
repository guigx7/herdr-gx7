import { atom, read, update } from 'claude-code'
import type { Register, RenderChildren } from 'claude-code'

import type { EstadoDoPr, PrDoPlacar, RevisaoNoGithub, Rodada } from '../types'

const FERRAMENTA = 'placar'

// Troque a marca quando os campos de um PR mudarem de forma incompatível: ela
// recusa o que uma versão anterior guardou, que sobrevive a um recarregamento.
// `revisao` entrou opcional, então o que a versão anterior guardou continua válido.
const rodada = atom({ plugin: 'pr-review-placar', key: 'rodada' } as const, null, { shape: 'rodada-1' })
const recolhido = atom({ plugin: 'pr-review-placar', key: 'recolhido' } as const, false)

const ESTADOS: readonly EstadoDoPr[] = [
  'revisando',
  'fila',
  'aprovado',
  'aprovado_condicao',
  'bloqueado',
  'comentario',
  'em_dia',
  'parado',
]
const REVISOES: readonly RevisaoNoGithub[] = ['aprovado', 'alteracoes', 'comentado', 'nenhuma']

// Ícones do GitHub (Octicons, licença MIT), nas cores que o GitHub usa no PR.
type Sinal = 'aprovado' | 'alteracoes' | 'andamento' | 'comentado' | 'parado' | 'neutro'

const VERDE = '#2da44e'
const VERMELHO = '#cf222e'
const AMARELO = '#d4a72c'
const ROXO = '#8250df'
const CINZA = '#8c959f'

const svg = (miolo: string, viewBox = '0 0 16 16') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="16" height="16">${miolo}</svg>`

const ICONE: Record<Sinal, { svg: string; texto: string; cor: 'success' | 'error' | 'warning' | 'suggestion' | 'subtle' }> = {
  // check-circle-fill
  aprovado: {
    svg: svg(
      `<path fill="${VERDE}" d="M8 16A8 8 0 1 1 8 0a8 8 0 0 1 0 16Zm3.78-9.72a.751.751 0 0 0-.018-1.042.751.751 0 0 0-1.042-.018L6.75 9.19 5.28 7.72a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042l2 2a.75.75 0 0 0 1.06 0Z"/>`,
    ),
    texto: '✓',
    cor: 'success',
  },
  // x-circle-fill
  alteracoes: {
    svg: svg(
      `<path fill="${VERMELHO}" d="M2.343 13.657A8 8 0 1 1 13.658 2.343 8 8 0 0 1 2.343 13.657ZM6.03 4.97a.751.751 0 0 0-1.042.018.751.751 0 0 0-.018 1.042L6.94 8 4.97 9.97a.749.749 0 0 0 .326 1.275.749.749 0 0 0 .734-.215L8 9.06l1.97 1.97a.749.749 0 0 0 1.275-.326.749.749 0 0 0-.215-.734L9.06 8l1.97-1.97a.749.749 0 0 0-.326-1.275.749.749 0 0 0-.734.215L8 6.94Z"/>`,
    ),
    texto: '✕',
    cor: 'error',
  },
  // dot-fill dentro de um anel: em andamento, como a revisão pendente do GitHub
  andamento: {
    svg: svg(
      `<circle cx="8" cy="8" r="7" fill="none" stroke="${AMARELO}" stroke-width="1.5"/><path fill="${AMARELO}" d="M8 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/>`,
    ),
    texto: '●',
    cor: 'warning',
  },
  // comment-fill
  comentado: {
    svg: svg(
      `<path fill="${ROXO}" d="M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v7.5A1.75 1.75 0 0 1 13.25 12H9.06l-2.573 2.573A1.458 1.458 0 0 1 4 13.543V12H2.75A1.75 1.75 0 0 1 1 10.25Z"/>`,
    ),
    texto: '◆',
    cor: 'suggestion',
  },
  // alert-fill
  parado: {
    svg: svg(
      `<path fill="${AMARELO}" d="M4.855.708c.5-.896 1.79-.896 2.29 0l4.675 8.351a1.312 1.312 0 0 1-1.146 1.954H1.33A1.313 1.313 0 0 1 .183 9.058ZM7 7V3H5v4Zm-1 3a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"/>`,
      '0 0 12 12',
    ),
    texto: '▲',
    cor: 'warning',
  },
  // anel vazio: na fila ou sem revisão
  neutro: {
    svg: svg(`<circle cx="8" cy="8" r="6.5" fill="none" stroke="${CINZA}" stroke-width="1.5"/>`),
    texto: '○',
    cor: 'subtle',
  },
}

/** O sinal mostra o estado no GitHub; o PR em dia mantém o veredito da última revisão. */
function sinalDo(pr: PrDoPlacar): { sinal: Sinal; situacao: string } {
  switch (pr.estado) {
    case 'revisando':
      return { sinal: 'andamento', situacao: 'Revisando' }
    case 'fila':
      return { sinal: 'neutro', situacao: 'Na fila' }
    case 'aprovado':
      return { sinal: 'aprovado', situacao: 'Aprovado' }
    case 'aprovado_condicao':
      return { sinal: 'aprovado', situacao: 'Aprovado*' }
    case 'bloqueado':
      return { sinal: 'alteracoes', situacao: 'Alterações' }
    case 'comentario':
      return { sinal: 'comentado', situacao: 'Comentado' }
    case 'parado':
      return { sinal: 'parado', situacao: 'Parado' }
    case 'em_dia':
      if (pr.revisao === 'aprovado') return { sinal: 'aprovado', situacao: 'Aprovado' }
      if (pr.revisao === 'alteracoes') return { sinal: 'alteracoes', situacao: 'Alterações' }
      if (pr.revisao === 'comentado') return { sinal: 'comentado', situacao: 'Comentado' }
      return { sinal: 'neutro', situacao: 'Em dia' }
  }
}

const DESCRICAO = [
  'Atualiza o placar fixo acima do prompt com os PRs da rodada do /pr-review.',
  'Mande SEMPRE a lista inteira da rodada (ela substitui a anterior), na mesma hora em que mostrar a tabela de progresso no chat.',
  'estado: revisando | fila | aprovado | aprovado_condicao | bloqueado (alterações necessárias) | comentario (PR do próprio usuário) | em_dia | parado.',
  'revisao: o estado da minha última revisão no GitHub (aprovado | alteracoes | comentado | nenhuma). Mande sempre; no em_dia é ela que dá a cor do ícone (verde, vermelho).',
  'etapa: texto curto em pt-BR, ex.: "levantando diff e CI", "segunda leitura", "2 de 3 frentes prontas", "2 bloqueios em linha", "sem commit novo".',
  'titulo: curto, sem o prefixo feat()/fix(). url: link da revisão publicada, quando houver. limpar: true apaga o placar.',
].join(' ')

const ESQUEMA = {
  type: 'object',
  properties: {
    limpar: { type: 'boolean' },
    prs: {
      type: 'array',
      maxItems: 30,
      items: {
        type: 'object',
        properties: {
          numero: { type: 'integer' },
          autor: { type: 'string' },
          titulo: { type: 'string' },
          estado: { type: 'string', enum: ESTADOS },
          revisao: { type: 'string', enum: REVISOES },
          etapa: { type: 'string' },
          url: { type: 'string' },
        },
        required: ['numero', 'autor', 'titulo', 'estado', 'etapa'],
      },
    },
  },
}

function lerPr(bruto: unknown): PrDoPlacar | null {
  if (!bruto || typeof bruto !== 'object') return null
  const p = bruto as Record<string, unknown>
  const estado = p.estado as EstadoDoPr
  if (typeof p.numero !== 'number' || !ESTADOS.includes(estado)) return null
  const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const url = texto(p.url, 300)
  const revisao = p.revisao as RevisaoNoGithub
  return {
    numero: p.numero,
    autor: texto(p.autor, 40),
    titulo: texto(p.titulo, 80),
    estado,
    etapa: texto(p.etapa, 80),
    ...(REVISOES.includes(revisao) ? { revisao } : {}),
    ...(url.startsWith('https://') ? { url } : {}),
  }
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

// Larguras fixas, em células; título e etapa dividem o que sobra da faixa.
const L_ICONE = 2
const L_PR = 6
const L_SITUACAO = 11
const L_AUTOR = 14

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: FERRAMENTA,
      description: DESCRICAO,
      inputSchema: ESQUEMA,
      isDeferred: false,
    })

    return next(e)
  })

  on('tool.call', { tool: 'mcp__pr-review-placar__placar' }, async ($, e) => {
    const entrada = e as unknown as { limpar?: unknown; prs?: unknown }
    if (entrada.limpar === true) {
      await update($, rodada, () => null)
      return { result: 'Placar limpo.' }
    }
    const brutos = Array.isArray(entrada.prs) ? entrada.prs : []
    const prs = brutos.map(lerPr).filter((p): p is PrDoPlacar => p !== null).slice(0, 30)
    const nova: Rodada = { atualizadoEm: await $.clock.now(), prs }
    await update($, rodada, () => nova)
    await update($, recolhido, () => false)
    const recusados = brutos.length - prs.length
    return {
      result: `Placar atualizado com ${prs.length} PR(s).${recusados > 0 ? ` ${recusados} item(ns) recusado(s) por estado ou número inválido.` : ''}`,
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const atual = await read($, rodada)
    if (e.props.hasSurvey || atual === null || atual.prs.length === 0) return next(e)

    const ui = $.ui.resolve(e)
    const { Box, Text, Button, Link } = ui
    // O terminal não desenha SVG: lá o ícone é um caractere colorido.
    const Svg = e.surface !== 'terminal' && 'Svg' in ui ? ui.Svg : undefined
    const fechado = await read($, recolhido)

    const linhas = atual.prs.map(pr => ({ pr, ...sinalDo(pr) }))
    const conta = (s: Sinal) => linhas.filter(l => l.sinal === s).length
    const resumo = [
      plural(conta('aprovado'), 'aprovado', 'aprovados'),
      plural(conta('alteracoes'), 'com alterações', 'com alterações'),
      plural(conta('andamento'), 'em revisão', 'em revisão'),
    ].join('  ·  ')

    const cabecalho = (
      <Box key="cabecalho" flexDirection="row" alignItems="center" gap={2}>
        <Text bold>PRs da rodada</Text>
        <Text dimColor>{resumo}</Text>
        <Button
          key="alternar"
          label={fechado ? 'Mostrar' : 'Recolher'}
          onPress={() => update($, recolhido, v => !v)}
        />
      </Box>
    )

    if (fechado) return <Box flexDirection="column">{cabecalho}</Box>

    const largura = Math.max(60, e.props.bodyColumns || 100)
    const resto = Math.max(24, largura - L_ICONE - L_PR - L_SITUACAO - L_AUTOR - 5)
    const lTitulo = Math.max(14, Math.round(resto * 0.55))
    const lEtapa = Math.max(10, resto - lTitulo)

    const icone = (s: Sinal, chave: string) =>
      Svg ? (
        <Svg key={chave} source={ICONE[s].svg} alt={s} width={14} height={14} />
      ) : (
        <Text key={chave} color={ICONE[s].cor} bold>
          {ICONE[s].texto}
        </Text>
      )

    const celula = (chave: string, w: number, filho: RenderChildren) => (
      <Box key={chave} width={w} minWidth={w} flexShrink={0}>
        {filho}
      </Box>
    )

    const titulos = (
      <Box key="colunas" flexDirection="row" gap={1}>
        {celula('c-i', L_ICONE, <Text> </Text>)}
        {celula('c-pr', L_PR, <Text dimColor>PR</Text>)}
        {celula('c-s', L_SITUACAO, <Text dimColor>Situação</Text>)}
        {celula('c-t', lTitulo, <Text dimColor>Título</Text>)}
        {celula('c-a', L_AUTOR, <Text dimColor>Autor</Text>)}
        {celula('c-e', lEtapa, <Text dimColor>Etapa</Text>)}
      </Box>
    )

    return (
      <Box flexDirection="column" gap={0}>
        {cabecalho}
        {titulos}
        {linhas.map(({ pr, sinal, situacao }) => {
          const numero = `#${pr.numero}`
          const cor = ICONE[sinal].cor
          return (
            <Box key={`pr-${pr.numero}`} flexDirection="row" alignItems="center" gap={1}>
              {celula('i', L_ICONE, icone(sinal, 'icone'))}
              {celula(
                'n',
                L_PR,
                pr.url ? <Link href={pr.url} label={numero} /> : <Text bold>{numero}</Text>,
              )}
              {celula(
                's',
                L_SITUACAO,
                <Text color={cor} bold wrap="end">
                  {situacao}
                </Text>,
              )}
              {celula('t', lTitulo, <Text wrap="end">{pr.titulo}</Text>)}
              {celula(
                'a',
                L_AUTOR,
                <Text dimColor wrap="end">
                  {pr.autor}
                </Text>,
              )}
              {celula(
                'e',
                lEtapa,
                <Text dimColor wrap="end">
                  {pr.etapa}
                </Text>,
              )}
            </Box>
          )
        })}
      </Box>
    )
  })
}
