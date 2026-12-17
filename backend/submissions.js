import { head, BlobNotFoundError } from '@vercel/blob';
import sql from './db.js';
import { requireRole, newId, str, ALLOWED_EXT, MAX_UPLOAD_BYTES } from './auth.js';
import { forStudentAnnotations } from './annotations.js';

// feedback may come back as a JSON string when the column is text; normalise it.
export function safeFeedback(value) {
  if (typeof value !== 'string') return Array.isArray(value) ? value : (value ?? []);
  try { return JSON.parse(value || '[]'); } catch { return []; }
}

// Students see only teacher-verified, published results. This is an allow-list:
// AI output (ai_review, ai_marks), similarity and AI-text flags, and anything added
// to the table later never reach a student unless it is listed here.
function forStudent(r) {
  const released = !!r.published && !!r.verified_at;
  return {
    id: r.id, subject_id: r.subject_id, subject_name: r.subject_name,
    topic_id: r.topic_id, topic_type: r.topic_type, topic_title: r.topic_title,
    file_name: r.file_name, file_type: r.file_type, size_kb: r.size_kb, file_url: r.file_url,
    submitted_at: r.submitted_at, late: r.late,
    published: released,
    teacher_marks: released ? r.teacher_marks : null,
    total_marks: released ? (r.total_marks ?? null) : null,
    feedback: released ? safeFeedback(r.feedback) : [],
    annotations: released ? forStudentAnnotations(r.annotations) : [],
    // Corrections after publishing: when, from what, to what, and why (not who).
    corrections: released && Array.isArray(r.corrections)
      ? r.corrections.map(c => ({ at: c.at, from_marks: c.from_marks, to_marks: c.to_marks, reason: c.reason, changed: c.changed }))
      : [],
  };
}

// Uploaded files must live in this student's folder on Vercel Blob (see upload.js).
export const studentPrefix = reg => `submissions/${encodeURIComponent(reg)}/`;

function validBlobUrl(url, reg) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:'
      && u.hostname.endsWith('.blob.vercel-storage.com')
      && decodeURIComponent(u.pathname.slice(1)).startsWith(studentPrefix(reg));
  } catch { return false; }
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const session = await requireRole(req, res);
      if (!session) return;
      const isStudent = session.user_type === 'student';
      // Students can only ever read their own submissions; teachers only work in subjects
      // of the sections assigned to them; admins see everything.
      const regNo = isStudent ? session.user_id : (typeof req.query.reg_no === 'string' ? req.query.reg_no : '');
      if (!regNo) return res.status(400).json({ error: 'reg_no required' });
      const tid = session.user_type === 'teacher' ? session.user_id : null;

      const rows = await sql`
        SELECT s.*, COALESCE(t.title, ct.title) as topic_title, t.total_marks, sub.name as subject_name
        FROM submissions s
        LEFT JOIN topics t ON s.topic_type = 'teacher' AND s.topic_id = t.id
        LEFT JOIN custom_topics ct ON s.topic_type = 'custom' AND s.topic_id = ct.id
        LEFT JOIN subjects sub ON s.subject_id = sub.id
        WHERE s.reg_no = ${regNo}
          AND (${tid}::text IS NULL OR sub.section_id IN (SELECT section_id FROM section_teachers WHERE teacher_id = ${tid}))
        ORDER BY s.submitted_at DESC
      `;
      const out = isStudent ? rows.map(forStudent) : rows.map(r => ({ ...r, feedback: safeFeedback(r.feedback) }));
      return res.status(200).json({ ok: true, submissions: out });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const session = await requireRole(req, res, ['student']);
    if (!session) return;

    const b = req.body;
    const subjectId = b.subject_id;
    const topicId = b.topic_id ?? b.topicId ?? null;
    const topicType = (b.topic_type ?? b.topicType) === 'custom' ? 'custom' : 'teacher';
    const fileName = str(b.file_name, 255);
    const ext = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
    const sizeKb = Number(b.size_kb);

    if (!subjectId) return res.status(400).json({ error: 'subject_id required' });
    if (!topicId) return res.status(400).json({ error: 'topic_id required' });
    if (!ALLOWED_EXT.includes(ext)) return res.status(400).json({ error: 'Only PDF files can be submitted' });
    if (!Number.isFinite(sizeKb) || sizeKb < 0 || sizeKb * 1024 > MAX_UPLOAD_BYTES) {
      return res.status(400).json({ error: 'The PDF is over the 8 MB limit' });
    }

    // Identity comes from the database, not from what the browser typed in.
    const [student] = await sql`SELECT reg_no, name, roll_no, dept FROM students WHERE reg_no = ${session.user_id}`;
    if (!student) return res.status(404).json({ error: 'Student not found' });
    if (!validBlobUrl(b.file_url, student.reg_no)) return res.status(400).json({ error: 'Invalid file_url' });

    // The subject must belong to one of the student's sections.
    const [allowed] = await sql`
      SELECT assignment_mode FROM subjects WHERE id = ${subjectId} AND section_id IN (
        SELECT section_id FROM students WHERE reg_no = ${student.reg_no} AND section_id IS NOT NULL
        UNION SELECT section_id FROM enrollments WHERE student_reg_no = ${student.reg_no}
      )
    `;
    if (!allowed) return res.status(403).json({ error: 'You are not enrolled in this subject' });

    let late = false;
    if (topicType === 'custom') {
      const [ct] = await sql`
        SELECT id FROM custom_topics
        WHERE id = ${topicId} AND subject_id = ${subjectId} AND student_reg_no = ${student.reg_no}
      `;
      if (!ct) return res.status(400).json({ error: 'Custom topic not found' });
    } else {
      // Late flag is computed server-side from the topic deadline.
      const [t] = await sql`
        SELECT (deadline IS NOT NULL AND CURRENT_DATE > deadline) AS late
        FROM topics WHERE id = ${topicId} AND subject_id = ${subjectId}
      `;
      if (!t) return res.status(400).json({ error: 'Topic not found for this subject' });
      late = !!t.late;
      // 'Choose a topic' subjects are first come, first served: only the student's own pick.
      if (allowed.assignment_mode === 'multiple') {
        const [claim] = await sql`
          SELECT 1 AS ok FROM topic_claims
          WHERE subject_id = ${subjectId} AND student_reg_no = ${student.reg_no} AND topic_id = ${topicId}
        `;
        if (!claim) return res.status(400).json({ error: 'Pick this topic first. It may have gone to someone else.' });
      }
    }

    // The file must really be in Blob storage: its size and type come from storage, not from the browser.
    let stored;
    try {
      stored = await head(b.file_url);
    } catch (e) {
      if (e instanceof BlobNotFoundError) return res.status(400).json({ error: 'The upload did not finish. Upload the file again.' });
      console.error('submission head():', e.message);
      return res.status(502).json({ error: "Couldn't check the uploaded file. Try again." });
    }
    if (stored.size > MAX_UPLOAD_BYTES) return res.status(400).json({ error: 'The PDF is over the 8 MB limit' });
    if (!/^application\/pdf\b/i.test(stored.contentType || '')) return res.status(400).json({ error: 'Only PDF files can be submitted' });
    const storedKb = Math.ceil(stored.size / 1024);

    const id = newId('s');
    await sql`
      INSERT INTO submissions (
        id, subject_id, topic_id, topic_type, student_name, roll_no, reg_no,
        dept, file_name, file_type, size_kb, file_url, submitted_at, late,
        ai_marks, teacher_marks, published, similarity_group, similarity_pct, feedback
      ) VALUES (
        ${id}, ${subjectId}, ${topicId}, ${topicType}, ${student.name}, ${student.roll_no}, ${student.reg_no},
        ${student.dept}, ${fileName}, ${ext}, ${storedKb}, ${b.file_url}, NOW(), ${late},
        ${null}, ${null}, ${false}, ${null}, ${null}, ${'[]'}
      )
    `;
    return res.status(200).json({ ok: true, id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}
