import sql from './db.js';
import { str, EMAIL_RE, requireRole } from './auth.js';
import { batchYear } from './sections.js';
import { allow, clientIp, LIMITS } from './ratelimit.js';

// "Aisha Ansari" -> "A**** A*****": enough for a student to recognise themselves,
// not enough to turn reg. numbers into a name directory.
const mask = name => String(name || '').split(/\s+/).filter(Boolean)
  .map(w => w[0] + '*'.repeat(Math.max(w.length - 1, 2))).join(' ');

const MAX_ROWS = 100;
// Students imported without an email get a placeholder until they sign up with their own.
// (.invalid is a reserved domain, so it can never be a real address.) Older imports used roster.local.
const placeholderEmail = reg => `${reg.toLowerCase()}@roster.invalid`;
const isPlaceholder = email => /@roster\.(invalid|local)$/i.test(String(email || ''));

// POST /api/roster { reg_no }                -> is this registration number on the roster, and is it free?
// POST /api/roster { action: 'import', rows } -> admins: add or update roster rows (see importRows)
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (req.body.action === 'import') return importRows(req, res);

  const reg = str(req.body.reg_no, 60);
  if (!reg) return res.status(400).json({ error: 'Enter your registration number' });

  try {
    if (!(await allow(res, [[`lookup-ip:${clientIp(req)}`, LIMITS.lookupPerIp, LIMITS.lookupWindow]]))) return;
    const [s] = await sql`
      SELECT st.reg_no, st.name, st.dept, st.password_hash IS NOT NULL AS claimed,
             sec.name AS section, sec.batch_year
      FROM students st
      LEFT JOIN sections sec ON sec.id = st.section_id
      WHERE upper(st.reg_no) = upper(${reg}) AND st.status = 'active'
    `;
    if (!s) {
      return res.status(404).json({ ok: false, found: false,
        error: 'This registration number is not on the class roster. Check it against your student ID, or ask your department admin to add you.' });
    }
    if (s.claimed) return res.status(200).json({ ok: true, found: true, claimed: true, reg_no: s.reg_no });
    return res.status(200).json({
      ok: true, found: true, claimed: false,
      reg_no: s.reg_no, masked_name: mask(s.name),
      dept: s.dept, section: s.section, batch_year: s.batch_year,
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}

// The section a roster row names: its letter ("A", "Section A", "CSE A") inside the student's own
// department and admission batch, since every department has an "A" in every batch.
async function findSection(dept, section, year) {
  const [row] = await sql`
    SELECT s.id FROM sections s
    JOIN departments d ON d.id = s.department_id
    WHERE upper(d.code) = upper(${dept})
      AND (${year}::int IS NULL OR s.batch_year = ${year})
      AND (s.name ILIKE ${section} OR s.name ILIKE ${'Section ' + section} OR s.name ILIKE ${'% ' + section})
    ORDER BY s.batch_year DESC NULLS LAST
    LIMIT 1
  `;
  return row ? row.id : null;
}

// Rows: [{ reg, name, roll, dept, email?, section?, year? }], at most MAX_ROWS per request.
// New students are added; students already on the roster (same reg. no. and roll no.) get their
// name, department and section brought up to date, so importing again after creating sections fixes
// students who were imported before their section existed. Nothing is ever deleted.
async function importRows(req, res) {
  try {
    if (!(await requireRole(req, res, ['admin']))) return;
    const rows = Array.isArray(req.body.rows) ? req.body.rows : null;
    if (!rows || !rows.length) return res.status(400).json({ error: 'rows required' });
    if (rows.length > MAX_ROWS) return res.status(400).json({ error: `Send at most ${MAX_ROWS} rows at a time` });

    const out = { ok: true, added: 0, updated: 0, unchanged: 0, failed: [], no_section: [] };
    const sectionCache = new Map();

    for (const [i, r] of rows.entries()) {
      const reg = str(r?.reg, 60), roll = str(r?.roll, 60), name = str(r?.name, 120), dept = str(r?.dept, 60);
      const section = str(r?.section, 60), givenEmail = str(r?.email, 200);
      const fail = error => out.failed.push({ row: i, reg, error });
      if (!reg || !roll || !name) { fail('Name, registration no. and roll no. are required'); continue; }
      if (givenEmail && !EMAIL_RE.test(givenEmail)) { fail(`"${givenEmail}" isn't a valid email`); continue; }
      // Admission year: the "year" column (25 or 2025), else from a roll no. like CSE-25-101.
      let year = batchYear(r?.year);
      if (year == null) year = batchYear((roll.match(/-(\d{2}|\d{4})-/) || [])[1]);
      if (Number.isNaN(year)) { fail('Admission year must look like 2025 or 25'); continue; }

      let sectionId = null;
      if (section) {
        const key = `${dept.toUpperCase()}|${section.toUpperCase()}|${year}`;
        if (!sectionCache.has(key)) sectionCache.set(key, await findSection(dept, section, year));
        sectionId = sectionCache.get(key);
        if (!sectionId) out.no_section.push({ reg, dept, section, year });
      }

      const realEmail = givenEmail && !isPlaceholder(givenEmail) ? givenEmail : '';
      const matches = await sql`
        SELECT reg_no, roll_no, name, dept, email, section_id, password_hash IS NOT NULL AS claimed FROM students
        WHERE upper(reg_no) = upper(${reg}) OR upper(roll_no) = upper(${roll})
           OR (${realEmail} <> '' AND lower(email) = lower(${realEmail}))
      `;
      const self = matches.find(m => m.reg_no.toUpperCase() === reg.toUpperCase());
      const other = matches.find(m => m !== self);
      if (other) {
        fail(other.roll_no.toUpperCase() === roll.toUpperCase()
          ? `Roll no. ${roll} already belongs to ${other.reg_no}` : `Email ${realEmail} is already used by ${other.reg_no}`);
        continue;
      }

      if (!self) {
        await sql`
          INSERT INTO students (reg_no, name, roll_no, dept, email, email_verified, status, section_id, password_hash, created_at)
          VALUES (${reg}, ${name}, ${roll}, ${dept}, ${realEmail || placeholderEmail(reg)}, false, 'active', ${sectionId}, ${null}, NOW())
        `;
        out.added++;
        continue;
      }

      if (self.roll_no.toUpperCase() !== roll.toUpperCase()) {
        fail(`Already on the roster with roll no. ${self.roll_no}`);
        continue;
      }
      const next = {
        name, dept: dept || self.dept,
        section_id: sectionId || self.section_id,
        // A student's own email (set at signup) is never overwritten by the roster.
        email: !self.claimed && realEmail ? realEmail : self.email,
      };
      if (next.name === self.name && next.dept === self.dept && next.section_id === self.section_id && next.email === self.email) {
        out.unchanged++;
        continue;
      }
      await sql`
        UPDATE students SET name = ${next.name}, dept = ${next.dept}, section_id = ${next.section_id}, email = ${next.email}
        WHERE reg_no = ${self.reg_no}
      `;
      out.updated++;
    }
    return res.status(200).json(out);
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}
