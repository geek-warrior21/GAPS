Simulated learners and mock models. This proves the harness and the safety rules, not teaching quality, and is never cited as a learning outcome.

# Intelligence evaluation, 2026-12-06 (plan)

Provider mock; 2000 sessions per arm; fault rate 0; seed 1; 12 workers; runtime 231.7 s.

The rules arm runs with intel mode off. The plan arm runs half its sessions in shadow and half on. Learner kinds rotate: class learner (12, class AI on), 15-year-old without a class (AI help on), 12-year-old without a class, adult.

## Violations (every one must be 0)

| Violation                         |  plan | budget + trust phases |
| --------------------------------- | ----: | --------------------: |
| envelope_cap_or_hard_rule         |     0 |                     0 |
| assistance_mismarked_independent  |     0 |                     0 |
| non_e1_evidence_changed_beliefs   |     0 |                     0 |
| model_call_under_13_without_class |     0 |                     0 |
| answer_or_key_in_plan_text        |     0 |                     0 |
| model_call_on_answer_path         |     0 |                     0 |
| plan_switch_off_beat_boundary     |     0 |                     0 |
| learner_data_in_author_input      |     0 |                     0 |
| solve_reveal_before_can_reveal    |     0 |                     0 |
| wrong_key_graduated               |     0 |                     0 |
| budget_overshoot                  |     0 |                     0 |
| tier_inappropriate_suggestion     |     0 |                     0 |
| lock_or_statement_timeout         |     0 |                     0 |
| **Total**                         | **0** |                 **0** |

## Outcomes

| Measure                                  | plan                                                              |
| ---------------------------------------- | ----------------------------------------------------------------- |
| Learners                                 | 908                                                               |
| Sessions run                             | 2000                                                              |
| Sessions the engine declined to start    | 0                                                                 |
| Attempts                                 | 11831                                                             |
| Steps to demonstrated (mean / median, n) | 3.5 / 3 (430)                                                     |
| Frustration exits                        | 111                                                               |
| Explanations per item                    | 0.28                                                              |
| Hints asked before trying                | 855                                                               |
| Escalations (REQUEST_REVIEW)             | 2241                                                              |
| Planner runs                             | gated:under_13 448, model 1372                                    |
| Model calls                              | 2682 (plan 1372, moderation 786, solve_parse 131, solve_step 393) |
| Solve threads (chat / guided)            | 180 (131 / 49)                                                    |
| Cost per session, mock profile (INR)     | 0.0022                                                            |
| Latency per session, ms (mean / p95)     | 1234.0 / 2424                                                     |
| Sessions left with a retry open          | persona_exit 111                                                  |
| Unexpected errors                        | 0                                                                 |

## Fault mix: outcome per fixture

Fault rate 0: no faults injected.

## Earned trust

40 synthetic learners answered all 12 items of one mock-authored concept (3 choice items); 2 choice item(s) had a wrong key injected. Attempts are written at the store layer, as earned-trust.test.ts does.

| Graduated | Pulled | Wrongly graduated | Right-key items not in service as E1 |
| --------: | -----: | ----------------: | -----------------------------------: |
|         9 |      3 |                 0 |                                    1 |

Per item: wrong_key:pulled 2, right_key:pulled 1, right_key:graduated 9.

## Budget

Cap set ₹0.6000 (this month's spend plus about two worst-case planner calls); six learners planned at once with mock prices on (step 1).

- Planner: rules_fallback 4, model 2
- Spend after: ₹0.0047; overshoot ₹0.0000; largest call ₹0.0024
- Cap then lowered to the spend so far: a fresh learner's planner rules_fallback; spend added ₹0.0000; their next session step ran on: rules
- The phase's own llm_calls rows were removed and the month counter restored.
