module.exports=[78500,(e,t,r)=>{t.exports=e.x("node:async_hooks",()=>require("node:async_hooks"))},51932,e=>{"use strict";e.i(33811);var t=e.i(18899),r=e.i(19520),i=e.i(42832);async function c(e,c){let n=c.query.replace(/\s+/g," ").trim().slice(0,120);if(n.length<2)return[];let o=Math.max(1,Math.min(c.limit??10,25)),s=c.excludeCourseIds??[],a=!!(c.reviewedOnly||!(0,i.S)(c.env??(0,i.K)())),l=await e.execute(t.B`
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
          WHERE ct.course_id = c.id AND ${(0,r.g)("ct")}
        ))
        AND (${c.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id, cat.title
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
      ${s.length>0?t.B`AND id NOT IN (${t.B.join(s.map(e=>t.B`${e}`),t.B`, `)})`:t.B``}
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${o}
  `);return(Array.isArray(l)?l:l.rows??[]).map(e=>({courseId:e.id,title:e.title,description:e.description,icon:e.icon,categoryId:e.category_id}))}e.s(["f",0,c])},12673,15275,e=>{"use strict";var t=e.i(77376);function r(e){let r=t.f;for(let t of e.split(".")){if(null===r||"object"!=typeof r)return;r=r[t]}return"string"==typeof r?r:void 0}function i(e,t={}){if(void 0===r(e))throw Error(`en.json has no string at ${e}`);return{key:e,params:{...t}}}e.s(["g",0,i,"b",0,function(e){let t=r(e.key);if(void 0===t)throw Error(`en.json has no string at ${e.key}`);return t.replace(/\{(\w+)\}/g,(t,r)=>e.params[r]??t)}],15275),e.i(77766);var c=e.i(12151);e.i(33811);var n=e.i(75225),o=e.i(15684);async function s(e,t){let[r]=await t.select({birthYear:o.users.birthYear,birthMonth:o.users.birthMonth}).from(o.users).where((0,n.u)(o.users.id,e)).limit(1);return(0,c.w)({birthYear:r?.birthYear??null,birthMonth:r?.birthMonth??null})}let a=t.f.audience.adultLines,l=new Set(["celebrate.moment","summary.card","feedback.panel","nudge.toast"]),d=new Set(["line","headline","heading","note","message"]);function u(e){if(Array.isArray(e))return e.map(u);if(!e||"object"!=typeof e)return e;let t={};for(let[r,i]of Object.entries(e))t[r]=d.has(r)&&"string"==typeof i?function(e){let t=a[e];return void 0!==t?t:e.replace(/!+/g,".").replace(/\.\.+/g,".")}(i):u(i);return t}e.s(["c",0,s,"e",0,function(e){return i(`audience.restrictedTopicLine.${e}`)},"S",0,function(e,t){return"adult"!==t?e:function e(t){if(Array.isArray(t))return t.map(e);if(!t||"object"!=typeof t)return t;if("string"==typeof t.c&&l.has(t.c)){let e=t.props??{};return{...t,props:{...u(e),..."celebrate.moment"===t.c&&"intensity"in e?{intensity:"small"}:{}},...void 0!==t.content?{content:u(t.content)}:{}}}let r={};for(let[i,c]of Object.entries(t))r[i]=e(c);return r}(e)}],12673)}];

//# sourceMappingURL=%5Broot-of-the-server%5D__11y-ayufzn651._.js.map