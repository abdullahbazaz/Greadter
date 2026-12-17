import sql from './db.js';
import { requireRole, canAccessSubject } from './auth.js';

// Topic picks in 'multiple' subjects: first come, first served.
//   Student  POST { topic_id }                       pick a topic, or switch to it
//   Student  POST { action: 'release', subject_id }  give up their pick
//   Staff    POST { action: 'release', topic_id, reg_no }  free a student's pick
// The capacity limit lives in the database (trigger topic_claims_check in db/schema.sql),
// so simultaneous picks can't overfill a topic. Students can't change their pick once
// they have uploaded in that subject.

const dbError = (e, name) => String(e && e.message || '').includes(name);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const session = await requireRole(req, res);
    if (!session) return;
    const b = req.body;

    if (session.user_type !== 'student') {
      if (b.action !== 'release' || typeof b.topic_id !== 'string' || typeof b.reg_no !== 'string') {
        return res.status(400).json({ error: 'topic_id and reg_no required' });
      }
      const [t] = await sql`SELECT subject_id FROM topics WHERE id = ${b.topic_id}`;
      if (!t) return res.status(404).json({ error: 'Topic not found' });
      if (!(await canAccessSubject(session, t.subject_id))) return res.status(403).json({ error: 'Not your subject' });
      await sql`DELETE FROM topic_claims WHERE topic_id = ${b.topic_id} AND student_reg_no = ${b.reg_no}`;
      return res.status(200).json({ ok: true });
    }

    const reg = session.user_id;
    const subjectId = b.action === 'release'
      ? (typeof b.subject_id === 'string' ? b.subject_id : '')
      : ((await sql`SELECT subject_id FROM topics WHERE id = ${typeof b.topic_id === 'string' ? b.topic_id : ''}`)[0] || {}).subject_id;
    if (!subjectId) return res.status(404).json({ error: 'Topic not found' });

    // Only subjects of the student's own sections, and only 'choose a topic' subjects.
    const [subject] = await sql`
      SELECT assignment_mode,
             EXISTS (SELECT 1 FROM submissions WHERE subject_id = ${subjectId} AND reg_no = ${reg}) AS submitted
      FROM subjects WHERE id = ${subjectId} AND section_id IN (
        SELECT section_id FROM students WHERE reg_no = ${reg} AND section_id IS NOT NULL
        UNION SELECT section_id FROM enrollments WHERE student_reg_no = ${reg}
      )
    `;
    if (!subject) return res.status(404).json({ error: 'Subject not found' });
    if (subject.assignment_mode !== 'multiple') return res.status(400).json({ error: 'Topics in this subject are not picked' });
    if (subject.submitted) {
      return res.status(409).json({ error: "You've already uploaded work for this subject, so your topic can't change. Ask your teacher if it must." });
    }

    if (b.action === 'release') {
      await sql`DELETE FROM topic_claims WHERE subject_id = ${subjectId} AND student_reg_no = ${reg}`;
      return res.status(200).json({ ok: true });
    }

    try {
      // Switch if the student already has a pick in this subject, otherwise take a new one.
      const moved = await sql`
        UPDATE topic_claims SET topic_id = ${b.topic_id}, claimed_at = NOW()
        WHERE subject_id = ${subjectId} AND student_reg_no = ${reg}
        RETURNING topic_id
      `;
      if (!moved.length) {
        await sql`
          INSERT INTO topic_claims (subject_id, student_reg_no, topic_id, claimed_at)
          VALUES (${subjectId}, ${reg}, ${b.topic_id}, NOW())
        `;
      }
    } catch (e) {
      if (dbError(e, 'topic_full')) return res.status(409).json({ error: 'Someone has just taken this topic. Pick another one.', full: true });
      if (e && e.code === '23505') return res.status(409).json({ error: 'You picked a topic in another tab. Reload the page.' });
      throw e;
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}
