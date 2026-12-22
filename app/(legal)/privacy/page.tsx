// Every sentence here is backed by the code (docs/0012-legal-pages.md decision 2). Change it with the code, in the same branch.
import type { Metadata } from "next";
import { CONTACT_EMAIL, EFFECTIVE_DATE, OPERATOR_NAME } from "../../legal/operator";

export const metadata: Metadata = {
  title: "Privacy policy | Initial Draft",
  description: "What Initial Draft does with your data: what stays in your browser, how Google Drive is used, and which cookies are set.",
};

export default function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p>In effect from {EFFECTIVE_DATE}.</p>
      <p>Initial Draft is a screenplay editor for movie scripts that runs in your browser, at theinitialdraft.com. This policy says what data it handles, where that data goes and how you can remove it.</p>

      <h2>The short version</h2>
      <ul>
        <li>Your scripts and character sheets stay in a folder on your computer or in your own Google Drive. Our server never receives them.</li>
        <li>There are no Initial Draft accounts, no ads, no analytics and no tracking.</li>
        <li>If you connect Google Drive, the app can reach only the files and folders it created there.</li>
        <li>We do not sell your data.</li>
      </ul>

      <h2>Who runs Initial Draft</h2>
      <p>Initial Draft is run by {OPERATOR_NAME}. In this policy, “we” means {OPERATOR_NAME}. For questions about privacy, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>

      <h2>What is kept in your browser</h2>
      <p>The app keeps two things in your browser’s own storage, on your device. They are not sent to our server.</p>
      <ul>
        <li>The recent projects list: the name of each project, when you last opened it, and what is needed to open it again. For a project on your computer that is a link to the folder. For a project in Google Drive it is the ID of the folder.</li>
        <li>Drafts: a copy of the text you are editing, so that a crash does not lose it. A draft is deleted when your edits are saved to your folder or to Google Drive.</li>
      </ul>
      <p>For a folder on your computer, your browser asks you before the app can open it, and decides how long to remember your answer. You can take that permission back in your browser’s settings for this site.</p>
      <p>“Remove from list” takes a project off the recent list. Deleting a project in the app also deletes its drafts. To remove everything at once, clear the data for this site in your browser. That does not touch your project files, but edits that were not saved yet are lost.</p>

      <h2 id="google-drive">Google Drive</h2>
      <p>Connecting Google Drive is your choice. If you do, Google asks you to sign in and to allow one permission, called <code>drive.file</code>. The app uses it only for files and folders that it created itself. It cannot see the rest of your Google Drive.</p>
      <p>The app uses this permission to:</p>
      <ul>
        <li>list your Initial Draft projects;</li>
        <li>create project folders, and create, read and save the scripts, character sheets and project settings in them;</li>
        <li>rename a script when you rename it in the app;</li>
        <li>move a script, a character sheet or a whole project to your Google Drive trash when you delete it. When you rename a character, the app makes a new sheet and moves the old one to the trash. The app never deletes anything in Google Drive for good.</li>
      </ul>
      <p>The app also asks Google for the email address of your Google account, only to show “Connected as” with the address on the home screen. The address goes from Google to your browser and is not stored.</p>
      <p>File names and file contents go directly between your browser and Google. They never pass through our server.</p>
      <p>We use data from Google only for the features listed here. We do not share it with anyone else, use it for advertising, or use it to train AI models.</p>
      <p>Initial Draft’s use of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>

      <h2>What our server handles</h2>
      <p>Our server delivers the pages of this site. Its only other job is Google sign-in:</p>
      <ul>
        <li>It sends you to Google, and exchanges Google’s answer for a refresh token. That is a long-lived key that keeps you connected.</li>
        <li>It encrypts the refresh token and puts it in a cookie in your browser. The server does not keep a copy.</li>
        <li>When the app needs to reach Google Drive, the server uses the cookie to get a short-lived access token from Google and passes it to your browser. The browser keeps the access token in memory only.</li>
      </ul>
      <p>The server has no database and keeps no list of users.</p>
      <p>When a sign-in step fails, the server logs a short fixed reason and, if Google gave one, Google’s error code. This message never contains tokens, cookies, your email address or file names.</p>

      <h2>Cookies</h2>
      <p>The app sets two cookies, and only when you connect Google Drive. Both are strictly necessary for Google sign-in. There are no tracking or advertising cookies.</p>
      <ul>
        <li><code>__Host-drive-state</code> protects one sign-in while it is in progress. It lasts 10 minutes at most and is removed when the sign-in ends. It is <code>SameSite=Lax</code>, because Google sends you back to this site from its own.</li>
        <li><code>__Host-drive-refresh</code> holds the encrypted refresh token and keeps you connected. It lasts up to 400 days, and is removed when you disconnect or when Google no longer accepts the token. It is <code>SameSite=Strict</code>.</li>
      </ul>
      <p>Both are encrypted, and both are <code>HttpOnly</code> and <code>Secure</code>: scripts on the page cannot read them, and the browser sends them only over an encrypted connection.</p>

      <h2>Other companies that handle data</h2>
      <ul>
        <li>Google, if you connect Google Drive. Google handles the sign-in and stores your files, under the <a href="https://policies.google.com/privacy">Google privacy policy</a>.</li>
        <li>Cloudflare, which hosts this site and runs our server. To do that it processes details of each request, such as your IP address. It may record requests to our sign-in server, with the address requested and technical details that can include your IP address, and keeps those server logs for up to 7 days. See the <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare privacy policy</a>.</li>
      </ul>
      <p>The app does not send data to any other company. Its fonts, images and scripts all come from this site.</p>

      <h2>How to disconnect Google Drive</h2>
      <p>Select “Disconnect” on the home screen. The server asks Google to cancel the refresh token and removes the cookie from your browser. Your files stay in your Google Drive, and the recent list and any drafts stay in your browser.</p>
      <p>You can also remove the app’s access at any time on the <a href="https://myaccount.google.com/linkedapps">linked apps page of your Google Account</a>. Do this too if you want to be sure, because the request to Google can fail while the cookie is still removed.</p>

      <h2>How long data is kept and how to delete it</h2>
      <p>We hold no copy of your scripts, so there is nothing for us to keep or delete. Your files stay where you put them until you delete them:</p>
      <ul>
        <li>In the app, “Delete project” moves a Google Drive project to your Google Drive trash. For a project on your computer, it deletes the scripts and character sheets for good.</li>
        <li>You can also delete the files yourself, in Google Drive or on your computer.</li>
      </ul>

      <h2>Security</h2>
      <p>These measures protect your data:</p>
      <ul>
        <li>The site tells browsers to use encrypted connections (HTTPS) only.</li>
        <li>The refresh token is encrypted, and scripts on the page cannot read its cookie.</li>
        <li>A Content-Security-Policy limits the scripts a page can run and the servers it can connect to.</li>
        <li>The Google permission covers only the app’s own files.</li>
      </ul>
      <p>No system is completely secure, and we cannot promise that this one is.</p>

      <h2>Children</h2>
      <p>Initial Draft is not directed at children.</p>

      <h2>Changes to this policy</h2>
      <p>When this policy changes, the new version appears on this page with a new date. If we change how the app uses data from Google, we will tell you in the app and ask you to agree first.</p>
    </>
  );
}
