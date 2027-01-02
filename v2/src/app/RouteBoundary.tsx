import { Component, type ReactNode } from "react";
import { Button } from "../ui/Button";
export class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="route-error" role="alert">
        <h1 tabIndex={-1}>This page could not open</h1>
        <p>Reload to try again. Your saved work stays on this device.</p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    ) : (
      this.props.children
    );
  }
}
