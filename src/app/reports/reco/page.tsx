import { StatementReco } from "@/components/reco/StatementReco";
import { requireUser } from "@/lib/auth";
import { expChoices } from "@/lib/reco/live";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function StatementRecoPage() {
  await requireUser(["master", "admin"]);
  const { modes, heads } = await expChoices();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Statement reconciliation</h1>
        <p className="text-sm text-[var(--muted)]">
          A bank book, bank statement or a builder / broker / vendor statement against Exp. Lines are matched on Chq / UTR no., date and amount (Gross + GST − TDS), and on several lines adding up to one. With Mode “Billing”, lines are matched on Bill No first and the amount is compared with Gross + GST.
          Nothing is saved unless you tick lines under “In statement not in Exp” and add them to Exp (Head, Emp and the other details stay blank for you to fill in; a Master adds them at once, an Admin’s go to the Master for approval). A PDF made by Tally or a bank can be chosen directly; scanned PDFs cannot be read.
        </p>
      </div>
      <StatementReco modes={modes} heads={heads} />
    </div>
  );
}
