module.exports=[19520,e=>{"use strict";new Set(e.i(88302).m.map(e=>e.id));let t={vi:6,vii:7,viii:8,ix:9,x:10,xi:11,xii:12},r="(?:class|grade|std|standard|cl)",i="(\\d{1,2}|vi{0,3}|ix|xi{0,2})(?:st|nd|rd|th)?",l=RegExp(`\\b${r}\\s*${i}\\b`),n=RegExp(`\\b${i}\\s+${r}\\b`),c=new Set(["i","want","to","learn","learning","about","teach","me","please","the","a","an","of","and","in","on","for","with","chapter","ch","ncert","cbse","topic","lesson","notes","maths","math","mathematics","science"]);function s(e){let r=e.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/['’]/g,"").replace(/[^a-z0-9]+/g," ").trim(),i=null,s=l.exec(r)??n.exec(r);if(s){let e=s[1],l=t[e]??Number(e);Number.isInteger(l)&&l>=1&&l<=12&&(i=l),r=`${r.slice(0,s.index)} ${r.slice(s.index+s[0].length)}`}return{text:r.split(" ").filter(e=>e.length>0&&!c.has(e)).join(" "),level:i}}e.i(33811);var a=e.i(18899);function o(e){let t=a.B.raw(e);return a.B`EXISTS (
    SELECT 1 FROM content_reviews r
    WHERE r.kind = 'catalog_topic' AND r.content_id = ${t}.slug
      AND r.content_hash = ${t}.content_hash AND r.status = 'approved'
  )`}async function u(e,t){var r;let i=s(t.text);if(i.text.length<3)return[];let l=i.text,n=Array.isArray(r=await e.execute(a.B`
    WITH names AS (
      SELECT ct.course_id, c.student_title AS title, c.icon, ct.level, 'catalog' AS source,
        n.name
      FROM catalog_topics ct
      JOIN courses c ON c.id = ct.course_id
      CROSS JOIN LATERAL (
        SELECT ct.title AS name
        UNION ALL SELECT jsonb_array_elements_text(ct.aliases)
      ) n
      WHERE ct.build_status = 'built' AND ct.in_plan AND ct.plan_status <> 'retired'
        AND c.status = 'ready'
        AND (${!t.reviewedOnly} OR ${o("ct")})
      UNION ALL
      SELECT c.id, c.student_title, c.icon, t.grade_band, 'learner', t.canonical_title
      FROM course_topics t
      JOIN courses c ON c.id = t.course_id
      WHERE ${!t.reviewedOnly} AND c.status = 'ready' AND c.kind = 'generated'
        AND t.created_from = 'student'
        AND (${t.tier} = 'adult' OR t.policy_tier <> 'adult')
    ),
    normalised AS (
      SELECT *, trim(regexp_replace(
        replace(replace(lower(name), '''', ''), '’', ''), '[^a-z0-9]+', ' ', 'g'
      )) AS norm
      FROM names
    )
    SELECT course_id, title, icon, level, source, name,
      greatest(
        similarity(${l}, norm),
        word_similarity(${l}, norm),
        CASE WHEN length(norm) >= 4 THEN word_similarity(norm, ${l}) ELSE 0 END
      ) AS score
    FROM normalised
    -- pg_trgm's operators (similarity ≥ 0.3, word similarity ≥ 0.6) pick the candidates.
    WHERE ${l} % norm OR ${l} <% norm OR (length(norm) >= 4 AND norm <% ${l})
  `))?r:r.rows??[],c=i.level??t.learnerLevel,u=new Map;for(let e of n){let t=/^\d+$/.test(e.level)?Number(e.level):null,r=Number(e.score);null!==c&&t===c&&(r+=.05),null!==i.level&&null!==t&&t!==i.level&&(r-=.15);let n="catalog"===e.source&&s(e.name).text===l,a=u.get(e.course_id);u.set(e.course_id,{courseId:e.course_id,title:e.title,icon:e.icon,source:e.source,level:t,score:Math.max(r,a?.score??-1/0),exactName:n||(a?.exactName??!1)})}let d=[...u.values()],m=d.filter(e=>e.exactName),h=(null!==i.level?m.find(e=>e.level===i.level):m.find(e=>null!==e.level&&e.level===t.learnerLevel)??(1===m.length?m[0]:void 0))?.courseId??null;return d.filter(e=>e.score>=.6||e.courseId===h).map(e=>({courseId:e.courseId,title:e.title,icon:e.icon,source:e.source,level:e.level,score:Number(e.score.toFixed(3)),exact:e.courseId===h})).sort((e,t)=>Number(t.exact)-Number(e.exact)||t.score-e.score||Number("learner"===e.source)-Number("learner"===t.source)||e.title.localeCompare(t.title)).slice(0,3)}e.s(["P",0,u,"g",0,o],19520)},20386,e=>{"use strict";e.i(77766);var t=e.i(12151),r=e.i(91085);e.i(33811);var i=e.i(15684),l=e.i(75225),n=e.i(81121);async function c(e,n,s=(0,r.m)()){let[a]=await n.select({birthYear:i.users.birthYear,birthMonth:i.users.birthMonth}).from(i.users).where((0,l.u)(i.users.id,e)).limit(1);return(0,t.G)({birthYear:a?.birthYear??null,birthMonth:a?.birthMonth??null},s)}function s(e,i=(0,r.m)()){return(0,r.Z)(e,t.k,i)}async function a(e,t,r){if("adult"===t)return!0;let[n]=await r.select({policyTier:i.courseTopics.policyTier}).from(i.courseTopics).where((0,l.u)(i.courseTopics.courseId,e)).limit(1);return n?.policyTier!=="adult"}function o(e,t,i=(0,r.m)()){return!!e.cohort?.catalogOnly||!("none"!==e.kind&&e.cohort?.under13TypedTopics)&&s(t,i)}async function u(e,t,c=(0,r.m)()){let s=await (0,n.a)(e,t),[a]=await t.select({birthYear:i.users.birthYear,birthMonth:i.users.birthMonth}).from(i.users).where((0,l.u)(i.users.id,e)).limit(1);return o(s,{birthYear:a?.birthYear??null,birthMonth:a?.birthMonth??null},c)}e.s(["D",0,o,"C",0,a,"K",0,c,"Q",0,s,"t",0,u])}];

//# sourceMappingURL=apps_web_server_0dhmffl4jb0p_._.js.map