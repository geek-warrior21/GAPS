module.exports=[19520,e=>{"use strict";var t=e.i(51594);e.i(33811);var r=e.i(18899);function l(e){let t=r.B.raw(e);return r.B`EXISTS (
    SELECT 1 FROM content_reviews r
    WHERE r.kind = 'catalog_topic' AND r.content_id = ${t}.slug
      AND r.content_hash = ${t}.content_hash AND r.status = 'approved'
  )`}async function i(e,i){var n;let s=(0,t.k)(i.text);if(s.text.length<3)return[];let c=s.text,o=Array.isArray(n=await e.execute(r.B`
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
        AND (${!i.reviewedOnly} OR ${l("ct")})
      UNION ALL
      SELECT c.id, c.student_title, c.icon, t.grade_band, 'learner', t.canonical_title
      FROM course_topics t
      JOIN courses c ON c.id = t.course_id
      WHERE ${!i.reviewedOnly} AND c.status = 'ready' AND c.kind = 'generated'
        AND t.created_from = 'student'
        AND (${i.tier} = 'adult' OR t.policy_tier <> 'adult')
    ),
    normalised AS (
      SELECT *, trim(regexp_replace(
        replace(replace(lower(name), '''', ''), '’', ''), '[^a-z0-9]+', ' ', 'g'
      )) AS norm
      FROM names
    )
    SELECT course_id, title, icon, level, source, name,
      greatest(
        similarity(${c}, norm),
        word_similarity(${c}, norm),
        CASE WHEN length(norm) >= 4 THEN word_similarity(norm, ${c}) ELSE 0 END
      ) AS score
    FROM normalised
    -- pg_trgm's operators (similarity ≥ 0.3, word similarity ≥ 0.6) pick the candidates.
    WHERE ${c} % norm OR ${c} <% norm OR (length(norm) >= 4 AND norm <% ${c})
  `))?n:n.rows??[],a=s.level??i.learnerLevel,u=new Map;for(let e of o){let r=/^\d+$/.test(e.level)?Number(e.level):null,l=Number(e.score);null!==a&&r===a&&(l+=.05),null!==s.level&&null!==r&&r!==s.level&&(l-=.15);let i="catalog"===e.source&&(0,t.k)(e.name).text===c,n=u.get(e.course_id);u.set(e.course_id,{courseId:e.course_id,title:e.title,icon:e.icon,source:e.source,level:r,score:Math.max(l,n?.score??-1/0),exactName:i||(n?.exactName??!1)})}let h=[...u.values()],d=h.filter(e=>e.exactName),m=(null!==s.level?d.find(e=>e.level===s.level):d.find(e=>null!==e.level&&e.level===i.learnerLevel)??(1===d.length?d[0]:void 0))?.courseId??null;return h.filter(e=>e.score>=.6||e.courseId===m).map(e=>({courseId:e.courseId,title:e.title,icon:e.icon,source:e.source,level:e.level,score:Number(e.score.toFixed(3)),exact:e.courseId===m})).sort((e,t)=>Number(t.exact)-Number(e.exact)||t.score-e.score||Number("learner"===e.source)-Number("learner"===t.source)||e.title.localeCompare(t.title)).slice(0,3)}e.s(["P",0,i,"g",0,l])},20386,e=>{"use strict";e.i(77766);var t=e.i(12151),r=e.i(91085);e.i(33811);var l=e.i(15684),i=e.i(75225),n=e.i(81121);async function s(e,n,c=(0,r.m)()){let[o]=await n.select({birthYear:l.users.birthYear,birthMonth:l.users.birthMonth}).from(l.users).where((0,i.u)(l.users.id,e)).limit(1);return(0,t.G)({birthYear:o?.birthYear??null,birthMonth:o?.birthMonth??null},c)}function c(e,l=(0,r.m)()){return(0,r.Z)(e,t.k,l)}async function o(e,t,r){if("adult"===t)return!0;let[n]=await r.select({policyTier:l.courseTopics.policyTier}).from(l.courseTopics).where((0,i.u)(l.courseTopics.courseId,e)).limit(1);return n?.policyTier!=="adult"}function a(e,t,l=(0,r.m)()){return!!e.cohort?.catalogOnly||!("none"!==e.kind&&e.cohort?.under13TypedTopics)&&c(t,l)}async function u(e,t,s=(0,r.m)()){let c=await (0,n.a)(e,t),[o]=await t.select({birthYear:l.users.birthYear,birthMonth:l.users.birthMonth}).from(l.users).where((0,i.u)(l.users.id,e)).limit(1);return a(c,{birthYear:o?.birthYear??null,birthMonth:o?.birthMonth??null},s)}e.s(["D",0,a,"C",0,o,"K",0,s,"Q",0,c,"t",0,u])},51594,e=>{"use strict";var t=e.i(88302);let r=["level","subject","topic_title","aliases","syllabus_ref","priority","status"],l=["plan","curated"],i=["6","7","8","9","10","11","12"],n=["draft","checked","retired"];class s extends Error{problems;constructor(e){super(`content/catalog/plan.csv: ${e.length} problem(s): ${e.join("; ")}`),this.problems=e,this.name="CatalogPlanError"}}function c(e){return e.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/['’]/g,"").replace(/[^a-z0-9]+/g," ").trim()}function o(e,t){return`class-${e}-${c(t).replace(/ /g,"-")}`.slice(0,80)}let a=new Set(t.m.map(e=>e.id)),u={vi:6,vii:7,viii:8,ix:9,x:10,xi:11,xii:12},h="(?:class|grade|std|standard|cl)",d="(\\d{1,2}|vi{0,3}|ix|xi{0,2})(?:st|nd|rd|th)?",m=RegExp(`\\b${h}\\s*${d}\\b`),p=RegExp(`\\b${d}\\s+${h}\\b`),g=new Set(["i","want","to","learn","learning","about","teach","me","please","the","a","an","of","and","in","on","for","with","chapter","ch","ncert","cbse","topic","lesson","notes","maths","math","mathematics","science"]);e.s(["U",0,o,"k",0,function(e){let t=c(e),r=null,l=m.exec(t)??p.exec(t);if(l){let e=l[1],i=u[e]??Number(e);Number.isInteger(i)&&i>=1&&i<=12&&(r=i),t=`${t.slice(0,l.index)} ${t.slice(l.index+l[0].length)}`}return{text:t.split(" ").filter(e=>e.length>0&&!g.has(e)).join(" "),level:r}},"B",0,function(e){let t=function(e){let t=[],r=[],l="",i=!1,n=e.replace(/^\uFEFF/,"");for(let e=0;e<n.length;e++){let s=n[e];i?'"'===s?'"'===n[e+1]?(l+='"',e++):i=!1:l+=s:'"'===s?i=!0:","===s?(r.push(l),l=""):"\n"===s||"\r"===s?("\r"===s&&"\n"===n[e+1]&&e++,r.push(l),t.push(r),r=[],l=""):l+=s}return(l.length>0||r.length>0)&&(r.push(l),t.push(r)),t.filter(e=>1!==e.length||""!==e[0].trim())}(e),u=[],h=t[0]??[],d=[...r,"source"].join(",");if(h.join(",")!==r.join(",")&&h.join(",")!==d)throw new s([`header must be ${r.join(",")}`]);let m=h.length,p=[],g=new Map,$=new Map;if(t.slice(1).forEach((e,t)=>{let r=t+2;if(e.length!==m)return void u.push(`line ${r}: ${e.length} columns, expected ${m}`);let[s,h,d,b,f,v,N,E]=e.map(e=>e.trim()),w=void 0===E||""===E?"plan":E;l.includes(w)||u.push(`line ${r}: unknown source "${w}" (plan or curated)`);let _=d.replace(/\s+/g," ");i.includes(s)||u.push(`line ${r}: unknown level "${s}"`),a.has(h)||u.push(`line ${r}: unknown subject "${h}"`),(_.length<2||_.length>120)&&u.push(`line ${r}: topic title must be 2–120 characters`);let x=Number(v);1!==x&&2!==x&&3!==x&&u.push(`line ${r}: priority must be 1, 2 or 3`),n.includes(N)||u.push(`line ${r}: unknown status "${N}"`);let y=b.split("|").map(e=>e.trim().replace(/\s+/g," ")).filter(e=>e.length>0),A=o(s,_),S=g.get(A);for(let e of(S&&u.push(`line ${r}: duplicate of line ${S} (${A})`),g.set(A,r),[_,...y])){let t=`${s}:${c(e)}`,l=$.get(t);l&&l.slug!==A&&u.push(`line ${r}: "${e}" also names line ${l.line} at level ${s}`),l||$.set(t,{line:r,slug:A})}p.push({slug:A,level:s,subject:h,title:_,aliases:y,syllabusRef:f,priority:x,status:N,source:w})}),u.length>0)throw new s(u);return p}])}];

//# sourceMappingURL=_13bwbqxefv4dl._.js.map