import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import type { useSignOut } from "./useSignOut";

/** The two questions of `useSignOut`: sign out with work not sent, and remove the books from this computer. */
export function SignOutDialogs({
  out,
  setOut,
  remove,
  setRemove,
  count,
  busy,
  error,
  finish,
}: Pick<
  ReturnType<typeof useSignOut>,
  "out" | "setOut" | "remove" | "setRemove" | "count" | "busy" | "error" | "finish"
>) {
  return (
    <>
      {out && (
        <Dialog
          title="Sign out?"
          description={`${count} entries haven't been sent yet. They stay on this computer and send when you sign in again.`}
          open={out}
          onOpenChange={setOut}
          footer={
            <>
              <Button onClick={() => setOut(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={busy}
                onClick={() => {
                  void finish(false);
                }}
              >
                Sign out
              </Button>
            </>
          }
        >
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Dialog>
      )}
      {remove && (
        <Dialog
          title="Remove your books from this computer?"
          description="They stay safe online. You'll need internet to open them here again."
          open={remove}
          onOpenChange={setRemove}
          footer={
            <>
              <Button onClick={() => setRemove(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={busy}
                disabled={count > 0}
                onClick={() => {
                  void finish(true);
                }}
              >
                Remove and sign out
              </Button>
            </>
          }
        >
          {count > 0 && (
            <p role="status">{count} entries haven't been sent yet. Connect to the internet first.</p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </Dialog>
      )}
    </>
  );
}
