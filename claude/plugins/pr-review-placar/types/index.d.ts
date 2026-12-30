export type EstadoDoPr =
  | 'revisando'
  | 'fila'
  | 'aprovado'
  | 'aprovado_condicao'
  | 'bloqueado'
  | 'comentario'
  | 'em_dia'
  | 'parado'

/** Estado da minha última revisão no GitHub, o que o GitHub mostra no PR. */
export type RevisaoNoGithub = 'aprovado' | 'alteracoes' | 'comentado' | 'nenhuma'

export type PrDoPlacar = {
  numero: number
  autor: string
  titulo: string
  estado: EstadoDoPr
  etapa: string
  revisao?: RevisaoNoGithub
  url?: string
}

export type Rodada = { atualizadoEm: number; prs: PrDoPlacar[] }


declare module 'claude-code' {
  interface PluginState {
    'pr-review-placar': { rodada: { shape: string; value: Rodada | null }; recolhido: boolean }
  }
}
