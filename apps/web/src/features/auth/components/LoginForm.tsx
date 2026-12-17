import { useMutation } from "@tanstack/react-query";
import { LogIn } from "lucide-react";
import { useState, type SubmitEvent } from "react";

import { Button } from "@/components/ui/button";

import { login } from "../api";
import { describeAuthError } from "../errors";
import {
  deviceName,
  fieldErrors,
  loginSchema,
  type FieldErrors,
  type LoginValues,
} from "../schemas";
import { useApplySignIn } from "../hooks";
import { FormAlert } from "./FormAlert";
import { FormField } from "./FormField";

/** Email and password sign-in. On success the page continues to where the user was going. */
export function LoginForm() {
  const [values, setValues] = useState<LoginValues>({ email: "", password: "" });
  const [errors, setErrors] = useState<FieldErrors<LoginValues>>({});
  const applySignIn = useApplySignIn();
  const mutation = useMutation({
    mutationFn: (body: LoginValues) => login({ ...body, device_name: deviceName() }),
    onSuccess: () => {
      applySignIn();
    },
  });

  const update = (field: keyof LoginValues) => (event: { target: { value: string } }) => {
    setValues((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = loginSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    mutation.mutate(parsed.data);
  };

  const problem = mutation.isError ? describeAuthError(mutation.error) : null;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label="Sign in">
      {problem && <FormAlert title={problem.title}>{problem.description}</FormAlert>}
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
        autoComplete="current-password"
        required
        value={values.password}
        onChange={update("password")}
        error={errors.password}
      />
      <Button type="submit" size="lg" className="mt-1 w-full" disabled={mutation.isPending}>
        <LogIn aria-hidden="true" />
        {mutation.isPending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
