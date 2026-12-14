module.exports=[48023,a=>{"use strict";a.i(26770);var b=a.i(55984),c=a.i(46788);async function d(a,c){await a.execute((0,b.learnerLockStatement)(c))}async function e(a,b){await d(a,b);let e=await a.execute(c.B`
    INSERT INTO student_state (student_id, state_version)
    VALUES (${b}, 1)
    ON CONFLICT (student_id) DO UPDATE SET state_version = student_state.state_version + 1
    RETURNING state_version
  `),f=e[0]?.state_version;if("number"!=typeof f)throw Error("Failed to increment student_state.state_version");return f}async function f(a,b,c){return a.transaction(async a=>(await d(a,b),c(a)))}a.s(["k",0,e,"X",0,f])}];

//# sourceMappingURL=apps_web_server_session_learner-lock_ts_05336zga7du_k._.js.map