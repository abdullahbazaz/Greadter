// Page script for student.html (kept out of the HTML so the Content-Security-Policy can forbid inline scripts).
// Client uploads go through /api/upload, which issues a short-lived token.
import { upload } from 'https://esm.sh/@vercel/blob@2.9.0/client';
window.blobUpload = upload;
