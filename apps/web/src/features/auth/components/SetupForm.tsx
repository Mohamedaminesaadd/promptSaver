import { useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useId, useState, type SubmitEvent } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

import { setupOwner } from "../api";
import { describeAuthError } from "../errors";
import {
  browserTimeZone,
  deviceName,
  fieldErrors,
  MIN_PASSWORD_LENGTH,
  setupSchema,
  type FieldErrors,
  type SetupValues,
} from "../schemas";
import { useApplySignIn } from "../hooks";
import { FormAlert } from "./FormAlert";
import { FormField } from "./FormField";

type TextField = Exclude<keyof SetupValues, "starter_content">;

const INITIAL: SetupValues = {
  display_name: "",
  email: "",
  password: "",
  confirm_password: "",
  vault_name: "My Vault",
  starter_content: true,
};

/** First run: create the owner account and the vault, then continue signed in. */
export function SetupForm() {
  const [values, setValues] = useState<SetupValues>(INITIAL);
  const [errors, setErrors] = useState<FieldErrors<SetupValues>>({});
  const starterId = useId();
  const applySignIn = useApplySignIn();
  const mutation = useMutation({
    mutationFn: (values: SetupValues) =>
      setupOwner({
        display_name: values.display_name,
        email: values.email,
        password: values.password,
        vault_name: values.vault_name,
        starter_content: values.starter_content,
        timezone: browserTimeZone(),
        device_name: deviceName(),
      }),
    onSuccess: () => {
      applySignIn();
    },
  });

  const update = (field: TextField) => (event: { target: { value: string } }) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = setupSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    mutation.mutate(parsed.data);
  };

  const problem = mutation.isError ? describeAuthError(mutation.error) : null;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label="Set up PromptOS">
      {problem && <FormAlert title={problem.title}>{problem.description}</FormAlert>}
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-label text-muted-foreground">Owner account</legend>
        <FormField
          label="Your name"
          name="display_name"
          autoComplete="name"
          required
          value={values.display_name}
          onChange={update("display_name")}
          error={errors.display_name}
        />
        <FormField
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={values.email}
          onChange={update("email")}
          error={errors.email}
        />
        <FormField
          label="Password"
          type="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={MIN_PASSWORD_LENGTH}
          hint={`At least ${String(MIN_PASSWORD_LENGTH)} characters. A short sentence works well.`}
          value={values.password}
          onChange={update("password")}
          error={errors.password}
        />
        <FormField
          label="Confirm password"
          type="password"
          name="confirm_password"
          autoComplete="new-password"
          required
          value={values.confirm_password}
          onChange={update("confirm_password")}
          error={errors.confirm_password}
        />
      </fieldset>
      <fieldset className="flex flex-col gap-4 border-t pt-4">
        <legend className="sr-only">Vault</legend>
        <FormField
          label="Vault name"
          name="vault_name"
          required
          hint="Notes are stored as Markdown files in the vault directory on the server."
          value={values.vault_name}
          onChange={update("vault_name")}
          error={errors.vault_name}
        />
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <Label htmlFor={starterId}>Starter folders and templates</Label>
            <p id={`${starterId}-hint`} className="text-caption text-muted-foreground">
              Folders such as General, AI, Prompts and Projects, plus a few templates. Only for an
              empty vault directory: existing files are indexed as they are.
            </p>
          </div>
          <Switch
            id={starterId}
            aria-describedby={`${starterId}-hint`}
            checked={values.starter_content}
            onCheckedChange={(checked) => {
              setValues((current) => ({ ...current, starter_content: checked }));
            }}
          />
        </div>
      </fieldset>
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={mutation.isPending}>
        <Sparkles aria-hidden="true" />
        {mutation.isPending ? "Setting up…" : "Create account and vault"}
      </Button>
    </form>
  );
}
