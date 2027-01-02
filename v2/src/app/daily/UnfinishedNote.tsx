/** Says why the form is already filled in, with a way to a clean one. */
export function UnfinishedNote({ onClear }: { onClear: () => void }) {
  return (
    <p className="meta unfinished" role="status">
      <span>This entry was not posted yet</span>
      <button type="button" className="card-link" onClick={onClear}>
        Start fresh
      </button>
    </p>
  );
}
