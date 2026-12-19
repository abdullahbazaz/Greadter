import sql from './db.js';
import { hashPassword, newToken } from './auth.js';

// TEMPORARY: open login to three test accounts, no password. Anyone who can reach the site can use it,
// admin included. Remove before real students use the site (steps in WARNINGS.md).
const TEST_IDS = { student: 'TEST-STUDENT', teacher: 'test_teacher', admin: 'test_admin' };
const TEST_SESSION_MS = 24 * 60 * 60 * 1000;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { role } = req.body;
  if (!Object.hasOwn(TEST_IDS, role)) return res.status(400).json({ error: 'Invalid role' });

  try {
    const id = TEST_IDS[role], pw = hashPassword(newToken());   // a random password nobody knows
    let user;
    // Created on first use, and made active again if a test deactivated them.
    if (role === 'student') {
      [user] = await sql`
        INSERT INTO students (reg_no, name, roll_no, email, password_hash, status)
        VALUES (${id}, 'Test Student', ${id}, 'test-student@greadter.invalid', ${pw}, 'active')
        ON CONFLICT (reg_no) DO UPDATE SET status = 'active' RETURNING name`;
    } else if (role === 'teacher') {
      [user] = await sql`
        INSERT INTO teachers (id, name, email, password_hash, status)
        VALUES (${id}, 'Test Teacher', 'test-teacher@greadter.invalid', ${pw}, 'active')
        ON CONFLICT (id) DO UPDATE SET status = 'active' RETURNING name`;
    } else {
      [user] = await sql`
        INSERT INTO admins (id, name, email, password_hash)
        VALUES (${id}, 'Test Admin', 'test-admin@greadter.invalid', ${pw})
        ON CONFLICT (id) DO UPDATE SET name = admins.name RETURNING name`;
    }

    const token = newToken();
    await sql`
      INSERT INTO sessions (token, user_id, user_type, expires_at)
      VALUES (${token}, ${id}, ${role}, ${new Date(Date.now() + TEST_SESSION_MS).toISOString()})
    `;
    return res.status(200).json({ ok: true, token, user: { id, name: user.name, role } });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Server error' });
  }
}
