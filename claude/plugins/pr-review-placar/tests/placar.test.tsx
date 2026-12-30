import { expect, test } from 'claude-code/testing'

const FAIXA = {
  plugin: 'pr-review-placar',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const TOOL = 'mcp__pr-review-placar__placar'

test('a faixa mostra os PRs com ícone e etapa, e some sem rodada', async ($, on) => {
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: 1 }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const vazio = await $.ui.mount({ ...FAIXA, surface: 'desktop' })
  expect(await vazio.find({ type: 'Text', text: /PRs da rodada/ })).toBeUndefined()
  await vazio.unmount()

  await $.tool.call({
    tool: TOOL,
    prs: [
      { numero: 942, autor: 'ana', titulo: 'novo layout da tela', estado: 'bloqueado', etapa: 'alterações necessárias' },
      { numero: 943, autor: 'bruno', titulo: 'filtros na lista', estado: 'revisando', etapa: 'segunda leitura' },
      { numero: 941, autor: 'bruno', titulo: 'envio de avisos', estado: 'aprovado', etapa: 'aprovado' },
      { numero: 940, autor: 'carla', titulo: 'ganchos', estado: 'em_dia', revisao: 'alteracoes', etapa: 'sem commit novo' },
      { numero: 939, autor: 'carla', titulo: 'roteiro', estado: 'em_dia', revisao: 'aprovado', etapa: 'sem commit novo' },
      { numero: 1, autor: 'x', titulo: 'x', estado: 'inventado', etapa: 'x' },
    ],
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...FAIXA, surface })
    expect((await ui.find({ type: 'Text', text: /aprovados/ }))?.text).toBe(
      '2 aprovados  ·  2 com alterações  ·  1 em revisão',
    )
    if (surface === 'terminal') expect(await ui.find({ type: 'Text', text: /^✕$/ })).toBeDefined()
    else expect(await ui.find({ type: 'Svg' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Situação$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Revisando$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /segunda leitura/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /inventado/ })).toBeUndefined()
    await ui.press({ key: 'alternar' })
    expect(await ui.find({ type: 'Text', text: /segunda leitura/ })).toBeUndefined()
    await ui.press({ key: 'alternar' })
    await ui.unmount()
  }

  await $.tool.call({ tool: TOOL, limpar: true })
  const limpo = await $.ui.mount({ ...FAIXA, surface: 'desktop' })
  expect(await limpo.find({ type: 'Text', text: /PRs da rodada/ })).toBeUndefined()
  await limpo.unmount()
})
