import sql from './db.js';
import { requireRole, newId, str, STAFF, canAccessSubject, intOrNull } from './auth.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateOrNull = v => (v ? String(v).slice(0, 10) : null);
// A real calendar date in YYYY-MM-DD (rejects 2026-02-30).
const realDate = v => DATE_RE.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const MAX_BULK = 300;
const MAX_CAPACITY = 500;

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const session = await requireRole(req, res);
      if (!session) return;
      // subject_id is optional: an empty value means "all subjects the caller can see".
      // Students: subjects of their own sections. Teachers: their assigned sections. Admins: all.
      const subjectId = typeof req.query.subject_id === 'string' && req.query.subject_id ? req.query.subject_id : null;
      const uid = session.user_id, type = session.user_type;
      // taken: places used ('multiple' subjects). Students see whether a pick is theirs;
      // staff see who picked it.
      const rows = await sql`
        SELECT t.*,
          (SELECT count(*)::int FROM topic_claims c WHERE c.topic_id = t.id) AS taken,
          (${type} = 'student' AND EXISTS (
             SELECT 1 FROM topic_claims c WHERE c.topic_id = t.id AND c.student_reg_no = ${uid})) AS mine,
          CASE WHEN ${type} <> 'student' THEN (
            SELECT COALESCE(json_agg(json_build_object('reg_no', st.reg_no, 'name', st.name, 'roll_no', st.roll_no,
                                                       'claimed_at', c.claimed_at) ORDER BY c.claimed_at), '[]'::json)
            FROM topic_claims c JOIN students st ON st.reg_no = c.student_reg_no WHERE c.topic_id = t.id) END AS claims
        FROM topics t JOIN subjects sub ON sub.id = t.subject_id
        WHERE (${subjectId}::text IS NULL OR t.subject_id = ${subjectId})
          AND (
            ${type} = 'admin'
            OR (${type} = 'teacher' AND sub.section_id IN (SELECT section_id FROM section_teachers WHERE teacher_id = ${uid}))
            OR (${type} = 'student' AND sub.section_id IN (
                  SELECT section_id FROM students WHERE reg_no = ${uid} AND section_id IS NOT NULL
                  UNION SELECT section_id FROM enrollments WHERE student_reg_no = ${uid}))
          )
        ORDER BY t.created_at, t.title
      `;
      return res.status(200).json({ ok: true, topics: rows });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const session = await requireRole(req, res, STAFF);
    if (!session) return;

    const b = req.body;
    const { id, action } = b;
    const has = key => Object.hasOwn(b, key);

    if (has('total_marks') && b.total_marks !== '' && b.total_marks != null && Number.isNaN(intOrNull(b.total_marks))) {
      return res.status(400).json({ error: 'total_marks must be a whole number' });
    }
    if (has('deadline') && b.deadline && !realDate(dateOrNull(b.deadline))) {
      return res.status(400).json({ error: 'deadline must be a date like 2027-03-31' });
    }
    if (has('capacity') && b.capacity !== '' && b.capacity != null) {
      const c = intOrNull(b.capacity);
      if (Number.isNaN(c) || c < 1 || c > MAX_CAPACITY) return res.status(400).json({ error: `places must be a whole number from 1 to ${MAX_CAPACITY}` });
    }

    if (action === 'bulk') return bulkAdd(session, b, res);

    let existing = null;
    if (id) {
      [existing] = await sql`SELECT * FROM topics WHERE id = ${id}`;
      if (!existing) return res.status(404).json({ error: 'Topic not found' });
      if (!(await canAccessSubject(session, existing.subject_id))) return res.status(403).json({ error: 'Not your subject' });
    }

    if (action === 'delete') {
      if (!id) return res.status(400).json({ error: 'id required' });
      await sql`DELETE FROM topics WHERE id = ${id}`;
      return res.status(200).json({ ok: true });
    }

    const targetSubject = has('subject_id') ? b.subject_id : existing?.subject_id;
    if (!targetSubject) return res.status(400).json({ error: 'subject_id required' });
    if ((!existing || targetSubject !== existing.subject_id) && !(await canAccessSubject(session, targetSubject))) {
      return res.status(403).json({ error: 'Not your subject' });
    }

    if (existing) {
      // Update: only overwrite the fields that were actually sent.
      const nextTitle = has('title') ? str(b.title, 200) : existing.title;
      if (!nextTitle) return res.status(400).json({ error: 'title required' });
      const nextMarks = has('total_marks') ? intOrNull(b.total_marks) : existing.total_marks;
      if (nextMarks == null) return res.status(400).json({ error: 'total_marks required' });

      await sql`
        UPDATE topics
        SET subject_id = ${targetSubject}, title = ${nextTitle},
            overview = ${has('overview') ? str(b.overview, 5000) : existing.overview},
            requirements = ${has('requirements') ? str(b.requirements, 5000) : existing.requirements},
            total_marks = ${nextMarks},
            deadline = ${has('deadline') ? dateOrNull(b.deadline) : existing.deadline},
            capacity = ${has('capacity') && b.capacity !== '' && b.capacity != null ? intOrNull(b.capacity) : existing.capacity}
        WHERE id = ${id}
      `;
      return res.status(200).json({ ok: true, id });
    }

    const title = str(b.title, 200);
    if (!title) return res.status(400).json({ error: 'title required' });
    const newTopicId = newId('t');
    await sql`
      INSERT INTO topics (id, subject_id, title, overview, requirements, total_marks, deadline, capacity, created_at)
      VALUES (${newTopicId}, ${targetSubject}, ${title}, ${str(b.overview, 5000)}, ${str(b.requirements, 5000)},
              ${intOrNull(b.total_marks) ?? 20}, ${dateOrNull(b.deadline)}, ${intOrNull(b.capacity) ?? 1}, NOW())
    `;
    return res.status(200).json({ ok: true, id: newTopicId });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}

// Many topics at once (CSV upload or pasted list): { action: 'bulk', subject_id, topics: [{ title, overview,
// requirements, total_marks, deadline, capacity }] }. Valid rows are added; the rest come back with a reason.
// A title already in the subject (any capitalisation) is skipped, so importing the same file twice is safe.
async function bulkAdd(session, b, res) {
  const subjectId = typeof b.subject_id === 'string' ? b.subject_id : '';
  if (!subjectId) return res.status(400).json({ error: 'subject_id required' });
  if (!(await canAccessSubject(session, subjectId))) return res.status(403).json({ error: 'Not your subject' });
  if (!Array.isArray(b.topics) || !b.topics.length) return res.status(400).json({ error: 'No topics to add' });
  if (b.topics.length > MAX_BULK) return res.status(400).json({ error: `At most ${MAX_BULK} topics at once` });

  const existing = new Set((await sql`SELECT lower(title) AS t FROM topics WHERE subject_id = ${subjectId}`).map(r => r.t));
  const add = [], skipped = [];
  b.topics.forEach((r, i) => {
    const row = i + 1;
    const title = str(r && r.title, 200);
    if (!title) return skipped.push({ row, title: '', reason: 'no title' });
    const marks = r.total_marks === '' || r.total_marks == null ? 20 : intOrNull(String(r.total_marks));
    if (Number.isNaN(marks) || marks < 1) return skipped.push({ row, title, reason: 'marks must be a whole number' });
    const deadline = r.deadline ? String(r.deadline).trim() : null;
    if (deadline && !realDate(deadline)) return skipped.push({ row, title, reason: 'deadline must be a date like 2027-03-31' });
    const capacity = r.capacity === '' || r.capacity == null ? 1 : intOrNull(String(r.capacity));
    if (Number.isNaN(capacity) || capacity < 1 || capacity > MAX_CAPACITY) return skipped.push({ row, title, reason: `places must be 1 to ${MAX_CAPACITY}` });
    if (existing.has(title.toLowerCase())) return skipped.push({ row, title, reason: 'already a topic in this subject' });
    existing.add(title.toLowerCase());
    add.push({ id: newId('t'), title, overview: str(r.overview, 5000), requirements: str(r.requirements, 5000),
               total_marks: marks, deadline, capacity });
  });

  if (add.length) {
    await sql`
      INSERT INTO topics (id, subject_id, title, overview, requirements, total_marks, deadline, capacity, created_at)
      SELECT r.id, ${subjectId}, r.title, r.overview, r.requirements, r.total_marks, r.deadline::date, r.capacity,
             NOW() + (r.n * interval '1 millisecond')
      FROM json_to_recordset(${JSON.stringify(add.map((r, n) => ({ ...r, n })))}::json)
        AS r(id text, title text, overview text, requirements text, total_marks int, deadline text, capacity int, n int)
    `;
  }
  return res.status(200).json({ ok: true, added: add.length, skipped });
}
