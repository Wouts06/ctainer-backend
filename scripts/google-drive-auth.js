/**
 * One-time setup script: run this once with `node scripts/google-drive-auth.js`
 * from the freight-backend folder to authorize this app against your Google
 * account and get a refresh token for GOOGLE_DRIVE_REFRESH_TOKEN in .env.
 *
 * Before running this, set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in
 * .env (from a Desktop-app OAuth client you created in Google Cloud
 * Console — see the setup steps you were given alongside this script).
 */

import "dotenv/config";
import { google } from "googleapis";
import http from "http";

const PORT = 53682;
const REDIRECT_URI = `http://localhost:${PORT}/oauth2callback`;

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;

if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
  console.error(
    "\n❌ Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in your .env first, then re-run this script.\n"
  );
  process.exit(1);
}

const oauth2Client = new google.auth.OAuth2(
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  REDIRECT_URI
);

const authUrl = oauth2Client.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: ["https://www.googleapis.com/auth/drive.file"]
});

console.log("\nOpen this URL in a browser and sign in with the Google account you want event photos stored in:\n");
console.log(authUrl);
console.log("\n(You'll likely see an \"unverified app\" warning since this is your own private app — click");
console.log("\"Advanced\" / \"Continue\" to proceed. That's expected and fine.)\n");
console.log("Waiting for you to approve access...\n");

const server = http.createServer(async (req, res) => {

  try {

    const url = new URL(req.url, REDIRECT_URI);
    const code = url.searchParams.get("code");

    if (!code) {
      res.end("No authorization code received — close this tab and try again.");
      return;
    }

    const { tokens } = await oauth2Client.getToken(code);

    res.end("Success! You can close this tab and go back to the terminal.");

    if (!tokens.refresh_token) {
      console.log(
        "\n⚠️  No refresh token was returned. This usually means you've already " +
        "authorized this app before. Go to https://myaccount.google.com/permissions, " +
        "remove access for this app, and run this script again.\n"
      );
    } else {
      console.log("\n✅ Success! Add this line to your .env file:\n");
      console.log(`GOOGLE_DRIVE_REFRESH_TOKEN=${tokens.refresh_token}\n`);
    }

    server.close(() => process.exit(0));

  } catch (err) {

    console.error("\n❌ Token exchange failed:", err.message, "\n");
    res.end("Something went wrong — check the terminal.");
    server.close(() => process.exit(1));

  }

});

server.listen(PORT);
