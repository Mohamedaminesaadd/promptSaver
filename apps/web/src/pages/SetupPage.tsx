import { AuthGate, AuthLayout, SetupForm } from "@/features/auth";

export function SetupPage() {
  return (
    <AuthGate screen="setup">
      <AuthLayout
        title="Set up PromptOS"
        description="Create the owner account and your vault. This screen appears only once."
        footer="Your notes stay on this server as plain Markdown files."
      >
        <SetupForm />
      </AuthLayout>
    </AuthGate>
  );
}
