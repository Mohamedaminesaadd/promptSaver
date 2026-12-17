import { useSearchParams } from "react-router";

import { OpenLinkScreen } from "@/features/vault";

export function OpenLinkPage() {
  const [params] = useSearchParams();
  return <OpenLinkScreen link={params.get("link") ?? ""} from={params.get("from")} />;
}
