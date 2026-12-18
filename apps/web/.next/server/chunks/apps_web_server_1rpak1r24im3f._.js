module.exports=[81121,e=>{"use strict";e.i(33811);var t=e.i(15684),o=e.i(75225),i=e.i(70262);let s={kind:"none",membershipId:null,source:null,cohort:null};async function r(e,c=(0,i.$)()){var l;let[a]=await c.select({role:t.users.role,cachedCohortId:t.users.cohortId,membershipId:t.classMemberships.id,membershipCohortId:t.classMemberships.cohortId,source:t.classMemberships.source}).from(t.users).leftJoin(t.classMemberships,(0,o.b)((0,o.u)(t.classMemberships.studentId,t.users.id),(0,o.M)(t.classMemberships.endedAt))).where((0,o.u)(t.users.id,e)).limit(1);if(!a||"student"!==a.role)return s;let d=a.membershipCohortId??a.cachedCohortId;if(!d)return s;let[n]=await c.select({id:t.cohorts.id,name:t.cohorts.name,grade:t.cohorts.grade,schoolName:t.organizations.name,aiEnabled:t.cohorts.aiEnabled,solveEnabled:t.cohorts.solveEnabled,intelMode:t.cohorts.intelMode,exploreEnabled:t.cohorts.exploreEnabled,exploreRequestsEnabled:t.cohorts.exploreRequestsEnabled,allowBetaComponents:t.cohorts.allowBetaComponents,catalogOnly:t.cohorts.catalogOnly,under13TypedTopics:t.cohorts.under13TypedTopics}).from(t.cohorts).innerJoin(t.organizations,(0,o.u)(t.organizations.id,t.cohorts.orgId)).where((0,o.u)(t.cohorts.id,d)).limit(1);if(!n)return s;let u=a.source??null;return{kind:null===u||"provisioned"===u?"provisioned":"self_join",membershipId:a.membershipId??null,source:u??"provisioned",cohort:{...n,intelMode:"shadow"===(l=n.intelMode)||"on"===l?l:"off"}}}let c={off:0,shadow:1,on:2};e.s(["a",0,r,"f",0,function(e,t){return c[e]<=c[t]?e:t}])},51932,e=>{"use strict";e.i(33811);var t=e.i(18899),o=e.i(19520),i=e.i(42832);async function s(e,s){let r=s.query.replace(/\s+/g," ").trim().slice(0,120);if(r.length<2)return[];let c=Math.max(1,Math.min(s.limit??10,25)),l=s.excludeCourseIds??[],a=!!(s.reviewedOnly||!(0,i.S)(s.env??(0,i.K)())),d=await e.execute(t.B`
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
            coalesce(cat.title, '') || ' ' ||
            coalesce((
              SELECT string_agg('class ' || g::text, ' ')
              FROM generate_series(coalesce(c.grade_min, 0), coalesce(c.grade_max, -1)) AS g
              WHERE g >= 6 AND g <= 12
            ), '') || ' ' ||
            coalesce(string_agg(k.title || ' ' || k.student_title, ' '), '')
        ) AS doc,
        lower(
          c.title || ' ' || c.student_title || ' ' || coalesce(cat.title, '') || ' ' ||
            coalesce(string_agg(k.title, ' '), '')
        ) AS words
      FROM courses c
      LEFT JOIN categories cat ON cat.id = c.category_id
      LEFT JOIN course_topics t ON t.course_id = c.id
      LEFT JOIN chapters ch ON ch.course_id = c.id
      LEFT JOIN concepts k ON k.chapter_id = ch.id
      WHERE c.status = 'ready'
        AND EXISTS (
          SELECT 1 FROM chapters ch2
          JOIN concepts k2 ON k2.chapter_id = ch2.id
          WHERE ch2.course_id = c.id
        )
        AND (c.kind = 'curated' OR t.created_from = 'catalog')
        AND (${!a} OR c.kind = 'curated' OR EXISTS (
          SELECT 1 FROM catalog_topics ct
          WHERE ct.course_id = c.id AND ${(0,o.g)("ct")}
        ))
        AND (${s.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id, cat.title
    )
    SELECT
      id,
      title,
      description,
      icon,
      category_id,
      ts_rank(doc, nullif(replace(plainto_tsquery('english', ${r})::text, '&', '|'), '')::tsquery) AS rank,
      word_similarity(lower(${r}), words) AS sim
    FROM docs
    WHERE (doc @@ nullif(replace(plainto_tsquery('english', ${r})::text, '&', '|'), '')::tsquery
        OR word_similarity(lower(${r}), words) >= ${.45})
      ${l.length>0?t.B`AND id NOT IN (${t.B.join(l.map(e=>t.B`${e}`),t.B`, `)})`:t.B``}
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${c}
  `);return(Array.isArray(d)?d:d.rows??[]).map(e=>({courseId:e.id,title:e.title,description:e.description,icon:e.icon,categoryId:e.category_id}))}e.s(["f",0,s])}];

//# sourceMappingURL=apps_web_server_1rpak1r24im3f._.js.map