import type { ReactNode, Ref } from "react";
import type { AppView } from "../../context/AppContext";
import { useI18n } from "../../i18n";
import { workspaceViews } from "./navigation";
import { WorkspaceTitle, useWorkspaceChrome } from "./WorkspaceChrome";

export function WorkspacePageHeader({ view, headingRef, description, actions }: {
  view: AppView;
  headingRef?: Ref<HTMLHeadingElement>;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useI18n();
  const Tag = useWorkspaceChrome() ? "div" : "header";
  return <WorkspaceTitle><Tag className="sp-page-header">
    <div className="sp-page-heading">
      <h1 ref={headingRef} tabIndex={-1}>{t(workspaceViews[view].label)}</h1>
      {description && <p className="sp-page-context">{description}</p>}
    </div>
    {actions && <div className="sp-page-actions">{actions}</div>}
  </Tag></WorkspaceTitle>;
}
