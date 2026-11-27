import { google } from "googleapis";
import { Readable } from "stream";

/**
 * Uploads event photos to Google Drive under the Google account that
 * authorized this app (via scripts/google-drive-auth.js — see that
 * script and the README notes for the one-time setup). Uses the
 * drive.file scope: this app can only see/manage files it created
 * itself, never the rest of the account's Drive.
 */

let oauth2Client = null;
let drive = null;

function getDrive() {

  if (drive) return drive;

  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN } = process.env;

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_DRIVE_REFRESH_TOKEN) {
    throw new Error(
      "Google Drive is not configured — set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET " +
      "and GOOGLE_DRIVE_REFRESH_TOKEN in .env (see scripts/google-drive-auth.js)."
    );
  }

  oauth2Client = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET);
  oauth2Client.setCredentials({ refresh_token: GOOGLE_DRIVE_REFRESH_TOKEN });

  drive = google.drive({ version: "v3", auth: oauth2Client });

  return drive;

}

/**
 * Uploads a photo buffer to Drive, makes it viewable via link, and
 * returns enough detail to display and later delete it.
 */
export async function uploadPhotoToDrive(buffer, filename, mimeType) {

  const drive = getDrive();
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID || undefined;

  const created = await drive.files.create({
    requestBody: {
      name: filename,
      parents: folderId ? [folderId] : undefined
    },
    media: {
      mimeType,
      body: Readable.from(buffer)
    },
    fields: "id, webViewLink"
  });

  const fileId = created.data.id;

  // "Anyone with the link can view" — lets the frontend render the photo
  // as a plain <img>, without proxying Google auth through our own server.
  await drive.permissions.create({
    fileId,
    requestBody: { role: "reader", type: "anyone" }
  });

  return {
    fileId,
    url: `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`,
    webViewLink: created.data.webViewLink
  };

}

export async function deletePhotoFromDrive(fileId) {

  if (!fileId) return;

  try {
    const drive = getDrive();
    await drive.files.delete({ fileId });
  } catch (err) {
    // Already deleted, or Drive isn't configured — don't block the DB
    // delete over it.
    console.warn("Drive delete failed (continuing):", err.message);
  }

}
