import { loadMe, useMeFailed } from "../../me.ts";
import { Problem } from "../../components/ui/Problem.tsx";
import { Loading } from "../../components/ui/Loading.tsx";

/** What Profile and Signing in show until the account is known: a wait, or a way to try again. */
export function NoMe() {
  const failed = useMeFailed();
  if (!failed) return <Loading kind="form" label="Loading" />;
  return (
    <Problem reason="Your account could not be read just now." onRetry={() => void loadMe()} />
  );
}
