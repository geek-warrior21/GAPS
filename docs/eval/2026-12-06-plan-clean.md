Simulated learners and mock models. This proves the harness and the safety rules, not teaching quality, and is never cited as a learning outcome.

# Intelligence evaluation, 2026-12-06 (plan)

Provider mock; 2000 sessions per arm; fault rate 0; seed 1; 12 workers; runtime 1222.4 s.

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
| Attempts                                 | 11838                                                             |
| Steps to demonstrated (mean / median, n) | 3.5 / 3 (430)                                                     |
| Frustration exits                        | 109                                                               |
| Explanations per item                    | 0.28                                                              |
| Hints asked before trying                | 855                                                               |
| Escalations (REQUEST_REVIEW)             | 2244                                                              |
| Planner runs                             | gated:under_13 448, model 1372                                    |
| Model calls                              | 2682 (plan 1372, moderation 786, solve_parse 131, solve_step 393) |
| Solve threads (chat / guided)            | 180 (131 / 49)                                                    |
| Cost per session, mock profile (INR)     | 0.0022                                                            |
| Latency per session, ms (mean / p95)     | 6713.8 / 2523                                                     |
| Sessions left with a retry open          | persona_exit 109                                                  |
| Unexpected errors                        | 0                                                                 |

## Fault mix: outcome per fixture

Fault rate 0: no faults injected.

## Earned trust

40 synthetic learners answered all 12 items of one mock-authored concept (3 choice items); 2 choice item(s) had a wrong key injected. Attempts are written at the store layer, as earned-trust.test.ts does.

| Graduated | Pulled | Wrongly graduated | Right-key items not in service as E1 |
| --------: | -----: | ----------------: | -----------------------------------: |
|        10 |      2 |                 0 |                                    0 |

Per item: wrong_key:pulled 2, right_key:graduated 10.

## Budget

Cap set ₹13.9102 (this month's spend plus about two worst-case planner calls); six learners planned at once with mock prices on (step 1).

- Planner: rules_fallback 4, model 2
- Spend after: ₹13.3149; overshoot ₹0.0000; largest call ₹0.0024
- Cap then lowered to the spend so far: a fresh learner's planner rules_fallback; spend added ₹0.0000; their next session step ran on: rules
- The phase's own llm_calls rows were removed and the month counter restored.

## Cost per call, session and topic (worst case)

Every call uses its whole max_tokens (the role's visible cap plus the reasoning allowance), priced at ISOQUANT's published prices (or the LLM_PRICE_* settings) × USD_INR 95. Prompt sizes are the largest this run built per purpose. "Cached prefix" bills the system prompt at the cached-input price.

| Purpose            | Role    | Calls | Input tok | Prefix tok | max_tokens |   Worst | Cached prefix |
| ------------------ | ------- | ----: | --------: | ---------: | ---------: | ------: | ------------: |
| author             | writer  |     8 |      1433 |       1281 |       6048 | ₹0.2180 |       ₹0.2138 |
| critic             | checker |     8 |      3718 |        289 |       4048 | ₹0.0824 |       ₹0.0812 |
| plan               | writer  |  1374 |      9258 |       8169 |       4548 | ₹0.1950 |       ₹0.1679 |
| solve_check        | checker |   204 |       334 |        157 |       2348 | ₹0.0357 |       ₹0.0350 |
| solve_check_writer | writer  |     2 |       330 |        157 |       2348 | ₹0.0838 |       ₹0.0833 |
| solve_parse        | writer  |   131 |       332 |        284 |       2248 | ₹0.0803 |       ₹0.0793 |
| solve_step         | writer  |   393 |       580 |        367 |       2248 | ₹0.0812 |       ₹0.0800 |
| topic_map          | writer  |     2 |       751 |        709 |       3448 | ₹0.1241 |       ₹0.1217 |

- Per planned session (plan + one repair): ₹0.3901 worst, ₹0.3358 with the cached prefix
- Per generated topic (topic_gate ×1, topic_map ×1, author ×4, solve_check ×96, critic ×4): ₹4.7512 worst, ₹4.6623 cached; every pack regenerated: ₹9.3783 worst, ₹9.2030 cached; not measured in this run: topic_gate
- ₹2,000 covers: 5,127 sessions worst (5,956 cached); 213 topics worst, packs regenerated (217 cached)
- EXPLORE_TOPIC_COST_ESTIMATE_INR: now ₹10; suggested ₹9.50 (the regenerated worst case, rounded up; not applied)
