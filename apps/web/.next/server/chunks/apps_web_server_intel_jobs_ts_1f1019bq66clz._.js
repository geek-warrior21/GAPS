module.exports=[8546,49831,e=>{"use strict";e.i(33811);var t=e.i(76116),a=e.i(15684),n=e.i(17900),i=e.i(79492);e.i(66680);var r=e.i(71204),s=e.i(41747);function d(e){return`${e}_${(0,r.v)(Date.now(),s.C)}`}async function o(e,n){let i=d("job"),r=await e.insert(a.jobs).values({id:i,kind:n.kind,dedupeKey:n.dedupeKey??null,payload:n.payload,runAfter:n.runAfter??new Date,status:"pending",attempts:0}).onConflictDoNothing().returning({id:a.jobs.id});if(r[0])return{id:r[0].id,enqueued:!0};if(n.dedupeKey){let[i]=await e.select({id:a.jobs.id}).from(a.jobs).where((0,t.b)((0,t.u)(a.jobs.dedupeKey,n.dedupeKey),(0,t.y)(a.jobs.status,["pending","running"]))).limit(1);if(i)return{id:i.id,enqueued:!1}}return{id:i,enqueued:!1}}async function u(e,t=new Date,a){let i=t.toISOString(),r=a&&a.length>0?n.B`AND "kind" IN (${n.B.join(a.map(e=>n.B`${e}`),n.B`, `)})`:n.B``,s=await e.execute(n.B`
    UPDATE "jobs"
    SET
      "status" = 'running',
      "locked_at" = ${i}::timestamptz,
      "attempts" = "attempts" + 1
    WHERE "id" = (
      SELECT "id"
      FROM "jobs"
      WHERE "status" = 'pending'
        AND "run_after" <= ${i}::timestamptz
        ${r}
      ORDER BY "run_after" ASC, "created_at" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING
      "id",
      "kind",
      "dedupe_key" AS "dedupeKey",
      "payload",
      "run_after" AS "runAfter",
      "locked_at" AS "lockedAt",
      "attempts",
      "last_error" AS "lastError",
      "status",
      "created_at" AS "createdAt",
      "completed_at" AS "completedAt"
  `);return(Array.isArray(s)?s:s.rows??[])[0]??null}e.s(["f",0,d],49831);let l={async plan_ahead({db:t,job:a}){let{handlePlannerJob:n}=await e.A(7427);await n(t,a)},async plan_refresh({db:t,job:a}){let{handlePlannerJob:n}=await e.A(7427);await n(t,a)},async author_topic({db:t,job:a}){let{handleAuthorTopicJob:n}=await e.A(72023);await n(t,a)},async author_concept({db:t,job:a}){let{handleAuthorConceptJob:n}=await e.A(72023);await n(t,a)},async regrade({db:t,job:a}){let{handleRegradeJob:n}=await e.A(1879);await n(t,a)},async priors_rollup({job:e}){i.f.info("intel.job.stub_executed",{jobId:e.id,kind:"priors_rollup"})},async trust_eval({db:t,job:a}){let{handleTrustEvalJob:n}=await e.A(52732);await n(t,a)},async trust_recheck({db:t,job:a}){let{handleTrustRecheckJob:n}=await e.A(52732);await n(t,a)},async trust_nightly({db:t}){let{handleTrustNightlyJob:a}=await e.A(52732);await a(t)},async topic_regate({db:t}){let{handleTopicRegateJob:a}=await e.A(978);await a(t)},async account_erasure({db:t}){let{eraseDueAccounts:a}=await e.A(1896);await a(t)}};async function c(e,n={},r=new Date,s){let d=await u(e,r,s);if(!d)return{processed:!1};let o=d.kind,p=n[o]??l[o];try{if(!p)throw Error(`Unknown intel job kind: ${d.kind}`);return await p({db:e,job:d}),await e.update(a.jobs).set({status:"done",completedAt:new Date,lockedAt:null,lastError:null}).where((0,t.u)(a.jobs.id,d.id)),{processed:!0,jobId:d.id,kind:o}}catch(u){let n=u instanceof Error?u.message:String(u),r=d.attempts>=3,s=new Date(Date.now()+Math.min(6e4,2e3*d.attempts));return await e.update(a.jobs).set({status:r?"failed":"pending",runAfter:s,lockedAt:null,lastError:n.slice(0,500)}).where((0,t.u)(a.jobs.id,d.id)),i.f.error("intel.job.failed",{jobId:d.id,kind:d.kind,attempts:d.attempts,terminal:r,error:n}),{processed:!0,jobId:d.id,kind:o}}}function p(e){let t=e??Number.parseInt(process.env.INTEL_WORKER_CONCURRENCY??"2",10);return!Number.isFinite(t)||t<1?1:Math.min(16,Math.trunc(t))}async function w(e,t){let a=p(t?.concurrency),n=t?.maxJobs??100,i=[],r={},s=0,d=async()=>{for(;s<n&&!(t?.deadline&&Date.now()>=t.deadline.getTime());){let a=t?.now?t.now():new Date,n=await c(e,t?.handlers,a,t?.kinds);if(!n.processed)break;s+=1,n.jobId&&i.push(n.jobId),n.kind&&(r[n.kind]=(r[n.kind]??0)+1)}};return await Promise.all(Array.from({length:a},()=>d())),{processedCount:s,claimedIds:i,byKind:r}}async function A(e,r=new Date,s=9e5){let d=new Date(r.getTime()-s),o=await e.update(a.jobs).set({status:n.B`CASE WHEN ${a.jobs.attempts} >= ${3} THEN 'failed' ELSE 'pending' END`,lockedAt:null,lastError:"stale: the process stopped while running"}).where((0,t.b)((0,t.u)(a.jobs.status,"running"),(0,t.S)(a.jobs.lockedAt,d))).returning({id:a.jobs.id});return o.length>0&&i.f.warn("intel.job.stale_requeued",{count:o.length}),o.length}e.s(["G",0,o,"n",0,p,"Q",0,A,"B",0,w],8546)}];

//# sourceMappingURL=apps_web_server_intel_jobs_ts_1f1019bq66clz._.js.map