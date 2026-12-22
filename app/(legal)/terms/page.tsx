// Not reviewed by a lawyer (docs/0012-legal-pages.md decision 4).
import type { Metadata } from "next";
import { CONTACT_EMAIL, EFFECTIVE_DATE, OPERATOR_COUNTRY, OPERATOR_NAME } from "../../legal/operator";

export const metadata: Metadata = {
  title: "Terms of use | Initial Draft",
  description: "The terms for using Initial Draft, a free screenplay editor: you own your scripts and keep them in your own storage.",
};

export default function Terms() {
  return (
    <>
      <h1>Terms of use</h1>
      <p>In effect from {EFFECTIVE_DATE}.</p>
      <p>These terms cover your use of Initial Draft, at theinitialdraft.com. By using it, you agree to them. If you do not agree, please do not use it.</p>

      <h2>The service</h2>
      <p>Initial Draft is a screenplay editor for movie scripts that runs in your browser. It is run by {OPERATOR_NAME}. In these terms, “we” means {OPERATOR_NAME}.</p>
      <p>Initial Draft is free. We may change it or stop it at any time. If it stops, your files stay in your own storage.</p>

      <h2>Your scripts are yours</h2>
      <p>You own what you write. We claim no rights in your scripts or character sheets, and we cannot access them. They stay in the folder you chose on your computer or in your own Google Drive. The <a href="/privacy">privacy policy</a> says how data is handled.</p>

      <h2>Your storage and backups</h2>
      <p>The app creates, changes and deletes files in the storage you choose. You are responsible for that storage and for keeping backups.</p>
      <p>Deleting a project or a script on your computer in the app cannot be undone. In Google Drive, deleted items go to your Google Drive trash.</p>

      <h2>Acceptable use</h2>
      <p>Use Initial Draft only in ways the law allows. Do not try to break, overload or get around the security of the site or its server. Do not use it to get at other people’s data.</p>

      <h2>Google Drive</h2>
      <p>Connecting Google Drive is optional. Google Drive is a service of Google, not of ours, and your use of it is covered by the <a href="https://policies.google.com/terms">Google terms of service</a>.</p>

      <h2>No warranty</h2>
      <p>Initial Draft is provided “as is” and “as available”, without warranties of any kind, whether express or implied. We do not promise that it will always be available, that it is free of errors, or that it is fit for a particular purpose.</p>

      <h2>Limit of liability</h2>
      <p>As far as the law allows, we are not liable for lost scripts, lost data, lost profits, or any indirect or consequential loss that comes from using Initial Draft or from not being able to use it.</p>
      <p>Nothing in these terms limits a liability or a consumer right that the law does not allow us to limit.</p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of {OPERATOR_COUNTRY}.</p>

      <h2>Changes to these terms</h2>
      <p>When these terms change, the new version appears on this page with a new date. If you keep using Initial Draft after that date, the new terms apply to you.</p>

      <h2>Contact</h2>
      <p>For questions about these terms, write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
