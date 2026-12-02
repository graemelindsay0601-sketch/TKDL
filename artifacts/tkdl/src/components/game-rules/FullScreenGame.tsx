// Runs a scorer full-screen above the app's header and bottom nav, the same way Practice does.
// Inside the normal page the header covered the top of the scorer and the nav covered its last
// row (Bull, Miss, Undo), because the scorers size themselves to the full screen height.
import { createPortal } from "react-dom";
import type { ReactNode } from "react";

export function FullScreenGame({ children }: { children: ReactNode }) {
  if (typeof document === "undefined") return <>{children}</>;
  return createPortal(
    <div className="fs-game" style={{ position: "fixed", inset: 0, zIndex: 9999, background: "#06040e", overflow: "hidden" }}>
      <div className="ambient-blob-red" />
      <div className="ambient-blob-blue" />
      {children}
    </div>,
    document.body,
  );
}
