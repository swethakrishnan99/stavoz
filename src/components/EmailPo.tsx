import { useState, type FormEvent } from "react";
import { CircleCheck, FileText } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";
import { emailPo } from "../lib/emailApi";
import { poMessage, poPdfBase64, poSubject, type PoDocument } from "../lib/purchaseOrder";
import { shortDate } from "../lib/dates";
import { useAuth } from "../state/authContext";
import { useInventory } from "../state/inventoryContext";
import type { Supplier } from "../types";

const field = "w-full px-3 rounded-[10px] border border-input bg-white text-[15px] text-ink outline-none focus:border-ink";

/**
 * Emails a purchase order to its supplier from Stavoz (orders@stavoz.app, with the business's name), the
 * PDF attached. The supplier's reply goes to the business, not to Stavoz.
 */
export default function EmailPo({ doc, supplier, replyTo, onClose }: { doc: PoDocument; supplier: Supplier & { email: string }; replyTo?: string | null; onClose: () => void }) {
  const { business, currentUser, cloud, notePo } = useInventory();
  const auth = useAuth();
  const [subject, setSubject] = useState(() => poSubject(doc, business));
  const [message, setMessage] = useState(() => poMessage(doc, business, supplier, currentUser?.name, true));
  const [copy, setCopy] = useState(!!replyTo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ copied: boolean } | null>(null);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return setError("Add a subject and a message.");
    setBusy(true);
    setError("");
    try {
      const token = await auth.accessToken();
      if (!token || !cloud.businessId) throw new Error("Sign in to send emails from Stavoz.");
      const pdf = await poPdfBase64(doc, business, supplier);
      const r = await emailPo(cloud.businessId, token, { po: doc.po, to: supplier.email, subject: subject.trim(), message: message.trim(), pdf, copy });
      notePo(doc.po, `Emailed to ${r.to}`);
      setSent({ copied: r.copied });
    } catch (err) {
      const text = (err as Error).message;
      setError(/failed to fetch|network|load failed/i.test(text) ? "No internet connection. Try again when you're back online." : text);
    } finally {
      setBusy(false);
    }
  }

  if (sent)
    return (
      <Modal title={`PO #${doc.po} sent`} subtitle={doc.supplier} onClose={onClose}>
        <div className="px-5 py-8 flex flex-col items-center gap-2 text-center">
          <span className="w-14 h-14 rounded-full bg-success-100 text-success grid place-items-center">
            <CircleCheck className="w-7 h-7" aria-hidden="true" />
          </span>
          <p role="status" className="text-[17px] font-bold">
            Emailed to {supplier.email}
          </p>
          <p className="text-sm text-muted">
            With PO-{doc.po}.pdf attached.{sent.copied && replyTo ? ` A copy is on its way to ${replyTo}.` : ""} It's in the order's history.
          </p>
        </div>
        <div className="flex justify-end px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </Modal>
    );

  return (
    <Modal title={`Email PO #${doc.po}`} subtitle={`${doc.supplier} · needed by ${shortDate(doc.due)}`} onClose={onClose}>
      <form onSubmit={send} className="flex flex-col min-h-0">
        {/* The fields scroll on a short screen; the buttons stay at the bottom of the window */}
        <div className="overflow-y-auto min-h-0 px-5 py-5 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 text-sm font-semibold">
            To
            <p className={`${field.replace("bg-white", "bg-table-head")} h-11 flex items-center font-normal`}>{supplier.email}</p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Subject
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={`${field} h-11 font-normal`} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            Message
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={10} maxLength={8000} className={`${field} py-2.5 font-normal leading-relaxed`} />
          </label>
          <span className="self-start inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-line text-sm font-semibold">
            <FileText className="w-4 h-4 text-accent" aria-hidden="true" />
            PO-{doc.po}.pdf
          </span>
          {replyTo && (
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} className="w-[18px] h-[18px] accent-navy" />
              Send me a copy ({replyTo})
            </label>
          )}
          <p className="text-[13px] text-muted">
            Sent by Stavoz for {business.name}.{" "}
            {replyTo ? (
              <>
                When the supplier replies, it goes straight to <span className="font-semibold">{replyTo}</span>.
              </>
            ) : (
              "Add your business email in Settings → Business so the supplier's reply reaches you."
            )}
          </p>
          {error && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {error}
            </p>
          )}
        </div>
        <div className="shrink-0 flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? "Sending…" : "Send email"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
