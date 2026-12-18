module.exports=[51932,t=>{"use strict";t.i(33811);var e=t.i(18899),c=t.i(19520),i=t.i(42832);async function r(t,r){let s=r.query.replace(/\s+/g," ").trim().slice(0,120);if(s.length<2)return[];let a=Math.max(1,Math.min(r.limit??10,25)),o=r.excludeCourseIds??[],d=!!(r.reviewedOnly||!(0,i.S)(r.env??(0,i.K)())),l=await t.execute(e.B`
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
        AND (${!d} OR c.kind = 'curated' OR EXISTS (
          SELECT 1 FROM catalog_topics ct
          WHERE ct.course_id = c.id AND ${(0,c.g)("ct")}
        ))
        AND (${r.tier} = 'adult' OR coalesce(t.policy_tier, 'under_18') <> 'adult')
      GROUP BY c.id, cat.title
    )
    SELECT
      id,
      title,
      description,
      icon,
      category_id,
      ts_rank(doc, nullif(replace(plainto_tsquery('english', ${s})::text, '&', '|'), '')::tsquery) AS rank,
      word_similarity(lower(${s}), words) AS sim
    FROM docs
    WHERE (doc @@ nullif(replace(plainto_tsquery('english', ${s})::text, '&', '|'), '')::tsquery
        OR word_similarity(lower(${s}), words) >= ${.45})
      ${o.length>0?e.B`AND id NOT IN (${e.B.join(o.map(t=>e.B`${t}`),e.B`, `)})`:e.B``}
    ORDER BY rank DESC, sim DESC, title ASC
    LIMIT ${a}
  `);return(Array.isArray(l)?l:l.rows??[]).map(t=>({courseId:t.id,title:t.title,description:t.description,icon:t.icon,categoryId:t.category_id}))}t.s(["f",0,r])}];

//# sourceMappingURL=apps_web_server_explore_search_ts_1-eyxsf09eqsx._.js.map