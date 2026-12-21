# 0011: Delete a project

- Status: accepted
- Date: 2026-12-21

## Context

The writer can delete a script (decision 0006-4), but not a project. Until now a project card could only be removed from the recent list. The writer asked for a delete action for both kinds of project: Google Drive and local folders (2026-12-21).

Two limits shape the design:

- Google Drive: the `drive.file` scope covers only the files the app created (decision 0010-2). A real test showed that moving a project folder to the trash fails with 403 when the folder holds a file added outside the app: "The user has not granted the app ... write access to the child file ...".
- Local folders: the browser file API has no trash. A project folder is a folder the writer picked, and they may keep other files in it (notes, PDFs, images).

## Decisions

### 1. Where

- Every project card and row on the home screen has a ⋯ menu with "Delete project…": the recent cards of both kinds, the Google Drive project list rows, and the Google Drive project cards of the layout without local folders (wide and phone). The menu is the same dropdown menu as the script row menu (decision 0006-3).
- A recent Drive card while Google Drive is not connected has no "Delete project…": the app cannot reach the folder.
- A card for a project that is gone keeps its "Remove" button and has no delete.
- A project cannot be deleted while it is open: the action is on the home screen only.

### 2. The confirm dialog

Design: `docs/design/home/delete-project.html`. It follows the delete-script dialog (`docs/design/project/drive-delete.html`).

- Title: "Delete Heist?"
- Google Drive: "The project folder moves to your Google Drive trash. You can restore it from there for 30 days."
- This computer: "The scripts and character sheets in this project are deleted for good. There is no trash and no undo. Other files in the folder are kept."
- A field labelled "Type Heist to confirm". Delete stays disabled until the field holds the project name exactly, with case. Both kinds.
- Delete shows "Deleting…" and the dialog stays open until the work is done. Errors show in the dialog. Escape and Cancel close it, except while files are being deleted.
- When it is done, the dialog shows the result with a Close button, and the home screen behind it no longer lists the project:
  - Google Drive: "Heist is in your Google Drive trash." and "You can restore it from there for 30 days."
  - This computer, folder removed: "Heist was deleted." and "The project folder was removed."
  - This computer, folder kept: "Heist was deleted." and "Other files in the folder were kept." (or "The empty folder was kept." when the browser would not remove it).

### 3. Google Drive: one move to the trash

- One `files.update` with `trashed: true` on the project folder. Drive trashes what is inside with it. The app never deletes for good.
- When the folder holds a file the app did not create, Google answers 403 and trashes nothing. The app then says "This folder holds files added outside Initial Draft, so Google Drive did not let the app delete it. Nothing was deleted." with a link "Open in Google Drive" to `https://drive.google.com/drive/folders/<id>` in a new tab (`rel="noopener noreferrer"`).
- Detection: status 403 and an error reason that starts with `appNotAuthorizedTo`. Google's error guide (https://developers.google.com/workspace/drive/api/guides/handle-errors) lists `appNotAuthorizedToFile` with "The user has not granted the app {appId} {verb} access to the file {fileId}." The test answer said "child file", and the guide lists no reason for that case, so the prefix covers a reason such as `appNotAuthorizedToChild` too. The app made the folder itself, so this answer can only come from a file inside it.
- A 403 for a rate limit (`rateLimitExceeded`, `userRateLimitExceeded`) is tried again as for every request (decision 0010-9), and after the retries shows "Google Drive is busy. Try again in a minute.". It never shows the "files added outside" message.
- A folder that is no longer in Drive (404) shows "This project is not in your Google Drive." Nothing else changes; the Drive list is loaded again, so the recent card then shows "Not in Google Drive" with Remove.
- Risk: the reason string for the child-file case was not captured in the real test (the test output cut the body short). If Google sends another reason, the writer sees "Google Drive refused the request." with no link. Nothing is deleted in either case.

### 4. This computer: only the project's own files

The app deletes only the files the project format defines (decision 0003-1) and that the app itself shows:

1. Check that `project.json` is there. If not: "Not a project folder. Nothing was deleted."
2. In `scripts/`, the files whose names end in `.fountain`; in `characters/`, the files whose names end in `.md`. Also the temporary files a rename leaves after a crash (`.fountain.renaming`, `.md.renaming`, decision 0006-3).
3. `scripts/` and `characters/`, each only if it is now empty.
4. `project.json`.
5. The project folder itself, only if it is now empty.

- Nothing is ever removed with `recursive: true`. A folder is removed with `removeEntry(name)` or `remove()` without options, which the browser refuses with `InvalidModificationError` when the folder has anything in it (MDN, `FileSystemDirectoryHandle.removeEntry()` and `FileSystemHandle.remove()`). So a file the app does not know, anywhere in the folder, is never deleted.
- Why this order: `project.json` goes last of the project files, so a failure part-way leaves a project that still opens and still has the menu, and Delete can be tried again to finish. The dialog says "Only part of the project was deleted. Try again to finish." with the browser's reason. Removing `project.json` first was considered: a failure would leave scripts in a folder the app no longer sees as a project, with no way to finish the delete in the app.
- Read-write access is asked first with the same request as opening a project (`access()`, decision 0002-4). If the browser refuses: "The browser did not give access to Heist. Nothing was deleted." If it has not answered after 2 seconds, the dialog adds "Waiting for the browser to ask for access. If no dialog shows, open the project once to give access, then try again." and Cancel stays available. The folder picker is not offered here: a picked folder could be another folder.
- The project folder is removed with `FileSystemHandle.remove()`. It is not standard: MDN marks it experimental, and the browser data lists Chrome 110 and later (Edge and Opera follow Chrome), not Firefox or Safari. Local folders already need desktop Chromium (decision 0002-2). If `remove()` is missing or fails, the empty folder stays and the dialog says so.
- The deleted files are gone for good. There is no undo.

### 5. After a delete

- The project leaves the recent list, and its drafts are deleted from IndexedDB (decision 0002-4; `deleteDrafts(key)` removes every draft of a project key).
- The Google Drive list is loaded again.
- A Drive project's drafts and recent entry go only after Google said the folder is in the trash. A local project's go after its files are deleted, also when the folder was kept.

### 6. Where the code lives

- `delete()` is a method of `LocalFolder` and of `DriveFolder`, not of the `Project` interface: like `remember()`, it acts on the project as a whole from the home screen, the project screen never calls it, and the two kinds answer differently (a local delete says whether the folder was removed).
- The home screen calls only these methods and `forgetProject(key)` in `app/home/project.ts`. It never calls `fetch` or file handles.

### Out of scope

Deleting several projects at once, emptying the Google Drive trash, and restoring from the trash in the app.
