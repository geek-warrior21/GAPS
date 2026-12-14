module.exports=[81121,e=>{"use strict";e.i(33811);var t=e.i(15684),o=e.i(76116),r=e.i(70262);let i={kind:"none",membershipId:null,source:null,cohort:null};async function s(e,c=(0,r.$)()){var l;let[n]=await c.select({role:t.users.role,cachedCohortId:t.users.cohortId,membershipId:t.classMemberships.id,membershipCohortId:t.classMemberships.cohortId,source:t.classMemberships.source}).from(t.users).leftJoin(t.classMemberships,(0,o.b)((0,o.u)(t.classMemberships.studentId,t.users.id),(0,o.M)(t.classMemberships.endedAt))).where((0,o.u)(t.users.id,e)).limit(1);if(!n||"student"!==n.role)return i;let d=n.membershipCohortId??n.cachedCohortId;if(!d)return i;let[a]=await c.select({id:t.cohorts.id,name:t.cohorts.name,grade:t.cohorts.grade,schoolName:t.organizations.name,aiEnabled:t.cohorts.aiEnabled,solveEnabled:t.cohorts.solveEnabled,intelMode:t.cohorts.intelMode,exploreEnabled:t.cohorts.exploreEnabled,exploreRequestsEnabled:t.cohorts.exploreRequestsEnabled,allowBetaComponents:t.cohorts.allowBetaComponents,catalogOnly:t.cohorts.catalogOnly,under13TypedTopics:t.cohorts.under13TypedTopics}).from(t.cohorts).innerJoin(t.organizations,(0,o.u)(t.organizations.id,t.cohorts.orgId)).where((0,o.u)(t.cohorts.id,d)).limit(1);if(!a)return i;let u=n.source??null;return{kind:null===u||"provisioned"===u?"provisioned":"self_join",membershipId:n.membershipId??null,source:u??"provisioned",cohort:{...a,intelMode:"shadow"===(l=a.intelMode)||"on"===l?l:"off"}}}let c={off:0,shadow:1,on:2};e.s(["a",0,s,"f",0,function(e,t){return c[e]<=c[t]?e:t}])},51932,e=>{"use strict";e.i(33811);var t=e.i(17900),o=e.i(19520);async function r(e,r){let i=r.query.replace(/\s+/g," ").trim().slice(0,120);if(i.length<2)return[];let s=Math.max(1,Math.min(r.limit??10,25)),c=r.excludeCourseIds??[],l=await e.execute(t.B`
    WITH docs AS (
      SELECT
        c.id,
        c.student_title AS title,
        c.description,
        c.icon,
        c.category_id,
        to_tsvector(
          'english',
          c.title || ' ' || c.student_title || ' ' || c.description || ' ' ||
            coalesce(string_agg(k.title || ' ' || k.student_title, ' '), '')
        ) AS doc,
        lower(
          c.title || ' ' || c.student_title || ' ' || coalesce(string_agg(k.title, ' '), '')
        ) AS words
      FROM courses c
      LEFT JOIN course_topics t ON t.course_id = c.id
      LEFT JOIN chapters ch ON ch.course_id = c.id
      LEFT JOIN concepts k ON k.chapter_id = ch.id
      WHERE c.status = 'ready'
        AND (c.kind = 'curated' OR t.created_from = 'catalog')
        AND (${!r.reviewedOnly} OR c.kind = 'curated' OR EXISTS (
          SELECT 1 FROM catalog_topics ct
          WHERE ct.course_id = c.id AND ${(0,o.g)("ct")}
        ))
        AND (${r.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id
    )
    SELECT
      id,
      title,
      description,
      icon,
      category_id,
      ts_rank(doc, nullif(replace(plainto_tsquery('english', ${i})::text, '&', '|'), '')::tsquery) AS rank,
      word_similarity(lower(${i}), words) AS sim
    FROM docs
    WHERE (doc @@ nullif(replace(plainto_tsquery('english', ${i})::text, '&', '|'), '')::tsquery
        OR word_similarity(lower(${i}), words) >= ${.45})
      ${c.length>0?t.B`AND id NOT IN (${t.B.join(c.map(e=>t.B`${e}`),t.B`, `)})`:t.B``}
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${s}
  `);return(Array.isArray(l)?l:l.rows??[]).map(e=>({courseId:e.id,title:e.title,description:e.description,icon:e.icon,categoryId:e.category_id}))}e.s(["f",0,r])}];

//# sourceMappingURL=apps_web_server_1rpak1r24im3f._.js.map