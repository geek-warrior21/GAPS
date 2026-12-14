module.exports=[78500,(t,e,r)=>{e.exports=t.x("node:async_hooks",()=>require("node:async_hooks"))},51932,t=>{"use strict";t.i(33811);var e=t.i(17900),r=t.i(19520);async function i(t,i){let n=i.query.replace(/\s+/g," ").trim().slice(0,120);if(n.length<2)return[];let c=Math.max(1,Math.min(i.limit??10,25)),o=i.excludeCourseIds??[],s=await t.execute(e.B`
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
        AND (${!i.reviewedOnly} OR c.kind = 'curated' OR EXISTS (
          SELECT 1 FROM catalog_topics ct
          WHERE ct.course_id = c.id AND ${(0,r.g)("ct")}
        ))
        AND (${i.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id
    )
    SELECT
      id,
      title,
      description,
      icon,
      category_id,
      ts_rank(doc, nullif(replace(plainto_tsquery('english', ${n})::text, '&', '|'), '')::tsquery) AS rank,
      word_similarity(lower(${n}), words) AS sim
    FROM docs
    WHERE (doc @@ nullif(replace(plainto_tsquery('english', ${n})::text, '&', '|'), '')::tsquery
        OR word_similarity(lower(${n}), words) >= ${.45})
      ${o.length>0?e.B`AND id NOT IN (${e.B.join(o.map(t=>e.B`${t}`),e.B`, `)})`:e.B``}
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${c}
  `);return(Array.isArray(s)?s:s.rows??[]).map(t=>({courseId:t.id,title:t.title,description:t.description,icon:t.icon,categoryId:t.category_id}))}t.s(["f",0,i])},12673,15275,t=>{"use strict";var e=t.i(77376);function r(t){let r=e.f;for(let e of t.split(".")){if(null===r||"object"!=typeof r)return;r=r[e]}return"string"==typeof r?r:void 0}function i(t,e={}){if(void 0===r(t))throw Error(`en.json has no string at ${t}`);return{key:t,params:{...e}}}t.s(["g",0,i,"b",0,function(t){let e=r(t.key);if(void 0===e)throw Error(`en.json has no string at ${t.key}`);return e.replace(/\{(\w+)\}/g,(e,r)=>t.params[r]??e)}],15275),t.i(77766);var n=t.i(12151);t.i(33811);var c=t.i(76116),o=t.i(15684);async function s(t,e){let[r]=await e.select({birthYear:o.users.birthYear,birthMonth:o.users.birthMonth}).from(o.users).where((0,c.u)(o.users.id,t)).limit(1);return(0,n.w)({birthYear:r?.birthYear??null,birthMonth:r?.birthMonth??null})}let a=e.f.audience.adultLines,l=new Set(["celebrate.moment","summary.card","feedback.panel","nudge.toast"]),u=new Set(["line","headline","heading","note","message"]);function d(t){if(Array.isArray(t))return t.map(d);if(!t||"object"!=typeof t)return t;let e={};for(let[r,i]of Object.entries(t))e[r]=u.has(r)&&"string"==typeof i?function(t){let e=a[t];return void 0!==e?e:t.replace(/!+/g,".").replace(/\.\.+/g,".")}(i):d(i);return e}t.s(["c",0,s,"e",0,function(t){return i(`audience.restrictedTopicLine.${t}`)},"S",0,function(t,e){return"adult"!==e?t:function t(e){if(Array.isArray(e))return e.map(t);if(!e||"object"!=typeof e)return e;if("string"==typeof e.c&&l.has(e.c)){let t=e.props??{};return{...e,props:{...d(t),..."celebrate.moment"===e.c&&"intensity"in t?{intensity:"small"}:{}},...void 0!==e.content?{content:d(e.content)}:{}}}let r={};for(let[i,n]of Object.entries(e))r[i]=t(n);return r}(t)}],12673)}];

//# sourceMappingURL=%5Broot-of-the-server%5D__11y-ayufzn651._.js.map