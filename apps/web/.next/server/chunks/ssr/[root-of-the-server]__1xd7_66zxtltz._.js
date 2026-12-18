module.exports=[78500,(a,b,c)=>{b.exports=a.x("node:async_hooks",()=>require("node:async_hooks"))},48023,a=>{"use strict";a.i(26770);var b=a.i(55984),c=a.i(51674);async function d(a,c){await a.execute((0,b.learnerLockStatement)(c))}async function e(a,b){await d(a,b);let e=await a.execute(c.B`
    INSERT INTO student_state (student_id, state_version)
    VALUES (${b}, 1)
    ON CONFLICT (student_id) DO UPDATE SET state_version = student_state.state_version + 1
    RETURNING state_version
  `),f=e[0]?.state_version;if("number"!=typeof f)throw Error("Failed to increment student_state.state_version");return f}async function f(a,b,c){return a.transaction(async a=>(await d(a,b),c(a)))}a.s(["k",0,e,"X",0,f])},52645,a=>{a.v(a=>Promise.resolve().then(()=>a(94208)))},42712,a=>{a.v(b=>Promise.all(["server/chunks/ssr/packages_db_src_index_ts_0qhpbcnwq57d1._.js"].map(b=>a.l(b))).then(()=>b(2386)))}];

//# sourceMappingURL=%5Broot-of-the-server%5D__1xd7_66zxtltz._.js.map