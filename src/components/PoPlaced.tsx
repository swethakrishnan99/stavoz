import { useEffect, useState, type FormEvent } from "react";
import { FileDown, Mail, CircleCheck } from "lucide-react";
import Modal from "./Modal";
import { orderQty } from "../lib/packs";
import Button from "./Button";
import { money } from "../lib/sampleData";
import { shortDate } from "../lib/dates";
import { downloadPoPdf, poDocument, poEmailLink } from "../lib/purchaseOrder";
import { useInventory } from "../state/inventoryContext";
import { useAuth } from "../state/authContext";
import { emailStatus, type EmailStatus } from "../lib/emailApi";
import EmailPo from "./EmailPo";

/** Shown after placing an order (and from the product page): send the PO to the supplier. */
export default function PoPlaced({ po, justPlaced = true, onClose }: { po: number; justPlaced?: boolean; onClose: () => void }) {
  const { orders, business, suppliers, saveSupplier, can, mode, cloud } = useInventory();
  const auth = useAuth();
  const [mail, setMail] = useState<EmailStatus | null>(null);
  const [writing, setWriting] = useState(false);
  // Can Stavoz send it itself? (a business saved to the cloud, someone who can order, and email set up on the server)
  const businessId = mode === "own" && can("order") ? cloud.businessId : null;
  useEffect(() => {
    if (!businessId) return;
    let live = true;
    auth
      .accessToken()
      .then((token) => (token ? emailStatus(businessId, token) : null))
      .then((s) => live && setMail(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [businessId, auth]);
  const [pdfError, setPdfError] = useState("");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const doc = poDocument(orders, po);
  if (!doc) return null;
  const supplier = suppliers.find((s) => s.name === doc.supplier);
  const inApp = !!(businessId && mail?.configured && (mail.left ?? 1) > 0 && supplier?.email);
  if (writing && supplier?.email) return <EmailPo doc={doc} supplier={{ ...supplier, email: supplier.email }} replyTo={mail?.replyTo} onClose={onClose} />;
  const addEmail = (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return setEmailError("Enter an email like orders@supplier.com.");
    saveSupplier({ name: doc.supplier, phone: "", leadDays: 3, ...supplier, email: value }, supplier?.name);
    setEmailError("");
  };

  return (
    <Modal title={justPlaced ? `PO #${po} placed` : `Purchase order #${po}`} subtitle={`${doc.supplier} · needed by ${shortDate(doc.due)}`} onClose={onClose}>
      <div className="px-5 py-5 flex flex-col gap-4">
        {justPlaced && (
          <p className="flex items-center gap-2 text-sm font-semibold text-success">
            <CircleCheck className="w-[18px] h-[18px]" aria-hidden="true" />
            Saved. It shows as "On order" until you receive it.
          </p>
        )}
        <ul className="rounded-xl border border-line divide-y divide-line-soft text-sm">
          {doc.lines.map((l) => (
            <li key={l.productId} className="flex justify-between gap-3 px-4 py-2.5">
              <span>
                {l.item}
                <span className="text-muted"> · {orderQty(l)}</span>
              </span>
              <span className="font-semibold">{money(l.total)}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3 px-4 py-2.5 bg-table-head font-semibold">
            <span>Total</span>
            <span>{money(doc.total)}</span>
          </li>
        </ul>
        {supplier?.email ? (
          <p className="text-sm text-muted">Send it to {supplier.email}, or save the PDF to print or attach.</p>
        ) : can("order") ? (
          <form onSubmit={addEmail} className="flex flex-col gap-2">
            <label className="flex flex-col gap-2 text-sm font-semibold">
              {doc.supplier}'s email, to send it in one tap
              <span className="flex gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="orders@supplier.com"
                  className="flex-1 min-w-0 h-11 px-3 rounded-[10px] border border-input text-[15px] font-normal text-ink placeholder:text-muted outline-none focus:border-ink"
                />
                <Button type="submit">Save email</Button>
              </span>
            </label>
            {emailError && <p role="alert" className="text-sm text-danger">{emailError}</p>}
            <p className="text-xs text-muted">It's saved in Settings → Suppliers for next time. Or just save the PDF.</p>
          </form>
        ) : (
          <p className="text-sm text-muted">Ask the owner to add {doc.supplier}'s email in Settings → Suppliers, or save the PDF.</p>
        )}
        {inApp && (
          <p className="text-[13px] text-muted">
            Email supplier sends it from Stavoz with the PDF attached.{" "}
            <a href={poEmailLink(doc, business, supplier)} className="font-semibold text-navy-700 underline underline-offset-2">
              Open in my email app
            </a>{" "}
            instead.
          </p>
        )}
        {pdfError && <p role="alert" className="text-sm text-danger">{pdfError}</p>}
      </div>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 px-5 py-4 border-t border-line-soft pb-[max(16px,env(safe-area-inset-bottom))]">
        <Button onClick={onClose}>Done</Button>
        <Button
          onClick={() =>
            downloadPoPdf(doc, business, supplier).catch(() => setPdfError("The PDF couldn't be made. Check your connection and try again."))
          }
        >
          <FileDown className="w-[18px] h-[18px]" />
          Save PDF
        </Button>
        {inApp ? (
          <Button variant="primary" onClick={() => setWriting(true)}>
            <Mail className="w-[18px] h-[18px]" />
            Email supplier
          </Button>
        ) : (
          <a
            href={poEmailLink(doc, business, supplier)}
            className="inline-flex items-center justify-center gap-2 h-11 px-[18px] rounded-[10px] bg-accent text-white font-semibold hover:brightness-110"
          >
            <Mail className="w-[18px] h-[18px]" aria-hidden="true" />
            Email supplier
          </a>
        )}
      </div>
    </Modal>
  );
}
