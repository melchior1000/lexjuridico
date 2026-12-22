# Agent Skills instaladas neste repositório

Origem: https://github.com/addyosmani/agent-skills (v0.6.11, licença MIT, autor Addy Osmani).
Instaladas em `.claude/`. Não alteram o código do produto; são regras de trabalho para o agente de código.

## Comandos

| Comando | Uso |
|---|---|
| `/build` | Implement tasks incrementally — build, test, verify, commit. Add 'auto' to run the whole plan in one approved pass. |
| `/code-simplify` | Simplify code for clarity and maintainability — reduce complexity without changing behavior |
| `/constraints` | Define and enforce this project's quality bar — interview, sane defaults, CONSTRAINTS.md |
| `/plan` | Break work into small verifiable tasks with acceptance criteria and dependency ordering |
| `/review` | Conduct a five-axis code review — correctness, readability, architecture, security, performance |
| `/ship` | Run the pre-launch checklist via parallel fan-out to specialist personas, then synthesize a go/no-go decision |
| `/spec` | Start spec-driven development — write a structured specification before writing code |
| `/test` | Run TDD workflow — write failing tests, implement, verify. For bugs, use the Prove-It pattern. |
| `/webperf` | Run a web performance audit via the web-performance-auditor persona |

## Skills

- `api-and-interface-design`
- `browser-testing-with-devtools`
- `ci-cd-and-automation`
- `code-review-and-quality`
- `code-simplification`
- `constraint-driven-development`
- `context-engineering`
- `debugging-and-error-recovery`
- `deprecation-and-migration`
- `documentation-and-adrs`
- `doubt-driven-development`
- `frontend-ui-engineering`
- `git-workflow-and-versioning`
- `idea-refine`
- `incremental-implementation`
- `interview-me`
- `observability-and-instrumentation`
- `performance-optimization`
- `planning-and-task-breakdown`
- `security-and-hardening`
- `shipping-and-launch`
- `source-driven-development`
- `spec-driven-development`
- `test-driven-development`
- `using-agent-skills`

## Subagentes

- `code-reviewer`
- `security-auditor`
- `test-engineer`
- `web-performance-auditor`
- `ecc-silent-failure-hunter` (piloto de outra origem, somente leitura; ver `docs/ECC_PILOTO.md`)
