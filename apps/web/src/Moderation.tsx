import { useState } from "react";
import { Link } from "react-router-dom";
import {
  parseForm,
  reportFormSchema,
  reportReasons,
  userErrorMessage,
  type BlockedUser,
  type ContentReport,
} from "@autocars/core";
import { api, useApp, useLoad } from "./lib";

export type ReportTarget = {
  path: string;
  kind: ContentReport["kind"];
  label: string;
  messageId?: string;
};

export function ReportForm({
  target,
  close,
}: {
  target: ReportTarget;
  close: () => void;
}) {
  const { notify } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="moderation-form form-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        setError("");
        setBusy(true);
        try {
          await api.post(target.path, {
            ...parseForm(reportFormSchema, fields),
            kind: target.kind,
            messageId: target.messageId,
          });
          close();
          notify("Report sent to AutoCars for review.");
        } catch (e) {
          setError(userErrorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>{target.label}</h3>
      <label>
        Reason
        <select aria-label="Reason" name="reason" required defaultValue="">
          <option value="" disabled>
            Choose a reason
          </option>
          {reportReasons.map((reason) => (
            <option key={reason}>{reason}</option>
          ))}
        </select>
      </label>
      <label>
        Additional details (optional)
        <textarea
          aria-label="Additional details (optional)"
          name="details"
          maxLength={500}
          rows={2}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="button-row">
        <button className="button dark small" disabled={busy}>
          Send report
        </button>
        <button
          className="button outline small"
          type="button"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ListingSafety({
  id,
  sellerId,
  onBlocked,
}: {
  id: string;
  sellerId: string;
  onBlocked: () => void;
}) {
  const { user, notify } = useApp();
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const [busy, setBusy] = useState(false);
  if (user?.id === sellerId) return null;
  if (!user)
    return (
      <Link
        className="text-link"
        to={`/account?next=${encodeURIComponent(`/cars/${id}`)}`}
      >
        Sign in to report this listing
      </Link>
    );
  return (
    <section className="listing-safety" aria-label="Listing safety">
      <div className="button-row">
        <button
          className="button outline small"
          onClick={() =>
            setTarget({
              path: `/listings/${id}/reports`,
              kind: "listing",
              label: "Report listing",
            })
          }
        >
          Report listing
        </button>
        <button
          className="button outline small"
          onClick={() =>
            setTarget({
              path: `/listings/${id}/reports`,
              kind: "user",
              label: "Report seller",
            })
          }
        >
          Report seller
        </button>
        <button
          className="button outline small"
          disabled={busy}
          onClick={async () => {
            if (
              !window.confirm(
                "Block this seller? Their listings will be hidden and they won’t be able to contact you through AutoCars.",
              )
            )
              return;
            setBusy(true);
            try {
              await api.post(`/me/blocks/${sellerId}`);
              onBlocked();
              notify("Seller blocked. Manage blocked accounts in Account.");
            } catch (e) {
              notify(userErrorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Block seller
        </button>
      </div>
      {target && (
        <ReportForm
          key={target.kind}
          target={target}
          close={() => setTarget(null)}
        />
      )}
    </section>
  );
}

export function BlockedAccounts() {
  const { notify } = useApp();
  const { data, error, loading, reload } = useLoad<{ items: BlockedUser[] }>(
    "/me/blocks",
    { items: [] },
    ["account"],
  );
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <section className="panel">
      <h3>Blocked accounts</h3>
      {loading && <p>Loading blocked accounts…</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="text-button" onClick={() => reload()}>
            Try again
          </button>
        </p>
      )}
      {!loading && !error && !data.items.length && <p>No blocked accounts.</p>}
      {data.items.map((person) => (
        <div key={person.id} className="button-row">
          <span>{person.name}</span>
          <button
            className="button outline small"
            disabled={!!busy}
            onClick={async () => {
              setBusy(person.id);
              try {
                await api.delete(`/me/blocks/${person.id}`);
                await reload();
                notify("Account unblocked.");
              } catch (e) {
                notify(userErrorMessage(e));
              } finally {
                setBusy(null);
              }
            }}
          >
            Unblock
          </button>
        </div>
      ))}
    </section>
  );
}

export function ReportsPanel({ openChat }: { openChat: (id: string) => void }) {
  const { notify } = useApp();
  const { data, error, loading, reload } = useLoad<{ items: ContentReport[] }>(
    "/admin/reports",
    { items: [] },
    ["admin"],
  );
  const [busy, setBusy] = useState<string | null>(null);
  async function review(
    id: string,
    action: "dismiss" | "resolve" | "remove-content",
  ) {
    if (
      action === "remove-content" &&
      !window.confirm("Remove this content from AutoCars?")
    )
      return;
    setBusy(id);
    try {
      await api.patch(`/admin/reports/${id}`, { action });
      await reload();
    } catch (e) {
      notify(userErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <section className="form-stack" aria-label="Content reports">
      {loading && <p>Loading reports…</p>}
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="text-button" onClick={() => reload()}>
            Try again
          </button>
        </p>
      )}
      {!loading && !error && !data.items.length && <p>No reports yet.</p>}
      {data.items.map((report) => (
        <article key={report.id} className="panel moderation-report">
          <h3>
            {report.reason} · {report.kind}
          </h3>
          <p>
            {report.status} ·{" "}
            {new Date(report.createdAt).toLocaleDateString("en-ZA")}
          </p>
          <p>
            Reported by {report.reporterName}
            {report.subjectName && ` · About ${report.subjectName}`}
          </p>
          {report.snapshot && <blockquote>{report.snapshot}</blockquote>}
          {report.details && <p>{report.details}</p>}
          <div className="button-row">
            <Link
              className="button outline small"
              to={`/cars/${report.listingId}`}
            >
              View listing
            </Link>
            {report.leadId && (
              <button
                className="button outline small"
                onClick={() => openChat(report.leadId!)}
              >
                View conversation
              </button>
            )}
            {report.subjectId && (
              <Link
                className="button outline small"
                to={`/workspace?tab=users&user=${encodeURIComponent(report.subjectName || "")}`}
              >
                View people
              </Link>
            )}
            {report.status === "open" && (
              <>
                {report.kind !== "user" && (
                  <button
                    className="button outline small"
                    disabled={!!busy}
                    onClick={() => review(report.id, "remove-content")}
                  >
                    Remove content
                  </button>
                )}
                <button
                  className="button dark small"
                  disabled={!!busy}
                  onClick={() => review(report.id, "resolve")}
                >
                  Resolve
                </button>
                <button
                  className="button outline small"
                  disabled={!!busy}
                  onClick={() => review(report.id, "dismiss")}
                >
                  Dismiss
                </button>
              </>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
