import { handleUpload } from '@vercel/blob/client';
import { getSession, ALLOWED_EXT, MAX_UPLOAD_BYTES } from './auth.js';
import { studentPrefix } from './submissions.js';

// Issues short-lived client tokens so the browser can upload straight to Vercel Blob.
const CONTENT_TYPES = ['application/pdf'];
const TOKEN_REQUEST = 'blob.generate-client-token', COMPLETED = 'blob.upload-completed';

// Errors whose message is meant for the student; anything else is an internal problem.
class UploadRefused extends Error {}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const type = req.body?.type;
  if (type !== TOKEN_REQUEST && type !== COMPLETED) return res.status(400).json({ error: 'Invalid upload request' });

  try {
    // The upload-completed callback comes from Vercel (signature-checked by handleUpload),
    // so only token requests need a logged-in student.
    const session = type === TOKEN_REQUEST ? await getSession(req) : null;
    if (type === TOKEN_REQUEST && session?.user_type !== 'student') {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    const json = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async pathname => {
        if (typeof pathname !== 'string' || !pathname.startsWith(studentPrefix(session.user_id)) || pathname.includes('..')) {
          throw new UploadRefused('Invalid upload path');
        }
        const ext = pathname.includes('.') ? pathname.split('.').pop().toLowerCase() : '';
        if (!ALLOWED_EXT.includes(ext)) throw new UploadRefused('Only PDF files can be uploaded');
        return {
          allowedContentTypes: CONTENT_TYPES,
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
          tokenPayload: session.user_id,
        };
      },
      onUploadCompleted: async () => {},
    });
    return res.status(200).json(json);
  } catch (e) {
    if (e instanceof UploadRefused) return res.status(400).json({ error: e.message });
    // e.g. a missing or wrong BLOB_READ_WRITE_TOKEN, or a callback with a bad signature.
    console.error('upload:', e.message);
    return type === COMPLETED
      ? res.status(400).json({ error: 'Invalid callback' })
      : res.status(500).json({ error: "Uploads aren't working right now. Tell your admin." });
  }
}
