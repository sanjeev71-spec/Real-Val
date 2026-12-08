import { notFound } from "next/navigation";
import { OpsReco } from "@/components/reco/OpsReco";
import { requireUser } from "@/lib/auth";
import { COMPANY } from "@/lib/company";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function OpsRecoPage() {
  await requireUser(["master", "admin"]);
  if (COMPANY.key !== "trpl") notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Operations file reconciliation</h1>
        <p className="text-sm text-[var(--muted)]">
          The Operations team&apos;s bookings file against live client receipts. A booking is OK when its live <b>Recd From Client, Mode Chq</b> total (Gross + GST) equals <b>AllBkg Total Amount Received</b>.
          Only the others are compared cheque by cheque with BkgDetail, and only amount differences are listed. Nothing is saved or changed.
        </p>
      </div>
      <OpsReco />
    </div>
  );
}
