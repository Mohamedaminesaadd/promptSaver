import { useSearchParams } from "react-router";

import { AuthGate, AuthLayout, FormAlert, LoginForm } from "@/features/auth";

export function LoginPage() {
  const [params] = useSearchParams();
  const expired = params.get("reason") === "expired";
  return (
    <AuthGate screen="login">
      <AuthLayout
        title="Sign in"
        description="Welcome back to your workspace."
        footer="Accounts are created by the owner of this PromptOS. There is no public registration."
      >
        <div className="flex flex-col gap-4">
          {expired && (
            <FormAlert tone="info" title="Your session ended">
              Sign in again to continue where you left off.
            </FormAlert>
          )}
          <LoginForm />
        </div>
      </AuthLayout>
    </AuthGate>
  );
}
