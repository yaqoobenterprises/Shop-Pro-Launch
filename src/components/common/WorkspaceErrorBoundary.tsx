import React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "./Button";
export class WorkspaceErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error("Workspace view could not render:", error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="sp-workspace-page">
        <div className="empty-state workspace-render-error" role="alert">
          <span className="workspace-render-error__icon"><AlertCircle size={24} aria-hidden="true" /></span>
          <h2>This screen could not open</h2>
          <p>Try again, or reload if it keeps happening.</p>
          <div className="workspace-render-error__actions">
            <Button onClick={() => this.setState({ failed: false })}>Try again</Button>
            <Button variant="outline" onClick={() => window.location.reload()}>
              <RefreshCw size={16} aria-hidden="true" />Reload workspace
            </Button>
          </div>
          <small>Unsaved form changes may need to be entered again.</small>
        </div>
      </div>
    );
  }
}
