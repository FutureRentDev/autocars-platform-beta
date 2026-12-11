import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { userErrorMessage, type Listing } from "@autocars/core";
import { api } from "./lib";

type ListingAction = "published" | "rejected" | "feature" | "sold" | "delete";
const confirmation = {
  published: {
    title: "Publish this listing?",
    message:
      "Confirm you’ve agreed on advertising terms with the seller before publishing.",
    button: "Publish",
  },
  rejected: {
    title: "Send back to the seller?",
    message: "The seller can edit and resubmit the listing for review.",
    button: "Reject",
  },
  sold: {
    title: "Mark this car as sold?",
    message: "This removes the car from the public catalogue.",
    button: "Mark sold",
  },
  delete: {
    title: "Delete this listing?",
    message: "The listing and its enquiries will be permanently removed.",
    button: "Delete",
  },
};

export const adExpired = (listing: Listing) =>
  !!listing.paidUntil && Date.parse(listing.paidUntil) <= Date.now();

export function ListingActions({
  listing,
  isAdmin,
  canEdit,
  onUpdated,
  onMessage,
  inDetail = false,
}: {
  listing: Listing;
  isAdmin: boolean;
  canEdit: boolean;
  onUpdated: (action: ListingAction) => void | Promise<void>;
  onMessage: (message: string) => void;
  inDetail?: boolean;
}) {
  const [action, setAction] = useState<Exclude<
    ListingAction,
    "feature"
  > | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const active = listing.status === "published" && !adExpired(listing);
  const style = inDetail ? "button outline small" : undefined;
  const deleteStyle = inDetail ? "button outline small danger" : "danger";
  function choose(next: Exclude<ListingAction, "feature">) {
    setReason("");
    setAction(next);
  }

  async function apply(next: ListingAction) {
    setBusy(true);
    try {
      if (next === "delete") await api.delete(`/listings/${listing.id}`);
      else if (next === "sold") await api.post(`/listings/${listing.id}/sold`);
      else
        await api.patch(`/admin/listings/${listing.id}`, {
          status: next === "feature" ? "published" : next,
          featured: next === "feature" && !listing.featured,
          reason: next === "rejected" ? reason.trim() : "",
        });
      setAction(null);
      await onUpdated(next);
      onMessage("Listing updated.");
    } catch (e) {
      onMessage(userErrorMessage(e, "We couldn’t update this listing."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={inDetail ? "listing-detail-actions" : "table-actions"}>
        {isAdmin &&
          (active ? (
            <button
              className={style}
              disabled={busy}
              onClick={() => void apply("feature")}
            >
              {listing.featured ? "Unfeature" : "Feature"}
            </button>
          ) : (
            <button
              className={style}
              disabled={busy}
              onClick={() => choose("published")}
            >
              Approve
            </button>
          ))}
        {isAdmin && listing.status !== "rejected" && (
          <button
            className={style}
            disabled={busy}
            onClick={() => choose("rejected")}
          >
            Reject
          </button>
        )}
        {canEdit && (
          <Link className={style} to={`/sell/${listing.id}`}>
            Edit
          </Link>
        )}
        {listing.status !== "sold" && (
          <button
            className={style}
            disabled={busy}
            onClick={() => choose("sold")}
          >
            Mark sold
          </button>
        )}
        <button
          className={deleteStyle}
          disabled={busy}
          onClick={() => choose("delete")}
        >
          Delete
        </button>
      </div>
      {action &&
        createPortal(
          <div className="modal-backdrop">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
            >
              <h2 id={titleId}>{confirmation[action].title}</h2>
              <p>{confirmation[action].message}</p>
              {action === "published" && listing.phone && (
                <p>
                  {listing.sellerName} ·{" "}
                  <a href={`tel:${listing.phone}`}>{listing.phone}</a>
                </p>
              )}
              {action === "rejected" && (
                <label>
                  Reason for the seller
                  <textarea
                    value={reason}
                    maxLength={500}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              )}
              <div className="button-row">
                <button
                  className="button outline"
                  disabled={busy}
                  onClick={() => setAction(null)}
                >
                  Cancel
                </button>
                <button
                  className="button dark"
                  disabled={busy || (action === "rejected" && !reason.trim())}
                  onClick={() => void apply(action)}
                >
                  {busy ? "Updating…" : confirmation[action].button}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
