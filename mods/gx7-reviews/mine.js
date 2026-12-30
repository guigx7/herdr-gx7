// The person's own pull requests: what is wrong with each, whether it can be
// merged, and what to ask of the session that fixes it.

export const STATES = { changes: "Changes requested", waiting: "Awaiting review", approved: "Approved", draft: "Draft" };

// What keeps it from moving on, in the words the session gets.
export function problems(pr) {
  const list = [];
  if (pr.state === "changes") list.push(["changes", "a revisão pediu mudanças"]);
  if (pr.conflict) list.push(["conflict", `há conflito com a \`${pr.base}\``]);
  if (pr.checks === "bad") list.push(["ci", "a CI falhou"]);
  if (pr.state === "approved" && pr.gate === "BEHIND") list.push(["behind", `a branch está atrás da \`${pr.base}\`, e o repositório exige que esteja em dia`]);
  if (pr.state === "approved" && pr.gate === "BLOCKED" && pr.threads) list.push(["threads", "há comentários abertos travando o merge"]);
  return list;
}

// A failing check that isn't required leaves the merge open (UNSTABLE).
export function canMerge(pr) {
  if (!pr.may || pr.draft || pr.state !== "approved" || pr.conflict || pr.unsure) return false;
  if (["CLEAN", "UNSTABLE", "HAS_HOOKS"].includes(pr.gate)) return true;
  return pr.gate === "BLOCKED" && pr.checks !== "bad" && pr.checks !== "wait" && !pr.threads;
}

export function fixTask(pr) {
  const list = problems(pr).map(([, text]) => text);
  if (pr.threads && !list.some((text) => text.includes("comentários"))) list.push(`há ${pr.threads} ${pr.threads === 1 ? "conversa aberta" : "conversas abertas"}`);
  const who = pr.reviewers.length ? pr.reviewers.join(", ") : "quem já revisou";
  return `Corrija o meu PR #${pr.number} (${pr.url}), da branch \`${pr.head}\` para a \`${pr.base}\`.

Problemas vistos agora: ${list.join("; ")}.

Faça nesta ordem, até o fim:
1. Levante tudo: revisões, comentários gerais, conversas em linha ainda abertas, conflitos com a base e o log dos checks que falharam. Os problemas acima podem ter mudado, então confira o estado atual.
2. Monte um plano de correção, com a causa e a solução de cada ponto, e me mostre antes de mexer no código. Depois siga sem esperar, a não ser que haja uma decisão que só eu possa tomar.
3. Trabalhe na branch do PR, numa worktree separada se a minha cópia estiver em outra branch ou tiver alterações, e siga as regras do projeto (CLAUDE.md), inclusive sobre como resolver conflitos com a base. Não use force push.
4. Corrija cada ponto. Se um comentário não proceder, não mude o código por causa dele: responda explicando o motivo, com evidência.
5. Rode os testes e as verificações do projeto, faça o commit e o push, e acompanhe a CI até passar.
6. Responda a cada conversa dizendo o que foi feito e em qual commit, e marque como resolvida. Deixe aberta a que ainda depender de resposta de quem revisou.
7. Comente no PR um resumo do que foi corrigido e de como foi verificado.
8. Peça a revisão de novo a: ${who}.

Não faça o merge. No final, me diga o que mudou e o que ficou pendente.`;
}
