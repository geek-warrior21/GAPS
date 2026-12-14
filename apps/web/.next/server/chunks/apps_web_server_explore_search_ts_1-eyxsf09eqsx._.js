module.exports=[51932,t=>{"use strict";t.i(33811);var e=t.i(17900),i=t.i(19520);async function c(t,c){let r=c.query.replace(/\s+/g," ").trim().slice(0,120);if(r.length<2)return[];let s=Math.max(1,Math.min(c.limit??10,25)),o=c.excludeCourseIds??[],d=await t.execute(e.B`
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
        AND (${!c.reviewedOnly} OR c.kind = 'curated' OR EXISTS (
          SELECT 1 FROM catalog_topics ct
          WHERE ct.course_id = c.id AND ${(0,i.g)("ct")}
        ))
        AND (${c.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id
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
      ${o.length>0?e.B`AND id NOT IN (${e.B.join(o.map(t=>e.B`${t}`),e.B`, `)})`:e.B``}
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${s}
  `);return(Array.isArray(d)?d:d.rows??[]).map(t=>({courseId:t.id,title:t.title,description:t.description,icon:t.icon,categoryId:t.category_id}))}t.s(["f",0,c])}];

//# sourceMappingURL=apps_web_server_explore_search_ts_1-eyxsf09eqsx._.js.map