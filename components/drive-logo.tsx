import Image from "next/image";

// Google's Drive logo, from the Drive API branding guide. Resize only, never change it (docs/0010-google-drive.md decision 7).
// Decorative: the words "Google Drive" are always next to it.
export function DriveLogo({ size }: { size: number }) {
  return <Image src="/google-drive.png" alt="" width={size} height={size} unoptimized className="flex-none" />;
}
