import { ViewTransition } from "react";

/**
 * Page transitions. A template remounts on every navigation, so React's
 * <ViewTransition> runs its enter and exit here: the old page fades out and the
 * new one rises in (see motion.css). The first load and in-page updates, like
 * sending the contact form, don't animate. Browsers without the View
 * Transitions API simply swap the page.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      <div className="vt-page">{children}</div>
    </ViewTransition>
  );
}
