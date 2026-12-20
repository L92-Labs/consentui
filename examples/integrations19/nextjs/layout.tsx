import type { ReactNode } from "react";
import ConsentUI from "./ConsentUI";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ConsentUI project="YOUR_PROJECT_UUID" />
        {children}
      </body>
    </html>
  );
}
