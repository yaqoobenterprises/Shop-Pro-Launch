import { useState } from "react";
import { useBook, useCloseBooks, useReopenBooks, useSync, useWorkspace } from "../../../data/hooks";
import { Button } from "../../../ui/Button";
import { DateInput } from "../../../ui/DateInput";
import { Dialog } from "../../../ui/Dialog";
import { toast } from "../../../ui/Toast";
import { defaultCloseDate } from "../close-date";
import { dateLabel } from "../common";
import { useAction } from "./useAction";

/** Closing the books through a date, and reopening them. */
export function Books() {
  const business = useBook(b => b!.organization),
    today = useBook(b => b!.today),
    sync = useSync(),
    { book: writes } = useWorkspace(),
    close = useCloseBooks(),
    reopen = useReopenBooks(),
    a = useAction();
  const [date, setDate] = useState(() => defaultCloseDate(today, business.lock_date)),
    [confirm, setConfirm] = useState<"close" | "reopen" | null>(null);
  const offline = sync.state === "offline" || !navigator.onLine;
  return (
    <div className="stack">
      <p>{business.lock_date ? `Books closed through ${dateLabel(business.lock_date)}` : "Books are open"}</p>
      {a.error && (
        <p className="error" role="alert">
          {a.error}
        </p>
      )}
      <p className="meta">
        Closing stops anyone adding or changing entries on or before the date you choose. Do it when a month
        is finished and checked. You can reopen the books later.
      </p>
      <DateInput label="Close through" value={date} onValueChange={setDate} />
      {offline && <p role="status">Connect to the internet to close or reopen the books</p>}
      <div className="row">
        <Button variant="primary" disabled={offline || a.busy} onClick={() => setConfirm("close")}>
          Close books
        </Button>
        {business.lock_date && (
          <Button disabled={offline || a.busy} onClick={() => setConfirm("reopen")}>
            Reopen
          </Button>
        )}
      </div>
      {confirm && (
        <Dialog
          title={
            confirm === "close"
              ? `Close the books through ${dateLabel(date)}? Entries on or before this date can't be added or changed.`
              : "Reopen the books?"
          }
          open
          onOpenChange={v => {
            if (!v && !a.busy) setConfirm(null);
          }}
          footer={
            <>
              <Button disabled={a.busy} onClick={() => setConfirm(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={offline}
                loading={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    const closing = confirm === "close",
                      op = closing ? await close(date) : await reopen();
                    setConfirm(null);
                    const outcome = await writes?.outcome(op);
                    if (outcome === "done")
                      toast(closing ? `Books closed through ${dateLabel(date)}` : "Books reopened");
                    else if (outcome === "waiting")
                      toast(
                        closing
                          ? "Not closed yet. The server has not confirmed it"
                          : "Not reopened yet. The server has not confirmed it",
                      );
                  })
                }
              >
                Confirm
              </Button>
            </>
          }
        >
          {a.error && (
            <p className="error" role="alert">
              {a.error}
            </p>
          )}
          {confirm === "close" && sync.pending + sync.rejected > 0 && (
            <p className="tone-warn">
              {sync.pending + sync.rejected === 1
                ? "1 change on this device has"
                : `${sync.pending + sync.rejected} changes on this device have`}{" "}
              not reached the server. If {sync.pending + sync.rejected === 1 ? "it is" : "any is"} dated on or
              before {dateLabel(date)}, it will be refused after closing.
            </p>
          )}
          {confirm === "close" && <p className="meta">Check that your other devices say Synced first.</p>}
          {confirm === "close" && date >= today && (
            <p className="tone-warn">
              This closes today as well. You won't be able to add any more entries today.
            </p>
          )}
        </Dialog>
      )}
    </div>
  );
}
