// File System Access API parts missing from TypeScript's DOM types (Chromium only).

type FsPermissionMode = { mode?: "read" | "readwrite" };

interface FileSystemHandle {
  queryPermission(descriptor?: FsPermissionMode): Promise<PermissionState>;
  requestPermission(descriptor?: FsPermissionMode): Promise<PermissionState>;
  /** Not standard; Chrome 110 and later. Without `recursive` it refuses a folder that has anything in it. */
  remove?(options?: { recursive?: boolean }): Promise<void>;
}

interface FileSystemDirectoryHandle {
  values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>;
}

interface Window {
  showDirectoryPicker(options?: FsPermissionMode & { id?: string }): Promise<FileSystemDirectoryHandle>;
}
