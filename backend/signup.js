import sql from './db.js';
import { getSession, hashPassword, newId, str, EMAIL_RE } from './auth.js';
import { allow, clientIp, LIMITS } from './ratelimit.js';

const MIN_PW = 8;

// Account creation. Roster import (admins adding students) lives in roster.js.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const b = req.body;
  const role = b.role;
  const name = str(b.name, 120);
  const email = str(b.email, 200);
  const dept = str(b.dept, 60);
  const pwd = typeof (b.password ?? b.pass) === 'string' ? (b.password ?? b.pass) : '';

  try {
    if (!['student', 'teacher', 'admin'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
    if (b.import === true) return res.status(400).json({ error: 'Roster import moved to /api/roster. Reload the admin page.' });
    if (!(await allow(res, [[`signup-ip:${clientIp(req)}`, LIMITS.signupPerIp, LIMITS.signupWindow]]))) return;

    if (role === 'student') {
      // Only a student already on the roster (imported by an admin) can create an account,
      // by giving their registration number and the matching roll number.
      const reg = str(b.reg, 60), roll = str(b.roll, 60);
      if (!reg) return res.status(400).json({ error: 'Enter your registration number' });
      if (!roll) return res.status(400).json({ error: 'Enter your roll number' });
      if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
      if (pwd.length < MIN_PW) return res.status(400).json({ error: `Password must be at least ${MIN_PW} characters` });

      const [row] = await sql`SELECT reg_no, roll_no, password_hash FROM students WHERE upper(reg_no) = upper(${reg}) AND status = 'active'`;
      if (!row) return res.status(404).json({ error: 'This registration number is not on the class roster. Check it against your student ID, or ask your department admin to add you.' });
      if (row.password_hash) return res.status(409).json({ error: 'This registration number already has an account. Log in instead.' });
      // Roll numbers are often guessable, so wrong guesses on one registration number are limited.
      if (String(row.roll_no).toUpperCase() !== roll.toUpperCase()) {
        if (!(await allow(res, [[`claim:${row.reg_no}`, LIMITS.claimPerReg, LIMITS.claimWindow]]))) return;
        return res.status(400).json({ error: 'That roll number does not match the roster for this registration number.' });
      }
      const [taken] = await sql`SELECT 1 AS x FROM students WHERE lower(email) = lower(${email}) AND reg_no <> ${row.reg_no}`;
      if (taken) return res.status(409).json({ error: 'That email is already used by another account.' });

      // password_hash IS NULL in the WHERE: two signups racing for the same row can't both win.
      const claimed = await sql`
        UPDATE students SET email = ${email}, password_hash = ${hashPassword(pwd)}
        WHERE reg_no = ${row.reg_no} AND password_hash IS NULL RETURNING reg_no
      `;
      if (!claimed.length) return res.status(409).json({ error: 'This registration number already has an account. Log in instead.' });
      return res.status(200).json({ ok: true, msg: 'Account created. You can log in now.' });
    }

    if (!name || !email || !pwd) return res.status(400).json({ error: 'Name, email and password are required' });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'A valid email is required' });
    if (pwd.length < MIN_PW) return res.status(400).json({ error: `Password must be at least ${MIN_PW} characters` });

    if (role === 'teacher') {
      const existing = await sql`SELECT id FROM teachers WHERE lower(email) = lower(${email})`;
      if (existing.length) return res.status(400).json({ error: 'Email already exists' });
      await sql`
        INSERT INTO teachers (id, name, dept, email, password_hash, status)
        VALUES (${newId('tch_')}, ${name}, ${dept}, ${email}, ${hashPassword(pwd)}, 'pending')
      `;
      return res.status(200).json({ ok: true, msg: 'Account created as pending. Awaiting admin approval.' });
    }

    // Admin: only the very first admin can self-register; after that an existing admin must be logged in.
    const caller = await getSession(req);
    if (caller?.user_type !== 'admin') {
      const [{ n }] = await sql`SELECT COUNT(*)::int AS n FROM admins`;
      if (n > 0) return res.status(403).json({ error: 'Only an existing admin can create admin accounts' });
    }
    const existing = await sql`SELECT id FROM admins WHERE lower(email) = lower(${email})`;
    if (existing.length) return res.status(400).json({ error: 'Email already exists' });
    await sql`
      INSERT INTO admins (id, name, email, password_hash)
      VALUES (${newId('adm_')}, ${name}, ${email}, ${hashPassword(pwd)})
    `;
    return res.status(200).json({ ok: true, msg: 'Admin account created.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}
