// One setting's control (by its kind), with its lock, layer and override
// state; and the live pattern check of pattern inputs.
import { useEffect, useId, useState } from "react";
import { commands } from "../../ipc/bindings";
import type { AfterUploadAction_Deserialize, PatternCheck, SettingView_Serialize, Value } from "../../ipc/bindings";
import { Tip } from "../../ui/Tip";
import type { Draft } from "./draft";
import { itemsKey, itemsOf, revert, setItems, setValue, valueOf } from "./draft";

/** The label of every setting; a key missing here gets a readable form
 * of its last part ({@link labelOf}). The section ({@link SECTIONS}) says
 * which group it belongs to, so labels do not repeat it. */
export const LABELS: Record<string, string> = {
  "sftp.host": "Host",
  "sftp.port": "Port",
  "sftp.username": "User name",
  "sftp.auth_method": "Authentication",
  "sftp.private_key_path": "Private key file",
  "sftp.host_key_fingerprint": "Host key fingerprint",
  "sftp.remote_root": "Remote root",
  "sftp.key_exchange": "Key exchange",
  "sftp.remote_access": "Remote access",
  "sftp.upload_strategy": "Upload strategy",
  "sftp.connect_timeout_seconds": "Connect timeout (s)",
  "sftp.keep_alive_seconds": "Keep-alive interval (s)",
  "logging.level": "Log file level",
  "logging.directory": "Log folder",
  "logging.retain_days": "Keep logs (days)",
  "logging.console": "Console output",
  "logging.format": "Log format",
  "ui.log_level": "Window log level",
  "ui.theme": "Theme",
  directory: "Local folder",
  remote_path: "Remote path",
  packaging_policy: "Packaging policy",
  profile: "Packaging profile",
  enabled: "Enabled",
  group_pattern: "Group pattern",
  run_pattern: "Run pattern",
  type: "Source type",
  endpoint: "Endpoint",
  bucket: "Bucket",
  prefix: "Prefix",
  region: "Region",
  force_path_style: "Path-style addressing",
  follow_symlinks: "Follow symbolic links",
  "ignore.use_defaults": "Ignore common junk files",
  "archive.staging_path": "Staging folder",
  "archive.max_parallel_builds": "Parallel Archive builds",
  "archive.min_free_space_bytes": "Minimum free space (bytes)",
  "archive.warn_above_bytes": "Warn above Archive size (bytes)",
  "archive.rules": "Archive rules (legacy)",
  "manifest.json_name": "Manifest file name",
  "manifest.flat_name": "Checksum list file name",
  "manifest.write_flat": "Write a checksum list",
  "manifest.in_progress_suffix": "In-progress suffix",
  "upload.max_parallel_uploads": "Parallel uploads",
  "upload.adaptive_parallel_uploads": "Fewer when the server struggles",
  "upload.min_parallel_uploads": "Fewest parallel uploads",
  "upload.adaptive_slowdown_percent": "Speed drop that reduces them (%)",
  "upload.verify_after_upload": "Verify after upload",
  "upload.rehash_all": "Always hash same-size files",
  "upload.verify_remote": "Check unchanged files on the server",
  "upload.verify_command": "Server hash command",
  "upload.verify_timeout_seconds": "Verify timeout (s)",
  "upload.move_failures_are_errors": "Failed moves fail the Run",
  "plan.large_file_warn_mib": "Large file warning (MiB)",
  "retry.max_attempts": "Attempts per file",
  "retry.base_delay_seconds": "First retry delay (s)",
  "retry.max_delay_seconds": "Longest retry delay (s)",
  "state.path": "Data Directory",
  "state.access_group": "Access group",
  "state.run_files_retention_days": "Keep Run file lists (days)",
  "state.missing_retention_days": "Forget Missing files after (days)",
  "state.heartbeat_seconds": "Heartbeat interval (s)",
  "state.stale_after_seconds": "Abandoned after (s)",
  "state.cancel_poll_seconds": "Cancel check interval (s)",
  "report.directory": "Report folder",
  "report.format": "Report format",
  "report.file_name_pattern": "Report file name",
  "ignore.files": "Ignore files",
  "ignore.patterns": "Ignore patterns",
  "scan.min_file_age_seconds": "Minimum file age (s)",
  "scan.modified_before": "Only files modified before",
  "after_upload.on_success": "After success",
  "after_upload.on_failure": "After failure",
};

/** The heading of each settings group, by the first part of its key. */
export const SECTIONS: Record<string, string> = {
  sftp: "Destination",
  logging: "Logs",
  ui: "Window",
  ignore: "Ignored files",
  archive: "Archives",
  scan: "Scanning",
  manifest: "Manifest",
  upload: "Upload and verification",
  plan: "Dry Run plan",
  retry: "Retries",
  state: "Data Directory and Run History",
  report: "Run reports",
};

export const HELP: Record<string, string> = {
  "sftp.remote_access":
    "Whether a Run may read the server to verify uploads. auto: read, and if the server refuses, go on write-only for the rest of the Run. read_write: always read. write_only: never read; verification is skipped and the Upload State is trusted.",
  "sftp.upload_strategy":
    "part_then_rename: upload to <name>.part, then rename it over the final name, so nobody sees half a file. direct: write the final name at once.",
  "upload.max_parallel_uploads": "How many files upload at once, each over its own connection.",
  "upload.adaptive_parallel_uploads":
    "Protects a busy server: one file fewer uploads at once (down to the fewest) when the total upload speed falls well below what it was, or at once when the server drops a connection or an upload fails in a way a retry could fix. One more again once a minute has passed without failures and each upload is about as fast as before. Each reduction is noted in the Run log.",
  "upload.min_parallel_uploads": "With fewer when the server struggles: never fewer than this many files at once.",
  "upload.adaptive_slowdown_percent":
    "How far below the recent speed the total upload speed must fall, over 10 seconds, before one file fewer uploads at once.",
  "upload.verify_remote": "Before skipping a file the Upload State calls unchanged, check that the server still has it.",
  "upload.rehash_all": "Hash every file whose size is unchanged, even when its modified time is too (slower, catches silent changes).",
  "state.missing_retention_days": "How long the Upload State remembers a file no longer in its Source; one that comes back sooner is not uploaded again unless it changed.",
  "sftp.key_exchange":
    "prefer: post-quantum key exchange when the server offers it, classical otherwise (logged). require: refuse servers without it. classical: never ask for it.",
  "sftp.host_key_fingerprint": "The server's pinned host key (SHA-256 or MD5). Empty: the first Run that connects asks.",
  "logging.level": "What goes into the log file. Logs stay on this machine and may contain real file names.",
  "ui.log_level": "What the window's log shows.",
  packaging_policy:
    "Upload as-is: each file goes up under its own name; only files an Archive rule matches are packed. Archive: every file no rule keeps or ignores is packed into zip Archives per group (and run). Ignore rules skip files.",
  group_pattern:
    "Optional regex with a named group (?<group>...): one Archive per group value. Files with no single group go to the run-level Archive.",
  run_pattern: "Optional regex with a named group (?<run>...): separates runs inside a group.",
  endpoint: "The S3 server's address; empty means AWS for the region.",
  prefix: "Only objects under this key prefix (a folder: `batch` does not match `batchmate.txt`).",
  force_path_style: "Needed for an IP address endpoint or a bucket name with dots.",
  "ignore.files": "File names never uploaded, one per line (besides the built-in junk list).",
  "ignore.patterns": "Regex patterns of paths never uploaded, one per line.",
  "scan.min_file_age_seconds": "Files changed more recently than this are Too Recent: held back until a later Run.",
  "scan.modified_before": "Only files last modified before this time (RFC 3339) are uploaded.",
  "after_upload.on_success":
    "Post-upload Move: move each delivered file out of the Source (plain files; Archive members stay). Never overwrites; the original is removed only after its copy is checked.",
  "after_upload.on_failure": "Post-upload Move of files that failed: move them out of the Source for someone to look at.",
};

/** A concatenated list (ignore files and patterns): the editable layer's
 * own items, one per line, after the other layers' items it adds to. */
function ListControl(props: { id: string; setting: SettingView_Serialize; draft: Draft; onDraft(d: Draft): void; disabled: boolean }) {
  const { id, setting, draft, onDraft } = props;
  const target = setting.editTarget;
  const mine = target ? itemsOf(setting, target, draft).map(show) : [];
  const [text, setText] = useState(mine.join("\n"));
  const pending = target !== null && itemsKey(target, setting.key) in draft.items;
  useEffect(() => {
    // Saved or discarded: show the saved items again.
    if (!pending) setText(mine.join("\n"));
  }, [pending, setting]);
  const others = (setting.items ?? []).filter((i) => i.layer !== target).map((i) => show(i.value));
  return (
    <span>
      {others.length > 0 && (
        <span className="muted small">
          Also applied: <span className="mono">{others.join(", ")}</span>
        </span>
      )}
      <textarea
        id={id}
        className="mono"
        rows={Math.max(2, text.split("\n").length + 1)}
        disabled={props.disabled || target === null}
        placeholder="one per line"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (target) onDraft(setItems(draft, target, setting.key, e.target.value.split("\n").filter((l) => l.trim() !== "")));
        }}
      />
    </span>
  );
}

type MoveTarget = AfterUploadAction_Deserialize;

/** `after_upload.*`: none, or a move to a folder (directory Source) or a
 * bucket prefix (S3 Source). */
function MoveControl(props: { id: string; label: string; value: Value; s3: boolean; disabled: boolean; set(v: Value): void }) {
  const { id, label, s3, disabled, set } = props;
  const value = (props.value && typeof props.value === "object" && !Array.isArray(props.value) ? props.value : {}) as MoveTarget;
  const action = value.action ?? "none";
  const update = (key: keyof MoveTarget, text: string) => {
    const next: MoveTarget = { ...value, [key]: text };
    if (text === "") delete next[key];
    set(next as Value);
  };
  const input = (key: "path" | "bucket" | "prefix", what: string, placeholder: string) => (
    <input
      aria-label={`${label}: ${what}`}
      className="mono"
      placeholder={placeholder}
      disabled={disabled}
      value={value[key] ?? ""}
      onChange={(e) => update(key, e.target.value)}
    />
  );
  return (
    <span className="row">
      <select id={id} value={action} disabled={disabled} onChange={(e) => set((e.target.value === "move" ? { action: "move" } : { action: "none" }) as Value)}>
        <option value="none">leave the files</option>
        <option value="move">move</option>
      </select>
      {action === "move" &&
        (s3 ? (
          <>
            {input("bucket", "target bucket", "same bucket")}
            {input("prefix", "target prefix", "done/")}
          </>
        ) : (
          input("path", "target folder", "/path/outside/the/source")
        ))}
    </span>
  );
}

/** The last part of a key path (`source[a].directory` -> `directory`). */
export const rel = (key: string) => key.replace(/^source\[[^\]]*\]\./, "");

export function labelOf(key: string): string {
  return LABELS[key] ?? LABELS[rel(key)] ?? readable(key);
}

const UNITS: [RegExp, string][] = [
  [/_seconds$/, " (s)"],
  [/_days$/, " (days)"],
  [/_bytes$/, " (bytes)"],
  [/_mib$/, " (MiB)"],
];

/** A key without a label, readable: `sftp.some_new_limit_seconds` ->
 * `Some new limit (s)` (its section heading names the group). */
export function readable(key: string): string {
  let last = rel(key).split(".").pop() ?? key;
  let unit = "";
  for (const [re, text] of UNITS) {
    if (re.test(last)) {
      last = last.replace(re, "");
      unit = text;
      break;
    }
  }
  const words = last.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1) + unit;
}

/** The heading of a key's group: `retry.max_attempts` -> `Retries`. */
export function sectionOf(key: string): string {
  const first = key.split(".")[0];
  return SECTIONS[first] ?? readable(first);
}

const show = (v: Value): string => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

interface FieldProps {
  setting: SettingView_Serialize;
  draft: Draft;
  onDraft(d: Draft): void;
  /** The Source the setting belongs to (pattern check). */
  source?: string;
  /** A select of these values instead of a text box (profile names). */
  choices?: string[];
  /** The Source's type (`after_upload` targets differ). */
  sourceType?: string;
}

/** One setting: label, control, and lock or override notes. */
export function SettingField({ setting, draft, onDraft, source, choices, sourceType }: FieldProps) {
  const id = useId();
  const value = valueOf(setting, draft);
  const changed =
    setting.key in draft.sets ||
    draft.reverts.includes(setting.key) ||
    (setting.editTarget !== null && itemsKey(setting.editTarget, setting.key) in draft.items);
  const disabled = setting.locked;
  const set = (v: Value) => onDraft(setValue(draft, setting.key, v));
  const kind = setting.kind;
  let control;
  if (kind.type === "bool") {
    control = <input id={id} type="checkbox" checked={value === true} disabled={disabled} onChange={(e) => set(e.target.checked)} />;
  } else if (kind.type === "enum" || choices) {
    const values = choices ?? (kind.type === "enum" ? kind.values : []);
    control = (
      <select id={id} value={show(value)} disabled={disabled} onChange={(e) => set(e.target.value === "" ? null : e.target.value)}>
        {choices && <option value="">none</option>}
        {values.map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    );
  } else if (kind.type === "int") {
    control = (
      <input
        id={id}
        type="number"
        value={show(value)}
        disabled={disabled}
        min={kind.min ?? undefined}
        max={kind.max ?? undefined}
        onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))}
      />
    );
  } else if (kind.type === "stringList" || kind.type === "patternList") {
    control = <ListControl id={id} setting={setting} draft={draft} onDraft={onDraft} disabled={disabled} />;
  } else if (kind.type === "table" && rel(setting.key).startsWith("after_upload.")) {
    control = <MoveControl id={id} label={labelOf(setting.key)} value={value} s3={sourceType === "s3"} disabled={disabled} set={set} />;
  } else if (kind.type === "table") {
    control = (
      <code id={id} className="mono">
        {show(value) || "not set"}
      </code>
    );
  } else {
    control = (
      <input
        id={id}
        className={kind.type === "pattern" || kind.type === "path" ? "mono wide" : "wide"}
        value={show(value)}
        disabled={disabled}
        onChange={(e) => set(e.target.value === "" ? null : e.target.value)}
      />
    );
  }
  const help = HELP[setting.key] ?? HELP[rel(setting.key)];
  return (
    <div className="field">
      <span>
        <label htmlFor={id} title={`In config.toml: ${setting.key}`}>
          {labelOf(setting.key)}
        </label>
        {help && <Tip text={help} />}
      </span>
      <span className="control">
        {control}
        {kind.type === "pattern" && typeof value === "string" && value !== "" && (
          <PatternCheckLine source={source ?? null} settingKey={setting.key} pattern={value} />
        )}
      </span>
      <span className="muted small">
        {setting.locked ? (
          <span title={`Set by ${setting.lockedBy ?? "the environment"}`}>locked by {setting.lockedBy ?? "the environment"}</span>
        ) : setting.overridden && !draft.reverts.includes(setting.key) ? (
          <>
            <span className="badge warn">your override</span> machine: <span className="mono">{show(setting.machineValue) || "not set"}</span>{" "}
            <button className="link" onClick={() => onDraft(revert(draft, setting.key))}>
              Revert
            </button>
          </>
        ) : changed ? (
          <span className="badge info">changed</span>
        ) : null}
      </span>
    </div>
  );
}

/** The live check of a pattern: dialect errors and counts, never names. */
export function PatternCheckLine({ source, settingKey, pattern }: { source: string | null; settingKey: string | null; pattern: string }) {
  const [check, setCheck] = useState<PatternCheck | null>(null);
  useEffect(() => {
    if (!pattern) {
      setCheck(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      commands.testPattern(source, settingKey, pattern).then(
        (c) => live && setCheck(c),
        () => live && setCheck(null),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, settingKey, pattern]);
  if (!check) return null;
  if (!check.ok) {
    return (
      <span className="bad small" role="status">
        {check.error}
        {check.suggestion && <span className="muted"> ({check.suggestion})</span>}
      </span>
    );
  }
  return (
    <span className="muted small" role="status">
      {check.files === 0
        ? "valid pattern"
        : `matches ${check.matched.toLocaleString()} of ${check.files.toLocaleString()}${check.truncated ? "+" : ""} files`}
      {check.captures !== null && check.files > 0 && `, ${check.captures} distinct values`}
    </span>
  );
}
