"use client";

import { useParams } from "next/navigation";
import { TerminationWizard } from "../../_components/TerminationWizard";

export default function TerminateLeasePage() {
  const params = useParams();
  const id = params?.id as string;
  return <TerminationWizard leaseId={id} />;
}
