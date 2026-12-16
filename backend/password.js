import sql from './db.js';
import { requireRole, verifyPassword, hashPassword, bearer } from './auth.js';
import { allow, LIMITS } from './ratelimit.js';

const MIN_PW = 8;

// POST /api/password { current_password, new_password }: any logged-in user changes their own password.
// Every other login of this account is ended; the current one stays.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const session = await requireRole(req, res);
    if (!session) return;
    const { current_password: current, new_password: next } = req.body;
    if (typeof current !== 'string' || !current) return res.status(400).json({ error: 'Enter your current password' });
    if (typeof next !== 'string' || next.length < MIN_PW) return res.status(400).json({ error: `Use at least ${MIN_PW} characters for the new password` });
    if (next.length > 200) return res.status(400).json({ error: 'That password is too long' });
    if (next === current) return res.status(400).json({ error: 'The new password is the same as the current one' });

    const who = `${session.user_type}:${session.user_id}`;
    if (!(await allow(res, [[`password:${who}`, LIMITS.passwordPerUser, LIMITS.passwordWindow]]))) return;

    let row;
    if (session.user_type === 'student') [row] = await sql`SELECT password_hash FROM students WHERE reg_no = ${session.user_id}`;
    else if (session.user_type === 'teacher') [row] = await sql`SELECT password_hash FROM teachers WHERE id = ${session.user_id}`;
    else [row] = await sql`SELECT password_hash FROM admins WHERE id = ${session.user_id}`;
    if (!row || !verifyPassword(current, row.password_hash)) return res.status(400).json({ error: 'Your current password is wrong' });

    const hash = hashPassword(next);
    if (session.user_type === 'student') await sql`UPDATE students SET password_hash = ${hash} WHERE reg_no = ${session.user_id}`;
    else if (session.user_type === 'teacher') await sql`UPDATE teachers SET password_hash = ${hash} WHERE id = ${session.user_id}`;
    else await sql`UPDATE admins SET password_hash = ${hash} WHERE id = ${session.user_id}`;

    await sql`DELETE FROM sessions WHERE user_type = ${session.user_type} AND user_id = ${session.user_id} AND token <> ${bearer(req)}`;
    return res.status(200).json({ ok: true, msg: 'Password changed. You were logged out everywhere else.' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}
