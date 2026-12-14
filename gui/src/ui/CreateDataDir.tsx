// The app's `--init-data-dir`: creates the shared Data Directory (and a
// Machine Config with the defaults in it). Without the rights the error
// names the command an administrator runs.
import { useState } from "react";
import { commands } from "../ipc/bindings";
import type { DataDirCreated_Serialize } from "../ipc/bindings";
import { asAppError } from "../run/RunContext";

/** What was done, in a sentence. */
export const describeCreated = (c: DataDirCreated_Serialize) =>
  `Created the Data Directory ${c.path}, shared with ${c.sharedWith}.` +
  (c.machineConfig ? ` Wrote the Machine Config ${c.machineConfig} with the defaults.` : "");

export function CreateDataDir({ path, onCreated }: { path: string | null; onCreated(created: DataDirCreated_Serialize): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      onCreated(await commands.initDataDir());
    } catch (e) {
      setError(asAppError(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="warnrow" role="group" aria-label="Data Directory">
      <div className="row">
        <span className="grow">
          No Data Directory{path && <> at <span className="mono">{path}</span></>}. Runs, the Run History and the Machine Config
          live there.
        </span>
        <button className="primary" disabled={busy} onClick={create}>
          {busy ? "Creating…" : "Create Data Directory"}
        </button>
      </div>
      {error && (
        <div role="alert" className="bad">
          {error}
        </div>
      )}
    </div>
  );
}
